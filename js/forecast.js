(function () {
  "use strict";

  const TOTAL_HOURS = 24;
  const INTERVAL_HOURS = 3;
  const MAX_CARDS = TOTAL_HOURS / INTERVAL_HOURS;

  function parseLocalIsoParts(isoString) {
    if (typeof isoString !== "string") {
      return null;
    }
    const match = isoString.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
    if (!match) {
      return null;
    }
    return {
      dateKey: `${match[1]}-${match[2]}-${match[3]}`,
      year: Number(match[1]),
      month: Number(match[2]),
      day: Number(match[3]),
      hour: Number(match[4]),
      minute: Number(match[5]),
      comparable: `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}`
    };
  }

  function formatHourLabel(hour, minute) {
    const period = hour >= 12 ? "PM" : "AM";
    const displayHour = hour % 12 === 0 ? 12 : hour % 12;
    const paddedHour = String(displayHour).padStart(2, "0");
    const paddedMinute = String(minute).padStart(2, "0");
    return `${paddedHour}:${paddedMinute} ${period}`;
  }

  function formatShortHour(hour) {
    const period = hour >= 12 ? "p" : "a";
    const displayHour = hour % 12 === 0 ? 12 : hour % 12;
    return `${displayHour}${period}`;
  }

  function formatDayLabel(slotDateKey, currentDateKey, slotParts) {
    if (currentDateKey && slotDateKey === currentDateKey) {
      return "Today";
    }

    if (currentDateKey && slotParts) {
      const currentMatch = currentDateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (currentMatch) {
        const currentUtc = Date.UTC(
          Number(currentMatch[1]),
          Number(currentMatch[2]) - 1,
          Number(currentMatch[3])
        );
        const slotUtc = Date.UTC(slotParts.year, slotParts.month - 1, slotParts.day);
        const dayDiff = Math.round((slotUtc - currentUtc) / (24 * 60 * 60 * 1000));
        if (dayDiff === 1) {
          return "Tomorrow";
        }
      }
    }

    if (!slotParts) {
      return "";
    }

    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${months[slotParts.month - 1] || ""} ${slotParts.day}`.trim();
  }

  function findStartIndex(times, currentTimeIso) {
    if (!Array.isArray(times) || times.length === 0) {
      return 0;
    }

    const currentParts = parseLocalIsoParts(currentTimeIso);
    if (!currentParts) {
      return 0;
    }

    const currentHourComparable = `${currentParts.dateKey}T${String(currentParts.hour).padStart(2, "0")}:00`;
    const matchIndex = times.findIndex((timeStr) => {
      const slotParts = parseLocalIsoParts(timeStr);
      return slotParts && slotParts.comparable >= currentHourComparable;
    });

    return matchIndex >= 0 ? matchIndex : 0;
  }

  function scoreSlot(slot) {
    if (!window.FogGuardPrediction || typeof window.FogGuardPrediction.calculateFogRisk !== "function") {
      return { score: null, category: "N/A", level: "low", className: "" };
    }
    const dewPointSpread =
      slot.temperature !== null && slot.dewPoint !== null
        ? Number((slot.temperature - slot.dewPoint).toFixed(1))
        : null;
    return window.FogGuardPrediction.calculateFogRisk({
      temperature: slot.temperature,
      humidity: slot.humidity,
      dewPoint: slot.dewPoint,
      dewPointSpread,
      windSpeed: slot.windSpeed,
      visibilityKm: slot.visibilityKm,
      cloudCover: slot.cloudCover,
      surfacePressure: slot.surfacePressure,
      weatherCode: slot.weatherCode,
      isDay: slot.hour !== null ? (slot.hour >= 6 && slot.hour < 18 ? 1 : 0) : 1
    });
  }

  function extractForecastIntervals(weatherData) {
    const hourly = weatherData && weatherData.hourly;
    if (!hourly || !Array.isArray(hourly.time) || hourly.time.length === 0) {
      return { slots: [], hourlyPoints: [] };
    }

    const {
      toFiniteNumber,
      convertVisibilityToKm,
      describeWeatherCode,
      getWeatherIcon,
      degreesToCompass
    } = window.FogGuardWeather;

    const currentParts = parseLocalIsoParts(weatherData.current && weatherData.current.time);
    const startIndex = findStartIndex(hourly.time, weatherData.current && weatherData.current.time);

    const temps = Array.isArray(hourly.temperature_2m) ? hourly.temperature_2m : [];
    const dewPoints = Array.isArray(hourly.dew_point_2m) ? hourly.dew_point_2m : [];
    const humidities = Array.isArray(hourly.relative_humidity_2m) ? hourly.relative_humidity_2m : [];
    const winds = Array.isArray(hourly.wind_speed_10m) ? hourly.wind_speed_10m : [];
    const windDirs = Array.isArray(hourly.wind_direction_10m) ? hourly.wind_direction_10m : [];
    const visibilities = Array.isArray(hourly.visibility) ? hourly.visibility : [];
    const clouds = Array.isArray(hourly.cloud_cover) ? hourly.cloud_cover : [];
    const pressures = Array.isArray(hourly.surface_pressure) ? hourly.surface_pressure : [];
    const precipProbs = Array.isArray(hourly.precipitation_probability) ? hourly.precipitation_probability : [];
    const codes = Array.isArray(hourly.weather_code) ? hourly.weather_code : [];

    const buildSlot = (idx) => {
      const rawTime = hourly.time[idx];
      const parts = parseLocalIsoParts(rawTime);
      const visibilityKm = convertVisibilityToKm(visibilities[idx]);
      const weatherCode = toFiniteNumber(codes[idx]);
      const hour = parts ? parts.hour : null;
      const isDay = hour !== null ? (hour >= 6 && hour < 18 ? 1 : 0) : 1;
      const windDir = toFiniteNumber(windDirs[idx]);
      const base = {
        rawTime,
        hour,
        timeLabel: parts ? formatHourLabel(parts.hour, parts.minute) : String(rawTime),
        shortLabel: parts ? formatShortHour(parts.hour) : "",
        dayLabel: parts ? formatDayLabel(parts.dateKey, currentParts && currentParts.dateKey, parts) : "",
        temperature: toFiniteNumber(temps[idx]),
        dewPoint: toFiniteNumber(dewPoints[idx]),
        humidity: toFiniteNumber(humidities[idx]),
        windSpeed: toFiniteNumber(winds[idx]),
        windDir,
        windCompass: degreesToCompass(windDir),
        visibilityKm,
        cloudCover: toFiniteNumber(clouds[idx]),
        surfacePressure: toFiniteNumber(pressures[idx]),
        precipProb: toFiniteNumber(precipProbs[idx]),
        weatherCode,
        condition: describeWeatherCode(weatherCode),
        icon: getWeatherIcon(weatherCode, isDay)
      };
      base.spread =
        base.temperature !== null && base.dewPoint !== null
          ? Number((base.temperature - base.dewPoint).toFixed(1))
          : null;
      base.risk = scoreSlot(base);
      return base;
    };

    const slots = [];
    for (let step = 0; step < MAX_CARDS; step += 1) {
      const idx = startIndex + step * INTERVAL_HOURS;
      if (idx >= hourly.time.length) {
        break;
      }
      slots.push(buildSlot(idx));
    }

    const hourlyPoints = [];
    for (let offset = 0; offset < 24; offset += 1) {
      const idx = startIndex + offset;
      if (idx >= hourly.time.length) {
        break;
      }
      hourlyPoints.push(buildSlot(idx));
    }

    return { slots, hourlyPoints };
  }

  function renderTimelineChart(hourlyPoints) {
    const chartContainer = document.getElementById("forecast-chart");
    const peakBadge = document.getElementById("peak-fog-window");
    if (!chartContainer) {
      return;
    }

    const valid = hourlyPoints.filter((p) => p.risk && p.risk.score !== null);
    if (valid.length < 3) {
      chartContainer.innerHTML = `<p class="chart-empty">Not enough hourly data to plot fog risk timeline.</p>`;
      if (peakBadge) peakBadge.textContent = "Peak window: --";
      return;
    }

    let peakPoint = valid[0];
    valid.forEach((p) => {
      if (p.risk.score > peakPoint.risk.score) {
        peakPoint = p;
      }
    });

    if (peakBadge) {
      peakBadge.textContent = `Peak Fog Window: ${peakPoint.dayLabel} ${peakPoint.timeLabel} (${peakPoint.risk.score}/100)`;
      peakBadge.dataset.level = peakPoint.risk.level || "low";
    }

    const width = 820;
    const height = 210;
    const padLeft = 40;
    const padRight = 22;
    const padTop = 24;
    const padBottom = 34;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const xFor = (i) => padLeft + (i / Math.max(1, hourlyPoints.length - 1)) * plotW;
    const yForRisk = (score) => padTop + plotH - (Math.max(0, Math.min(100, score)) / 100) * plotH;
    const yForSpread = (spread) => {
      const clamped = Math.max(0, Math.min(15, spread));
      return padTop + plotH - ((15 - clamped) / 15) * plotH;
    };

    const riskCoords = hourlyPoints.map((p, i) => [xFor(i), yForRisk(p.risk && p.risk.score !== null ? p.risk.score : 0)]);
    const riskLine = riskCoords.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
    const riskArea = `${riskLine} L${riskCoords[riskCoords.length - 1][0].toFixed(1)},${(padTop + plotH).toFixed(1)} L${riskCoords[0][0].toFixed(1)},${(padTop + plotH).toFixed(1)} Z`;

    const spreadLine = hourlyPoints
      .map((p, i) => {
        const y = yForSpread(p.spread !== null ? p.spread : 8);
        return `${i === 0 ? "M" : "L"}${xFor(i).toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");

    const peakIdx = hourlyPoints.indexOf(peakPoint);
    const peakX = xFor(peakIdx);
    const peakY = yForRisk(peakPoint.risk.score);

    const gridLines = [0, 30, 60, 80, 100]
      .map((v) => {
        const y = yForRisk(v).toFixed(1);
        return `<line x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" class="chart-grid-line" />
                <text x="${padLeft - 8}" y="${Number(y) + 4}" class="chart-axis-text" text-anchor="end">${v}</text>`;
      })
      .join("");

    const xLabels = hourlyPoints
      .map((p, i) => {
        if (i % 3 !== 0 && i !== hourlyPoints.length - 1) return "";
        return `<text x="${xFor(i).toFixed(1)}" y="${height - 10}" class="chart-axis-text" text-anchor="middle">${p.shortLabel}</text>`;
      })
      .join("");

    const hitDots = hourlyPoints
      .map((p, i) => {
        const x = xFor(i).toFixed(1);
        const y = yForRisk(p.risk && p.risk.score !== null ? p.risk.score : 0).toFixed(1);
        const riskScore = p.risk && p.risk.score !== null ? p.risk.score : "--";
        const spreadText = p.spread !== null ? `${p.spread.toFixed(1)}°C` : "N/A";
        const visText = p.visibilityKm !== null ? `${p.visibilityKm.toFixed(1)} km` : "N/A";
        const title = `${p.dayLabel} ${p.timeLabel} • Fog Risk: ${riskScore}/100 • Spread: ${spreadText} • Vis: ${visText}`;
        return `<circle cx="${x}" cy="${y}" r="9" class="chart-hit-dot" data-tooltip="${title}" />`;
      })
      .join("");

    chartContainer.innerHTML = `
      <div class="chart-legend">
        <span class="chart-legend-item"><i class="swatch swatch-risk"></i>Fog Risk Score (0–100)</span>
        <span class="chart-legend-item"><i class="swatch swatch-spread"></i>Saturation Proximity (T − Td)</span>
      </div>
      <div class="chart-svg-wrap">
        <svg viewBox="0 0 ${width} ${height}" class="forecast-svg" role="img" aria-label="24 hour fog risk timeline">
          <defs>
            <linearGradient id="fgRiskFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#38d6f5" stop-opacity="0.45" />
              <stop offset="100%" stop-color="#38d6f5" stop-opacity="0.02" />
            </linearGradient>
            <linearGradient id="fgRiskStroke" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#38d6f5" />
              <stop offset="50%" stop-color="#fbbf24" />
              <stop offset="100%" stop-color="#fb923c" />
            </linearGradient>
          </defs>
          ${gridLines}
          <path d="${riskArea}" fill="url(#fgRiskFill)" />
          <path d="${spreadLine}" class="chart-spread-line" />
          <path d="${riskLine}" stroke="url(#fgRiskStroke)" class="chart-risk-line" />
          <circle cx="${peakX.toFixed(1)}" cy="${peakY.toFixed(1)}" r="6" class="chart-peak-dot" />
          <circle cx="${peakX.toFixed(1)}" cy="${peakY.toFixed(1)}" r="12" class="chart-peak-ring" />
          <text x="${Math.min(width - 70, Math.max(70, peakX)).toFixed(1)}" y="${Math.max(15, peakY - 12).toFixed(1)}" class="chart-peak-label" text-anchor="middle">Peak ${peakPoint.risk.score}</text>
          ${xLabels}
          ${hitDots}
        </svg>
        <div id="chart-tooltip" class="chart-tooltip" hidden></div>
      </div>
    `;

    const tooltip = chartContainer.querySelector("#chart-tooltip");
    const svgWrap = chartContainer.querySelector(".chart-svg-wrap");
    chartContainer.querySelectorAll(".chart-hit-dot").forEach((dot) => {
      dot.addEventListener("pointerenter", (e) => {
        if (!tooltip || !svgWrap) return;
        const rect = svgWrap.getBoundingClientRect();
        tooltip.textContent = dot.getAttribute("data-tooltip") || "";
        tooltip.style.left = `${Math.min(rect.width - 140, Math.max(12, e.clientX - rect.left - 80))}px`;
        tooltip.style.top = `${Math.max(4, e.clientY - rect.top - 42)}px`;
        tooltip.hidden = false;
      });
      dot.addEventListener("pointerleave", () => {
        if (tooltip) tooltip.hidden = true;
      });
    });
  }

  function createDetailRow(labelText, valueText, isUnavailable = false) {
    const row = document.createElement("div");
    row.className = "forecast-row";

    const label = document.createElement("span");
    label.className = "forecast-row-label";
    label.textContent = labelText;

    const value = document.createElement("span");
    value.className = "forecast-row-value";
    if (isUnavailable) {
      value.classList.add("is-unavailable");
    }
    value.textContent = valueText;

    row.appendChild(label);
    row.appendChild(value);
    return row;
  }

  function createForecastCard(slot, units, isPeak = false) {
    const card = document.createElement("article");
    card.className = "forecast-card";
    if (isPeak) {
      card.classList.add("is-peak-risk");
    }

    const top = document.createElement("div");
    top.className = "forecast-card-top";

    const timeWrap = document.createElement("div");
    timeWrap.className = "forecast-time-wrap";

    const timeEl = document.createElement("span");
    timeEl.className = "forecast-time";
    timeEl.textContent = slot.timeLabel;

    const dayEl = document.createElement("span");
    dayEl.className = "forecast-day";
    dayEl.textContent = isPeak ? `${slot.dayLabel} · PEAK` : slot.dayLabel;

    timeWrap.appendChild(timeEl);
    timeWrap.appendChild(dayEl);

    const riskBadge = document.createElement("span");
    riskBadge.className = `forecast-risk-pill ${slot.risk && slot.risk.className ? slot.risk.className : ""}`;
    riskBadge.textContent =
      slot.risk && slot.risk.score !== null ? `Fog ${slot.risk.score}%` : "N/A";

    top.appendChild(timeWrap);
    top.appendChild(riskBadge);

    const mainRow = document.createElement("div");
    mainRow.className = "forecast-main-row";

    const iconEl = document.createElement("span");
    iconEl.className = "forecast-icon";
    iconEl.setAttribute("aria-hidden", "true");
    iconEl.textContent = slot.icon || "🌤️";

    const tempEl = document.createElement("p");
    tempEl.className = "forecast-temp";
    tempEl.textContent =
      slot.temperature !== null
        ? `${slot.temperature.toFixed(1)}${units.temperature}`
        : "Unavailable";

    mainRow.appendChild(iconEl);
    mainRow.appendChild(tempEl);

    const conditionEl = document.createElement("p");
    conditionEl.className = "forecast-condition";
    conditionEl.textContent = slot.condition;

    const visBar = document.createElement("div");
    visBar.className = "forecast-vis-bar";
    const visFill = document.createElement("div");
    visFill.className = "forecast-vis-fill";
    const visPct = slot.visibilityKm !== null ? Math.max(4, Math.min(100, (slot.visibilityKm / 12) * 100)) : 0;
    visFill.style.width = `${visPct}%`;
    visBar.appendChild(visFill);

    const details = document.createElement("div");
    details.className = "forecast-details";

    details.appendChild(
      createDetailRow(
        "Humidity",
        slot.humidity !== null ? `${Math.round(slot.humidity)} ${units.humidity}` : "Unavailable",
        slot.humidity === null
      )
    );

    const windText =
      slot.windSpeed !== null
        ? `${slot.windSpeed.toFixed(1)} ${units.windSpeed}${slot.windCompass ? ` ${slot.windCompass}` : ""}`
        : "Unavailable";
    details.appendChild(createDetailRow("Wind", windText, slot.windSpeed === null));

    details.appendChild(
      createDetailRow(
        "Visibility",
        slot.visibilityKm !== null ? `${slot.visibilityKm.toFixed(1)} km` : "Unavailable",
        slot.visibilityKm === null
      )
    );

    if (slot.precipProb !== null) {
      details.appendChild(createDetailRow("Rain Chance", `${Math.round(slot.precipProb)}%`, false));
    }

    card.appendChild(top);
    card.appendChild(mainRow);
    card.appendChild(conditionEl);
    card.appendChild(visBar);
    card.appendChild(details);

    return card;
  }

  function showEmptyState(message) {
    const container = document.getElementById("hourly-forecast-container");
    if (!container) {
      return;
    }

    container.innerHTML = "";
    const empty = document.createElement("p");
    empty.id = "forecast-empty-state";
    empty.className = "forecast-empty-state";
    empty.textContent = message;
    container.appendChild(empty);
  }

  function render(weatherData) {
    const container = document.getElementById("hourly-forecast-container");
    const availabilityNote = document.getElementById("forecast-availability-note");

    if (!container) {
      return;
    }

    const { slots, hourlyPoints } = extractForecastIntervals(weatherData);
    renderTimelineChart(hourlyPoints);

    if (slots.length === 0) {
      showEmptyState("Hourly forecast data is currently unavailable for this location.");
      if (availabilityNote) {
        availabilityNote.textContent =
          "Unable to display 3-hour forecast intervals because the API returned no hourly records.";
      }
      return;
    }

    const hourlyUnits = (weatherData && weatherData.hourlyUnits) || {};
    const units = {
      temperature: hourlyUnits.temperature_2m || "°C",
      humidity: hourlyUnits.relative_humidity_2m || "%",
      windSpeed: hourlyUnits.wind_speed_10m || "km/h"
    };

    let peakSlot = null;
    slots.forEach((s) => {
      if (s.risk && s.risk.score !== null) {
        if (!peakSlot || s.risk.score > peakSlot.risk.score) {
          peakSlot = s;
        }
      }
    });

    container.innerHTML = "";
    let missingVisibilityCount = 0;

    slots.forEach((slot) => {
      if (slot.visibilityKm === null) {
        missingVisibilityCount += 1;
      }
      const isPeak = peakSlot && slot === peakSlot && slot.risk.score >= 30;
      container.appendChild(createForecastCard(slot, units, isPeak));
    });

    if (availabilityNote) {
      if (missingVisibilityCount === slots.length) {
        availabilityNote.textContent =
          'Visibility is currently unavailable from Open-Meteo for all forecast intervals and is labeled "Unavailable".';
      } else if (missingVisibilityCount > 0) {
        availabilityNote.textContent =
          `Visibility is unavailable for ${missingVisibilityCount} of ${slots.length} forecast intervals and is labeled "Unavailable".`;
      } else {
        availabilityNote.textContent =
          "Showing the next 24 hours in 3-hour intervals with calculated heuristic fog-risk badges for this locality's exact coordinates.";
      }
    }
  }

  window.FogGuardForecast = {
    render,
    clear: () => showEmptyState("Forecast data will appear once live weather readings load.")
  };
})();
