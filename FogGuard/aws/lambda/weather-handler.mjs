import { DynamoDBClient, PutItemCommand } from "@aws-sdk/client-dynamodb";

const ddb = new DynamoDBClient({});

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
  61: "Slight rain",
  63: "Moderate rain",
  65: "Heavy rain",
  71: "Slight snow fall",
  73: "Moderate snow fall",
  75: "Heavy snow fall",
  80: "Slight rain showers",
  81: "Moderate rain showers",
  82: "Violent rain showers",
  95: "Thunderstorm"
};

function buildResponse(statusCode, body) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": process.env.ALLOWED_ORIGIN || "*",
      "Access-Control-Allow-Methods": "GET,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    },
    body: JSON.stringify(body)
  };
}

function toFiniteNumber(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  const parsed = Number(value);
  return value !== null && value !== "" && Number.isFinite(parsed) ? parsed : null;
}

function calculateHeuristicFogRisk(current) {
  const factors = [];

  if (current.dewPointSpread !== null) {
    let pts = 2;
    if (current.dewPointSpread <= 0.5) pts = 30;
    else if (current.dewPointSpread <= 1.5) pts = 25;
    else if (current.dewPointSpread <= 2.5) pts = 19;
    else if (current.dewPointSpread <= 4.0) pts = 11;
    else if (current.dewPointSpread <= 6.0) pts = 5;
    factors.push({ key: "dewPointSpread", pts, max: 30 });
  }

  if (current.humidity !== null) {
    let pts = 2;
    if (current.humidity >= 95) pts = 25;
    else if (current.humidity >= 90) pts = 21;
    else if (current.humidity >= 80) pts = 15;
    else if (current.humidity >= 70) pts = 9;
    else if (current.humidity >= 55) pts = 5;
    factors.push({ key: "humidity", pts, max: 25 });
  }

  if (current.windSpeed !== null) {
    let pts = 1;
    if (current.windSpeed <= 3) pts = 20;
    else if (current.windSpeed <= 7) pts = 16;
    else if (current.windSpeed <= 12) pts = 10;
    else if (current.windSpeed <= 20) pts = 4;
    factors.push({ key: "windSpeed", pts, max: 20 });
  }

  if (current.visibilityKm !== null) {
    let pts = 0;
    if (current.visibilityKm < 1) pts = 25;
    else if (current.visibilityKm < 2) pts = 20;
    else if (current.visibilityKm < 5) pts = 13;
    else if (current.visibilityKm < 10) pts = 6;
    factors.push({ key: "visibility", pts, max: 25 });
  }

  if (factors.length < 2) {
    return { score: null, category: "Insufficient Data" };
  }

  const raw = factors.reduce((sum, f) => sum + f.pts, 0);
  const max = factors.reduce((sum, f) => sum + f.max, 0);
  const score = Math.max(0, Math.min(100, Math.round((raw / max) * 100)));

  let category = "Low Risk";
  if (score >= 80) category = "Very High Risk";
  else if (score >= 60) category = "High Risk";
  else if (score >= 30) category = "Moderate Risk";

  return { score, category };
}

export const handler = async (event) => {
  const method = event?.requestContext?.http?.method || event?.httpMethod || "GET";
  if (method === "OPTIONS") {
    return buildResponse(200, { ok: true });
  }

  const params = event?.queryStringParameters || {};
  const latitude = toFiniteNumber(params.latitude);
  const longitude = toFiniteNumber(params.longitude);
  const timezone = params.timezone || "auto";
  const locationName = (params.name || "Selected Location").trim().slice(0, 80);

  if (
    latitude === null ||
    longitude === null ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return buildResponse(400, {
      error: "Invalid or missing latitude/longitude query parameters."
    });
  }

  try {
    const query = new URLSearchParams({
      latitude: String(latitude),
      longitude: String(longitude),
      current:
        "temperature_2m,relative_humidity_2m,dew_point_2m,wind_speed_10m,visibility,weather_code",
      hourly:
        "temperature_2m,relative_humidity_2m,dew_point_2m,wind_speed_10m,visibility,weather_code",
      forecast_days: "2",
      timezone
    });

    const apiRes = await fetch(`https://api.open-meteo.com/v1/forecast?${query.toString()}`);
    if (!apiRes.ok) {
      return buildResponse(502, {
        error: `Open-Meteo API returned HTTP ${apiRes.status}.`
      });
    }

    const rawData = await apiRes.json();
    const rawCurrent = rawData.current || {};
    const rawUnits = rawData.current_units || {};

    const temperature = toFiniteNumber(rawCurrent.temperature_2m);
    const humidity = toFiniteNumber(rawCurrent.relative_humidity_2m);
    const dewPoint = toFiniteNumber(rawCurrent.dew_point_2m);
    const windSpeed = toFiniteNumber(rawCurrent.wind_speed_10m);
    const visibilityMeters = toFiniteNumber(rawCurrent.visibility);
    const visibilityKm =
      visibilityMeters !== null && visibilityMeters >= 0
        ? Number((visibilityMeters / 1000).toFixed(1))
        : null;
    const weatherCode = toFiniteNumber(rawCurrent.weather_code);
    const dewPointSpread =
      temperature !== null && dewPoint !== null
        ? Number((temperature - dewPoint).toFixed(1))
        : null;

    const current = {
      time: typeof rawCurrent.time === "string" ? rawCurrent.time : null,
      temperature,
      humidity,
      dewPoint,
      dewPointSpread,
      windSpeed,
      visibilityMeters,
      visibilityKm,
      weatherCode,
      condition:
        weatherCode !== null
          ? WMO_WEATHER_LABELS[weatherCode] || `Weather code ${weatherCode}`
          : "Unavailable"
    };

    const fogRisk = calculateHeuristicFogRisk(current);
    const fetchedAt = new Date().toISOString();
    const locationKey = `${latitude.toFixed(2)}_${longitude.toFixed(2)}`;

    if (process.env.OBSERVATIONS_TABLE) {
      const ttlSeconds = Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60;
      await ddb.send(
        new PutItemCommand({
          TableName: process.env.OBSERVATIONS_TABLE,
          Item: {
            locationKey: { S: locationKey },
            timestamp: { S: fetchedAt },
            locationName: { S: locationName },
            latitude: { N: String(latitude) },
            longitude: { N: String(longitude) },
            temperature: { S: temperature !== null ? String(temperature) : "UNAVAILABLE" },
            humidity: { S: humidity !== null ? String(humidity) : "UNAVAILABLE" },
            visibilityKm: { S: visibilityKm !== null ? String(visibilityKm) : "UNAVAILABLE" },
            windSpeed: { S: windSpeed !== null ? String(windSpeed) : "UNAVAILABLE" },
            dewPoint: { S: dewPoint !== null ? String(dewPoint) : "UNAVAILABLE" },
            fogRiskScore: { S: fogRisk.score !== null ? String(fogRisk.score) : "INSUFFICIENT" },
            fogRiskCategory: { S: fogRisk.category },
            expiresAt: { N: String(ttlSeconds) }
          }
        })
      );
    }

    return buildResponse(200, {
      location: {
        name: locationName,
        latitude,
        longitude,
        timezone
      },
      current,
      fogRisk,
      units: {
        temperature: rawUnits.temperature_2m || "°C",
        humidity: rawUnits.relative_humidity_2m || "%",
        dewPoint: rawUnits.dew_point_2m || "°C",
        windSpeed: rawUnits.wind_speed_10m || "km/h",
        visibility: "km"
      },
      hourly: rawData.hourly || null,
      hourlyUnits: rawData.hourly_units || {},
      timezone: rawData.timezone || timezone,
      utcOffsetSeconds: toFiniteNumber(rawData.utc_offset_seconds),
      fetchedAt,
      sourceLabel: "AWS API Gateway + Lambda (Open-Meteo)"
    });
  } catch (error) {
    console.error("FogGuard weather handler error:", error);
    return buildResponse(500, {
      error: "Internal error while processing weather data in AWS Lambda."
    });
  }
};
