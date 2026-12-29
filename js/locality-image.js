(function () {
  "use strict";

  const imageCache = new Map();
  let activePhotos = [];
  let activeIndex = 0;

  const BLOCKED_TITLE_PATTERNS = [
    /logo/i,
    /flag/i,
    /coat[_ ]of[_ ]arms/i,
    /emblem/i,
    /seal/i,
    /icon/i,
    /locator/i,
    /location[_ ]map/i,
    /district[_ ]map/i,
    /map[_ ]of/i,
    /\.svg/i,
    /\.pdf/i,
    /\.tif/i,
    /\.webm/i,
    /\.ogv/i,
    /diagram/i,
    /chart/i,
    /graph/i,
    /stamp/i,
    /signature/i,
    /monogram/i,
    /plaque/i
  ];

  function toRad(deg) {
    return (deg * Math.PI) / 180;
  }

  function haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function formatDistance(km) {
    if (typeof km !== "number" || !Number.isFinite(km)) {
      return "";
    }
    if (km < 0.08) {
      return "At your pin";
    }
    if (km < 1) {
      return `${Math.round(km * 1000)} m away`;
    }
    return `${km.toFixed(1)} km away`;
  }

  function latLonToTile(lat, lon, zoom) {
    const n = Math.pow(2, zoom);
    const x = Math.floor(((lon + 180) / 360) * n);
    const latRad = toRad(lat);
    const y = Math.floor(
      ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
    );
    return { x, y, z: zoom };
  }

  function buildSatelliteTilePhoto(location) {
    const tile = latLonToTile(location.latitude, location.longitude, 15);
    const title = location.locality || location.name || location.city || "Aerial View";
    return {
      id: "satellite-tile",
      url: `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${tile.z}/${tile.y}/${tile.x}`,
      thumbUrl: `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${tile.z}/${tile.y}/${tile.x}`,
      title: `${title} (Aerial Satellite)`,
      description: `Live Esri satellite imagery tile centered near ${location.latitude.toFixed(4)}, ${location.longitude.toFixed(4)}.`,
      source: "Esri World Imagery",
      pageUrl: `https://www.openstreetmap.org/#map=16/${location.latitude.toFixed(5)}/${location.longitude.toFixed(5)}`,
      distanceKm: 0,
      isSatellite: true
    };
  }

  function isLikelyRealPhoto(url, title = "", width = 0, height = 0) {
    if (!url || typeof url !== "string") {
      return false;
    }
    if (!/^https?:\/\//i.test(url)) {
      return false;
    }
    if (BLOCKED_TITLE_PATTERNS.some((re) => re.test(title) || re.test(url))) {
      return false;
    }
    if (width > 0 && height > 0) {
      if (width < 280 || height < 180) {
        return false;
      }
      const ratio = width / height;
      if (ratio < 0.55 || ratio > 2.8) {
        return false;
      }
    }
    return true;
  }

  function cleanFileTitle(raw) {
    return String(raw || "")
      .replace(/^File:/i, "")
      .replace(/\.(jpe?g|png|webp|gif)$/i, "")
      .replace(/_/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  async function fetchJsonSafe(url, timeoutMs = 6500) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal
      });
      if (!res.ok) {
        return null;
      }
      return await res.json();
    } catch (_err) {
      return null;
    } finally {
      window.clearTimeout(timer);
    }
  }

  async function fetchWikipediaSummaryPhoto(titleQuery, labelHint = "") {
    const q = String(titleQuery || "").trim();
    if (!q) return null;
    const encoded = encodeURIComponent(q.replace(/\s+/g, "_"));
    const data = await fetchJsonSafe(`https://en.wikipedia.org/api/rest_v1/page/summary/${encoded}`, 5000);
    if (!data || data.type === "disambiguation" || !data.title) {
      return null;
    }
    const imgUrl = (data.thumbnail && data.thumbnail.source) || (data.originalimage && data.originalimage.source) || "";
    const w = (data.thumbnail && data.thumbnail.width) || (data.originalimage && data.originalimage.width) || 0;
    const h = (data.thumbnail && data.thumbnail.height) || (data.originalimage && data.originalimage.height) || 0;
    // Request a slightly larger thumbnail if Wikipedia returns a small one
    const hiResUrl = imgUrl.replace(/\/\d+px-/, "/960px-");
    if (!isLikelyRealPhoto(hiResUrl, data.title, w, h)) {
      return null;
    }
    return {
      id: `wiki-summary-${data.pageid || data.title}`,
      url: hiResUrl,
      thumbUrl: imgUrl || hiResUrl,
      title: data.title,
      description: data.extract ? data.extract.slice(0, 150) : (labelHint || "Wikipedia locality photo"),
      source: "Wikipedia",
      pageUrl:
        (data.content_urls && data.content_urls.desktop && data.content_urls.desktop.page) ||
        `https://en.wikipedia.org/wiki/${encodeURIComponent(data.title)}`,
      distanceKm: null,
      isSatellite: false
    };
  }

  async function fetchWikipediaGeoPhotos(lat, lon) {
    const params = new URLSearchParams({
      action: "query",
      generator: "geosearch",
      ggscoord: `${lat}|${lon}`,
      ggsradius: "4000",
      ggslimit: "10",
      prop: "pageimages|coordinates|description",
      piprop: "thumbnail",
      pithumbsize: "960",
      colimit: "10",
      format: "json",
      origin: "*"
    });
    const data = await fetchJsonSafe(`https://en.wikipedia.org/w/api.php?${params.toString()}`, 6500);
    if (!data || !data.query || !data.query.pages) {
      return [];
    }

    const pages = Object.values(data.query.pages);
    return pages
      .map((page) => {
        if (!page || !page.thumbnail || !page.thumbnail.source) {
          return null;
        }
        if (!isLikelyRealPhoto(page.thumbnail.source, page.title, page.thumbnail.width, page.thumbnail.height)) {
          return null;
        }
        const coord = Array.isArray(page.coordinates) ? page.coordinates[0] : null;
        const distKm = coord ? haversineKm(lat, lon, coord.lat, coord.lon) : null;
        return {
          id: `wiki-geo-${page.pageid}`,
          url: page.thumbnail.source,
          thumbUrl: page.thumbnail.source.replace(/\/\d+px-/, "/320px-"),
          title: page.title,
          description: page.description || "Nearby photographed landmark in your locality",
          source: "Wikipedia",
          pageUrl: `https://en.wikipedia.org/?curid=${page.pageid}`,
          distanceKm: distKm,
          isSatellite: false
        };
      })
      .filter(Boolean)
      .sort((a, b) => (a.distanceKm ?? 99) - (b.distanceKm ?? 99));
  }

  async function fetchCommonsGeoPhotos(lat, lon) {
    const params = new URLSearchParams({
      action: "query",
      generator: "geosearch",
      ggscoord: `${lat}|${lon}`,
      ggsradius: "2500",
      ggsnamespace: "6",
      ggslimit: "12",
      prop: "imageinfo|coordinates",
      iiprop: "url|size|mime|extmetadata",
      iiurlwidth: "960",
      format: "json",
      origin: "*"
    });
    const data = await fetchJsonSafe(`https://commons.wikimedia.org/w/api.php?${params.toString()}`, 6500);
    if (!data || !data.query || !data.query.pages) {
      return [];
    }

    return Object.values(data.query.pages)
      .map((page) => {
        const info = Array.isArray(page.imageinfo) ? page.imageinfo[0] : null;
        if (!info || !info.mime || !/^image\/(jpeg|webp|png)$/i.test(info.mime)) {
          return null;
        }
        const url = info.thumburl || info.url;
        if (!isLikelyRealPhoto(url, page.title, info.thumbwidth || info.width, info.thumbheight || info.height)) {
          return null;
        }
        const coord = Array.isArray(page.coordinates) ? page.coordinates[0] : null;
        const distKm = coord ? haversineKm(lat, lon, coord.lat, coord.lon) : null;
        const cleanTitle = cleanFileTitle(page.title);
        const descRaw =
          info.extmetadata && info.extmetadata.ImageDescription && info.extmetadata.ImageDescription.value
            ? info.extmetadata.ImageDescription.value.replace(/<[^>]*>/g, "").trim()
            : "";
        return {
          id: `commons-${page.pageid}`,
          url,
          thumbUrl: url.replace(/\/\d+px-/, "/320px-"),
          title: cleanTitle || "Locality photo",
          description: descRaw ? descRaw.slice(0, 140) : "Real nearby photograph from Wikimedia Commons",
          source: "Wikimedia Commons",
          pageUrl: info.descriptionurl || `https://commons.wikimedia.org/?curid=${page.pageid}`,
          distanceKm: distKm,
          isSatellite: false
        };
      })
      .filter(Boolean)
      .sort((a, b) => (a.distanceKm ?? 99) - (b.distanceKm ?? 99));
  }

  function dedupePhotos(list) {
    const seen = new Set();
    const out = [];
    list.forEach((p) => {
      if (!p || !p.url) return;
      const key = p.url.split("?")[0].replace(/\/\d+px-/, "/");
      if (!seen.has(key)) {
        seen.add(key);
        out.push(p);
      }
    });
    return out;
  }

  async function fetchLocalityPhotos(location) {
    if (!location || typeof location.latitude !== "number" || typeof location.longitude !== "number") {
      return [];
    }

    const locality = (location.locality || location.name || "").trim();
    const city = (location.city || "").trim();
    const cacheKey = `${locality.toLowerCase()}|${city.toLowerCase()}|${location.latitude.toFixed(3)},${location.longitude.toFixed(3)}`;
    if (imageCache.has(cacheKey)) {
      return imageCache.get(cacheKey);
    }

    const satellitePhoto = buildSatelliteTilePhoto(location);

    const summaryTasks = [];
    if (locality && locality !== "Detecting locality..." && !locality.startsWith("Pin ")) {
      summaryTasks.push(fetchWikipediaSummaryPhoto(locality, "Exact locality photo"));
      if (city && city.toLowerCase() !== locality.toLowerCase()) {
        summaryTasks.push(fetchWikipediaSummaryPhoto(`${locality}, ${city}`, "Locality photo"));
      }
    }

    const [wikiGeo, commonsGeo, ...summaryHits] = await Promise.all([
      fetchWikipediaGeoPhotos(location.latitude, location.longitude),
      fetchCommonsGeoPhotos(location.latitude, location.longitude),
      ...summaryTasks
    ]);

    const exactSummary = summaryHits.filter(Boolean);
    let combined = dedupePhotos([...exactSummary, ...wikiGeo, ...commonsGeo]).slice(0, 5);

    // If no nearby photo found, try city Wikipedia summary before satellite fallback
    if (combined.length === 0 && city) {
      const citySummary = await fetchWikipediaSummaryPhoto(city, "City overview photo");
      if (citySummary) {
        combined.push(citySummary);
      }
    }

    // Always include live satellite aerial tile as the last gallery option
    combined.push(satellitePhoto);

    imageCache.set(cacheKey, combined);
    return combined;
  }

  function openLightbox(photo) {
    const modal = document.getElementById("photo-lightbox");
    const img = document.getElementById("lightbox-img");
    const title = document.getElementById("lightbox-title");
    const meta = document.getElementById("lightbox-meta");
    const link = document.getElementById("lightbox-source-link");
    if (!modal || !img || !photo) return;

    img.src = photo.url;
    img.alt = photo.title || "Locality photograph";
    if (title) title.textContent = photo.title || "Locality View";
    if (meta) {
      const dist = formatDistance(photo.distanceKm);
      meta.textContent = [photo.description, dist, photo.source].filter(Boolean).join(" · ");
    }
    if (link) {
      link.href = photo.pageUrl || "#";
    }
    modal.hidden = false;
    document.body.classList.add("modal-open");
  }

  function closeLightbox() {
    const modal = document.getElementById("photo-lightbox");
    if (modal) {
      modal.hidden = true;
    }
    document.body.classList.remove("modal-open");
  }

  function renderActivePhoto(location) {
    const photo = activePhotos[activeIndex] || null;
    const localityLabel = location ? location.locality || location.name || "Your Locality" : "Locality";

    // 1. Update Hero Card Banner Photo
    const heroImg = document.getElementById("hero-locality-photo");
    const heroWrap = document.getElementById("hero-locality-photo-wrap");
    const heroTag = document.getElementById("hero-photo-tag");
    if (heroImg && heroWrap && photo) {
      heroImg.src = photo.url;
      heroImg.alt = `${photo.title} — ${localityLabel}`;
      heroWrap.hidden = false;
      heroImg.onclick = () => openLightbox(photo);
      if (heroTag) {
        const dist = formatDistance(photo.distanceKm);
        heroTag.textContent = photo.isSatellite
          ? "Satellite View"
          : dist
            ? `${photo.title} · ${dist}`
            : photo.title;
      }
    }

    // 2. Update Map-Side Gallery Showcase Card
    const mainImg = document.getElementById("gallery-main-img");
    const captionTitle = document.getElementById("gallery-photo-title");
    const captionDesc = document.getElementById("gallery-photo-desc");
    const badge = document.getElementById("gallery-photo-badge");
    const sourceLink = document.getElementById("gallery-source-link");
    const thumbs = document.getElementById("gallery-thumbs");

    if (mainImg && photo) {
      mainImg.src = photo.url;
      mainImg.alt = photo.title || localityLabel;
      mainImg.onclick = () => openLightbox(photo);
      mainImg.onerror = () => {
        if (activeIndex < activePhotos.length - 1) {
          activeIndex += 1;
          renderActivePhoto(location);
        }
      };
    }

    if (captionTitle && photo) {
      captionTitle.textContent = photo.title || localityLabel;
    }
    if (captionDesc && photo) {
      captionDesc.textContent = photo.description || `Real view near ${localityLabel}.`;
    }
    if (badge && photo) {
      const dist = formatDistance(photo.distanceKm);
      badge.textContent = photo.isSatellite
        ? "Aerial Satellite"
        : dist || photo.source;
    }
    if (sourceLink && photo) {
      sourceLink.href = photo.pageUrl || "#";
      sourceLink.textContent = `${photo.source} ↗`;
    }

    if (thumbs) {
      thumbs.innerHTML = "";
      activePhotos.forEach((p, idx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `gallery-thumb-btn${idx === activeIndex ? " is-active" : ""}`;
        btn.title = p.title || `Photo ${idx + 1}`;
        btn.setAttribute("aria-label", `Show ${p.title || `photo ${idx + 1}`}`);

        const img = document.createElement("img");
        img.src = p.thumbUrl || p.url;
        img.alt = "";
        img.loading = "lazy";
        btn.appendChild(img);

        if (p.isSatellite) {
          const pill = document.createElement("span");
          pill.className = "thumb-sat-pill";
          pill.textContent = "SAT";
          btn.appendChild(pill);
        }

        btn.addEventListener("click", () => {
          activeIndex = idx;
          renderActivePhoto(location);
        });
        thumbs.appendChild(btn);
      });
    }
  }

  function bindLightboxEvents() {
    const closeBtn = document.getElementById("lightbox-close-btn");
    const modal = document.getElementById("photo-lightbox");
    if (closeBtn) {
      closeBtn.addEventListener("click", closeLightbox);
    }
    if (modal) {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) {
          closeLightbox();
        }
      });
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeLightbox();
      }
    });
  }

  async function update(location) {
    if (!location) return;

    const badge = document.getElementById("gallery-photo-badge");
    if (badge) badge.textContent = "Loading photo...";

    // Show instant satellite tile immediately while real street/landmark photos load
    const instantSat = buildSatelliteTilePhoto(location);
    activePhotos = [instantSat];
    activeIndex = 0;
    renderActivePhoto(location);

    const photos = await fetchLocalityPhotos(location);
    if (photos.length > 0) {
      activePhotos = photos;
      activeIndex = 0;
      renderActivePhoto(location);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindLightboxEvents);
  } else {
    bindLightboxEvents();
  }

  window.FogGuardLocalityImage = {
    update,
    fetchLocalityPhotos,
    openLightbox,
    closeLightbox
  };
})();
