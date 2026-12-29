(function () {
  "use strict";

  let map = null;
  let marker = null;
  let accuracyCircle = null;
  let visibilityCircle = null;
  let currentTileLayer = null;
  let activeStyle = "street"; // street shows locality names ultra clearly!
  let onSelectCoordsCallback = null;

  const TILE_LAYERS = {
    street: {
      url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
      className: "map-tiles-cyber-street"
    },
    dark: {
      url: "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",
      attribution: "&copy; OpenStreetMap &copy; CARTO",
      maxZoom: 19,
      className: "map-tiles-dark"
    },
    satellite: {
      url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      attribution: "Tiles &copy; Esri World Imagery",
      maxZoom: 19,
      className: "map-tiles-satellite"
    }
  };

  function getRiskHex(level) {
    switch (level) {
      case "very-high":
        return "#f87171";
      case "high":
        return "#fb923c";
      case "moderate":
        return "#fbbf24";
      default:
        return "#38d6f5";
    }
  }

  function buildTargetIcon(color) {
    return window.L.divIcon({
      className: "radar-marker-wrapper",
      html: `
        <div class="radar-marker" style="--marker-color:${color}">
          <span class="radar-marker-ring"></span>
          <span class="radar-marker-ring is-delayed"></span>
          <span class="radar-marker-core"></span>
        </div>
      `,
      iconSize: [44, 44],
      iconAnchor: [22, 22]
    });
  }

  function setFallbackMessage(text) {
    const fallback = document.getElementById("locality-map-fallback");
    const container = document.getElementById("locality-map");
    if (fallback) {
      fallback.textContent = text;
      fallback.hidden = false;
    }
    if (container) {
      container.hidden = true;
    }
  }

  function applyLayer(styleKey) {
    if (!map || !window.L) {
      return;
    }
    const cfg = TILE_LAYERS[styleKey] || TILE_LAYERS.street;
    if (currentTileLayer) {
      map.removeLayer(currentTileLayer);
    }
    currentTileLayer = window.L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
      className: cfg.className
    });
    currentTileLayer.addTo(map);
    activeStyle = styleKey;

    document.querySelectorAll("[data-map-layer]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.getAttribute("data-map-layer") === styleKey);
    });
  }

  function init(options = {}) {
    onSelectCoordsCallback = typeof options.onSelectCoords === "function" ? options.onSelectCoords : null;
    const mapEl = document.getElementById("locality-map");
    if (!mapEl) {
      return false;
    }

    if (!window.L || typeof window.L.map !== "function") {
      setFallbackMessage(
        "Interactive locality map could not load right now (check internet connection). Coordinates and locality name remain live above."
      );
      return false;
    }

    const fallback = document.getElementById("locality-map-fallback");
    if (fallback) fallback.hidden = true;
    mapEl.hidden = false;

    if (map) {
      return true;
    }

    map = window.L.map(mapEl, {
      center: [22.5726, 88.3639],
      zoom: 14,
      zoomControl: true,
      scrollWheelZoom: false
    });

    applyLayer("street");

    map.on("click", (event) => {
      if (!event || !event.latlng || !onSelectCoordsCallback) {
        return;
      }
      onSelectCoordsCallback(event.latlng.lat, event.latlng.lng);
    });

    document.querySelectorAll("[data-map-layer]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-map-layer");
        if (key && TILE_LAYERS[key]) {
          applyLayer(key);
        }
      });
    });

    // Enable wheel zoom only after clicking inside map
    map.on("focus", () => map.scrollWheelZoom.enable());
    map.on("blur", () => map.scrollWheelZoom.disable());

    window.setTimeout(() => {
      if (map) map.invalidateSize();
    }, 250);

    return true;
  }

  function update(location, weatherData, riskResult) {
    if (!location || typeof location.latitude !== "number" || typeof location.longitude !== "number") {
      return;
    }

    if (!map && !init({ onSelectCoords: onSelectCoordsCallback })) {
      return;
    }

    const { latitude, longitude } = location;
    const riskLevel = riskResult && riskResult.level ? riskResult.level : "low";
    const color = getRiskHex(riskLevel);
    const localityTitle = location.locality || location.name || "Selected Locality";
    const subParts = [location.city, location.region, location.postcode].filter(Boolean);
    const visKm =
      weatherData && weatherData.current && typeof weatherData.current.visibilityKm === "number"
        ? weatherData.current.visibilityKm
        : null;
    const riskText =
      riskResult && riskResult.score !== null ? `${riskResult.score}/100 (${riskResult.category})` : "Pending";

    const popupHtml = `
      <div class="map-popup-card">
        <p class="map-popup-eyebrow">EXACT LOCALITY PIN</p>
        <p class="map-popup-title">${escapeHtml(localityTitle)}</p>
        ${subParts.length ? `<p class="map-popup-sub">${escapeHtml(subParts.join(" · "))}</p>` : ""}
        <p class="map-popup-meta">Fog Risk: <strong>${escapeHtml(riskText)}</strong></p>
        ${visKm !== null ? `<p class="map-popup-meta">Visibility: <strong>${visKm.toFixed(1)} km</strong></p>` : ""}
        <p class="map-popup-coords">${Math.abs(latitude).toFixed(5)}°${latitude >= 0 ? "N" : "S"}, ${Math.abs(longitude).toFixed(5)}°${longitude >= 0 ? "E" : "W"}</p>
      </div>
    `;

    const zoomTarget = location.accuracyMeters && location.accuracyMeters < 150 ? 16 : 14;
    map.flyTo([latitude, longitude], zoomTarget, {
      duration: 0.9,
      easeLinearity: 0.25
    });

    if (marker) {
      marker.setLatLng([latitude, longitude]);
      marker.setIcon(buildTargetIcon(color));
      marker.setPopupContent(popupHtml);
    } else {
      marker = window.L.marker([latitude, longitude], {
        icon: buildTargetIcon(color),
        draggable: true,
        autoPan: true
      })
        .addTo(map)
        .bindPopup(popupHtml, { closeButton: false, offset: [0, -14] });

      marker.on("dragend", () => {
        const pos = marker.getLatLng();
        if (pos && onSelectCoordsCallback) {
          onSelectCoordsCallback(pos.lat, pos.lng);
        }
      });
    }

    marker.openPopup();

    // Remove old rings
    if (accuracyCircle) {
      map.removeLayer(accuracyCircle);
      accuracyCircle = null;
    }
    if (visibilityCircle) {
      map.removeLayer(visibilityCircle);
      visibilityCircle = null;
    }

    if (typeof location.accuracyMeters === "number" && location.accuracyMeters > 0) {
      accuracyCircle = window.L.circle([latitude, longitude], {
        radius: Math.min(2000, location.accuracyMeters),
        color: "#38d6f5",
        weight: 1.5,
        dashArray: "5 5",
        fillColor: "#38d6f5",
        fillOpacity: 0.12
      }).addTo(map);
    }

    if (visKm !== null) {
      visibilityCircle = window.L.circle([latitude, longitude], {
        radius: Math.max(250, Math.min(5000, visKm * 500)),
        color,
        weight: 1.2,
        opacity: 0.65,
        fillColor: color,
        fillOpacity: 0.08
      }).addTo(map);
    }

    const labelEl = document.getElementById("map-active-locality");
    if (labelEl) {
      labelEl.textContent = localityTitle;
    }

    window.setTimeout(() => {
      if (map) map.invalidateSize();
    }, 150);
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  window.FogGuardMap = {
    init,
    update,
    applyLayer,
    getActiveStyle: () => activeStyle
  };
})();
