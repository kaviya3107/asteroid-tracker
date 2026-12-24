# Asteroid Tracker & Risk Dashboard — 3D 🌌

An interactive 3D near-Earth object (NEO) tracker and risk dashboard powered by Flask, Three.js, Chart.js, and NASA's NeoWs feed API.

## Features

- **Interactive 3D Orbital View**: Procedural Earth with atmosphere, 7,000-star field, inclined orbital paths, irregular rocky asteroids, hazard glow halos, hover tooltips, and click-to-inspect telemetry panels.
- **2D List & Analytics View**: Switchable card grid with hazard/visibility badges and a Chart.js horizontal bar chart of the 10 closest approaches.
- **Synchronized Search & Filtering**: Filter asteroids in real time across both 3D orbits and the list view.
- **Exports**: Download the 7-day NEO report as CSV or formatted PDF.
- **Caching**: 10-minute in-memory cache (with stale-cache fallback) to avoid hitting NASA API rate limits.

## Tech Stack

- **Backend**: Python, Flask, `requests`, `fpdf2`
- **Frontend**: Three.js (r128 + OrbitControls), Chart.js, vanilla JS/CSS
- **Data Source**: NASA NeoWs API (`/neo/rest/v1/feed`)

## Setup

1. Install dependencies:
   ```bash
   pip install -r requirements.txt
   ```

2. (Optional) Set your own NASA API key to avoid `DEMO_KEY` rate limits (free at [api.nasa.gov](https://api.nasa.gov)):
   ```powershell
   # Windows PowerShell
   $env:NASA_API_KEY="your_key_here"
   ```
   ```cmd
   :: Windows CMD
   set NASA_API_KEY=your_key_here
   ```

3. Run the app:
   ```bash
   python app.py
   ```

4. Open your browser at `http://127.0.0.1:5000`.

## Routes

| Route | Description |
|---|---|
| `/` | 3D Asteroid Tracker & List View dashboard |
| `/api/asteroids` | JSON list of NEOs for the next 7 days (sorted closest first) |
| `/export/csv` | Download asteroid report as CSV |
| `/export/pdf` | Download styled asteroid report as PDF |
