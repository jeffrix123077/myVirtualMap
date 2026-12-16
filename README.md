# myTesla Virtual Map 3D — Standalone HTML Web App

A Tesla v15-inspired 3D Virtual Navigation Web App built for the Tesla in-car Chromium browser, mobile browsers, and the **myTesla Virtual Map** Android Companion App.

## Key Features
- **Tesla 3D Dark & Day Vector Maps (Free, 60fps):** MapLibre GL JS + OpenFreeMap vector tiles with realistic **3D extruded skyscrapers & buildings**, tilted chase-camera, atmospheric horizon sky, and a custom Tesla 3D vehicle marker with headlight beams.
- **Satellite 3D Hybrid Mode (Free):** High-resolution Esri World Imagery draped underneath translucent 3D building volumes & glowing road labels.
- **Google Earth Photorealistic 3D Tiles:** Switch to **Google Earth 3D** inside **Setup** by entering your Google Cloud Maps JavaScript API key (`maps3d` / Photorealistic 3D Tiles).
- **Real Turn-by-Turn Navigation:** Live geocoding search (Photon/OSM), OSRM turn-by-turn routing, glowing Tesla-blue 3D route ribbon, maneuver icons, live ETA, estimated arrival EV battery %, and Web Speech API voice guidance.
- **EV / Tesla Supercharger Finder:** One-tap `⚡` overlay displaying nearby Tesla V3/V4 Superchargers and DC fast chargers with instant route guidance.
- **Autopilot 3D Demo Drive:** Instant downtown 3D skyscraper drive simulation to test or showcase the app anywhere.

## How to Host for Your Tesla Browser
Upload the contents of this `tesla-web-app/` folder to any static HTTPS host:
- **GitHub Pages:** Push this folder to a repo and enable Pages (HTTPS automatic).
- **Cloudflare Pages / Netlify / Vercel:** Drag-and-drop the `tesla-web-app/` folder to get an instant `https://...` URL.
- **Local via Android Companion App:** Launch **myTesla Virtual Map** on your Android phone, turn on your mobile hotspot, connect your Tesla to your phone's Wi-Fi, tap **Start Tesla Server**, and open the displayed `http://<phone-ip>:8080` URL in your Tesla browser!

## Opening Fullscreen in Tesla Theater (While Parked)
In your Tesla browser, bookmark:
```text
https://www.youtube.com/redirect?q=https://YOUR-HOSTED-URL-HERE
```
Or tap **Setup -> Launch Tesla Theater Fullscreen** inside the web app while parked.
