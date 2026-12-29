(function () {
  "use strict";

  const RISK_CLASSES = ["risk-low", "risk-moderate", "risk-high", "risk-very-high"];
  const GAUGE_ARC_LENGTH = 251.33; // Semi-circle arc for radius 80 (pi * 80)

  function categorizeScore(score) {
    if (score >= 80) {
      return {
        level: "very-high",
        category: "Very High Risk",
        className: "risk-very-high",
        color: "#f87171",
        headline: "Atmospheric indicators strongly align with dense fog or severe low visibility."
      };
    }
    if (score >= 60) {
      return {
        level: "high",
        category: "High Risk",
        className: "risk-high",
        color: "#fb923c",
        headline: "Multiple live readings favor active fog, thick mist, or rapid visibility drop."
      };
    }
    if (score >= 30) {
      return {
        level: "moderate",
        category: "Moderate Risk",
        className: "risk-moderate",
        color: "#fbbf24",
        headline: "Moisture and wind readings may support patchy mist or localized ground fog."
      };
    }
    return {
      level: "low",
      category: "Low Risk",
      className: "risk-low",
      color: "#34d399",
      headline: "Current atmospheric mixing is less favorable for widespread fog formation."
    };
  }

  function detectFogSetup(current) {
    if (!current || typeof current !== "object") {
      return "Pending observations";
    }
    if (current.weatherCode === 45 || current.weatherCode === 48) {
      return "Active Fog Reported";
    }
    const vis = current.visibilityKm;
    const spread = current.dewPointSpread;
    const wind = current.windSpeed;
    const cloud = current.cloudCover;
    const isNight = current.isDay === 0;

    if (vis !== null && vis < 1) {
      return "Dense Fog / Heavy Haze";
    }
    if (spread !== null && spread <= 2 && wind !== null && wind <= 7) {
      if (cloud !== null && cloud <= 35 && isNight) {
        return "Radiation Fog Setup";
      }
      return "Surface Condensation Setup";
    }
    if (spread !== null && spread <= 3 && wind !== null && wind > 7 && wind <= 16) {
      return "Advection Mist Setup";
    }
    if (vis !== null && vis < 4) {
      return "Haze / Reduced Visibility";
    }
    if (wind !== null && wind >= 18) {
      return "Active Wind Mixing";
    }
    return "Clear Boundary Layer";
  }

  function scoreHumidity(humidity) {
    if (humidity === null) {
      return {
        key: "humidity",
        label: "Relative Humidity",
        available: false,
        points: 0,
        maxPoints: 25,
        impact: "low",
        detail: "Humidity reading unavailable from the API."
      };
    }

    let points = 2;
    let impact = "low";
    let detail = `At ${Math.round(humidity)}%, moisture is relatively low.`;

    if (humidity >= 95) {
      points = 25;
      impact = "high";
      detail = `At ${Math.round(humidity)}%, air is very close to saturation (high humidity alone does not guarantee fog).`;
    } else if (humidity >= 90) {
      points = 21;
      impact = "high";
      detail = `At ${Math.round(humidity)}%, abundant moisture is present; fog likelihood depends on cooling and wind.`;
    } else if (humidity >= 80) {
      points = 15;
      impact = "moderate";
      detail = `At ${Math.round(humidity)}%, moisture is elevated and supports mist if temperatures cool further.`;
    } else if (humidity >= 70) {
      points = 9;
      impact = "moderate";
      detail = `At ${Math.round(humidity)}%, moderate atmospheric moisture is present.`;
    } else if (humidity >= 55) {
      points = 5;
      impact = "low";
      detail = `At ${Math.round(humidity)}%, moisture is below typical fog thresholds.`;
    }

    return {
      key: "humidity",
      label: "Relative Humidity",
      available: true,
      points,
      maxPoints: 25,
      impact,
      detail
    };
  }

  function scoreDewPointSpread(spread) {
    if (spread === null) {
      return {
        key: "dewPointSpread",
        label: "Temp − Dew Point Spread",
        available: false,
        points: 0,
        maxPoints: 30,
        impact: "low",
        detail: "Temperature or dew point is unavailable, so spread cannot be evaluated."
      };
    }

    let points = 2;
    let impact = "low";
    let detail = `A ${spread.toFixed(1)} °C spread shows air is well above its dew point.`;

    if (spread <= 0.5) {
      points = 30;
      impact = "high";
      detail = `Very narrow spread (${spread.toFixed(1)} °C): air is nearly saturated and near condensation.`;
    } else if (spread <= 1.5) {
      points = 25;
      impact = "high";
      detail = `Narrow spread (${spread.toFixed(1)} °C): strongly supportive of condensation if air cools or stays calm.`;
    } else if (spread <= 2.5) {
      points = 19;
      impact = "moderate";
      detail = `Tight spread (${spread.toFixed(1)} °C): mild cooling could bring air close to saturation.`;
    } else if (spread <= 4.0) {
      points = 11;
      impact = "moderate";
      detail = `Moderate spread (${spread.toFixed(1)} °C): localized mist is possible overnight or in low-lying spots.`;
    } else if (spread <= 6.0) {
      points = 5;
      impact = "low";
      detail = `Wider spread (${spread.toFixed(1)} °C): significant cooling would be needed for fog.`;
    }

    return {
      key: "dewPointSpread",
      label: "Temp − Dew Point Spread",
      available: true,
      points,
      maxPoints: 30,
      impact,
      detail
    };
  }

  function scoreWindSpeed(windSpeed) {
    if (windSpeed === null) {
      return {
        key: "windSpeed",
        label: "Wind Speed",
        available: false,
        points: 0,
        maxPoints: 20,
        impact: "low",
        detail: "Wind speed reading unavailable from the API."
      };
    }

    let points = 1;
    let impact = "low";
    let detail = `At ${windSpeed.toFixed(1)} km/h, stronger wind helps mix air and limits fog buildup.`;

    if (windSpeed <= 3) {
      points = 20;
      impact = "high";
      detail = `Very calm wind (${windSpeed.toFixed(1)} km/h) allows cool, moist air to pool near the ground.`;
    } else if (windSpeed <= 7) {
      points = 16;
      impact = "high";
      detail = `Light breeze (${windSpeed.toFixed(1)} km/h) is generally favorable for shallow fog formation.`;
    } else if (windSpeed <= 12) {
      points = 10;
      impact = "moderate";
      detail = `Gentle wind (${windSpeed.toFixed(1)} km/h) can sustain advection mist but reduces dense pooling.`;
    } else if (windSpeed <= 20) {
      points = 4;
      impact = "low";
      detail = `Moderate wind (${windSpeed.toFixed(1)} km/h) promotes mixing, reducing fog persistence.`;
    }

    return {
      key: "windSpeed",
      label: "Wind Speed",
      available: true,
      points,
      maxPoints: 20,
      impact,
      detail
    };
  }

  function scoreVisibility(visibilityKm) {
    if (visibilityKm === null) {
      return {
        key: "visibility",
        label: "Visibility",
        available: false,
        points: 0,
        maxPoints: 25,
        impact: "moderate",
        detail: "Visibility is unavailable from Open-Meteo and was excluded (not guessed)."
      };
    }

    let points = 0;
    let impact = "low";
    let detail = `Reported visibility is ${visibilityKm.toFixed(1)} km, indicating relatively clear air.`;

    if (visibilityKm < 1) {
      points = 25;
      impact = "high";
      detail = `Reported visibility is below 1 km (${visibilityKm.toFixed(2)} km), consistent with dense fog or heavy haze.`;
    } else if (visibilityKm < 2) {
      points = 20;
      impact = "high";
      detail = `Reduced visibility (${visibilityKm.toFixed(1)} km) suggests substantial mist, fog, or haze.`;
    } else if (visibilityKm < 5) {
      points = 13;
      impact = "moderate";
      detail = `Moderately reduced visibility (${visibilityKm.toFixed(1)} km) warrants cautious travel monitoring.`;
    } else if (visibilityKm < 10) {
      points = 6;
      impact = "low";
      detail = `Visibility is ${visibilityKm.toFixed(1)} km with light haze or moisture possible.`;
    }

    return {
      key: "visibility",
      label: "Visibility",
      available: true,
      points,
      maxPoints: 25,
      impact,
      detail
    };
  }

  function scoreAtmosphericStability(current) {
    const cloud = current && typeof current.cloudCover === "number" ? current.cloudCover : null;
    const pressure = current && typeof current.surfacePressure === "number" ? current.surfacePressure : null;
    const isNight = current && current.isDay === 0;

    if (cloud === null && pressure === null) {
      return {
        key: "stability",
        label: "Radiative Cooling & Pressure",
        available: false,
        points: 0,
        maxPoints: 10,
        impact: "low",
        detail: "Cloud cover and pressure readings are unavailable."
      };
    }

    let points = 0;
    const notes = [];

    if (cloud !== null) {
      if (isNight && cloud <= 30) {
        points += 6;
        notes.push(`Clear night sky (${Math.round(cloud)}% cloud) speeds ground cooling`);
      } else if (cloud <= 35) {
        points += 3;
        notes.push(`Low cloud cover (${Math.round(cloud)}%) permits radiative heat loss`);
      } else {
        points += 1;
        notes.push(`Cloud cover (${Math.round(cloud)}%) slows surface cooling`);
      }
    }

    if (pressure !== null) {
      if (pressure >= 1018) {
        points += 4;
        notes.push(`high pressure (${Math.round(pressure)} hPa) traps low-level air`);
      } else if (pressure >= 1012) {
        points += 2;
        notes.push(`steady pressure (${Math.round(pressure)} hPa)`);
      } else {
        notes.push(`lower pressure (${Math.round(pressure)} hPa) aids vertical mixing`);
      }
    }

    const impact = points >= 7 ? "high" : points >= 4 ? "moderate" : "low";
    return {
      key: "stability",
      label: "Radiative Cooling & Pressure",
      available: true,
      points: Math.min(10, points),
      maxPoints: 10,
      impact,
      detail: notes.join("; ") + "."
    };
  }

  function calculateFogRisk(current) {
    if (!current || typeof current !== "object") {
      return {
        insufficientData: true,
        score: null,
        level: "none",
        category: "Insufficient Data",
        className: "",
        color: "#8ea4c2",
        fogSetup: "Pending observations",
        headline: "Current weather observations are unavailable to evaluate fog risk.",
        explanation:
          "FogGuard needs live temperature, dew point, humidity, and wind readings to compute a transparent heuristic risk score.",
        factors: [],
        limitations:
          "Essential weather inputs are missing. No fog-risk score has been estimated."
      };
    }

    const humidityFactor = scoreHumidity(current.humidity);
    const spreadFactor = scoreDewPointSpread(current.dewPointSpread);
    const windFactor = scoreWindSpeed(current.windSpeed);
    const visibilityFactor = scoreVisibility(current.visibilityKm);
    const stabilityFactor = scoreAtmosphericStability(current);

    const factors = [spreadFactor, humidityFactor, windFactor, visibilityFactor, stabilityFactor];
    const availableFactors = factors.filter((factor) => factor.available);
    const missingFactors = factors.filter((factor) => !factor.available);

    if (availableFactors.length < 2) {
      return {
        insufficientData: true,
        score: null,
        level: "none",
        category: "Insufficient Data",
        className: "",
        color: "#8ea4c2",
        fogSetup: "Insufficient data",
        headline: "Too few atmospheric measurements are available to calculate a reliable indicator.",
        explanation:
          "At least two live readings (such as humidity, dew-point spread, or wind speed) are required for scoring.",
        factors,
        limitations:
          "Most weather inputs were unavailable from the API. No fog-risk score was fabricated."
      };
    }

    const rawPoints = availableFactors.reduce((sum, factor) => sum + factor.points, 0);
    const maxAvailablePoints = availableFactors.reduce((sum, factor) => sum + factor.maxPoints, 0);
    const score = Math.max(0, Math.min(100, Math.round((rawPoints / maxAvailablePoints) * 100)));

    const meta = categorizeScore(score);
    const fogSetup = detectFogSetup(current);

    const explanationParts = [
      `This locality currently shows a heuristic score of ${score}/100 (${meta.category} — ${fogSetup}).`
    ];

    if (
      current.humidity !== null &&
      current.humidity >= 85 &&
      current.dewPointSpread !== null &&
      current.dewPointSpread > 3.5
    ) {
      explanationParts.push(
        "Even though relative humidity is high, the wider temperature–dew point spread shows high humidity alone does not confirm fog."
      );
    } else if (current.windSpeed !== null && current.windSpeed >= 15) {
      explanationParts.push(
        "Breezier winds are actively mixing near-surface air, which generally limits fog persistence."
      );
    } else if (
      current.dewPointSpread !== null &&
      current.dewPointSpread <= 2 &&
      current.windSpeed !== null &&
      current.windSpeed <= 8
    ) {
      explanationParts.push(
        "A narrow temperature–dew point spread combined with light wind favors condensation near the surface."
      );
    }

    if (current.weatherCode === 45 || current.weatherCode === 48) {
      explanationParts.push("Open-Meteo's current weather code also reports active fog conditions.");
    }

    const limitationNotes = [
      "This score is a transparent rule-based heuristic indicator, not a scientifically validated AI prediction model, and cannot guarantee fog formation."
    ];

    if (missingFactors.length > 0) {
      const missingNames = missingFactors.map((f) => f.label).join(", ");
      const weightPercent = Math.round((maxAvailablePoints / 110) * 100);
      limitationNotes.push(
        `Missing data: ${missingNames}. Score is normalized across available indicators (${weightPercent}% of full factor weight).`
      );
    }

    return {
      insufficientData: false,
      score,
      rawPoints,
      maxAvailablePoints,
      level: meta.level,
      category: meta.category,
      className: meta.className,
      color: meta.color,
      fogSetup,
      headline: meta.headline,
      explanation: explanationParts.join(" "),
      factors,
      limitations: limitationNotes.join(" ")
    };
  }

  let currentDisplayScore = 0;
  let countAnimId = null;

  function animateScoreNumber(el, targetScore) {
    if (!el) {
      return;
    }
    if (countAnimId !== null) {
      window.cancelAnimationFrame(countAnimId);
      countAnimId = null;
    }
    if (targetScore === null) {
      el.textContent = "--";
      currentDisplayScore = 0;
      return;
    }

    const prefersReduced =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) {
      el.textContent = String(targetScore);
      currentDisplayScore = targetScore;
      return;
    }

    const startVal = currentDisplayScore;
    const delta = targetScore - startVal;
    const startTime = performance.now();
    const duration = 680;

    function tick(now) {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const value = Math.round(startVal + delta * eased);
      el.textContent = String(value);
      if (t < 1) {
        countAnimId = window.requestAnimationFrame(tick);
      } else {
        currentDisplayScore = targetScore;
        countAnimId = null;
      }
    }

    countAnimId = window.requestAnimationFrame(tick);
  }

  function updateGaugeArc(score, color) {
    const arcEl = document.getElementById("fog-risk-arc");
    const needleEl = document.getElementById("fog-risk-needle");
    if (arcEl) {
      const ratio = score !== null ? Math.max(0, Math.min(1, score / 100)) : 0;
      const offset = GAUGE_ARC_LENGTH * (1 - ratio);
      const glow = color || "#22e3ff";
      arcEl.style.strokeDasharray = String(GAUGE_ARC_LENGTH);
      arcEl.style.strokeDashoffset = String(offset);
      arcEl.style.stroke = glow;
      arcEl.style.filter = `drop-shadow(0 0 12px ${glow})`;
    }
    if (needleEl) {
      const angle = score !== null ? -90 + (score / 100) * 180 : -90;
      needleEl.style.transform = `rotate(${angle.toFixed(1)}deg)`;
    }
  }

  function update(weatherData) {
    const scoreEl = document.getElementById("fog-risk-score");
    const categoryEl = document.getElementById("fog-risk-category");
    const setupEl = document.getElementById("fog-setup-label");
    const meterEl = document.getElementById("fog-risk-meter");
    const barEl = document.getElementById("fog-risk-bar");
    const headlineEl = document.getElementById("fog-risk-headline");
    const explanationEl = document.getElementById("fog-risk-explanation");
    const factorsListEl = document.getElementById("fog-risk-factors-list");
    const limitationsEl = document.getElementById("fog-risk-limitations");

    const result = calculateFogRisk(weatherData && weatherData.current);

    if (document.body) {
      document.body.dataset.riskLevel = result.level || "low";
    }

    animateScoreNumber(scoreEl, result.score);
    updateGaugeArc(result.score, result.color);

    if (categoryEl) {
      categoryEl.textContent = result.category;
      categoryEl.classList.remove(...RISK_CLASSES);
      if (result.className) {
        categoryEl.classList.add(result.className);
      }
    }

    if (setupEl) {
      setupEl.textContent = result.fogSetup || "Pending observations";
    }

    if (meterEl) {
      meterEl.setAttribute("aria-valuenow", result.score !== null ? String(result.score) : "0");
    }

    if (barEl) {
      barEl.classList.remove(...RISK_CLASSES);
      if (result.className) {
        barEl.classList.add(result.className);
      }
      barEl.style.width = result.score !== null ? `${result.score}%` : "0%";
    }

    if (headlineEl) {
      headlineEl.textContent = result.headline;
    }

    if (explanationEl) {
      explanationEl.textContent = result.explanation;
    }

    if (factorsListEl) {
      factorsListEl.innerHTML = "";

      if (result.factors.length === 0) {
        const placeholder = document.createElement("li");
        placeholder.className = "factor-placeholder";
        placeholder.textContent = "No atmospheric factors available to display.";
        factorsListEl.appendChild(placeholder);
      } else {
        result.factors.forEach((factor) => {
          const item = document.createElement("li");
          item.className = `factor-item impact-${factor.impact}`;

          const header = document.createElement("div");
          header.className = "factor-header";

          const label = document.createElement("span");
          label.className = "factor-label";
          label.textContent = factor.label;

          const points = document.createElement("span");
          points.className = "factor-points";
          points.textContent = factor.available
            ? `${factor.points} / ${factor.maxPoints} pts`
            : "Excluded";

          header.appendChild(label);
          header.appendChild(points);

          const meterTrack = document.createElement("div");
          meterTrack.className = "factor-bar-track";
          const meterFill = document.createElement("div");
          meterFill.className = `factor-bar-fill impact-${factor.impact}`;
          const pct = factor.available ? Math.round((factor.points / factor.maxPoints) * 100) : 0;
          meterFill.style.width = `${pct}%`;
          meterTrack.appendChild(meterFill);

          const detail = document.createElement("p");
          detail.className = "factor-detail";
          detail.textContent = factor.detail;

          item.appendChild(header);
          item.appendChild(meterTrack);
          item.appendChild(detail);
          factorsListEl.appendChild(item);
        });
      }
    }

    if (limitationsEl) {
      limitationsEl.textContent = "Heuristic indicator calculated from live atmospheric readings.";
    }

    if (window.FogGuardCloudScene && typeof window.FogGuardCloudScene.setConditions === "function") {
      window.FogGuardCloudScene.setConditions({
        riskScore: result.score || 0,
        riskLevel: result.level || "low",
        humidity: weatherData && weatherData.current ? weatherData.current.humidity : 60,
        windSpeed: weatherData && weatherData.current ? weatherData.current.windSpeed : 8,
        precipitation: weatherData && weatherData.current ? weatherData.current.precipitation : 0
      });
    }

    return result;
  }

  window.FogGuardPrediction = {
    calculateFogRisk,
    categorizeScore,
    detectFogSetup,
    update
  };
})();
