# FogGuard

**Intelligent Fog Prediction and Weather Monitoring System**

<p align="center">
  <img src="FogGuard/assets/fogguard-logo-full.jpg" alt="FogGuard Logo" width="220" />
</p>

FogGuard is a lightweight, responsive weather monitoring dashboard built with **HTML5, CSS3, and Vanilla JavaScript**, powered by the free public **Open-Meteo Weather & Geocoding APIs** (no API key required). It is designed for easy demonstration at the **AWS Winter Hackathon** and includes ready-to-deploy **AWS Lambda, Amazon API Gateway, Amazon DynamoDB, Amazon SNS, and AWS Amplify** backend files.

> **Important Disclaimer:** FogGuard's fog-risk score (0–100) is a transparent, rule-based **heuristic risk indicator** — not a scientifically validated AI prediction model. It never guarantees whether fog will form and never treats high humidity alone as proof of fog.

---

## Features

- **Dark Navy Glass Dashboard:** Cyan and light-blue highlights, white typography, subtle hover animations, and lightweight drifting mist canvas (`cloud-scene.js`).
- **Live Weather Overview:** Temperature, relative humidity, visibility, wind speed, dew point, temperature–dew point spread, and WMO weather condition.
- **Honest Missing Data Handling:** If visibility (or any metric) is missing from Open-Meteo, FogGuard displays **`Unavailable`** and never invents readings.
- **Single Source of Truth:** Uses one coordinate pair and one weather API fetch for current conditions, the 24-hour forecast, and fog-risk scoring.
- **City Search & Ambiguity Handling:** Powered by Open-Meteo Geocoding API. When multiple cities match (e.g., `London`, `Delhi`), FogGuard displays a selectable dropdown list instead of guessing.
- **Automatic Geolocation:** Browser location detection with clear handling for permission denied, unavailable position, timeout, or unsupported browser.
- **24-Hour Forecast (3-Hour Intervals):** Renders 8 forecast cards in the **selected city's own local time** (avoiding browser timezone drift).
- **Transparent Fog Risk Analysis:** Scores dew-point spread (30 pts), relative humidity (25 pts), visibility when available (25 pts), and wind speed (20 pts). If visibility is missing, the score is proportionally normalized and the limitation is clearly displayed.
- **Resilient Error Handling & Auto-Refresh:** Handles offline mode, timeouts, HTTP errors, invalid responses, empty search, and refreshes every 10 minutes automatically.
- **AWS Cloud-Ready (Zero Browser Credentials):** Runs independently of AWS today; connect AWS later by setting one URL in `js/weather.js`.

---

## Folder Structure

```text
.
├── index.html
├── css/
│   ├── style.css
│   ├── dashboard.css
│   └── responsive.css
├── js/
│   ├── app.js
│   ├── weather.js
│   ├── forecast.js
│   ├── fog-prediction.js
│   └── cloud-scene.js
├── FogGuard/
│   ├── assets/
│   │   ├── fogguard-logo.png
│   │   └── fogguard-logo-full.jpg
│   └── aws/
│       ├── lambda/
│       │   ├── weather-handler.mjs
│       │   ├── alert-subscribe-handler.mjs
│       │   └── package.json
│       ├── dynamodb/
│       │   └── schema.json
│       └── template.yaml
└── README.md
```

---

## Run Locally (No Build Step Needed)

1. Open `index.html` directly in Chrome, Edge, or Firefox — **or** serve the repository root with any static server (recommended so browser geolocation works reliably over `http://localhost`):
   - **VS Code:** Right-click `index.html` → **Open with Live Server**.
   - **Python:** From the repository root, run `python -m http.server 8080` and open `http://localhost:8080`.
2. FogGuard loads **Kolkata** weather by default.

---

## Testing Checklist

Test each city via the search bar and verify all sections update together from the same coordinates:

| City | What to Verify |
| --- | --- |
| **Kolkata** | Loads automatically by default; check 5 metric cards, spread, fog score, and 8 forecast cards. |
| **Delhi** | Search updates location, coordinates, weather cards, forecast, and fog-risk score. |
| **Mumbai** | Check high coastal humidity does **not** automatically produce a High/Very High score when spread/wind don't support fog. |
| **Darjeeling** | Cooler hill temperature & lower dew-point spread should reflect cleanly in the factor breakdown. |
| **Bengaluru** | Verify all 5 metrics and forecast intervals refresh smoothly. |
| **London** | Verify multi-city dropdown appears if ambiguous, and forecast times display in **London's local time**. |

Also verify:
- **Empty search input** → warning banner asking for a city name.
- **Invalid city name** (e.g., `XyzNotACity123`) → friendly "No city found" warning.
- **Missing visibility** → shows `Unavailable` (no fake `km` number) and updates the limitation note.
- **Geolocation denied** → friendly warning banner; dashboard continues working.
- **Mobile layout** → resize browser below `520px` (DevTools responsive mode); menu collapses cleanly into hamburger button, cards stack cleanly into 1 column.
- **Offline / API failure** → shows error banner without crashing the dashboard.

---

## AWS Deployment Guide (Optional Backend)

FogGuard works completely **without** AWS. When you are ready to connect AWS for your hackathon demo:

### 1. Amazon DynamoDB
The deployment template creates the on-demand observations and alerts tables. The optional
`FogGuardLocations` schema is documented in [FogGuard/aws/dynamodb/schema.json](FogGuard/aws/dynamodb/schema.json);
it is not currently used by the app or provisioned by this stack.

### 2. Deploy SNS, Lambda, DynamoDB, and API Gateway
The AWS SAM template creates the SNS topic, DynamoDB tables, Lambda functions and permissions,
and API Gateway routes. From the repository root, install [Node.js 22 and npm](https://nodejs.org/),
the [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html),
and configure AWS credentials, then run:

```powershell
sam build --template-file FogGuard\aws\template.yaml
sam deploy --guided --template-file .aws-sam\build\template.yaml
```

During guided deployment, set `AllowedOrigin` to the exact origin hosting this site (for example,
`https://your-site.amplifyapp.com`). Use `*` only for local testing. The stack output includes
`ApiBaseUrl`.

### 3. Connect Frontend (No AWS Credentials in Browser)
Copy the `ApiBaseUrl` stack output into the configuration in `js/weather.js`:
```javascript
awsApiBaseUrl: "https://your-api-id.execute-api.your-region.amazonaws.com",
```

The weather dashboard and alert form now use the deployed API. When someone subscribes, SNS sends
them a confirmation email; they must confirm before receiving alerts. Each email subscription is
filtered to the selected location and 60+ or 80+ threshold. No AWS credentials belong in the
browser. Alerts are evaluated when the `/weather` endpoint is called; this demo stack does not
poll locations in the background.

### 4. Host with AWS Amplify
Push the repository to GitHub and connect it in **AWS Amplify Console**. This is a static HTML/CSS/JS
site, so no build command is needed; use the repository root as the app's base directory.

---

## Attribution

Weather and geocoding data provided by [Open-Meteo](https://open-meteo.com/).
