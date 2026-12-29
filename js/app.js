(function () {
  "use strict";

  const BROWSER_ALERTS_STORAGE_KEY = "fogguard_browser_alerts";
  const RECENT_LOCATIONS_STORAGE_KEY = "fogguard_recent_localities_v4";
  const ACTIVE_LOCATION_STORAGE_KEY = "fogguard_active_location_v1";
  const MAX_RECENT_LOCATIONS = 5;

  const PRESET_LOCALITIES = [];

  const appState = {
    selectedLocation: { ...window.FOGGUARD_CONFIG.defaultLocation },
    weatherData: null,
    lastRiskResult: null,
    isLoading: false,
    refreshTimerId: null,
    clockTimerId: null,
    activeTimezone: "Asia/Kolkata",
    searchDebounceId: null,
    browserAlerts: {
      enabled: false,
      threshold: 60,
      lastNotifiedSignature: ""
    }
  };

  const dom = {};

  function cacheDomElements() {
    const ids = [
      "nav-toggle",
      "nav-panel",
      "search-form",
      "city-search-input",
      "search-btn",
      "locate-btn",
      "hero-locate-btn",
      "city-results-dropdown",
      "recent-bar",
      "recent-locations-bar",
      "status-banner",
      "status-message",
      "status-dismiss-btn",
      "loading-indicator",
      "loading-text",
      "hero-location-name",
      "hero-location-breadcrumb",
      "hero-gps-accuracy",
      "hero-elevation",
      "hero-geocode-source",
      "hero-local-clock",
      "hero-location-coords",
      "hero-last-updated",
      "hero-mini-temp",
      "hero-mini-humidity",
      "hero-mini-visibility",
      "hero-mini-risk",
      "copy-coords-btn",
      "location-name",
      "location-locality-tag",
      "location-region",
      "location-country",
      "location-postcode",
      "location-coords",
      "last-updated",
      "refresh-btn",
      "metric-weather-icon",
      "metric-wind-arrow",
      "metric-temperature",
      "metric-temperature-unit",
      "metric-temperature-note",
      "metric-humidity",
      "metric-humidity-unit",
      "metric-humidity-note",
      "metric-visibility",
      "metric-visibility-unit",
      "metric-visibility-note",
      "metric-wind",
      "metric-wind-unit",
      "metric-wind-note",
      "metric-dewpoint",
      "metric-dewpoint-unit",
      "metric-dewpoint-note",
      "metric-spread",
      "metric-cloudbase",
      "metric-pressure",
      "metric-cloudcover",
      "metric-condition",
      "forecast-location-label",
      "browser-alert-threshold",
      "browser-alert-toggle-btn",
      "browser-alert-test-btn",
      "browser-alert-status",
      "current-year"
    ];

    ids.forEach((id) => {
      dom[id] = document.getElementById(id);
    });
  }

  function showStatus(message, type = "info") {
    if (!dom["status-banner"] || !dom["status-message"]) {
      return;
    }

    dom["status-banner"].classList.remove("is-info", "is-success", "is-warning", "is-error");
    dom["status-banner"].classList.add(`is-${type}`);
    dom["status-message"].textContent = message;
    dom["status-banner"].hidden = false;
  }

  function hideStatus() {
    if (!dom["status-banner"]) {
      return;
    }
    dom["status-banner"].hidden = true;
    if (dom["status-message"]) {
      dom["status-message"].textContent = "";
    }
  }

  function setLoading(isLoading, message = "Locking onto locality & fetching live weather...") {
    appState.isLoading = isLoading;

    if (dom["loading-indicator"]) {
      dom["loading-indicator"].hidden = !isLoading;
    }
    if (dom["loading-text"] && message) {
      dom["loading-text"].textContent = message;
    }
    if (dom["refresh-btn"]) {
      dom["refresh-btn"].disabled = isLoading;
      dom["refresh-btn"].textContent = isLoading ? "Refreshing..." : "Refresh Data";
    }
    if (dom["search-btn"]) {
      dom["search-btn"].disabled = isLoading;
    }
    if (dom["locate-btn"]) {
      dom["locate-btn"].disabled = isLoading;
    }
    if (dom["hero-locate-btn"]) {
      dom["hero-locate-btn"].disabled = isLoading;
    }
  }

  function closeMobileNav() {
    if (dom["nav-panel"] && dom["nav-toggle"]) {
      dom["nav-panel"].classList.remove("is-open");
      dom["nav-toggle"].setAttribute("aria-expanded", "false");
    }
  }

  function formatCoordinates(lat, lon) {
    if (typeof lat !== "number" || typeof lon !== "number") {
      return "Coordinates: --";
    }
    const latDir = lat >= 0 ? "N" : "S";
    const lonDir = lon >= 0 ? "E" : "W";
    return `Coordinates: ${Math.abs(lat).toFixed(5)}° ${latDir}, ${Math.abs(lon).toFixed(5)}° ${lonDir}`;
  }

  function formatDisplayTime(isoString) {
    const date = isoString ? new Date(isoString) : new Date();
    if (Number.isNaN(date.getTime())) {
      return "--";
    }
    return date.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function getPrimaryLocalityName(location) {
    return location.locality || location.name || location.city || "Detected Location";
  }

  function buildLocationTitle(location) {
    const primary = getPrimaryLocalityName(location);
    const join = window.FogGuardWeather.uniqueJoin;
    return join([primary, location.city, location.country], ", ") || primary;
  }

  function buildBreadcrumb(location) {
    const join = window.FogGuardWeather.uniqueJoin;
    const primary = getPrimaryLocalityName(location).toLowerCase();
    const extras = [location.road, location.district, location.city, location.region, location.postcode, location.country]
      .filter((part) => part && part.trim().toLowerCase() !== primary);
    return join(extras, " · ") || "Exact coordinates locked";
  }

  function startLocalClock() {
    const updateClock = () => {
      if (!dom["hero-local-clock"]) {
        return;
      }
      try {
        const tz = appState.activeTimezone && appState.activeTimezone !== "auto"
          ? appState.activeTimezone
          : undefined;
        dom["hero-local-clock"].textContent = new Date().toLocaleTimeString(undefined, {
          timeZone: tz,
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit"
        });
      } catch (_err) {
        dom["hero-local-clock"].textContent = new Date().toLocaleTimeString(undefined, {
          hour: "2-digit",
          minute: "2-digit"
        });
      }
    };

    updateClock();
    if (appState.clockTimerId !== null) {
      window.clearInterval(appState.clockTimerId);
    }
    appState.clockTimerId = window.setInterval(updateClock, 1000);
  }

  function loadRecentLocations() {
    try {
      const saved = window.localStorage.getItem(RECENT_LOCATIONS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch (_err) {
    }
    return [...PRESET_LOCALITIES];
  }

  function saveRecentLocation(location) {
    if (!location || typeof location.latitude !== "number" || typeof location.longitude !== "number") {
      return;
    }
    const label = getPrimaryLocalityName(location);
    if (!label || label === "Detecting locality...") {
      return;
    }

    const existing = loadRecentLocations().filter((item) => {
      const dLat = Math.abs(item.latitude - location.latitude);
      const dLon = Math.abs(item.longitude - location.longitude);
      return !(dLat < 0.01 && dLon < 0.01);
    });

    const next = [
      {
        name: location.name || label,
        locality: location.locality || label,
        road: location.road || "",
        city: location.city || "",
        district: location.district || "",
        region: location.region || "",
        country: location.country || "",
        postcode: location.postcode || "",
        displayAddress: location.displayAddress || "",
        latitude: location.latitude,
        longitude: location.longitude,
        timezone: location.timezone || "auto",
        source: location.source || "saved",
        localityResolved: Boolean(location.localityResolved)
      },
      ...existing
    ].slice(0, MAX_RECENT_LOCATIONS);

    try {
      window.localStorage.setItem(RECENT_LOCATIONS_STORAGE_KEY, JSON.stringify(next));
    } catch (_err) {
    }

    renderRecentChips(next);
  }

  function renderRecentChips(list = loadRecentLocations()) {
    const bar = dom["recent-locations-bar"];
    const wrap = dom["recent-bar"];
    if (!bar) {
      return;
    }
    if (wrap) {
      wrap.hidden = list.length < 2;
    }
    bar.innerHTML = "";
    list.forEach((loc) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "recent-chip";
      const label = getPrimaryLocalityName(loc);
      const isCurrent =
        Math.abs(loc.latitude - appState.selectedLocation.latitude) < 0.01 &&
        Math.abs(loc.longitude - appState.selectedLocation.longitude) < 0.01;
      if (isCurrent) {
        chip.classList.add("is-active");
      }
      chip.textContent = label;
      chip.title = buildLocationTitle(loc);
      chip.addEventListener("click", () => {
        loadWeatherForLocation(loc, { isAutoRefresh: false, scrollToDashboard: false });
      });
      bar.appendChild(chip);
    });
  }

  function closeCityDropdown() {
    const dropdown = dom["city-results-dropdown"];
    const input = dom["city-search-input"];

    if (dropdown) {
      dropdown.hidden = true;
      dropdown.innerHTML = "";
    }
    if (input) {
      input.setAttribute("aria-expanded", "false");
    }
  }

  function renderCityOptions(locations) {
    const dropdown = dom["city-results-dropdown"];
    const input = dom["city-search-input"];

    if (!dropdown) {
      return;
    }

    dropdown.innerHTML = "";

    locations.forEach((loc) => {
      const optionBtn = document.createElement("button");
      optionBtn.type = "button";
      optionBtn.className = "city-result-item";
      optionBtn.setAttribute("role", "option");

      const topRow = document.createElement("div");
      topRow.className = "city-result-top";

      const nameEl = document.createElement("span");
      nameEl.className = "city-result-name";
      nameEl.textContent = loc.locality || loc.name;

      const badgeEl = document.createElement("span");
      badgeEl.className = "city-result-badge";
      badgeEl.textContent = loc.badge || (loc.source === "nominatim" ? "locality" : "city");

      topRow.appendChild(nameEl);
      topRow.appendChild(badgeEl);

      const metaText =
        loc.displayAddress ||
        window.FogGuardWeather.uniqueJoin([loc.city, loc.region, loc.country, loc.postcode], " · ");

      const metaEl = document.createElement("span");
      metaEl.className = "city-result-meta";
      metaEl.textContent = `${metaText} (${loc.latitude.toFixed(4)}, ${loc.longitude.toFixed(4)})`;

      optionBtn.appendChild(topRow);
      optionBtn.appendChild(metaEl);

      optionBtn.addEventListener("click", () => {
        closeCityDropdown();
        if (input) {
          input.value = loc.locality || loc.name;
        }
        closeMobileNav();
        loadWeatherForLocation(loc, { isAutoRefresh: false, scrollToDashboard: false });
      });

      dropdown.appendChild(optionBtn);
    });

    dropdown.hidden = false;
    if (input) {
      input.setAttribute("aria-expanded", "true");
    }
  }

  function handleSearchInputAutocomplete() {
    const input = dom["city-search-input"];
    if (!input) {
      return;
    }
    const query = input.value.trim();

    if (appState.searchDebounceId !== null) {
      window.clearTimeout(appState.searchDebounceId);
    }

    if (query.length < 3) {
      closeCityDropdown();
      return;
    }

    appState.searchDebounceId = window.setTimeout(async () => {
      try {
        const matches = await window.FogGuardWeather.searchCities(query);
        if (document.activeElement === input && matches.length > 0) {
          renderCityOptions(matches);
        }
      } catch (_err) {
        // Silent during typing; explicit submit shows errors
      }
    }, 380);
  }

  async function handleCitySearch(event) {
    event.preventDefault();

    const input = dom["city-search-input"];
    const query = input ? input.value.trim() : "";

    closeCityDropdown();

    if (!query) {
      showStatus(
        "Please enter a locality, neighbourhood, PIN code, or city (e.g., Salt Lake Sector V, Bandra, 700091).",
        "warning"
      );
      if (input) {
        input.focus();
      }
      return;
    }

    setLoading(true, `Searching exact localities matching "${query}"...`);

    try {
      const matches = await window.FogGuardWeather.searchCities(query);

      if (matches.length === 0) {
        showStatus(
          `No locality or city found matching "${query}". Try a neighbourhood, road, PIN code, or nearby city.`,
          "warning"
        );
        return;
      }

      if (matches.length === 1) {
        if (input) {
          input.value = matches[0].locality || matches[0].name;
        }
        closeMobileNav();
        await loadWeatherForLocation(matches[0], {
          isAutoRefresh: false,
          scrollToDashboard: false
        });
        return;
      }

      renderCityOptions(matches);
      showStatus(
        `Found ${matches.length} exact matches for "${query}". Pick your locality from the dropdown list.`,
        "info"
      );
    } catch (error) {
      const message =
        error && error.message
          ? error.message
          : "Unable to search right now. Please try again.";
      showStatus(message, "error");
    } finally {
      setLoading(false);
    }
  }

  async function handleCoordinateSelection(latitude, longitude, accuracyMeters = null, source = "map") {
    const provisional = {
      name: "Detecting locality...",
      locality: "Detecting locality...",
      road: "",
      city: "",
      district: "",
      region: "",
      country: "",
      postcode: "",
      latitude,
      longitude,
      accuracyMeters,
      timezone: "auto",
      source,
      localityResolved: false
    };

    closeMobileNav();
    await loadWeatherForLocation(provisional, {
      isAutoRefresh: false,
      scrollToDashboard: false,
      resolveLocality: true
    });
  }

  function handleGeolocationRequest(options = {}) {
    const { isAuto = false, onFallbackNeeded = null } = options;
    closeCityDropdown();

    if (!navigator.geolocation) {
      if (typeof onFallbackNeeded === "function") {
        onFallbackNeeded("Geolocation is not supported by this browser.");
        return;
      }
      showStatus(
        "Automatic location detection is not supported by your browser. Search your locality or click the map.",
        "warning"
      );
      return;
    }

    setLoading(true, "Locking onto your exact location (GPS / Wi-Fi)...");

    let bestPosition = null;
    let settled = false;
    let watchId = null;
    let refineTimerId = null;
    let safetyTimerId = null;

    const cleanup = () => {
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
      if (refineTimerId !== null) {
        window.clearTimeout(refineTimerId);
        refineTimerId = null;
      }
      if (safetyTimerId !== null) {
        window.clearTimeout(safetyTimerId);
        safetyTimerId = null;
      }
    };

    const acceptPosition = (position) => {
      const latitude = position.coords.latitude;
      const longitude = position.coords.longitude;
      const accuracyMeters =
        typeof position.coords.accuracy === "number" && Number.isFinite(position.coords.accuracy)
          ? Math.round(position.coords.accuracy)
          : null;

      handleCoordinateSelection(latitude, longitude, accuracyMeters, "geolocation").then(() => {
        if (accuracyMeters !== null && accuracyMeters > 500) {
          const kmText = accuracyMeters >= 1000 ? `${(accuracyMeters / 1000).toFixed(1)} km` : `${accuracyMeters} m`;
          showStatus(
            `Browser gave an approximate location (±${kmText}). For your exact street, drag the pulsing pin on the map or search your locality above.`,
            "warning"
          );
        }
      });
    };

    const finishWithBest = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (!bestPosition) {
        tryLowAccuracyFallback();
        return;
      }
      acceptPosition(bestPosition);
    };

    const reportFailure = (geoError) => {
      let reason = "Could not lock exact device location. Allow location in your browser & Windows Settings (Privacy → Location), or drag the pulsing map pin onto your street.";
      if (geoError) {
        switch (geoError.code) {
          case geoError.PERMISSION_DENIED:
            reason =
              window.location.protocol === "file:"
                ? "Browser blocked location permission on file://. Open via http://localhost (VS Code Live Server) and click Allow, or drag the map pin to your exact street."
                : "Location permission is blocked. Click the lock/tune icon in your browser address bar → Site Settings → Location → Allow, then click Locate again.";
            break;
          case geoError.POSITION_UNAVAILABLE:
            reason =
              "Windows/browser could not read your GPS or Wi-Fi location. Turn ON Windows Settings → Privacy & security → Location, or drag the map pin to your exact street.";
            break;
          case geoError.TIMEOUT:
            reason =
              "Exact location timed out. Make sure Wi-Fi & Location Services are ON, then click Locate again—or drag the pulsing pin onto your street.";
            break;
          default:
            break;
        }
      }

      if (typeof onFallbackNeeded === "function") {
        onFallbackNeeded(reason);
      } else {
        setLoading(false);
        showStatus(reason, "warning");
      }
    };

    // Stage 2: Windows Wi-Fi / network positioning fallback (much faster on laptops without GPS hardware)
    const tryLowAccuracyFallback = () => {
      setLoading(true, "Trying Wi-Fi location lock...");
      navigator.geolocation.getCurrentPosition(
        (position) => {
          acceptPosition(position);
        },
        (err2) => {
          reportFailure(err2);
        },
        {
          enableHighAccuracy: false,
          timeout: 10000,
          maximumAge: 0
        }
      );
    };

    const handleHighAccError = (geoError) => {
      if (bestPosition) {
        finishWithBest();
        return;
      }
      if (settled) return;
      settled = true;
      cleanup();

      // Never retry if user explicitly denied permission
      if (geoError && geoError.code === geoError.PERMISSION_DENIED) {
        reportFailure(geoError);
        return;
      }

      // Otherwise immediately retry with Wi-Fi / network positioning before ever falling back to IP!
      tryLowAccuracyFallback();
    };

    watchId = navigator.geolocation.watchPosition(
      (position) => {
        if (!bestPosition || position.coords.accuracy < bestPosition.coords.accuracy) {
          bestPosition = position;
        }
        const acc = position.coords.accuracy;
        if (typeof acc === "number" && acc <= 80) {
          finishWithBest();
          return;
        }
        if (refineTimerId === null) {
          refineTimerId = window.setTimeout(finishWithBest, isAuto ? 3200 : 3800);
        }
      },
      handleHighAccError,
      {
        enableHighAccuracy: true,
        timeout: isAuto ? 8000 : 12000,
        maximumAge: 0
      }
    );

    safetyTimerId = window.setTimeout(() => {
      if (!settled) {
        finishWithBest();
      }
    }, isAuto ? 9000 : 13000);
  }

  function updateLocationDisplay(location) {
    const primaryName = getPrimaryLocalityName(location);
    const fullTitle = buildLocationTitle(location);
    const breadcrumb = buildBreadcrumb(location);
    const coordsText = formatCoordinates(location.latitude, location.longitude);

    if (dom["hero-location-name"]) {
      dom["hero-location-name"].textContent = primaryName;
    }
    if (dom["hero-location-breadcrumb"]) {
      dom["hero-location-breadcrumb"].textContent = breadcrumb;
    }
    if (dom["hero-location-coords"]) {
      dom["hero-location-coords"].textContent = coordsText;
    }
    if (dom["hero-gps-accuracy"]) {
      if (location.source === "ip") {
        dom["hero-gps-accuracy"].textContent = "IP Approx";
      } else if (typeof location.accuracyMeters === "number") {
        dom["hero-gps-accuracy"].textContent =
          location.accuracyMeters >= 1000
            ? `GPS ±${(location.accuracyMeters / 1000).toFixed(1)}km`
            : `GPS ±${location.accuracyMeters}m`;
      } else if (location.source === "map") {
        dom["hero-gps-accuracy"].textContent = "Map Pin";
      } else {
        dom["hero-gps-accuracy"].textContent = "Exact Pin";
      }
    }
    if (dom["hero-elevation"]) {
      dom["hero-elevation"].textContent =
        typeof location.elevation === "number" ? `Elev ${Math.round(location.elevation)}m` : "Elev: --";
    }
    if (dom["hero-geocode-source"]) {
      dom["hero-geocode-source"].textContent = location.provider
        ? location.provider.includes("Nominatim")
          ? "OSM Verified"
          : location.provider.includes("Photon")
            ? "Photon Verified"
            : "BDC Verified"
        : location.localityResolved
          ? "Locality Locked"
          : "Resolving...";
    }

    if (dom["location-name"]) {
      dom["location-name"].textContent = primaryName;
    }
    if (dom["location-locality-tag"]) {
      if (location.city && location.city.toLowerCase() !== primaryName.toLowerCase()) {
        dom["location-locality-tag"].textContent = location.city;
        dom["location-locality-tag"].hidden = false;
      } else if (location.district && location.district.toLowerCase() !== primaryName.toLowerCase()) {
        dom["location-locality-tag"].textContent = location.district;
        dom["location-locality-tag"].hidden = false;
      } else {
        dom["location-locality-tag"].hidden = true;
      }
    }
    if (dom["location-region"]) {
      dom["location-region"].textContent = location.region ? location.region : "";
    }
    if (dom["location-country"]) {
      dom["location-country"].textContent = location.country ? `, ${location.country}` : "";
    }
    if (dom["location-postcode"]) {
      if (location.postcode) {
        dom["location-postcode"].textContent = `PIN ${location.postcode}`;
        dom["location-postcode"].hidden = false;
      } else {
        dom["location-postcode"].hidden = true;
      }
    }
    if (dom["location-coords"]) {
      dom["location-coords"].textContent = coordsText;
    }
    if (dom["forecast-location-label"]) {
      dom["forecast-location-label"].textContent = fullTitle;
    }
  }

  function updateMetricCard(valueId, unitId, noteId, value, unit, noteText) {
    const valueEl = dom[valueId];
    const unitEl = dom[unitId];
    const noteEl = dom[noteId];

    if (!valueEl) {
      return;
    }

    const parentValue = valueEl.closest(".card-value");

    if (value === null || value === undefined) {
      valueEl.textContent = "Unavailable";
      if (unitEl) {
        unitEl.hidden = true;
      }
      if (parentValue) {
        parentValue.classList.add("is-unavailable");
      }
    } else {
      valueEl.textContent = String(value);
      if (unitEl) {
        unitEl.textContent = unit;
        unitEl.hidden = false;
      }
      if (parentValue) {
        parentValue.classList.remove("is-unavailable");
      }
    }

    if (noteEl) {
      noteEl.textContent = noteText;
    }
  }

  function updateWeatherCards(weatherData, riskResult) {
    const { current, units, fetchedAt, sourceLabel, timezone } = weatherData;

    if (timezone && timezone !== "auto") {
      appState.activeTimezone = timezone;
    }

    if (dom["metric-weather-icon"]) {
      dom["metric-weather-icon"].textContent = current.icon || "🌡️";
    }

    const tempNote =
      current.temperature !== null
        ? current.apparentTemperature !== null
          ? `Feels like ${current.apparentTemperature.toFixed(1)}${units.temperature}`
          : "Current 2m air temperature"
        : "Temperature reading unavailable";
    updateMetricCard(
      "metric-temperature",
      "metric-temperature-unit",
      "metric-temperature-note",
      current.temperature !== null ? current.temperature.toFixed(1) : null,
      units.temperature,
      tempNote
    );

    const humidityNote =
      current.humidity !== null
        ? current.humidity >= 85
          ? "High moisture near saturation"
          : "Current relative moisture"
        : "Humidity reading unavailable";
    updateMetricCard(
      "metric-humidity",
      "metric-humidity-unit",
      "metric-humidity-note",
      current.humidity !== null ? Math.round(current.humidity) : null,
      units.humidity,
      humidityNote
    );

    let visibilityNote = "Visibility data not reported by API";
    if (current.visibilityKm !== null) {
      if (current.visibilityKm < 1) {
        visibilityNote = "Severe fog / very low visibility";
      } else if (current.visibilityKm < 4) {
        visibilityNote = "Reduced visibility — caution";
      } else {
        visibilityNote = "Clearer visibility reported";
      }
    }
    updateMetricCard(
      "metric-visibility",
      "metric-visibility-unit",
      "metric-visibility-note",
      current.visibilityKm !== null ? current.visibilityKm.toFixed(1) : null,
      units.visibility,
      visibilityNote
    );

    if (dom["metric-wind-arrow"] && typeof current.windDirection === "number") {
      dom["metric-wind-arrow"].style.transform = `rotate(${current.windDirection}deg)`;
      dom["metric-wind-arrow"].title = `From ${current.windCompass || ""} (${Math.round(current.windDirection)}°)`;
    }

    const windExtras = [];
    if (current.windCompass) windExtras.push(`From ${current.windCompass}`);
    if (current.windGusts !== null) windExtras.push(`gusts ${current.windGusts.toFixed(0)}`);
    const windNote =
      current.windSpeed !== null
        ? windExtras.length
          ? windExtras.join(" · ")
          : current.windSpeed < 8
            ? "Light winds (favors fog)"
            : "Moving air mixes moisture"
        : "Wind speed reading unavailable";
    updateMetricCard(
      "metric-wind",
      "metric-wind-unit",
      "metric-wind-note",
      current.windSpeed !== null ? current.windSpeed.toFixed(1) : null,
      units.windSpeed,
      windNote
    );

    const dewPointNote =
      current.dewPoint !== null
        ? "Condensation temperature"
        : "Dew point reading unavailable";
    updateMetricCard(
      "metric-dewpoint",
      "metric-dewpoint-unit",
      "metric-dewpoint-note",
      current.dewPoint !== null ? current.dewPoint.toFixed(1) : null,
      units.dewPoint,
      dewPointNote
    );

    if (dom["metric-spread"]) {
      dom["metric-spread"].textContent =
        current.dewPointSpread !== null ? `${current.dewPointSpread.toFixed(1)} °C` : "Unavailable";
    }
    if (dom["metric-cloudbase"]) {
      dom["metric-cloudbase"].textContent =
        current.lclCloudBaseMeters !== null ? `~${current.lclCloudBaseMeters} m` : "Unavailable";
    }
    if (dom["metric-pressure"]) {
      dom["metric-pressure"].textContent =
        current.surfacePressure !== null ? `${Math.round(current.surfacePressure)} hPa` : "Unavailable";
    }
    if (dom["metric-cloudcover"]) {
      dom["metric-cloudcover"].textContent =
        current.cloudCover !== null ? `${Math.round(current.cloudCover)}%` : "Unavailable";
    }
    if (dom["metric-condition"]) {
      dom["metric-condition"].textContent = current.condition || "Unavailable";
    }
    if (dom["metric-data-source"]) {
      dom["metric-data-source"].textContent = sourceLabel || "Open-Meteo + OpenStreetMap";
    }

    // Hero mini snapshot
    if (dom["hero-mini-temp"]) {
      dom["hero-mini-temp"].textContent =
        current.temperature !== null ? `${current.temperature.toFixed(1)}°` : "--";
    }
    if (dom["hero-mini-humidity"]) {
      dom["hero-mini-humidity"].textContent =
        current.humidity !== null ? `${Math.round(current.humidity)}%` : "--";
    }
    if (dom["hero-mini-visibility"]) {
      dom["hero-mini-visibility"].textContent =
        current.visibilityKm !== null ? `${current.visibilityKm.toFixed(1)}km` : "N/A";
    }
    if (dom["hero-mini-risk"]) {
      dom["hero-mini-risk"].textContent =
        riskResult && riskResult.score !== null ? `${riskResult.score}/100` : "--";
      dom["hero-mini-risk"].dataset.level = riskResult && riskResult.level ? riskResult.level : "low";
    }

    const updatedText = `Updated ${formatDisplayTime(fetchedAt)}`;
    if (dom["last-updated"]) {
      dom["last-updated"].textContent = updatedText;
    }
    if (dom["hero-last-updated"]) {
      dom["hero-last-updated"].textContent = updatedText;
    }
  }

  function resetWeatherCardsForError() {
    updateMetricCard("metric-temperature", "metric-temperature-unit", "metric-temperature-note", null, "°C", "Unable to load live data");
    updateMetricCard("metric-humidity", "metric-humidity-unit", "metric-humidity-note", null, "%", "Unable to load live data");
    updateMetricCard("metric-visibility", "metric-visibility-unit", "metric-visibility-note", null, "km", "Unable to load live data");
    updateMetricCard("metric-wind", "metric-wind-unit", "metric-wind-note", null, "km/h", "Unable to load live data");
    updateMetricCard("metric-dewpoint", "metric-dewpoint-unit", "metric-dewpoint-note", null, "°C", "Unable to load live data");

    ["metric-spread", "metric-cloudbase", "metric-pressure", "metric-cloudcover", "metric-condition"].forEach((id) => {
      if (dom[id]) dom[id].textContent = "Unavailable";
    });
  }

  async function loadWeatherForLocation(location, options = {}) {
    const { isAutoRefresh = false, scrollToDashboard = false, resolveLocality = !location.localityResolved } = options;

    if (!location) {
      showStatus("Unable to load weather: location is missing.", "error");
      return;
    }

    appState.selectedLocation = { ...location };
    updateLocationDisplay(appState.selectedLocation);

    setLoading(
      true,
      isAutoRefresh
        ? `Refreshing weather for ${getPrimaryLocalityName(location)}...`
        : `Locking onto ${getPrimaryLocalityName(location)} & loading telemetry...`
    );

    try {
      // Run weather fetch and hyper-local reverse geocoding in parallel!
      const weatherPromise = window.FogGuardWeather.fetchWeatherData(appState.selectedLocation);
      const reversePromise = resolveLocality
        ? window.FogGuardWeather.reverseGeocode(location.latitude, location.longitude)
        : Promise.resolve(null);

      const [weatherData, geoData] = await Promise.all([weatherPromise, reversePromise]);

      if (geoData) {
        appState.selectedLocation = {
          ...appState.selectedLocation,
          name: geoData.locality || geoData.name || appState.selectedLocation.name,
          locality: geoData.locality || appState.selectedLocation.locality,
          road: geoData.road || "",
          city: geoData.city || appState.selectedLocation.city,
          district: geoData.district || appState.selectedLocation.district,
          region: geoData.region || appState.selectedLocation.region,
          country: geoData.country || appState.selectedLocation.country,
          postcode: geoData.postcode || appState.selectedLocation.postcode,
          displayAddress: geoData.displayAddress || "",
          provider: geoData.provider || "",
          localityResolved: true
        };
      } else if (appState.selectedLocation.name === "Detecting locality...") {
        appState.selectedLocation.name = `Pin ${location.latitude.toFixed(4)}, ${location.longitude.toFixed(4)}`;
        appState.selectedLocation.locality = appState.selectedLocation.name;
      }

      if (typeof weatherData.elevation === "number") {
        appState.selectedLocation.elevation = weatherData.elevation;
      }

      weatherData.location = { ...appState.selectedLocation };
      appState.weatherData = weatherData;

      updateLocationDisplay(appState.selectedLocation);
      saveActiveLocation(appState.selectedLocation);
      if (appState.selectedLocation.source !== "ip") {
        saveRecentLocation(appState.selectedLocation);
      }

      let riskResult = null;
      if (window.FogGuardPrediction && typeof window.FogGuardPrediction.update === "function") {
        riskResult = window.FogGuardPrediction.update(weatherData);
        appState.lastRiskResult = riskResult || null;
      }

      updateWeatherCards(weatherData, riskResult);

      if (window.FogGuardForecast && typeof window.FogGuardForecast.render === "function") {
        window.FogGuardForecast.render(weatherData);
      }

      if (window.FogGuardMap && typeof window.FogGuardMap.update === "function") {
        window.FogGuardMap.update(appState.selectedLocation, weatherData, riskResult);
      }

      if (window.FogGuardLocalityImage && typeof window.FogGuardLocalityImage.update === "function") {
        window.FogGuardLocalityImage.update(appState.selectedLocation);
      }

      maybeSendBrowserAlert(weatherData, riskResult, { force: false });

      if (weatherData.current.visibilityKm === null) {
        showStatus(
          `Locked onto ${getPrimaryLocalityName(appState.selectedLocation)}. Visibility is currently unavailable from Open-Meteo for this pin.`,
          "warning"
        );
      } else if (!isAutoRefresh) {
        hideStatus();
      }

      if (scrollToDashboard) {
        const dashboardSection = document.getElementById("dashboard");
        if (dashboardSection) {
          dashboardSection.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }
    } catch (error) {
      const errorMessage =
        error && error.message
          ? error.message
          : "An unexpected error occurred while fetching weather data.";
      showStatus(errorMessage, "error");

      if (!appState.weatherData) {
        resetWeatherCardsForError();
      }
    } finally {
      setLoading(false);
    }
  }

  function loadBrowserAlertPreferences() {
    try {
      const saved = window.localStorage.getItem(BROWSER_ALERTS_STORAGE_KEY);
      if (!saved) {
        return;
      }
      const parsed = JSON.parse(saved);
      const allowedThresholds = [30, 60, 80];
      if (parsed && allowedThresholds.includes(Number(parsed.threshold))) {
        appState.browserAlerts.threshold = Number(parsed.threshold);
      }
      if (parsed && parsed.enabled === true && isNotificationSupported() && Notification.permission === "granted") {
        appState.browserAlerts.enabled = true;
      }
    } catch (_error) {
    }
  }

  function saveBrowserAlertPreferences() {
    try {
      window.localStorage.setItem(
        BROWSER_ALERTS_STORAGE_KEY,
        JSON.stringify({
          enabled: appState.browserAlerts.enabled,
          threshold: appState.browserAlerts.threshold
        })
      );
    } catch (_error) {
    }
  }

  function isNotificationSupported() {
    return typeof window !== "undefined" && "Notification" in window;
  }

  function setBrowserAlertStatus(message, tone = "") {
    const statusEl = dom["browser-alert-status"];
    if (!statusEl) {
      return;
    }
    statusEl.classList.remove("is-enabled", "is-warning");
    if (tone) {
      statusEl.classList.add(tone);
    }
    statusEl.textContent = message;
  }

  function updateBrowserAlertUi() {
    const toggleBtn = dom["browser-alert-toggle-btn"];
    const thresholdSelect = dom["browser-alert-threshold"];
    const testBtn = dom["browser-alert-test-btn"];

    if (thresholdSelect) {
      thresholdSelect.value = String(appState.browserAlerts.threshold);
    }

    if (!isNotificationSupported()) {
      if (toggleBtn) {
        toggleBtn.disabled = true;
        toggleBtn.textContent = "Unsupported";
      }
      if (testBtn) {
        testBtn.disabled = true;
      }
      setBrowserAlertStatus(
        "Your browser does not support desktop notifications. In-app banners remain active.",
        "is-warning"
      );
      return;
    }

    if (Notification.permission === "denied") {
      appState.browserAlerts.enabled = false;
      saveBrowserAlertPreferences();
      if (toggleBtn) {
        toggleBtn.disabled = false;
        toggleBtn.classList.remove("is-active");
        toggleBtn.textContent = "Enable Browser Alerts";
      }
      setBrowserAlertStatus(
        "Notifications are blocked in your browser settings. Allow notifications for this site to enable pop-up alerts.",
        "is-warning"
      );
      return;
    }

    if (appState.browserAlerts.enabled) {
      if (toggleBtn) {
        toggleBtn.disabled = false;
        toggleBtn.classList.add("is-active");
        toggleBtn.textContent = "Disable Browser Alerts";
      }
      setBrowserAlertStatus(
        `Browser alerts are active for scores of ${appState.browserAlerts.threshold}+ while this tab is open.`,
        "is-enabled"
      );
    } else {
      if (toggleBtn) {
        toggleBtn.disabled = false;
        toggleBtn.classList.remove("is-active");
        toggleBtn.textContent = "Enable Browser Alerts";
      }
      setBrowserAlertStatus(
        "Browser notifications are off. Works best on localhost or HTTPS."
      );
    }
  }

  function dispatchNotification(title, body, tag) {
    try {
      const notification = new Notification(title, {
        body,
        icon: "FogGuard/assets/fogguard-logo.png",
        tag
      });

      notification.onclick = () => {
        window.focus();
        const section = document.getElementById("fog-risk");
        if (section) {
          section.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        notification.close();
      };
      return true;
    } catch (_error) {
      setBrowserAlertStatus(
        "Could not display browser notification. Open FogGuard via http://localhost or HTTPS.",
        "is-warning"
      );
      return false;
    }
  }

  function maybeSendBrowserAlert(weatherData, riskResult, options = {}) {
    const { force = false } = options;

    if (!isNotificationSupported() || Notification.permission !== "granted") {
      return false;
    }
    if (!force && !appState.browserAlerts.enabled) {
      return false;
    }
    if (!weatherData || !riskResult || riskResult.insufficientData || riskResult.score === null) {
      return false;
    }
    if (!force && riskResult.score < appState.browserAlerts.threshold) {
      return false;
    }

    const localityName = getPrimaryLocalityName(weatherData.location);
    const fullTitle = buildLocationTitle(weatherData.location);
    const locationKey = `${Number(weatherData.location.latitude).toFixed(3)}_${Number(weatherData.location.longitude).toFixed(3)}`;
    const signature = `${locationKey}|${riskResult.category}|${appState.browserAlerts.threshold}`;

    if (!force && appState.browserAlerts.lastNotifiedSignature === signature) {
      return false;
    }

    const visibilityText =
      weatherData.current.visibilityKm !== null
        ? `${weatherData.current.visibilityKm.toFixed(1)} km`
        : "Unavailable";

    const title = `FogGuard: ${riskResult.category} in ${localityName}`;
    const body = [
      `Locality: ${fullTitle}`,
      `Risk Score: ${riskResult.score}/100 (${riskResult.fogSetup || "Heuristic"})`,
      `Visibility: ${visibilityText}`
    ].join("\n");

    const sent = dispatchNotification(title, body, `fogguard-${locationKey}`);
    if (sent && !force) {
      appState.browserAlerts.lastNotifiedSignature = signature;
      setBrowserAlertStatus(
        `Alert sent for ${localityName} (score ${riskResult.score}/100, ${riskResult.category}).`,
        "is-enabled"
      );
    }
    return sent;
  }

  async function requestBrowserPermission() {
    if (!isNotificationSupported()) {
      updateBrowserAlertUi();
      return false;
    }
    if (Notification.permission === "granted") {
      return true;
    }
    if (Notification.permission === "denied") {
      updateBrowserAlertUi();
      return false;
    }
    try {
      const permission = await Notification.requestPermission();
      if (permission === "granted") {
        return true;
      }
      updateBrowserAlertUi();
      return false;
    } catch (_error) {
      setBrowserAlertStatus(
        "Browser blocked the notification prompt. Open FogGuard over http://localhost or HTTPS.",
        "is-warning"
      );
      return false;
    }
  }

  async function handleBrowserAlertToggle() {
    if (!isNotificationSupported()) {
      updateBrowserAlertUi();
      return;
    }

    if (appState.browserAlerts.enabled) {
      appState.browserAlerts.enabled = false;
      appState.browserAlerts.lastNotifiedSignature = "";
      saveBrowserAlertPreferences();
      updateBrowserAlertUi();
      return;
    }

    const granted = await requestBrowserPermission();
    if (!granted) {
      return;
    }

    appState.browserAlerts.enabled = true;
    appState.browserAlerts.lastNotifiedSignature = "";
    saveBrowserAlertPreferences();
    updateBrowserAlertUi();

    if (appState.weatherData && appState.lastRiskResult) {
      maybeSendBrowserAlert(appState.weatherData, appState.lastRiskResult, { force: false });
    }
  }

  function handleBrowserAlertThresholdChange() {
    const thresholdSelect = dom["browser-alert-threshold"];
    if (!thresholdSelect) {
      return;
    }
    appState.browserAlerts.threshold = Number(thresholdSelect.value) || 60;
    appState.browserAlerts.lastNotifiedSignature = "";
    saveBrowserAlertPreferences();
    updateBrowserAlertUi();

    if (appState.browserAlerts.enabled && appState.weatherData && appState.lastRiskResult) {
      maybeSendBrowserAlert(appState.weatherData, appState.lastRiskResult, { force: false });
    }
  }

  async function handleBrowserAlertTest() {
    const granted = await requestBrowserPermission();
    if (!granted) {
      return;
    }

    if (appState.weatherData && appState.lastRiskResult && !appState.lastRiskResult.insufficientData) {
      const sent = maybeSendBrowserAlert(appState.weatherData, appState.lastRiskResult, { force: true });
      if (sent) {
        setBrowserAlertStatus(
          `Test notification sent using live ${getPrimaryLocalityName(appState.weatherData.location)} readings.`,
          "is-enabled"
        );
      }
      return;
    }

    const sent = dispatchNotification(
      "FogGuard Notifications Active",
      "You will receive pop-up alerts here when your monitored locality meets your risk threshold.",
      "fogguard-test"
    );
    if (sent) {
      setBrowserAlertStatus("Test notification sent.", "is-enabled");
    }
  }

  function handleCopyPin() {
    const loc = appState.selectedLocation;
    if (!loc || typeof loc.latitude !== "number") {
      return;
    }
    const text = `${getPrimaryLocalityName(loc)} (${loc.latitude.toFixed(5)}, ${loc.longitude.toFixed(5)})`;
    const btn = dom["copy-coords-btn"];
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        if (btn) {
          const orig = btn.textContent;
          btn.textContent = "Copied!";
          window.setTimeout(() => {
            btn.textContent = orig;
          }, 1600);
        }
      }).catch(() => {});
    } else {
      showStatus(`Pin coordinates: ${text}`, "info");
    }
  }

  function initSpotlightCards() {
    document.querySelectorAll(".spotlight-card").forEach((card) => {
      card.addEventListener("pointermove", (e) => {
        const rect = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${e.clientX - rect.left}px`);
        card.style.setProperty("--my", `${e.clientY - rect.top}px`);
      });
    });
  }

  function startAutoRefresh() {
    if (appState.refreshTimerId !== null) {
      window.clearInterval(appState.refreshTimerId);
    }
    const intervalMs = window.FOGGUARD_CONFIG.refreshIntervalMs;
    appState.refreshTimerId = window.setInterval(() => {
      loadWeatherForLocation(appState.selectedLocation, { isAutoRefresh: true, resolveLocality: false });
    }, intervalMs);
  }

  function setupNavigation() {
    const toggleBtn = dom["nav-toggle"];
    const navPanel = dom["nav-panel"];

    if (!toggleBtn || !navPanel) {
      return;
    }

    toggleBtn.addEventListener("click", () => {
      const isOpen = navPanel.classList.toggle("is-open");
      toggleBtn.setAttribute("aria-expanded", String(isOpen));
    });

    navPanel.querySelectorAll(".nav-link").forEach((link) => {
      link.addEventListener("click", () => {
        closeMobileNav();
        navPanel.querySelectorAll(".nav-link").forEach((item) => item.classList.remove("active"));
        link.classList.add("active");
      });
    });
  }

  function bindUiEvents() {
    if (dom["status-dismiss-btn"]) {
      dom["status-dismiss-btn"].addEventListener("click", hideStatus);
    }
    if (dom["refresh-btn"]) {
      dom["refresh-btn"].addEventListener("click", () => {
        loadWeatherForLocation(appState.selectedLocation, { isAutoRefresh: false, resolveLocality: true });
      });
    }
    if (dom["search-form"]) {
      dom["search-form"].addEventListener("submit", handleCitySearch);
    }
    if (dom["city-search-input"]) {
      dom["city-search-input"].addEventListener("input", handleSearchInputAutocomplete);
    }
    if (dom["locate-btn"]) {
      dom["locate-btn"].addEventListener("click", () => handleGeolocationRequest({ isAuto: false }));
    }
    if (dom["hero-locate-btn"]) {
      dom["hero-locate-btn"].addEventListener("click", () => handleGeolocationRequest({ isAuto: false }));
    }
    if (dom["copy-coords-btn"]) {
      dom["copy-coords-btn"].addEventListener("click", handleCopyPin);
    }
    if (dom["browser-alert-toggle-btn"]) {
      dom["browser-alert-toggle-btn"].addEventListener("click", handleBrowserAlertToggle);
    }
    if (dom["browser-alert-threshold"]) {
      dom["browser-alert-threshold"].addEventListener("change", handleBrowserAlertThresholdChange);
    }
    if (dom["browser-alert-test-btn"]) {
      dom["browser-alert-test-btn"].addEventListener("click", handleBrowserAlertTest);
    }

    document.addEventListener("click", (event) => {
      if (!event.target.closest(".search-wrapper")) {
        closeCityDropdown();
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        closeCityDropdown();
      }
    });

    if (dom["current-year"]) {
      dom["current-year"].textContent = String(new Date().getFullYear());
    }
  }

  function saveActiveLocation(location) {
    if (!location || typeof location.latitude !== "number" || typeof location.longitude !== "number") {
      return;
    }
    if (location.source === "default" || location.source === "preset" || location.source === "ip") {
      return;
    }
    try {
      window.localStorage.setItem(ACTIVE_LOCATION_STORAGE_KEY, JSON.stringify(location));
    } catch (_err) {
    }
  }

  function loadActiveLocation() {
    try {
      const saved = window.localStorage.getItem(ACTIVE_LOCATION_STORAGE_KEY);
      if (!saved) return null;
      const parsed = JSON.parse(saved);
      if (
        parsed &&
        typeof parsed.latitude === "number" &&
        typeof parsed.longitude === "number" &&
        Number.isFinite(parsed.latitude) &&
        Number.isFinite(parsed.longitude)
      ) {
        return parsed;
      }
    } catch (_err) {
    }
    return null;
  }

  async function detectBestInitialLocation() {
    // 1. Always restore user's own saved GPS / dragged-pin / searched location first
    const saved = loadActiveLocation();
    if (saved) {
      await loadWeatherForLocation(saved, { resolveLocality: true });
      return;
    }

    // 2. Always try REAL browser geolocation (GPS -> Wi-Fi retry) FIRST before ever falling back to IP!
    if (navigator.geolocation) {
      handleGeolocationRequest({
        isAuto: true,
        onFallbackNeeded: async (reason) => {
          const ipLoc = await window.FogGuardWeather.detectIpLocation();
          if (ipLoc) {
            await loadWeatherForLocation(ipLoc, { resolveLocality: true });
          } else {
            await loadWeatherForLocation(appState.selectedLocation, { resolveLocality: true });
          }
          showStatus(reason, "warning");
        }
      });
      return;
    }

    // 3. Only if browser has no geolocation API at all, fall back to IP
    const ipLoc = await window.FogGuardWeather.detectIpLocation();
    if (ipLoc) {
      await loadWeatherForLocation(ipLoc, { resolveLocality: true });
      showStatus(
        "Your browser does not support automatic location. Showing approximate IP area—search your locality or drag the map pin onto your street.",
        "warning"
      );
      return;
    }

    await loadWeatherForLocation(appState.selectedLocation, { resolveLocality: true });
  }

  function init() {
    cacheDomElements();
    loadBrowserAlertPreferences();
    updateBrowserAlertUi();
    renderRecentChips();
    setupNavigation();
    bindUiEvents();
    initSpotlightCards();
    startLocalClock();

    if (window.FogGuardMap && typeof window.FogGuardMap.init === "function") {
      window.FogGuardMap.init({
        onSelectCoords: (lat, lon) => handleCoordinateSelection(lat, lon, null, "map")
      });
    }

    detectBestInitialLocation();
    startAutoRefresh();
  }

  window.FogGuardApp = {
    getState: () => appState,
    loadWeatherForLocation,
    handleCoordinateSelection,
    showStatus,
    hideStatus,
    setLoading
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
