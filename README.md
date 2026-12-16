# VoltNav 3D — Standalone HTML Web App

A Next-Gen 3D EV 3D Virtual Navigation Web App built for the EV in-car Chromium browser, mobile browsers, and the **VoltNav 3D** Android Companion App.

## Key Features
- **Neon 3D Night & Day Vector Maps (Free, 60fps):** MapLibre GL JS + OpenFreeMap vector tiles with realistic **3D extruded skyscrapers & buildings**, tilted chase-camera, atmospheric horizon sky, and a custom EV 3D vehicle marker with headlight beams.
- **Satellite 3D Hybrid Mode (Free):** High-resolution Esri World Imagery draped underneath translucent 3D building volumes & glowing road labels.
- **Google Earth Photorealistic 3D Tiles:** Switch to **Google Earth 3D** inside **Setup** by entering your Google Cloud Maps JavaScript API key (`maps3d` / Photorealistic 3D Tiles).
- **Real Turn-by-Turn Navigation:** Live geocoding search (Photon/OSM), OSRM turn-by-turn routing, glowing EV-blue 3D route ribbon, maneuver icons, live ETA, estimated arrival EV battery %, and Web Speech API voice guidance.
- **EV / EV Fast Charger Finder:** One-tap `⚡` overlay displaying nearby EV V3/V4 Fast Chargers and DC fast chargers with instant route guidance.
- **3D Cruise Demo Drive:** Instant downtown 3D skyscraper drive simulation to test or showcase the app anywhere.

## How to Host for Your In-Car Browser
Upload the contents of this `voltnav-web-app/` folder to any static HTTPS host:
- **GitHub Pages:** Push this folder to a repo and enable Pages (HTTPS automatic).
- **Cloudflare Pages / Netlify / Vercel:** Drag-and-drop the `voltnav-web-app/` folder to get an instant `https://...` URL.
- **Local via Android Companion App:** Launch **VoltNav 3D** on your Android phone, turn on your mobile hotspot, connect your EV to your phone's Wi-Fi, tap **Start EV Server**, and open the displayed `http://<phone-ip>:8080` URL in your in-car browser!

## Opening Fullscreen in Car Theater (While Parked)
In your in-car browser, bookmark:
```text
https://www.youtube.com/redirect?q=https://YOUR-HOSTED-URL-HERE
```
Or tap **Setup -> Launch Car Theater Fullscreen** inside the web app while parked.
