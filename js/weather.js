(function () {
  "use strict";

  const FOGGUARD_CONFIG = {
    weatherApiUrl: "https://api.open-meteo.com/v1/forecast",
    geocodingApiUrl: "https://geocoding-api.open-meteo.com/v1/search",
    nominatimSearchUrl: "https://nominatim.openstreetmap.org/search",
    nominatimReverseUrl: "https://nominatim.openstreetmap.org/reverse",
    photonReverseUrl: "https://photon.komoot.io/reverse",
    bigDataCloudReverseUrl: "https://api.bigdatacloud.net/data/reverse-geocode-client",
    awsApiBaseUrl: "",
    refreshIntervalMs: 10 * 60 * 1000,
    requestTimeoutMs: 12000,
    maxCityResults: 8,
    defaultLocation: {
      name: "Kolkata",
      locality: "",
      city: "Kolkata",
      district: "",
      region: "West Bengal",
      country: "India",
      postcode: "",
      latitude: 22.5726,
      longitude: 88.3639,
      timezone: "auto",
      source: "default",
      accuracyMeters: null,
      localityResolved: false
    }
  };

  const reverseGeocodeCache = new Map();
  const searchCache = new Map();

  const WMO_WEATHER_LABELS = {
    0: "Clear sky",
    1: "Mainly clear",
    2: "Partly cloudy",
    3: "Overcast",
    45: "Fog",
    48: "Depositing rime fog",
    51: "Light drizzle",
    53: "Moderate drizzle",
    55: "Dense drizzle",
    56: "Light freezing drizzle",
    57: "Dense freezing drizzle",
    61: "Slight rain",
    63: "Moderate rain",
    65: "Heavy rain",
    66: "Light freezing rain",
    67: "Heavy freezing rain",
    71: "Slight snow fall",
    73: "Moderate snow fall",
    75: "Heavy snow fall",
    77: "Snow grains",
    80: "Slight rain showers",
    81: "Moderate rain showers",
    82: "Violent rain showers",
    85: "Slight snow showers",
    86: "Heavy snow showers",
    95: "Thunderstorm",
    96: "Thunderstorm with slight hail",
    99: "Thunderstorm with heavy hail"
  };

  const WMO_WEATHER_ICONS = {
    0: "☀️",
    1: "🌤️",
    2: "⛅",
    3: "☁️",
    45: "🌫️",
    48: "🥶",
    51: "🌦️",
    53: "🌦️",
    55: "🌧️",
    56: "🌧️",
    57: "🌧️",
    61: "🌧️",
    63: "🌧️",
    65: "⛈️",
    66: "🌨️",
    67: "🌨️",
    71: "❄️",
    73: "❄️",
    75: "❄️",
    77: "❄️",
    80: "🌦️",
    81: "🌧️",
    82: "⛈️",
    85: "🌨️",
    86: "🌨️",
    95: "⛈️",
    96: "⛈️",
    99: "⛈️"
  };

  const COMPASS_POINTS = [
    "N", "NNE", "NE", "ENE",
    "E", "ESE", "SE", "SSE",
    "S", "SSW", "SW", "WSW",
    "W", "WNW", "NW", "NNW"
  ];

  function toFiniteNumber(value) {
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
    return null;
  }

  function describeWeatherCode(code) {
    const numericCode = toFiniteNumber(code);
    if (numericCode === null) {
      return "Unavailable";
    }
    return WMO_WEATHER_LABELS[numericCode] || `Weather code ${numericCode}`;
  }

  function getWeatherIcon(code, isDay = 1) {
    const numericCode = toFiniteNumber(code);
    if (numericCode === null) {
      return "🌡️";
    }
    if (isDay === 0 && (numericCode === 0 || numericCode === 1)) {
      return numericCode === 0 ? "🌙" : "☁️";
    }
    return WMO_WEATHER_ICONS[numericCode] || "🌤️";
  }

  function degreesToCompass(degrees) {
    const deg = toFiniteNumber(degrees);
    if (deg === null) {
      return null;
    }
    const normalized = ((deg % 360) + 360) % 360;
    const index = Math.round(normalized / 22.5) % 16;
    return COMPASS_POINTS[index];
  }

  function convertVisibilityToKm(visibilityMeters) {
    const meters = toFiniteNumber(visibilityMeters);
    if (meters === null || meters < 0) {
      return null;
    }
    return Number((meters / 1000).toFixed(2));
  }

  function estimateCloudBaseMeters(temperatureC, dewPointC) {
    const temp = toFiniteNumber(temperatureC);
    const dew = toFiniteNumber(dewPointC);
    if (temp === null || dew === null) {
      return null;
    }
    const spread = Math.max(0, temp - dew);
    return Math.round(spread * 125);
  }

  function cleanText(value) {
    if (typeof value !== "string") {
      return "";
    }
    return value.trim().replace(/\s+/g, " ");
  }

  function uniqueJoin(parts, separator = " • ") {
    const seen = new Set();
    const output = [];
    parts.forEach((raw) => {
      const part = cleanText(raw);
      if (!part) {
        return;
      }
      const key = part.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        output.push(part);
      }
    });
    return output.join(separator);
  }

  function isJunkLocalityName(value) {
    const cleaned = cleanText(value);
    if (!cleaned || cleaned.length < 2) {
      return true;
    }
    if (/^\d+[\w/-]*$/.test(cleaned)) {
      return true;
    }
    if (/^(unnamed|unknown|ward\s*\d+|block\s*[a-z0-9]+|building|flat|house|plot\s*\d+)$/i.test(cleaned)) {
      return true;
    }
    return false;
  }

  function pickValidText(...candidates) {
    for (const candidate of candidates) {
      const cleaned = cleanText(candidate);
      if (cleaned && !isJunkLocalityName(cleaned)) {
        return cleaned;
      }
    }
    return "";
  }

  function pickLocalityFromNominatim(address, fallbackName = "") {
    if (!address || typeof address !== "object") {
      return {
        locality: pickValidText(fallbackName),
        road: "",
        city: "",
        district: "",
        region: "",
        country: "",
        postcode: ""
      };
    }

    // Prefer recognizable locality tiers (suburb/neighbourhood/quarter/town/village)
    // over tiny buildings, unnamed roads, or overly broad metro names.
    const locality = pickValidText(
      address.suburb,
      address.neighbourhood,
      address.quarter,
      address.city_district,
      address.borough,
      address.town,
      address.village,
      address.hamlet,
      address.residential,
      address.isolated_dwelling,
      address.city,
      fallbackName
    );

    const road = pickValidText(
      address.house_number && address.road ? `${address.house_number} ${address.road}` : "",
      address.road,
      address.pedestrian,
      address.footway,
      address.industrial,
      address.commercial,
      ""
    );

    const city = pickValidText(
      address.city,
      address.town,
      address.municipality,
      address.state_district,
      address.county,
      ""
    );

    const district = pickValidText(
      address.city_district,
      address.subdivision,
      address.county,
      address.state_district,
      ""
    );

    const region = cleanText(address.state || address.region || address.province || "");
    const country = cleanText(address.country || "");
    const postcode = cleanText(address.postcode || "");

    return {
      locality: locality || city || region || country || "Unknown Locality",
      road: road && road.toLowerCase() !== locality.toLowerCase() ? road : "",
      city,
      district,
      region,
      country,
      postcode
    };
  }

  async function fetchJsonWithTimeout(
    url,
    timeoutMs = FOGGUARD_CONFIG.requestTimeoutMs,
    serviceLabel = "Weather"
  ) {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      throw new Error("No internet connection detected. Please check your network and try again.");
    }

    const controller = new AbortController();
    const timerId = window.setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal
      });

      if (!response.ok) {
        throw new Error(
          `${serviceLabel} service returned HTTP ${response.status}. Please try again later.`
        );
      }

      let data;
      try {
        data = await response.json();
      } catch (_parseError) {
        throw new Error(`Received an invalid JSON response from the ${serviceLabel.toLowerCase()} service.`);
      }

      if (!data || typeof data !== "object") {
        throw new Error(`${serviceLabel} service returned an empty or invalid response.`);
      }

      return data;
    } catch (error) {
      if (error && error.name === "AbortError") {
        throw new Error(
          `${serviceLabel} request timed out. Please check your connection and try again.`
        );
      }
      if (error instanceof TypeError) {
        throw new Error(
          `Unable to reach the ${serviceLabel.toLowerCase()} API. Check your internet connection.`
        );
      }
      throw error;
    } finally {
      window.clearTimeout(timerId);
    }
  }

  async function reverseGeocode(latitude, longitude) {
    const lat = toFiniteNumber(latitude);
    const lon = toFiniteNumber(longitude);
    if (lat === null || lon === null) {
      return null;
    }

    const cacheKey = `${lat.toFixed(4)},${lon.toFixed(4)}`;
    if (reverseGeocodeCache.has(cacheKey)) {
      return reverseGeocodeCache.get(cacheKey);
    }

    // 1. Primary: OpenStreetMap Nominatim at zoom=16 (returns exact suburb/locality/road/PIN without random building names)
    try {
      const params = new URLSearchParams({
        format: "jsonv2",
        lat: String(lat),
        lon: String(lon),
        zoom: "16",
        addressdetails: "1",
        "accept-language": "en"
      });
      const data = await fetchJsonWithTimeout(
        `${FOGGUARD_CONFIG.nominatimReverseUrl}?${params.toString()}`,
        6500,
        "Reverse geocoding"
      );

      if (data && (data.address || data.display_name)) {
        const picked = pickLocalityFromNominatim(data.address, "");
        const displayName = cleanText(data.display_name || "");
        const result = {
          name: picked.locality || picked.city || "Detected Location",
          locality: picked.locality,
          road: picked.road,
          city: picked.city,
          district: picked.district,
          region: picked.region,
          country: picked.country,
          postcode: picked.postcode,
          displayAddress: uniqueJoin(
            [picked.road, picked.locality, picked.district, picked.city, picked.region, picked.postcode],
            " · "
          ) || displayName,
          fullDisplayName: displayName,
          provider: "OpenStreetMap Nominatim",
          localityResolved: true
        };
        reverseGeocodeCache.set(cacheKey, result);
        return result;
      }
    } catch (_nominatimErr) {
      // Fall through cleanly to Photon
    }

    // 2. Fallback: Photon by Komoot (OpenStreetMap-backed, CORS-friendly for browsers)
    try {
      const params = new URLSearchParams({
        lat: String(lat),
        lon: String(lon),
        lang: "en"
      });
      const data = await fetchJsonWithTimeout(
        `${FOGGUARD_CONFIG.photonReverseUrl}?${params.toString()}`,
        6000,
        "Photon reverse geocoding"
      );

      const feature = data && Array.isArray(data.features) ? data.features[0] : null;
      const props = feature && feature.properties ? feature.properties : null;
      if (props) {
        const locality = pickValidText(
          props.district,
          props.locality,
          props.suburb,
          props.city,
          props.town,
          props.village,
          props.name
        );
        const road = pickValidText(props.street, "");
        const city = pickValidText(props.city, props.town, props.county, "");
        const region = cleanText(props.state || "");
        const country = cleanText(props.country || "");
        const postcode = cleanText(props.postcode || "");

        if (locality || city || region) {
          const result = {
            name: locality || city || region,
            locality: locality || city,
            road: road && road.toLowerCase() !== (locality || "").toLowerCase() ? road : "",
            city,
            district: pickValidText(props.district, props.county, ""),
            region,
            country,
            postcode,
            displayAddress: uniqueJoin([road, locality, city, region, postcode, country], " · "),
            fullDisplayName: uniqueJoin([road, locality, city, region, postcode, country], ", "),
            provider: "OpenStreetMap Photon",
            localityResolved: true
          };
          reverseGeocodeCache.set(cacheKey, result);
          return result;
        }
      }
    } catch (_photonErr) {
      // Fall through cleanly to BigDataCloud
    }

    // 3. Fallback: BigDataCloud client-side reverse geocode (strict administrative fields only; no junk informative entries)
    try {
      const params = new URLSearchParams({
        latitude: String(lat),
        longitude: String(lon),
        localityLanguage: "en"
      });
      const data = await fetchJsonWithTimeout(
        `${FOGGUARD_CONFIG.bigDataCloudReverseUrl}?${params.toString()}`,
        6000,
        "Fallback reverse geocoding"
      );

      const adminList =
        data.localityInfo && Array.isArray(data.localityInfo.administrative)
          ? [...data.localityInfo.administrative]
              .filter((item) => item && item.name && !isJunkLocalityName(item.name))
              .sort((a, b) => (Number(b.adminLevel) || 0) - (Number(a.adminLevel) || 0))
          : [];

      const mostSpecificAdmin = adminList.find(
        (item) =>
          item.adminLevel >= 8 &&
          !/district|metropolitan|division|state|province|india/i.test(item.name)
      );

      const locality = pickValidText(
        data.locality,
        mostSpecificAdmin ? mostSpecificAdmin.name : "",
        data.city,
        data.principalSubdivision
      );
      const city = pickValidText(data.city, data.locality, "");
      const region = cleanText(data.principalSubdivision || "");
      const country = cleanText(data.countryName || "");
      const postcode = cleanText(data.postcode || "");

      if (locality || city || region) {
        const result = {
          name: locality || city || region,
          locality: locality || city,
          road: "",
          city,
          district: "",
          region,
          country,
          postcode,
          displayAddress: uniqueJoin([locality, city, region, postcode, country], " · "),
          fullDisplayName: uniqueJoin([locality, city, region, postcode, country], ", "),
          provider: "BigDataCloud",
          localityResolved: true
        };
        reverseGeocodeCache.set(cacheKey, result);
        return result;
      }
    } catch (_bdcErr) {
      // All providers unavailable
    }

    return null;
  }

  function buildWeatherUrl(latitude, longitude, timezone = "auto", locationName = "") {
    if (FOGGUARD_CONFIG.awsApiBaseUrl) {
      const awsParams = new URLSearchParams({
        latitude: String(latitude),
        longitude: String(longitude),
        timezone
      });
      if (locationName) {
        awsParams.set("name", locationName);
      }
      return `${FOGGUARD_CONFIG.awsApiBaseUrl.replace(/\/$/, "")}/weather?${awsParams.toString()}`;
    }

    const params = new URLSearchParams({
      latitude: String(latitude),
      longitude: String(longitude),
      current: [
        "temperature_2m",
        "apparent_temperature",
        "relative_humidity_2m",
        "dew_point_2m",
        "precipitation",
        "weather_code",
        "cloud_cover",
        "surface_pressure",
        "wind_speed_10m",
        "wind_direction_10m",
        "wind_gusts_10m",
        "visibility",
        "is_day"
      ].join(","),
      hourly: [
        "temperature_2m",
        "relative_humidity_2m",
        "dew_point_2m",
        "precipitation_probability",
        "cloud_cover",
        "surface_pressure",
        "wind_speed_10m",
        "wind_direction_10m",
        "visibility",
        "weather_code"
      ].join(","),
      forecast_days: "2",
      timezone
    });

    return `${FOGGUARD_CONFIG.weatherApiUrl}?${params.toString()}`;
  }

  function buildGeocodingUrl(query) {
    const params = new URLSearchParams({
      name: query,
      count: String(FOGGUARD_CONFIG.maxCityResults),
      language: "en",
      format: "json"
    });
    return `${FOGGUARD_CONFIG.geocodingApiUrl}?${params.toString()}`;
  }

  async function searchNominatimLocalities(query) {
    const params = new URLSearchParams({
      q: query,
      format: "jsonv2",
      addressdetails: "1",
      limit: String(FOGGUARD_CONFIG.maxCityResults),
      "accept-language": "en"
    });
    const url = `${FOGGUARD_CONFIG.nominatimSearchUrl}?${params.toString()}`;
    const data = await fetchJsonWithTimeout(url, 6500, "Locality search");

    if (!Array.isArray(data)) {
      return [];
    }

    return data
      .map((item) => {
        const latitude = toFiniteNumber(Number(item.lat));
        const longitude = toFiniteNumber(Number(item.lon));
        if (latitude === null || longitude === null) {
          return null;
        }
        const picked = pickLocalityFromNominatim(item.address, item.name || "");
        const displayName = cleanText(item.name || picked.locality || picked.city);
        if (!displayName) {
          return null;
        }
        return {
          id: `nom-${item.place_id || `${latitude}-${longitude}`}`,
          name: displayName,
          locality: picked.locality || displayName,
          road: picked.road,
          city: picked.city,
          district: picked.district,
          region: picked.region,
          country: picked.country,
          postcode: picked.postcode,
          displayAddress: uniqueJoin(
            [picked.road, picked.locality, picked.district, picked.city, picked.region, picked.postcode],
            " · "
          ) || cleanText(item.display_name || ""),
          latitude,
          longitude,
          timezone: "auto",
          population: null,
          source: "nominatim",
          localityResolved: true,
          badge: item.addresstype ? cleanText(item.addresstype).replace(/_/g, " ") : "locality"
        };
      })
      .filter(Boolean);
  }

  async function searchOpenMeteoCities(query) {
    const url = buildGeocodingUrl(query);
    const data = await fetchJsonWithTimeout(url, FOGGUARD_CONFIG.requestTimeoutMs, "Geocoding");

    if (!Array.isArray(data.results) || data.results.length === 0) {
      return [];
    }

    return data.results
      .map((item) => {
        const latitude = toFiniteNumber(item.latitude);
        const longitude = toFiniteNumber(item.longitude);
        if (latitude === null || longitude === null || !item.name) {
          return null;
        }
        const name = cleanText(item.name);
        const region = cleanText(item.admin1 || "");
        const district = cleanText(item.admin2 || "");
        const country = cleanText(item.country || "");

        return {
          id: `om-${item.id || `${name}-${latitude}-${longitude}`}`,
          name,
          locality: name,
          road: "",
          city: name,
          district,
          region,
          country,
          postcode: "",
          displayAddress: uniqueJoin([district, name, region, country], " · "),
          countryCode: item.country_code ? String(item.country_code).trim() : "",
          latitude,
          longitude,
          timezone: item.timezone ? String(item.timezone) : "auto",
          population: toFiniteNumber(item.population),
          source: "open-meteo",
          localityResolved: false,
          badge: "city"
        };
      })
      .filter(Boolean);
  }

  function dedupeLocations(items) {
    const kept = [];
    items.forEach((candidate) => {
      const isDup = kept.some((existing) => {
        const dLat = Math.abs(existing.latitude - candidate.latitude);
        const dLon = Math.abs(existing.longitude - candidate.longitude);
        const sameSpot = dLat < 0.008 && dLon < 0.008;
        const sameName = existing.name.toLowerCase() === candidate.name.toLowerCase();
        return sameSpot && sameName;
      });
      if (!isDup) {
        kept.push(candidate);
      }
    });
    return kept.slice(0, FOGGUARD_CONFIG.maxCityResults);
  }

  async function searchCities(rawQuery) {
    const query = typeof rawQuery === "string" ? rawQuery.trim() : "";

    if (!query) {
      throw new Error("Please enter a locality, neighbourhood, PIN code, or city name.");
    }

    if (query.length < 2) {
      throw new Error("Please enter at least 2 characters to search.");
    }

    const cacheKey = query.toLowerCase();
    if (searchCache.has(cacheKey)) {
      return searchCache.get(cacheKey);
    }

    // Run hyper-local Nominatim search and Open-Meteo city search in parallel
    const [nomResult, omResult] = await Promise.allSettled([
      searchNominatimLocalities(query),
      searchOpenMeteoCities(query)
    ]);

    const nomItems = nomResult.status === "fulfilled" ? nomResult.value : [];
    const omItems = omResult.status === "fulfilled" ? omResult.value : [];

    if (nomItems.length === 0 && omItems.length === 0) {
      if (nomResult.status === "rejected" && omResult.status === "rejected") {
        throw nomResult.reason || omResult.reason || new Error("Unable to search locations right now.");
      }
      return [];
    }

    // Prioritize hyper-local Nominatim results (exact neighbourhoods/sectors/landmarks), fill with Open-Meteo
    const combined = dedupeLocations([...nomItems, ...omItems]);
    searchCache.set(cacheKey, combined);
    return combined;
  }

  function normalizeWeatherResponse(rawData, location) {
    if (!rawData.current || typeof rawData.current !== "object") {
      throw new Error("Weather response is missing current observation data.");
    }

    const rawCurrent = rawData.current;
    const rawUnits = rawData.current_units || {};

    const temperature = toFiniteNumber(rawCurrent.temperature_2m);
    const apparentTemperature = toFiniteNumber(rawCurrent.apparent_temperature);
    const humidity = toFiniteNumber(rawCurrent.relative_humidity_2m);
    const dewPoint = toFiniteNumber(rawCurrent.dew_point_2m);
    const windSpeed = toFiniteNumber(rawCurrent.wind_speed_10m);
    const windDirection = toFiniteNumber(rawCurrent.wind_direction_10m);
    const windGusts = toFiniteNumber(rawCurrent.wind_gusts_10m);
    const cloudCover = toFiniteNumber(rawCurrent.cloud_cover);
    const surfacePressure = toFiniteNumber(rawCurrent.surface_pressure);
    const precipitation = toFiniteNumber(rawCurrent.precipitation);
    const isDay = toFiniteNumber(rawCurrent.is_day);
    const visibilityMeters = toFiniteNumber(rawCurrent.visibility);
    const visibilityKm = convertVisibilityToKm(visibilityMeters);
    const weatherCode = toFiniteNumber(rawCurrent.weather_code);
    const elevation = toFiniteNumber(rawData.elevation);

    const dewPointSpread =
      temperature !== null && dewPoint !== null
        ? Number((temperature - dewPoint).toFixed(1))
        : null;

    const lclCloudBaseMeters = estimateCloudBaseMeters(temperature, dewPoint);

    return {
      location: {
        ...location,
        latitude: toFiniteNumber(location.latitude),
        longitude: toFiniteNumber(location.longitude),
        elevation
      },
      current: {
        time: typeof rawCurrent.time === "string" ? rawCurrent.time : null,
        temperature,
        apparentTemperature,
        humidity,
        dewPoint,
        dewPointSpread,
        lclCloudBaseMeters,
        windSpeed,
        windDirection,
        windCompass: degreesToCompass(windDirection),
        windGusts,
        cloudCover,
        surfacePressure,
        precipitation,
        isDay,
        visibilityMeters,
        visibilityKm,
        weatherCode,
        condition: describeWeatherCode(weatherCode),
        icon: getWeatherIcon(weatherCode, isDay)
      },
      units: {
        temperature: rawUnits.temperature_2m || "°C",
        humidity: rawUnits.relative_humidity_2m || "%",
        dewPoint: rawUnits.dew_point_2m || "°C",
        windSpeed: rawUnits.wind_speed_10m || "km/h",
        pressure: rawUnits.surface_pressure || "hPa",
        cloudCover: rawUnits.cloud_cover || "%",
        precipitation: rawUnits.precipitation || "mm",
        visibility: "km"
      },
      hourly: rawData.hourly && typeof rawData.hourly === "object" ? rawData.hourly : null,
      hourlyUnits:
        rawData.hourly_units && typeof rawData.hourly_units === "object"
          ? rawData.hourly_units
          : {},
      timezone: typeof rawData.timezone === "string" ? rawData.timezone : "auto",
      utcOffsetSeconds: toFiniteNumber(rawData.utc_offset_seconds),
      elevation,
      fetchedAt: new Date().toISOString(),
      sourceLabel: FOGGUARD_CONFIG.awsApiBaseUrl
        ? "AWS API Gateway (Open-Meteo)"
        : "Open-Meteo + OpenStreetMap"
    };
  }

  async function fetchWeatherData(location) {
    if (!location) {
      throw new Error("No location provided for weather lookup.");
    }

    const lat = toFiniteNumber(location.latitude);
    const lon = toFiniteNumber(location.longitude);

    if (lat === null || lon === null || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      throw new Error("Invalid location coordinates. Unable to fetch weather data.");
    }

    const url = buildWeatherUrl(lat, lon, location.timezone || "auto", location.name || "");
    const rawData = await fetchJsonWithTimeout(url, FOGGUARD_CONFIG.requestTimeoutMs, "Weather");

    if (
      rawData.current &&
      rawData.current.temperature_2m === undefined &&
      rawData.current.temperature !== undefined
    ) {
      return rawData;
    }

    return normalizeWeatherResponse(rawData, { ...location, latitude: lat, longitude: lon });
  }

  async function detectIpLocation() {
    // 1. Primary IP geolocation (ipwho.is: CORS-friendly, free, no API key)
    try {
      const data = await fetchJsonWithTimeout("https://ipwho.is/", 5500, "IP location");
      if (data && data.success !== false) {
        const lat = toFiniteNumber(data.latitude);
        const lon = toFiniteNumber(data.longitude);
        if (lat !== null && lon !== null) {
          const city = cleanText(data.city || "");
          const region = cleanText(data.region || "");
          const country = cleanText(data.country || "");
          const postcode = cleanText(data.postal || "");
          return {
            name: city || region || "Your Area",
            locality: city || region || "",
            road: "",
            city,
            district: "",
            region,
            country,
            postcode,
            latitude: lat,
            longitude: lon,
            timezone: data.timezone && data.timezone.id ? String(data.timezone.id) : "auto",
            source: "ip",
            accuracyMeters: null,
            localityResolved: false
          };
        }
      }
    } catch (_err) {
      // Fall through to GeoJS
    }

    // 2. Fallback IP geolocation (geojs.io)
    try {
      const data = await fetchJsonWithTimeout("https://get.geojs.io/v1/ip/geo.json", 5500, "Fallback IP location");
      const lat = toFiniteNumber(Number(data.latitude));
      const lon = toFiniteNumber(Number(data.longitude));
      if (lat !== null && lon !== null) {
        const city = cleanText(data.city || "");
        const region = cleanText(data.region || "");
        const country = cleanText(data.country || "");
        return {
          name: city || region || "Your Area",
          locality: city || region || "",
          road: "",
          city,
          district: "",
          region,
          country,
          postcode: "",
          latitude: lat,
          longitude: lon,
          timezone: cleanText(data.timezone || "auto") || "auto",
          source: "ip",
          accuracyMeters: null,
          localityResolved: false
        };
      }
    } catch (_err) {
      // Both IP providers unreachable
    }

    return null;
  }

  window.FOGGUARD_CONFIG = FOGGUARD_CONFIG;
  window.FogGuardWeather = {
    fetchWeatherData,
    searchCities,
    searchLocations: searchCities,
    reverseGeocode,
    detectIpLocation,
    fetchJsonWithTimeout,
    describeWeatherCode,
    getWeatherIcon,
    degreesToCompass,
    convertVisibilityToKm,
    estimateCloudBaseMeters,
    uniqueJoin,
    toFiniteNumber
  };
})();
