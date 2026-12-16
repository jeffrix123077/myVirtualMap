/* ============================================================================
 * myTesla Virtual Map 3D — Core Navigation, 3D Rendering & Companion Engine
 * Supports:
 *  - MapLibre GL JS 3D Vector (Tesla 3D Dark, Tesla 3D Day, Satellite 3D)
 *  - Google Earth Photorealistic 3D Tiles (Google Maps JS 3D API)
 *  - Real Turn-by-Turn Routing (OSRM), Geocoding (Photon/Nominatim), EV Chargers
 *  - Autopilot 3D Demo Drive Simulator + Live Android Companion SSE/Bridge
 * ============================================================================ */

(() => {
    'use strict';

    // Default downtown San Francisco Financial District (dense 3D skyscrapers!)
    const DEFAULT_POS = { lat: 37.7895, lng: -122.4018, heading: 46, speedMps: 0 };

    const DEMO_DESTINATION = {
        name: 'Ferry Building & Embarcadero 3D',
        subtitle: 'San Francisco Waterfront • Scenic 3D Skyscraper Drive',
        lat: 37.7955,
        lng: -122.3937
    };

    // High-precision fallback SF downtown route if OSRM is unreachable offline
    const FALLBACK_DEMO_ROUTE = {
        geometry: {
            type: 'LineString',
            coordinates: [
                [-122.4018, 37.7895],
                [-122.4004, 37.7906],
                [-122.3991, 37.7916],
                [-122.3977, 37.7927],
                [-122.3964, 37.7937],
                [-122.3952, 37.7946],
                [-122.3941, 37.7952],
                [-122.3934, 37.7960],
                [-122.3948, 37.7975],
                [-122.3965, 37.7991],
                [-122.3982, 37.8007]
            ]
        },
        distance: 1620,
        duration: 240,
        steps: [
            { instruction: 'Head northeast on Market St', name: 'Market St', distance: 720, maneuver: { type: 'depart', modifier: 'straight' }, location: [-122.4018, 37.7895] },
            { instruction: 'Turn left onto The Embarcadero', name: 'The Embarcadero', distance: 640, maneuver: { type: 'turn', modifier: 'left' }, location: [-122.3941, 37.7952] },
            { instruction: 'Arrive at Ferry Building Waterfront', name: 'Ferry Building', distance: 260, maneuver: { type: 'arrive', modifier: 'right' }, location: [-122.3982, 37.8007] }
        ]
    };

    // Instant curated Tesla Superchargers (merged with live Overpass API query)
    const CURATED_SUPERCHARGERS = [
        { name: 'Tesla Supercharger — San Francisco Market St', lat: 37.7866, lng: -122.4052, power: '250 kW V3', stalls: '16 stalls', tesla: true },
        { name: 'Tesla Supercharger — Embarcadero Center', lat: 37.7946, lng: -122.3995, power: '250 kW V3', stalls: '12 stalls', tesla: true },
        { name: 'Tesla Supercharger — Fisherman\'s Wharf', lat: 37.8065, lng: -122.4163, power: '250 kW V3', stalls: '20 stalls', tesla: true },
        { name: 'Tesla Supercharger — SOMA Harrison St', lat: 37.7798, lng: -122.3976, power: '325 kW V4', stalls: '24 stalls', tesla: true },
        { name: 'Tesla Supercharger — Mission Bay', lat: 37.7702, lng: -122.3915, power: '250 kW V3', stalls: '18 stalls', tesla: true },
        { name: 'Tesla Supercharger — Daly City', lat: 37.6879, lng: -122.4702, power: '250 kW V3', stalls: '20 stalls', tesla: true },
        { name: 'Tesla Supercharger — Palo Alto Town & Country', lat: 37.4383, lng: -122.1591, power: '250 kW V3', stalls: '16 stalls', tesla: true }
    ];

    // Persistent Settings
    const state = {
        styleId: localStorage.getItem('mtvm_style') || 'tesla-dark',
        units: localStorage.getItem('mtvm_units') || 'imperial', // imperial | metric
        pitch: Number(localStorage.getItem('mtvm_pitch') || 64),
        buildings3d: localStorage.getItem('mtvm_3d_buildings') !== 'false',
        textOnlyMode: localStorage.getItem('mtvm_text_only_mode') === 'true',
        voiceEnabled: localStorage.getItem('mtvm_voice') !== 'false',
        googleApiKey: localStorage.getItem('mtvm_google_key') || '',
        cameraMode: 'chase', // chase | orbit | top2d
        cameraLocked: true,
        evVisible: false,

        // Vehicle state
        pos: { ...DEFAULT_POS },
        targetPos: { ...DEFAULT_POS },
        sourceMode: 'READY', // READY | GPS | COMPANION | DEMO
        gear: 'P',

        // Routing state
        route: null, // { coords, totalDist, totalDur, steps, destName, destLat, destLng }
        activeStepIdx: 0,
        lastSpokenStep: -1,
        selectedPlace: null,

        // Demo simulation state
        demoRunning: false,
        demoProgressMeters: 0,
        demoLastTs: 0,
        demoAnimFrame: null,

        // Engines
        map: null,
        mapReady: false,
        carMarker: null,
        destMarker: null,
        evMarkers: [],
        google3dMap: null,
        google3dPolyline: null,
        googleScriptLoaded: false
    };

    // DOM References
    const el = {
        map: document.getElementById('map'),
        google3d: document.getElementById('google3d-container'),
        navCard: document.getElementById('nav-card'),
        navIcon: document.getElementById('nav-icon'),
        navDistance: document.getElementById('nav-distance'),
        navInstruction: document.getElementById('nav-instruction'),
        navNextStep: document.getElementById('nav-next-step'),
        searchInput: document.getElementById('search-input'),
        searchClear: document.getElementById('search-clear'),
        searchResults: document.getElementById('search-results'),
        btnDemoQuick: document.getElementById('btn-demo-quick'),
        demoQuickLabel: document.getElementById('demo-quick-label'),
        sourceDot: document.getElementById('source-dot'),
        sourceLabel: document.getElementById('source-label'),
        clockPill: document.getElementById('clock-pill'),
        btnCameraMode: document.getElementById('btn-camera-mode'),
        cameraModeLabel: document.getElementById('camera-mode-label'),
        btnLayers: document.getElementById('btn-layers'),
        styleShortLabel: document.getElementById('style-short-label'),
        stylePopover: document.getElementById('style-popover'),
        btnEv: document.getElementById('btn-ev'),
        btnVoice: document.getElementById('btn-voice'),
        voiceIconOn: document.getElementById('voice-icon-on'),
        voiceIconOff: document.getElementById('voice-icon-off'),
        btnRecenter: document.getElementById('btn-recenter'),
        btnSettings: document.getElementById('btn-settings'),
        gearStrip: document.getElementById('gear-strip'),
        speedValue: document.getElementById('speed-value'),
        speedUnit: document.getElementById('speed-unit'),
        speedLimit: document.getElementById('speed-limit'),
        compassDir: document.getElementById('compass-dir'),
        compassDeg: document.getElementById('compass-deg'),
        tripBar: document.getElementById('trip-bar'),
        tripDestName: document.getElementById('trip-dest-name'),
        tripEta: document.getElementById('trip-eta'),
        tripDistance: document.getElementById('trip-distance'),
        tripArrival: document.getElementById('trip-arrival'),
        tripBattery: document.getElementById('trip-battery'),
        tripProgressFill: document.getElementById('trip-progress-fill'),
        btnSteps: document.getElementById('btn-steps'),
        btnEndTrip: document.getElementById('btn-end-trip'),
        stepsDrawer: document.getElementById('steps-drawer'),
        stepsList: document.getElementById('steps-list'),
        btnCloseSteps: document.getElementById('btn-close-steps'),
        placeCard: document.getElementById('place-card'),
        placeBadge: document.getElementById('place-badge'),
        placeTitle: document.getElementById('place-title'),
        placeSubtitle: document.getElementById('place-subtitle'),
        btnClosePlace: document.getElementById('btn-close-place'),
        btnRoutePlace: document.getElementById('btn-route-place'),
        btnDemoPlace: document.getElementById('btn-demo-place'),
        settingsModal: document.getElementById('settings-modal'),
        btnCloseSettings: document.getElementById('btn-close-settings'),
        unitToggle: document.getElementById('unit-toggle'),
        pitchSlider: document.getElementById('pitch-slider'),
        pitchVal: document.getElementById('pitch-val'),
        toggle3dBuildings: document.getElementById('toggle-3d-buildings'),
        toggleTextOnlyMode: document.getElementById('toggle-text-only-mode'),
        textOnlyHud: document.getElementById('text-only-hud'),
        textHudHero: document.querySelector('.text-hud-hero'),
        textHudIdle: document.getElementById('text-hud-idle'),
        textHudDest: document.getElementById('text-hud-dest'),
        textHudIcon: document.getElementById('text-hud-icon'),
        textHudDistance: document.getElementById('text-hud-distance'),
        textHudInstruction: document.getElementById('text-hud-instruction'),
        textHudNext: document.getElementById('text-hud-next'),
        textHudSpeed: document.getElementById('text-hud-speed'),
        textHudSpeedUnit: document.getElementById('text-hud-speed-unit'),
        textHudEta: document.getElementById('text-hud-eta'),
        textHudRemDist: document.getElementById('text-hud-rem-dist'),
        textHudArrival: document.getElementById('text-hud-arrival'),
        btnTextHudSettings: document.getElementById('btn-text-hud-settings'),
        btnExitTextHud: document.getElementById('btn-exit-text-hud'),
        btnTextHudDemo: document.getElementById('btn-text-hud-demo'),
        btnTextHudMap: document.getElementById('btn-text-hud-map'),
        googleApiKeyInput: document.getElementById('google-api-key'),
        btnSaveGkey: document.getElementById('btn-save-gkey'),
        btnTeslaTheater: document.getElementById('btn-tesla-theater'),
        btnBrowserFs: document.getElementById('btn-browser-fs'),
        toast: document.getElementById('toast')
    };

    /* ========================================================================
     * 1. BUILT-IN HIGH-DETAIL 3D SAN FRANCISCO VECTOR CITY (INSTANT & OFFLINE)
     *    + LIVE WORLDWIDE OPENFREEMAP 3D TILES & ESRI SATELLITE STREAMING
     * ======================================================================== */
    let livePlanetAvailable = null; // null = unchecked, true/false after probe

    function makeRectPoly(cx, cy, wDeg, hDeg, angleDeg = 0) {
        const rad = (angleDeg * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const hw = wDeg / 2;
        const hh = hDeg / 2;
        const corners = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh], [-hw, -hh]];
        return corners.map(([dx, dy]) => [
            cx + dx * cos - dy * sin,
            cy + dx * sin + dy * cos
        ]);
    }

    function buildLocal3DCityData() {
        const buildings = [];
        const addTower = (lng, lat, w, h, height, angle = 0, name = '') => {
            buildings.push({
                type: 'Feature',
                properties: { render_height: height, render_min_height: 0, name },
                geometry: { type: 'Polygon', coordinates: [makeRectPoly(lng, lat, w, h, angle)] }
            });
        };

        // Iconic San Francisco Financial District & SOMA Skyscrapers (real coordinates & heights)
        addTower(-122.3969, 37.7897, 0.00058, 0.00058, 326, 38, 'Salesforce Tower');
        addTower(-122.3956, 37.7896, 0.00048, 0.00044, 244, 38, '181 Fremont');
        addTower(-122.4038, 37.7923, 0.00062, 0.00048, 237, 0, '555 California');
        addTower(-122.4027, 37.7952, 0.00050, 0.00050, 260, 0, 'Transamerica Pyramid');
        addTower(-122.3961, 37.7905, 0.00050, 0.00046, 197, 38, 'Millennium Tower');
        addTower(-122.3988, 37.7949, 0.00068, 0.00042, 173, 0, 'Embarcadero Center 1');
        addTower(-122.3976, 37.7950, 0.00068, 0.00042, 173, 0, 'Embarcadero Center 2');
        addTower(-122.3964, 37.7952, 0.00068, 0.00042, 173, 0, 'Embarcadero Center 3');
        addTower(-122.3951, 37.7953, 0.00068, 0.00044, 174, 0, 'Embarcadero Center 4');
        addTower(-122.3999, 37.7918, 0.00058, 0.00046, 183, 0, 'One Front St');
        addTower(-122.4008, 37.7908, 0.00056, 0.00048, 170, 0, '525 Market St');
        addTower(-122.3994, 37.7902, 0.00055, 0.00045, 165, 38, '425 Market St');
        addTower(-122.3979, 37.7914, 0.00054, 0.00044, 162, 38, '333 Market St');
        addTower(-122.3968, 37.7924, 0.00054, 0.00046, 155, 38, '201 Mission');
        addTower(-122.3948, 37.7932, 0.00060, 0.00045, 138, 38, 'One Market Plaza');
        addTower(-122.3936, 37.7955, 0.00032, 0.00145, 32, 38, 'Ferry Building');
        addTower(-122.3934, 37.7955, 0.00018, 0.00018, 76, 38, 'Ferry Clock Tower');
        addTower(-122.4030, 37.7888, 0.00055, 0.00046, 148, 38, 'Palace Hotel Block');
        addTower(-122.4017, 37.7878, 0.00052, 0.00044, 154, 38, '680 Folsom');
        addTower(-122.3984, 37.7885, 0.00058, 0.00044, 168, 38, '535 Mission');
        addTower(-122.3921, 37.7866, 0.00056, 0.00056, 195, 38, 'One Rincon Hill');
        addTower(-122.3943, 37.7885, 0.00052, 0.00046, 140, 38, 'Beale Tower');
        addTower(-122.4050, 37.7905, 0.00054, 0.00046, 136, 0, 'Kearny Tower');
        addTower(-122.4044, 37.7938, 0.00054, 0.00044, 128, 0, 'Montgomery North');

        // Procedural surrounding downtown city blocks (clean deterministic grid)
        let seed = 42;
        const rand = () => {
            seed = (seed * 16807) % 2147483647;
            return (seed - 1) / 2147483646;
        };

        for (let gx = -122.411; gx <= -122.3925; gx += 0.00135) {
            for (let gy = 37.7825; gy <= 37.8015; gy += 0.00115) {
                // Skip water east of Embarcadero diagonal
                const waterBoundaryLng = -122.3935 - Math.max(0, (gy - 37.7952) * 0.72);
                if (gx > waterBoundaryLng - 0.0007) continue;
                // Keep Market St corridor clear so the 3D route & Tesla car stay unobstructed
                const marketLatAtGx = 37.7895 + (gx - (-122.4018)) * 0.75;
                if (Math.abs(gy - marketLatAtGx) < 0.00075) continue;

                const distToCore = Math.hypot((gx + 122.399) * 1.1, gy - 37.7918);
                const baseH = distToCore < 0.0045 ? 65 + rand() * 115 : 22 + rand() * 58;
                const w = 0.00042 + rand() * 0.00032;
                const h = 0.00036 + rand() * 0.00028;
                const rot = gy < marketLatAtGx ? 38 : 0;
                addTower(gx, gy, w, h, Math.round(baseH), rot);
            }
        }

        // San Francisco Bay Water Polygon
        const water = {
            type: 'FeatureCollection',
            features: [{
                type: 'Feature',
                properties: {},
                geometry: {
                    type: 'Polygon',
                    coordinates: [[
                        [-122.3922, 37.770],
                        [-122.3880, 37.786],
                        [-122.3928, 37.7956],
                        [-122.3980, 37.8018],
                        [-122.4060, 37.8085],
                        [-122.4220, 37.8105],
                        [-122.4220, 37.8350],
                        [-122.3500, 37.8350],
                        [-122.3500, 37.7700],
                        [-122.3922, 37.770]
                    ]]
                }
            }]
        };

        // Parks
        const parks = {
            type: 'FeatureCollection',
            features: [
                {
                    type: 'Feature',
                    properties: { name: 'Yerba Buena Gardens' },
                    geometry: { type: 'Polygon', coordinates: [makeRectPoly(-122.4024, 37.7852, 0.0018, 0.0014, 38)] }
                },
                {
                    type: 'Feature',
                    properties: { name: 'Embarcadero Plaza' },
                    geometry: { type: 'Polygon', coordinates: [makeRectPoly(-122.3955, 37.7950, 0.0012, 0.0009, 0)] }
                },
                {
                    type: 'Feature',
                    properties: { name: 'Sue Bierman Park' },
                    geometry: { type: 'Polygon', coordinates: [makeRectPoly(-122.3968, 37.7966, 0.0013, 0.0010, 0)] }
                }
            ]
        };

        // Major & Minor SF Downtown Road Network
        const roads = {
            type: 'FeatureCollection',
            features: [
                { type: 'Feature', properties: { cls: 'motorway', name: 'Market St' }, geometry: { type: 'LineString', coordinates: [[-122.4160, 37.7785], [-122.4018, 37.7895], [-122.3941, 37.7952]] } },
                { type: 'Feature', properties: { cls: 'motorway', name: 'The Embarcadero' }, geometry: { type: 'LineString', coordinates: [[-122.3885, 37.7810], [-122.3912, 37.7905], [-122.3934, 37.7960], [-122.3992, 37.8018], [-122.4065, 37.8075]] } },
                { type: 'Feature', properties: { cls: 'motorway', name: 'I-80 Bay Bridge' }, geometry: { type: 'LineString', coordinates: [[-122.4060, 37.7740], [-122.3940, 37.7842], [-122.3760, 37.7980]] } },
                { type: 'Feature', properties: { cls: 'primary', name: 'Mission St' }, geometry: { type: 'LineString', coordinates: [[-122.4140, 37.7770], [-122.3995, 37.7885], [-122.3924, 37.7940]] } },
                { type: 'Feature', properties: { cls: 'primary', name: 'Howard St' }, geometry: { type: 'LineString', coordinates: [[-122.4125, 37.7758], [-122.3978, 37.7873], [-122.3910, 37.7927]] } },
                { type: 'Feature', properties: { cls: 'primary', name: 'Folsom St' }, geometry: { type: 'LineString', coordinates: [[-122.4105, 37.7745], [-122.3962, 37.7859], [-122.3898, 37.7912]] } },
                { type: 'Feature', properties: { cls: 'primary', name: 'California St' }, geometry: { type: 'LineString', coordinates: [[-122.4150, 37.7910], [-122.4018, 37.7928], [-122.3942, 37.7938]] } },
                { type: 'Feature', properties: { cls: 'secondary', name: 'Montgomery St' }, geometry: { type: 'LineString', coordinates: [[-122.4021, 37.7885], [-122.4036, 37.8020]] } },
                { type: 'Feature', properties: { cls: 'secondary', name: 'Sansome St' }, geometry: { type: 'LineString', coordinates: [[-122.4008, 37.7895], [-122.4023, 37.8030]] } },
                { type: 'Feature', properties: { cls: 'secondary', name: 'Battery St' }, geometry: { type: 'LineString', coordinates: [[-122.3996, 37.7905], [-122.4010, 37.8035]] } },
                { type: 'Feature', properties: { cls: 'secondary', name: 'Front St' }, geometry: { type: 'LineString', coordinates: [[-122.3983, 37.7914], [-122.3997, 37.8025]] } },
                { type: 'Feature', properties: { cls: 'secondary', name: 'Fremont St' }, geometry: { type: 'LineString', coordinates: [[-122.3974, 37.7920], [-122.3915, 37.7860]] } },
                { type: 'Feature', properties: { cls: 'secondary', name: 'Beale St' }, geometry: { type: 'LineString', coordinates: [[-122.3961, 37.7930], [-122.3902, 37.7870]] } },
                { type: 'Feature', properties: { cls: 'secondary', name: 'Main St' }, geometry: { type: 'LineString', coordinates: [[-122.3948, 37.7940], [-122.3890, 37.7882]] } },
                { type: 'Feature', properties: { cls: 'secondary', name: 'Pine St' }, geometry: { type: 'LineString', coordinates: [[-122.4140, 37.7900], [-122.3968, 37.7924]] } },
                { type: 'Feature', properties: { cls: 'secondary', name: 'Bush St' }, geometry: { type: 'LineString', coordinates: [[-122.4135, 37.7892], [-122.3982, 37.7913]] } }
            ]
        };

        return {
            buildings: { type: 'FeatureCollection', features: buildings },
            water,
            parks,
            roads
        };
    }

    const LOCAL_3D_CITY = buildLocal3DCityData();

    function getThemePalette(mode) {
        const isDark = mode !== 'tesla-day';
        return isDark
            ? {
                bg: '#080e1a',
                water: '#061932',
                waterEdge: '#1d4ed8',
                park: '#0c2726',
                roadMinor: '#1b2840',
                roadMajor: '#293e63',
                roadMotorway: '#38bdf8',
                roadMotorwayCasing: '#0c2742',
                labelColor: '#cbd5e1',
                labelHalo: '#080c14',
                placeColor: '#f8fafc',
                bldgLow: '#16233a',
                bldgMid: '#213659',
                bldgTall: '#2f4e7e',
                bldgSkyscraper: '#497bb8',
                bldgOpacity: 0.92,
                skyColor: '#040914',
                horizonColor: '#132847'
            }
            : {
                bg: '#edf2f7',
                water: '#bae6fd',
                waterEdge: '#60a5fa',
                park: '#bbf7d0',
                roadMinor: '#ffffff',
                roadMajor: '#f8fafc',
                roadMotorway: '#3b82f6',
                roadMotorwayCasing: '#1d4ed8',
                labelColor: '#1e293b',
                labelHalo: '#ffffff',
                placeColor: '#0f172a',
                bldgLow: '#dce4ef',
                bldgMid: '#cbd5e1',
                bldgTall: '#b3c5dc',
                bldgSkyscraper: '#94b0d4',
                bldgOpacity: 0.90,
                skyColor: '#bfdbfe',
                horizonColor: '#f1f5f9'
            };
    }

    function buildVectorStyle(mode) {
        const isDark = mode === 'tesla-dark';
        const isSat = mode === 'satellite-3d';
        const palette = getThemePalette(mode);

        const sources = {
            'local-water': { type: 'geojson', data: LOCAL_3D_CITY.water },
            'local-parks': { type: 'geojson', data: LOCAL_3D_CITY.parks },
            'local-roads': { type: 'geojson', data: LOCAL_3D_CITY.roads },
            'local-buildings': { type: 'geojson', data: LOCAL_3D_CITY.buildings }
        };

        if (isSat) {
            sources.esriSat = {
                type: 'raster',
                tiles: [
                    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
                ],
                tileSize: 256,
                attribution: 'Esri World Imagery'
            };
        }

        const layers = [
            {
                id: 'background',
                type: 'background',
                paint: { 'background-color': isSat ? '#0c1b1e' : palette.bg }
            },
            {
                id: 'local-parks-fill',
                type: 'fill',
                source: 'local-parks',
                paint: { 'fill-color': isSat ? '#153b2e' : palette.park, 'fill-opacity': 0.85 }
            },
            {
                id: 'local-water-fill',
                type: 'fill',
                source: 'local-water',
                paint: { 'fill-color': isSat ? '#062038' : palette.water }
            },
            {
                id: 'local-water-edge',
                type: 'line',
                source: 'local-water',
                paint: { 'line-color': palette.waterEdge, 'line-width': 2.2, 'line-opacity': 0.55 }
            }
        ];

        if (isSat) {
            layers.push({
                id: 'satellite-imagery',
                type: 'raster',
                source: 'esriSat',
                paint: {
                    'raster-brightness-min': 0.05,
                    'raster-contrast': 0.08,
                    'raster-saturation': 0.14
                }
            });
        }

        // Local 3D-ready road grid (always immediate, zero network latency)
        layers.push(
            {
                id: 'local-road-secondary',
                type: 'line',
                source: 'local-roads',
                filter: ['==', ['get', 'cls'], 'secondary'],
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': isSat ? 'rgba(203,213,225,0.45)' : palette.roadMajor,
                    'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 12, 2, 16, 7, 19, 18]
                }
            },
            {
                id: 'local-road-primary',
                type: 'line',
                source: 'local-roads',
                filter: ['==', ['get', 'cls'], 'primary'],
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': isSat ? 'rgba(56,189,248,0.6)' : (isDark ? '#35507d' : '#dbeafe'),
                    'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 12, 3, 16, 9, 19, 24]
                }
            },
            {
                id: 'local-road-motorway-casing',
                type: 'line',
                source: 'local-roads',
                filter: ['==', ['get', 'cls'], 'motorway'],
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': palette.roadMotorwayCasing,
                    'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 12, 5, 16, 15, 19, 32]
                }
            },
            {
                id: 'local-road-motorway',
                type: 'line',
                source: 'local-roads',
                filter: ['==', ['get', 'cls'], 'motorway'],
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': palette.roadMotorway,
                    'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 12, 3, 16, 10, 19, 22]
                }
            }
        );

        // Local 3D Extruded Skyscrapers (instant 60fps 3D skyline!)
        if (state.buildings3d) {
            layers.push({
                id: 'local-building-3d',
                type: 'fill-extrusion',
                source: 'local-buildings',
                paint: {
                    'fill-extrusion-color': isSat
                        ? [
                            'interpolate', ['linear'],
                            ['get', 'render_height'],
                            0, '#173452',
                            80, '#2a5a8a',
                            220, '#38bdf8'
                        ]
                        : [
                            'interpolate', ['linear'],
                            ['get', 'render_height'],
                            0, palette.bldgLow,
                            55, palette.bldgMid,
                            135, palette.bldgTall,
                            240, palette.bldgSkyscraper
                        ],
                    'fill-extrusion-height': ['get', 'render_height'],
                    'fill-extrusion-base': 0,
                    'fill-extrusion-opacity': isSat ? 0.62 : palette.bldgOpacity,
                    'fill-extrusion-vertical-gradient': true
                }
            });
        }

        return {
            version: 8,
            name: `myTesla-${mode}`,
            glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
            light: {
                anchor: 'viewport',
                color: isDark ? '#7dd3fc' : '#ffffff',
                intensity: isDark ? 0.52 : 0.38,
                position: [1.3, 210, 35]
            },
            sky: {
                'sky-color': isSat ? '#040a18' : palette.skyColor,
                'sky-horizon-blend': 0.65,
                'horizon-color': isSat ? '#0f2848' : palette.horizonColor,
                'horizon-fog-blend': 0.5,
                'fog-color': isSat ? '#091529' : palette.horizonColor,
                'fog-ground-blend': 0.35
            },
            sources,
            layers
        };
    }

    /**
     * Asynchronously upgrades the map with live worldwide OpenFreeMap 3D vector tiles
     * when internet access to tiles.openfreemap.org is available (non-blocking!).
     */
    async function attachLivePlanetTilesIfOnline() {
        const m = state.map;
        if (!m || state.styleId === 'google-earth') return;

        if (livePlanetAvailable === false) return;
        if (livePlanetAvailable === null) {
            try {
                const ctrl = new AbortController();
                const timer = setTimeout(() => ctrl.abort(), 3200);
                const res = await fetch('https://tiles.openfreemap.org/planet', { signal: ctrl.signal });
                clearTimeout(timer);
                livePlanetAvailable = res.ok;
            } catch (_) {
                livePlanetAvailable = false;
                return;
            }
        }
        if (!livePlanetAvailable || !state.map || state.map.getSource('openmaptiles')) return;

        const mode = state.styleId;
        const isDark = mode === 'tesla-dark';
        const isSat = mode === 'satellite-3d';
        const palette = getThemePalette(mode);

        try {
            m.addSource('openmaptiles', {
                type: 'vector',
                url: 'https://tiles.openfreemap.org/planet'
            });

            const beforeRoute = m.getLayer('route-glow') ? 'route-glow' : undefined;

            if (!isSat) {
                m.addLayer({ id: 'om-landuse', type: 'fill', source: 'openmaptiles', 'source-layer': 'landuse', paint: { 'fill-color': palette.bg, 'fill-opacity': 0.5 } }, beforeRoute);
                m.addLayer({ id: 'om-park', type: 'fill', source: 'openmaptiles', 'source-layer': 'park', paint: { 'fill-color': palette.park, 'fill-opacity': 0.72 } }, beforeRoute);
                m.addLayer({ id: 'om-water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water', paint: { 'fill-color': palette.water } }, beforeRoute);
            }

            m.addLayer({
                id: 'om-road-minor', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation',
                filter: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'street']]],
                paint: { 'line-color': isSat ? 'rgba(148,163,184,0.35)' : palette.roadMinor, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 12, 1, 16, 4.5, 19, 14] }
            }, beforeRoute);

            m.addLayer({
                id: 'om-road-major', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation',
                filter: ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'tertiary', 'trunk']]],
                paint: { 'line-color': isSat ? 'rgba(56,189,248,0.6)' : (isDark ? '#334d7a' : '#dbeafe'), 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 10, 1.5, 16, 8, 19, 22] }
            }, beforeRoute);

            m.addLayer({
                id: 'om-road-motorway', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation',
                filter: ['==', ['get', 'class'], 'motorway'],
                paint: { 'line-color': palette.roadMotorway, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 8, 1.4, 15, 7, 19, 20] }
            }, beforeRoute);

            if (state.buildings3d) {
                // Hide local placeholder buildings when live global 3D buildings stream in
                if (m.getLayer('local-building-3d')) {
                    m.setLayoutProperty('local-building-3d', 'visibility', 'none');
                }
                m.addLayer({
                    id: 'building-3d',
                    type: 'fill-extrusion',
                    source: 'openmaptiles',
                    'source-layer': 'building',
                    minzoom: 13.5,
                    filter: ['!', ['has', 'hide_3d']],
                    paint: {
                        'fill-extrusion-color': isSat
                            ? ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 12], 0, 'rgba(30,58,95,0.55)', 60, 'rgba(56,189,248,0.68)', 180, 'rgba(125,211,252,0.8)']
                            : ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 12], 0, palette.bldgLow, 35, palette.bldgMid, 95, palette.bldgTall, 200, palette.bldgSkyscraper],
                        'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13.5, 0, 14.2, ['coalesce', ['get', 'render_height'], 12]],
                        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
                        'fill-extrusion-opacity': isSat ? 0.55 : palette.bldgOpacity,
                        'fill-extrusion-vertical-gradient': true
                    }
                });
            }

            m.addLayer({
                id: 'om-road-labels', type: 'symbol', source: 'openmaptiles', 'source-layer': 'transportation_name', minzoom: 13,
                layout: { 'symbol-placement': 'line', 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']], 'text-font': ['Noto Sans Regular'], 'text-size': 12 },
                paint: { 'text-color': isSat ? '#f8fafc' : palette.labelColor, 'text-halo-color': isSat ? '#020617' : palette.labelHalo, 'text-halo-width': 1.5 }
            });
        } catch (err) {
            console.warn('Live planet tiles attachment skipped:', err);
        }
    }

    /* ========================================================================
     * 2. INITIALIZE MAPLIBRE 3D ENGINE
     * ======================================================================== */
    function initMap() {
        const initialStyle = state.styleId === 'google-earth' && !state.googleApiKey
            ? 'tesla-dark'
            : (state.styleId === 'google-earth' ? 'tesla-dark' : state.styleId);

        updateBodyTheme(initialStyle);

        state.map = new maplibregl.Map({
            container: 'map',
            style: buildVectorStyle(initialStyle),
            center: [state.pos.lng, state.pos.lat],
            zoom: 16.5,
            pitch: state.pitch,
            bearing: state.pos.heading,
            antialias: true,
            maxPitch: 75,
            attributionControl: true
        });

        state.map.on('error', () => {
            // Silently tolerate offline tile/network errors so 3D engine stays rock-solid
        });

        state.map.on('load', () => {
            state.mapReady = true;
            ensureRouteLayers();
            ensureCarMarker();
            attachLivePlanetTilesIfOnline();

            // Re-render route & EV markers if already active
            if (state.route) renderRouteOnMap();
            if (state.evVisible) renderEvMarkers();

            // Check URL params (e.g. ?demo=1 or ?style=satellite-3d)
            const params = new URLSearchParams(window.location.search);
            if (params.get('style')) {
                setMapStyle(params.get('style'));
            }
            if (params.get('ev') === '1') {
                toggleEvLayer(true);
            }
            if (params.get('demo') === '1') {
                startDemoDrive();
            } else {
                // Pre-load scenic 3D route preview in San Francisco on initial boot
                loadRouteTo(DEMO_DESTINATION.lat, DEMO_DESTINATION.lng, DEMO_DESTINATION.name, false);
            }
        });

        state.map.on('style.load', () => {
            ensureRouteLayers();
            if (state.route) renderRouteOnMap();
            attachLivePlanetTilesIfOnline();
        });

        // Unlock chase camera when user drags/zooms manually
        state.map.on('dragstart', () => {
            if (state.cameraLocked) {
                state.cameraLocked = false;
                el.btnRecenter.classList.remove('active');
            }
        });

        // Tap anywhere on the 3D map to drop a destination pin
        state.map.on('click', (e) => {
            closePopovers();
            const { lng, lat } = e.lngLat;
            selectPlace({
                name: 'Pinned 3D Location',
                subtitle: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
                lat,
                lng,
                isEv: false
            });
            reverseGeocode(lat, lng);
        });
    }

    function ensureRouteLayers() {
        const m = state.map;
        if (!m) return;

        if (!m.getSource('route-src')) {
            m.addSource('route-src', {
                type: 'geojson',
                data: { type: 'FeatureCollection', features: [] }
            });
        }

        const beforeId = m.getLayer('building-3d')
            ? 'building-3d'
            : (m.getLayer('local-building-3d') ? 'local-building-3d' : undefined);

        if (!m.getLayer('route-glow')) {
            m.addLayer({
                id: 'route-glow',
                type: 'line',
                source: 'route-src',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': '#38bdf8',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 11, 10, 16, 22, 19, 34],
                    'line-opacity': 0.28,
                    'line-blur': 10
                }
            }, beforeId);
        }

        if (!m.getLayer('route-casing')) {
            m.addLayer({
                id: 'route-casing',
                type: 'line',
                source: 'route-src',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': '#1d4ed8',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 11, 6, 16, 13, 19, 20]
                }
            }, beforeId);
        }

        if (!m.getLayer('route-core')) {
            m.addLayer({
                id: 'route-core',
                type: 'line',
                source: 'route-src',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': '#38bdf8',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3.5, 16, 8, 19, 13]
                }
            }, beforeId);
        }
    }

    function ensureCarMarker() {
        if (state.carMarker || !state.map) return;

        const container = document.createElement('div');
        container.className = 'tesla-car-marker';
        container.innerHTML = `
            <div class="car-headlight-cone"></div>
            <div class="car-aura"></div>
            <svg width="36" height="62" viewBox="0 0 36 62" fill="none" xmlns="http://www.w3.org/2000/svg" style="position:relative;z-index:2;filter:drop-shadow(0 6px 10px rgba(0,0,0,0.65));">
                <!-- Sleek Tesla Top-Down Body -->
                <path d="M9 12 C9 5, 14 2, 18 2 C22 2, 27 5, 27 12 L29 22 C30 28, 30 44, 28 53 C27 58, 23 60, 18 60 C13 60, 9 58, 8 53 C6 44, 6 28, 7 22 Z" fill="#f8fafc" stroke="#38bdf8" stroke-width="1.6"/>
                <!-- Panoramic Windshield & Glass Roof -->
                <path d="M10.5 18 C13 15, 23 15, 25.5 18 L24.5 45 C22 48, 14 48, 11.5 45 Z" fill="#0f172a"/>
                <!-- Glass Roof Reflection -->
                <path d="M13 22 C16 20, 20 20, 23 22 L22 36 C19 37.5, 17 37.5, 14 36 Z" fill="#1e293b" opacity="0.9"/>
                <!-- Headlights -->
                <path d="M10 7.5 L14.5 5.5" stroke="#7dd3fc" stroke-width="2.2" stroke-linecap="round"/>
                <path d="M26 7.5 L21.5 5.5" stroke="#7dd3fc" stroke-width="2.2" stroke-linecap="round"/>
                <!-- Brake / Tail Light Bar -->
                <path d="M10.5 57.5 Q18 59.5 25.5 57.5" stroke="#ef4444" stroke-width="2.4" stroke-linecap="round"/>
            </svg>
        `;

        state.carMarker = new maplibregl.Marker({
            element: container,
            rotationAlignment: 'map',
            pitchAlignment: 'map'
        })
            .setLngLat([state.pos.lng, state.pos.lat])
            .setRotation(state.pos.heading)
            .addTo(state.map);
    }

    /* ========================================================================
     * 3. GOOGLE EARTH PHOTOREALISTIC 3D TILES MODE (gmp-map-3d)
     * ======================================================================== */
    async function activateGoogleEarth3D() {
        if (!state.googleApiKey || state.googleApiKey.trim().length < 10) {
            showToast('Enter your Google Maps 3D API Key in Setup to unlock Google Earth 3D');
            openSettingsModal(true);
            return false;
        }

        el.map.classList.add('hidden');
        el.google3d.classList.remove('hidden');

        try {
            if (!state.googleScriptLoaded) {
                showToast('Loading Google Earth Photorealistic 3D Tiles...');
                await loadGoogleMaps3DScript(state.googleApiKey.trim());
                state.googleScriptLoaded = true;
            }

            const { Map3DElement, Polyline3DElement } = await google.maps.importLibrary('maps3d');

            if (!state.google3dMap) {
                el.google3d.innerHTML = '';
                const map3d = new Map3DElement({
                    center: { lat: state.pos.lat, lng: state.pos.lng, altitude: 25 },
                    tilt: Math.min(72, state.pitch),
                    range: 340,
                    heading: state.pos.heading,
                    mode: 'HYBRID'
                });
                el.google3d.appendChild(map3d);
                state.google3dMap = map3d;
                state.GooglePolyline3D = Polyline3DElement;
            }

            syncGoogleEarthCamera();
            syncGoogleEarthRoute();
            showToast('Google Earth Photorealistic 3D Active');
            return true;
        } catch (err) {
            console.error('Google Earth 3D error:', err);
            showToast('Google Earth 3D key error — falling back to Satellite 3D');
            el.google3d.classList.add('hidden');
            el.map.classList.remove('hidden');
            setMapStyle('satellite-3d');
            return false;
        }
    }

    function loadGoogleMaps3DScript(apiKey) {
        return new Promise((resolve, reject) => {
            if (window.google && window.google.maps && window.google.maps.importLibrary) {
                resolve();
                return;
            }
            const script = document.createElement('script');
            script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=beta&libraries=maps3d`;
            script.async = true;
            script.onload = resolve;
            script.onerror = () => reject(new Error('Failed to load Google Maps 3D API'));
            document.head.appendChild(script);
        });
    }

    function syncGoogleEarthCamera() {
        if (!state.google3dMap || state.styleId !== 'google-earth') return;
        state.google3dMap.center = { lat: state.pos.lat, lng: state.pos.lng, altitude: 18 };
        state.google3dMap.heading = state.pos.heading;
        state.google3dMap.tilt = state.cameraMode === 'top2d' ? 0 : Math.min(72, state.pitch);
        state.google3dMap.range = state.cameraMode === 'top2d' ? 750 : 320;
    }

    function syncGoogleEarthRoute() {
        if (!state.google3dMap || !state.GooglePolyline3D) return;
        if (state.google3dPolyline) {
            state.google3dPolyline.remove();
            state.google3dPolyline = null;
        }
        if (!state.route) return;
        const poly = new state.GooglePolyline3D({
            strokeColor: '#38bdf8',
            outerColor: '#1d4ed8',
            strokeWidth: 8,
            outerWidth: 0.4,
            altitudeMode: 'CLAMP_TO_GROUND',
            drawsOccludedSegments: true,
            coordinates: state.route.coords.map(([lng, lat]) => ({ lat, lng }))
        });
        state.google3dMap.append(poly);
        state.google3dPolyline = poly;
    }

    /* ========================================================================
     * 4. STYLE SWITCHING & CAMERA MODES
     * ======================================================================== */
    function updateBodyTheme(styleId) {
        document.body.classList.toggle('theme-light', styleId === 'tesla-day');
        document.body.classList.toggle('theme-dark', styleId !== 'tesla-day');
    }

    async function setMapStyle(styleId) {
        const labels = {
            'tesla-dark': 'Dark',
            'tesla-day': 'Day',
            'satellite-3d': 'Sat3D',
            'google-earth': 'Earth'
        };

        if (styleId === 'google-earth') {
            state.styleId = 'google-earth';
            const ok = await activateGoogleEarth3D();
            if (!ok) return;
        } else {
            state.styleId = styleId;
            el.google3d.classList.add('hidden');
            el.map.classList.remove('hidden');
            updateBodyTheme(styleId);
            if (state.map) {
                state.map.setStyle(buildVectorStyle(styleId));
            }
        }

        localStorage.setItem('mtvm_style', state.styleId);
        el.styleShortLabel.textContent = labels[state.styleId] || '3D';
        document.querySelectorAll('.style-option').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.style === state.styleId);
        });
        el.stylePopover.classList.add('hidden');
    }

    function cycleCameraMode() {
        const order = ['chase', 'orbit', 'top2d'];
        const nextIdx = (order.indexOf(state.cameraMode) + 1) % order.length;
        state.cameraMode = order[nextIdx];
        state.cameraLocked = true;
        el.btnRecenter.classList.add('active');

        const mapLabels = { chase: '3D', orbit: 'Orbit', top2d: '2D' };
        el.cameraModeLabel.textContent = mapLabels[state.cameraMode];

        if (state.styleId === 'google-earth') {
            syncGoogleEarthCamera();
        } else if (state.map) {
            if (state.cameraMode === 'chase') {
                state.map.easeTo({
                    center: [state.pos.lng, state.pos.lat],
                    zoom: 16.7,
                    pitch: state.pitch,
                    bearing: state.pos.heading,
                    duration: 650
                });
            } else if (state.cameraMode === 'orbit') {
                state.map.easeTo({
                    center: [state.pos.lng, state.pos.lat],
                    zoom: 16.2,
                    pitch: 66,
                    bearing: (state.pos.heading + 35) % 360,
                    duration: 750
                });
            } else {
                state.map.easeTo({
                    center: [state.pos.lng, state.pos.lat],
                    zoom: 15.2,
                    pitch: 0,
                    bearing: 0,
                    duration: 650
                });
            }
        }
        showToast(`Camera: ${state.cameraMode === 'chase' ? '3D Chase View' : state.cameraMode === 'orbit' ? '3D Cinematic Orbit' : '2D North-Up'}`);
    }

    /* ========================================================================
     * 5. ROUTING ENGINE (OSRM + TURN-BY-TURN + VOICE GUIDANCE)
     * ======================================================================== */
    async function loadRouteTo(destLat, destLng, destName, autoStartDemo = false) {
        const startLng = state.pos.lng;
        const startLat = state.pos.lat;
        let routeData = null;

        try {
            const url = `https://router.project-osrm.org/route/v1/driving/${startLng},${startLat};${destLng},${destLat}?overview=full&geometries=geojson&steps=true`;
            const res = await fetch(url);
            if (res.ok) {
                const json = await res.json();
                if (json.routes && json.routes.length > 0) {
                    const r = json.routes[0];
                    const steps = (r.legs[0]?.steps || []).map((s) => ({
                        instruction: formatOsrmStep(s),
                        name: s.name || 'Road',
                        distance: s.distance || 0,
                        maneuver: s.maneuver || { type: 'continue', modifier: 'straight' },
                        location: s.maneuver?.location || [destLng, destLat]
                    }));
                    routeData = {
                        coords: r.geometry.coordinates,
                        totalDist: r.distance,
                        totalDur: r.duration,
                        steps,
                        destName,
                        destLat,
                        destLng
                    };
                }
            }
        } catch (err) {
            console.warn('OSRM routing unavailable, using fallback route', err);
        }

        if (!routeData) {
            // Fallback straight/scenic polyline
            const useFallbackSF = haversineMeters(startLat, startLng, DEFAULT_POS.lat, DEFAULT_POS.lng) < 4000;
            const fb = useFallbackSF ? FALLBACK_DEMO_ROUTE : {
                geometry: { type: 'LineString', coordinates: [[startLng, startLat], [destLng, destLat]] },
                distance: haversineMeters(startLat, startLng, destLat, destLng),
                duration: Math.max(60, haversineMeters(startLat, startLng, destLat, destLng) / 11),
                steps: [
                    { instruction: `Proceed toward ${destName}`, name: destName, distance: haversineMeters(startLat, startLng, destLat, destLng), maneuver: { type: 'depart', modifier: 'straight' }, location: [startLng, startLat] },
                    { instruction: `Arrive at ${destName}`, name: destName, distance: 0, maneuver: { type: 'arrive', modifier: 'straight' }, location: [destLng, destLat] }
                ]
            };
            routeData = {
                coords: fb.geometry.coordinates,
                totalDist: fb.distance,
                totalDur: fb.duration,
                steps: fb.steps,
                destName,
                destLat,
                destLng
            };
        }

        // Precompute cumulative distances along route polyline
        routeData.cumDist = [0];
        for (let i = 1; i < routeData.coords.length; i++) {
            const [lng1, lat1] = routeData.coords[i - 1];
            const [lng2, lat2] = routeData.coords[i];
            routeData.cumDist.push(routeData.cumDist[i - 1] + haversineMeters(lat1, lng1, lat2, lng2));
        }
        routeData.polylineLen = routeData.cumDist[routeData.cumDist.length - 1] || 1;

        state.route = routeData;
        state.activeStepIdx = 0;
        state.lastSpokenStep = -1;
        state.demoProgressMeters = 0;

        el.placeCard.classList.add('hidden');
        renderRouteOnMap();
        renderStepsDrawer();
        updateNavHud(0);
        el.navCard.classList.remove('hidden');
        el.tripBar.classList.remove('hidden');

        if (state.styleId === 'google-earth') syncGoogleEarthRoute();

        if (autoStartDemo) {
            beginDemoLoop();
        } else {
            // Orient camera nicely along initial route heading
            if (routeData.coords.length >= 2) {
                const [lng1, lat1] = routeData.coords[0];
                const [lng2, lat2] = routeData.coords[1];
                const b = computeBearing(lat1, lng1, lat2, lng2);
                state.pos.heading = b;
                updateVehicleVisuals();
            }
            speak(`Route to ${destName} ready. ${formatDistance(routeData.totalDist)}.`);
        }
    }

    function formatOsrmStep(step) {
        const type = step.maneuver?.type || 'continue';
        const mod = step.maneuver?.modifier || '';
        const road = step.name ? ` onto ${step.name}` : '';
        if (type === 'depart') return `Head ${mod || 'forward'}${road}`;
        if (type === 'arrive') return `Arrive at destination`;
        if (type === 'turn') return `Turn ${mod || 'ahead'}${road}`;
        if (type === 'merge') return `Merge ${mod}${road}`;
        if (type === 'roundabout') return `Enter roundabout${road}`;
        if (type === 'fork') return `Keep ${mod}${road}`;
        if (type === 'end of road') return `Turn ${mod}${road}`;
        return `Continue${road}`;
    }

    function renderRouteOnMap() {
        if (!state.map || !state.route) return;
        ensureRouteLayers();

        const src = state.map.getSource('route-src');
        if (src) {
            src.setData({
                type: 'Feature',
                geometry: {
                    type: 'LineString',
                    coordinates: state.route.coords
                }
            });
        }

        if (state.destMarker) state.destMarker.remove();
        const destEl = document.createElement('div');
        destEl.className = 'dest-marker';
        state.destMarker = new maplibregl.Marker({ element: destEl })
            .setLngLat([state.route.destLng, state.route.destLat])
            .addTo(state.map);
    }

    function clearRoute() {
        stopDemoDrive();
        state.route = null;
        el.navCard.classList.add('hidden');
        el.tripBar.classList.add('hidden');
        el.stepsDrawer.classList.add('hidden');
        if (state.destMarker) {
            state.destMarker.remove();
            state.destMarker = null;
        }
        if (state.map && state.map.getSource('route-src')) {
            state.map.getSource('route-src').setData({ type: 'FeatureCollection', features: [] });
        }
        if (state.google3dPolyline) {
            state.google3dPolyline.remove();
            state.google3dPolyline = null;
        }
        setGear('P');
        syncTextOnlyHud({ hasRoute: false });
        showToast('Navigation ended');
    }

    function updateNavHud(traveledMeters) {
        if (!state.route) return;
        const r = state.route;
        const remainingMeters = Math.max(0, r.totalDist - traveledMeters);
        const progressPct = Math.min(100, Math.max(2, (traveledMeters / Math.max(1, r.totalDist)) * 100));
        const ratio = remainingMeters / Math.max(1, r.totalDist);
        const remainingSec = Math.max(0, Math.round(r.totalDur * ratio));

        // Find current step
        let acc = 0;
        let stepIdx = r.steps.length - 1;
        let distToManeuver = remainingMeters;
        for (let i = 0; i < r.steps.length; i++) {
            const stepLen = r.steps[i].distance || 0;
            if (traveledMeters <= acc + stepLen || i === r.steps.length - 1) {
                stepIdx = i;
                distToManeuver = Math.max(0, acc + stepLen - traveledMeters);
                break;
            }
            acc += stepLen;
        }
        state.activeStepIdx = stepIdx;

        const curStep = r.steps[stepIdx] || r.steps[0];
        const nextStep = r.steps[stepIdx + 1];

        el.navDistance.textContent = formatDistance(distToManeuver);
        el.navInstruction.textContent = curStep.instruction;
        el.navNextStep.textContent = nextStep ? `Then: ${nextStep.instruction}` : `Destination: ${r.destName}`;
        el.navIcon.innerHTML = getManeuverSvg(curStep.maneuver?.type, curStep.maneuver?.modifier);

        // Trip bar metrics
        el.tripDestName.textContent = r.destName;
        const mins = Math.max(1, Math.ceil(remainingSec / 60));
        el.tripEta.textContent = remainingMeters < 25 ? 'Arrived' : `${mins} min`;
        el.tripDistance.textContent = formatDistance(remainingMeters);
        const arrivalDate = new Date(Date.now() + remainingSec * 1000);
        el.tripArrival.textContent = `ETA ${arrivalDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
        const estBattery = Math.max(12, Math.round(82 - (remainingMeters / 1609.34) * 0.45));
        el.tripBattery.textContent = `⚡ ${estBattery}%`;
        el.tripProgressFill.style.width = `${progressPct.toFixed(1)}%`;

        // Sync Extra-Large Navigation Text-Only HUD
        syncTextOnlyHud({
            hasRoute: true,
            destName: r.destName,
            iconHtml: getManeuverSvg(curStep.maneuver?.type, curStep.maneuver?.modifier),
            maneuverDist: formatDistance(distToManeuver),
            instruction: curStep.instruction,
            nextStepText: nextStep ? `Then: ${nextStep.instruction}` : `Destination: ${r.destName}`,
            etaText: remainingMeters < 25 ? 'Arrived' : `${mins} min`,
            remDistText: formatDistance(remainingMeters),
            arrivalText: arrivalDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
        });

        // Highlight active step in drawer
        el.stepsList.querySelectorAll('.step-item').forEach((node, idx) => {
            node.classList.toggle('active', idx === stepIdx);
        });

        // Voice announcement on step change (both live GPS driving and demo drive)
        if ((state.demoRunning || state.sourceMode === 'GPS' || state.sourceMode === 'COMPANION') && stepIdx !== state.lastSpokenStep) {
            state.lastSpokenStep = stepIdx;
            speak(`In ${formatDistance(distToManeuver)}, ${curStep.instruction}`);
        }
    }

    function renderStepsDrawer() {
        if (!state.route) return;
        el.stepsList.innerHTML = state.route.steps
            .map((s, idx) => `
                <li class="step-item ${idx === state.activeStepIdx ? 'active' : ''}">
                    <span>${escapeHtml(s.instruction)}</span>
                    <span class="step-item-dist">${formatDistance(s.distance)}</span>
                </li>
            `)
            .join('');
    }

    /* ========================================================================
     * 6. AUTOPILOT 3D DEMO DRIVE SIMULATOR
     * ======================================================================== */
    async function startDemoDrive() {
        if (state.demoRunning) {
            stopDemoDrive();
            return;
        }
        if (!state.route) {
            await loadRouteTo(DEMO_DESTINATION.lat, DEMO_DESTINATION.lng, DEMO_DESTINATION.name, true);
        } else {
            beginDemoLoop();
        }
    }

    function beginDemoLoop() {
        state.demoRunning = true;
        state.cameraLocked = true;
        state.sourceMode = 'DEMO';
        state.demoLastTs = performance.now();
        el.btnDemoQuick.classList.add('running');
        el.demoQuickLabel.textContent = 'Stop';
        el.btnRecenter.classList.add('active');
        setGear('D');
        updateSourceBadge();
        showToast('3D Autopilot Demo Drive Active');

        const stepFrame = (now) => {
            if (!state.demoRunning || !state.route) return;
            const dt = Math.min(0.1, (now - state.demoLastTs) / 1000);
            state.demoLastTs = now;

            // Smooth realistic city speed (26–38 MPH = ~11.6–17 m/s)
            const waveSpeedMps = 13.8 + Math.sin(now * 0.0007) * 2.6;
            state.demoProgressMeters += waveSpeedMps * dt;

            if (state.demoProgressMeters >= state.route.polylineLen) {
                state.demoProgressMeters = 0; // Loop smoothly for continuous showcase
            }

            const sample = samplePolylineAtDistance(state.route.coords, state.route.cumDist, state.demoProgressMeters);
            state.pos.lat = sample.lat;
            state.pos.lng = sample.lng;
            state.pos.heading = lerpAngle(state.pos.heading, sample.bearing, Math.min(1, dt * 4.5));
            state.pos.speedMps = waveSpeedMps;

            updateVehicleVisuals();
            updateNavHud(state.demoProgressMeters);
            state.demoAnimFrame = requestAnimationFrame(stepFrame);
        };

        state.demoAnimFrame = requestAnimationFrame(stepFrame);
    }

    function stopDemoDrive() {
        state.demoRunning = false;
        if (state.demoAnimFrame) {
            cancelAnimationFrame(state.demoAnimFrame);
            state.demoAnimFrame = null;
        }
        state.pos.speedMps = 0;
        el.btnDemoQuick.classList.remove('running');
        el.demoQuickLabel.textContent = 'Demo';
        if (state.sourceMode === 'DEMO') {
            state.sourceMode = 'READY';
            updateSourceBadge();
        }
        updateTelemetryHud();
    }

    /* ========================================================================
     * 7. VEHICLE RENDERING, CAMERA FOLLOW & TELEMETRY HUD
     * ======================================================================== */
    function updateVehicleVisuals() {
        if (state.carMarker) {
            state.carMarker.setLngLat([state.pos.lng, state.pos.lat]);
            state.carMarker.setRotation(state.pos.heading);
        }

        if (state.styleId === 'google-earth') {
            if (state.cameraLocked) syncGoogleEarthCamera();
        } else if (state.map && state.cameraLocked) {
            const speedMph = state.pos.speedMps * 2.23694;
            // Dynamic Tesla speed-based zoom (closer in city, pulls back on highway)
            const dynamicZoom = state.cameraMode === 'top2d'
                ? 15.2
                : Math.max(15.2, Math.min(17.1, 17.0 - (speedMph / 85) * 1.4));

            const bearing = state.cameraMode === 'top2d'
                ? 0
                : state.cameraMode === 'orbit'
                    ? (state.pos.heading + ((performance.now() * 0.008) % 360)) % 360
                    : state.pos.heading;

            state.map.jumpTo({
                center: [state.pos.lng, state.pos.lat],
                zoom: dynamicZoom,
                pitch: state.cameraMode === 'top2d' ? 0 : state.pitch,
                bearing
            });
        }

        updateTelemetryHud();
    }

    function updateTelemetryHud() {
        const isMetric = state.units === 'metric';
        const speedVal = isMetric
            ? Math.round(state.pos.speedMps * 3.6)
            : Math.round(state.pos.speedMps * 2.23694);

        el.speedValue.textContent = String(speedVal);
        el.speedUnit.textContent = isMetric ? 'KM/H' : 'MPH';
        el.speedLimit.textContent = isMetric ? '55' : '35';
        if (el.textHudSpeed) el.textHudSpeed.textContent = String(speedVal);
        if (el.textHudSpeedUnit) el.textHudSpeedUnit.textContent = isMetric ? 'KM/H' : 'MPH';

        const h = ((Math.round(state.pos.heading) % 360) + 360) % 360;
        const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
        el.compassDir.textContent = dirs[Math.round(h / 45) % 8];
        el.compassDeg.textContent = `${h}°`;

        if (!state.demoRunning) {
            setGear(speedVal > 1 ? 'D' : 'P');
        }
    }

    function setGear(gear) {
        state.gear = gear;
        el.gearStrip.querySelectorAll('span').forEach((s) => {
            s.classList.toggle('active', s.dataset.gear === gear);
        });
    }

    function updateSourceBadge() {
        el.sourceDot.className = 'status-dot';
        if (state.sourceMode === 'COMPANION') {
            el.sourceDot.classList.add('companion');
            el.sourceLabel.textContent = 'COMPANION GPS';
        } else if (state.sourceMode === 'DEMO') {
            el.sourceDot.classList.add('demo');
            el.sourceLabel.textContent = 'DEMO 3D FSD';
        } else if (state.sourceMode === 'GPS') {
            el.sourceDot.classList.add('companion');
            el.sourceLabel.textContent = 'LIVE GPS';
        } else {
            el.sourceLabel.textContent = '3D READY';
        }
    }

    /* ========================================================================
     * 8. EV / TESLA SUPERCHARGER FINDER
     * ======================================================================== */
    async function toggleEvLayer(forceState = null) {
        state.evVisible = forceState !== null ? forceState : !state.evVisible;
        el.btnEv.classList.toggle('active', state.evVisible);
        document.querySelector('[data-poi="supercharger"]')?.classList.toggle('active', state.evVisible);

        if (!state.evVisible) {
            clearEvMarkers();
            return;
        }

        renderEvMarkers(CURATED_SUPERCHARGERS);
        showToast('Showing Tesla Superchargers & EV Stations');

        // Also query Overpass API around current map center for live global EV coverage
        try {
            const c = state.map ? state.map.getCenter() : { lat: state.pos.lat, lng: state.pos.lng };
            const query = `[out:json][timeout:6];node["amenity"="charging_station"](around:8000,${c.lat},${c.lng});out body 25;`;
            const res = await fetch('https://overpass-api.de/api/interpreter', {
                method: 'POST',
                body: `data=${encodeURIComponent(query)}`
            });
            if (res.ok) {
                const data = await res.json();
                const liveStations = (data.elements || []).map((n) => {
                    const name = n.tags?.name || n.tags?.operator || 'EV Charging Station';
                    const isTesla = /tesla|supercharger/i.test(`${name} ${n.tags?.network || ''} ${n.tags?.brand || ''}`);
                    return {
                        name: isTesla ? `Tesla Supercharger — ${name.replace(/tesla/ig, '').trim() || 'Station'}` : name,
                        lat: n.lat,
                        lng: n.lon,
                        power: n.tags?.['socket:tesla_supercharger:output'] || (isTesla ? '250 kW V3' : '150 kW DC'),
                        stalls: n.tags?.capacity ? `${n.tags.capacity} stalls` : (isTesla ? '12+ stalls' : 'Fast Charger'),
                        tesla: isTesla
                    };
                });
                if (liveStations.length > 0 && state.evVisible) {
                    renderEvMarkers([...CURATED_SUPERCHARGERS, ...liveStations]);
                }
            }
        } catch (err) {
            // Curated stations already visible
        }
    }

    function clearEvMarkers() {
        state.evMarkers.forEach((m) => m.remove());
        state.evMarkers = [];
    }

    function renderEvMarkers(stations = CURATED_SUPERCHARGERS) {
        clearEvMarkers();
        if (!state.map) return;

        stations.forEach((st) => {
            const node = document.createElement('div');
            node.className = `ev-marker ${st.tesla ? '' : 'non-tesla'}`;
            node.textContent = '⚡';
            node.title = st.name;
            node.addEventListener('click', (ev) => {
                ev.stopPropagation();
                selectPlace({
                    name: st.name,
                    subtitle: `${st.power} • ${st.stalls}`,
                    lat: st.lat,
                    lng: st.lng,
                    isEv: true
                });
            });

            const marker = new maplibregl.Marker({ element: node })
                .setLngLat([st.lng, st.lat])
                .addTo(state.map);
            state.evMarkers.push(marker);
        });
    }

    /* ========================================================================
     * 9. SEARCH & GEOCODING (PHOTON + NOMINATIM)
     * ======================================================================== */
    let searchTimer = null;

    async function performSearch(query) {
        const trimmed = query.trim();
        if (trimmed.length < 2) {
            el.searchResults.classList.add('hidden');
            return;
        }

        const c = state.map ? state.map.getCenter() : { lat: state.pos.lat, lng: state.pos.lng };
        let items = [];

        try {
            const res = await fetch(
                `https://photon.komoot.io/api/?q=${encodeURIComponent(trimmed)}&lat=${c.lat}&lon=${c.lng}&limit=6`
            );
            if (res.ok) {
                const json = await res.json();
                items = (json.features || []).map((f) => {
                    const p = f.properties || {};
                    const streetAddr = [p.housenumber, p.street].filter(Boolean).join(' ');
                    const title = p.name || streetAddr || p.city || trimmed;
                    const parts = [p.name ? streetAddr : '', p.city || p.locality, p.state, p.postcode, p.country].filter(Boolean);
                    return {
                        name: title,
                        subtitle: parts.join(', ') || 'Location',
                        lat: f.geometry.coordinates[1],
                        lng: f.geometry.coordinates[0]
                    };
                });
            }
        } catch (err) {
            console.warn('Photon search error', err);
        }

        // Fallback to OpenStreetMap Nominatim for exact street house numbers
        if (items.length === 0) {
            try {
                const nomRes = await fetch(
                    `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=6&q=${encodeURIComponent(trimmed)}`
                );
                if (nomRes.ok) {
                    const nomJson = await nomRes.json();
                    items = (nomJson || []).map((row) => {
                        const a = row.address || {};
                        const streetAddr = [a.house_number, a.road].filter(Boolean).join(' ');
                        const title = row.name || streetAddr || row.display_name.split(',')[0];
                        return {
                            name: title,
                            subtitle: row.display_name,
                            lat: parseFloat(row.lat),
                            lng: parseFloat(row.lon)
                        };
                    });
                }
            } catch (err) {
                console.warn('Nominatim search error', err);
            }
        }

        if (items.length === 0) {
            el.searchResults.innerHTML = `<div class="search-result-item"><span class="search-result-sub">No matching places found</span></div>`;
        } else {
            el.searchResults.innerHTML = items
                .map((it, i) => `
                    <button class="search-result-item" data-idx="${i}">
                        <span class="search-result-title">${escapeHtml(it.name)}</span>
                        <span class="search-result-sub">${escapeHtml(it.subtitle)}</span>
                    </button>
                `)
                .join('');

            el.searchResults.querySelectorAll('.search-result-item').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const picked = items[Number(btn.dataset.idx)];
                    el.searchResults.classList.add('hidden');
                    el.searchInput.value = picked.name;
                    el.searchClear.classList.remove('hidden');
                    selectPlace({ ...picked, isEv: /charger|tesla/i.test(picked.name) });
                    if (state.map) {
                        state.cameraLocked = false;
                        state.map.flyTo({ center: [picked.lng, picked.lat], zoom: 16.2, pitch: 60, duration: 900 });
                    }
                });
            });
        }
        el.searchResults.classList.remove('hidden');
    }

    async function reverseGeocode(lat, lng) {
        try {
            const res = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}`);
            if (res.ok) {
                const json = await res.json();
                const p = json.features?.[0]?.properties;
                if (p && state.selectedPlace) {
                    const title = p.name || [p.housenumber, p.street].filter(Boolean).join(' ') || 'Pinned Location';
                    const sub = [p.city || p.locality, p.state].filter(Boolean).join(', ') || state.selectedPlace.subtitle;
                    state.selectedPlace.name = title;
                    state.selectedPlace.subtitle = sub;
                    el.placeTitle.textContent = title;
                    el.placeSubtitle.textContent = sub;
                }
            }
        } catch (_) {}
    }

    function selectPlace(place) {
        state.selectedPlace = place;
        el.placeBadge.textContent = place.isEv ? '⚡ EV SUPERCHARGER' : '3D DESTINATION';
        el.placeBadge.classList.toggle('ev', Boolean(place.isEv));
        el.placeTitle.textContent = place.name;
        el.placeSubtitle.textContent = place.subtitle || '';
        el.placeCard.classList.remove('hidden');
    }

    /* ========================================================================
     * 10. LIVE GPS + ANDROID COMPANION SSE STREAM + WEBVIEW BRIDGE
     * ======================================================================== */
    function connectCompanionStream() {
        if (!window.EventSource || window.location.protocol === 'file:') return;
        try {
            const es = new EventSource('/api/events');
            es.addEventListener('telemetry', (ev) => {
                const data = JSON.parse(ev.data);
                applyIncomingTelemetry(data, 'COMPANION');
            });
            es.addEventListener('destination', (ev) => {
                const data = JSON.parse(ev.data);
                if (data.lat && data.lng) {
                    showToast(`Destination from phone: ${data.name || 'Location'}`);
                    loadRouteTo(data.lat, data.lng, data.name || 'Phone Destination', false);
                }
            });
            es.addEventListener('settings', (ev) => {
                const data = JSON.parse(ev.data);
                applyExternalSettings(data);
            });
            es.onerror = () => {
                // Silent retry handled natively by EventSource when connected to companion server
            };
        } catch (_) {}
    }

    function startBrowserGeolocation() {
        if (!navigator.geolocation) return;
        navigator.geolocation.watchPosition(
            (pos) => {
                if (state.demoRunning || state.sourceMode === 'COMPANION') return;
                const { latitude, longitude, speed, heading } = pos.coords;
                applyIncomingTelemetry({
                    lat: latitude,
                    lng: longitude,
                    speedMps: speed || 0,
                    heading: typeof heading === 'number' && !Number.isNaN(heading) ? heading : state.pos.heading
                }, 'GPS');
            },
            () => {},
            { enableHighAccuracy: true, maximumAge: 1500, timeout: 8000 }
        );
    }

    let lastRerouteTs = 0;

    function projectOntoRoute(lat, lng, route) {
        let bestDistToLine = Infinity;
        let bestTraveled = 0;
        const coords = route.coords;
        for (let i = 0; i < coords.length; i++) {
            const [cLng, cLat] = coords[i];
            const d = haversineMeters(lat, lng, cLat, cLng);
            if (d < bestDistToLine) {
                bestDistToLine = d;
                bestTraveled = route.cumDist[i] || 0;
            }
        }
        return { offRouteMeters: bestDistToLine, traveledMeters: bestTraveled };
    }

    function applyIncomingTelemetry(data, source) {
        if (state.demoRunning) return;
        if (typeof data.lat !== 'number' || typeof data.lng !== 'number') return;

        // Ignore bogus 0,0 coordinates
        if (Math.abs(data.lat) < 0.001 && Math.abs(data.lng) < 0.001) return;

        const wasUnfixed = state.sourceMode === 'READY';
        state.sourceMode = source;
        updateSourceBadge();

        // Compute heading from movement if compass/GPS heading isn't moving
        let nextHeading = state.pos.heading;
        if (typeof data.heading === 'number' && data.heading >= 0 && (data.speedMps || 0) > 0.8) {
            nextHeading = data.heading;
        } else if (haversineMeters(state.pos.lat, state.pos.lng, data.lat, data.lng) > 3) {
            nextHeading = computeBearing(state.pos.lat, state.pos.lng, data.lat, data.lng);
        }

        state.pos.lat = data.lat;
        state.pos.lng = data.lng;
        state.pos.speedMps = Math.max(0, data.speedMps || 0);
        state.pos.heading = lerpAngle(state.pos.heading, nextHeading, 0.45);

        // If first real GPS fix lands far from the default SF preview route, clear the SF preview route
        if (wasUnfixed && state.route && state.route.destName === DEMO_DESTINATION.name) {
            if (haversineMeters(data.lat, data.lng, DEMO_DESTINATION.lat, DEMO_DESTINATION.lng) > 50000) {
                clearRoute();
            }
        }

        // Advance active turn-by-turn navigation & auto-reroute when driving live
        if (state.route) {
            const proj = projectOntoRoute(data.lat, data.lng, state.route);
            const distToDest = haversineMeters(data.lat, data.lng, state.route.destLat, state.route.destLng);
            if (distToDest < 30) {
                updateNavHud(state.route.totalDist);
                speak(`You have arrived at ${state.route.destName}`);
                showToast(`Arrived at ${state.route.destName}`);
            } else if (proj.offRouteMeters > 90 && Date.now() - lastRerouteTs > 10000) {
                lastRerouteTs = Date.now();
                showToast('Recalculating 3D route...');
                loadRouteTo(state.route.destLat, state.route.destLng, state.route.destName, false);
            } else {
                updateNavHud(proj.traveledMeters);
            }
        }

        updateVehicleVisuals();
    }

    function applyExternalSettings(cfg) {
        if (!cfg) return;
        if (cfg.units && (cfg.units === 'imperial' || cfg.units === 'metric')) {
            setUnits(cfg.units);
        }
        if (typeof cfg.googleApiKey === 'string' && cfg.googleApiKey.length > 0) {
            state.googleApiKey = cfg.googleApiKey;
            localStorage.setItem('mtvm_google_key', cfg.googleApiKey);
            el.googleApiKeyInput.value = cfg.googleApiKey;
        }
        if (cfg.styleId && cfg.styleId !== state.styleId) {
            setMapStyle(cfg.styleId);
        }
        if (typeof cfg.textOnlyMode === 'boolean' && cfg.textOnlyMode !== state.textOnlyMode) {
            setTextOnlyMode(cfg.textOnlyMode, false);
        }
    }

    // Expose Global JS API for Android WebView & Automation
    window.TeslaVirtualMap = {
        setMapStyle,
        setTextOnlyMode: (enabled) => setTextOnlyMode(Boolean(enabled), false),
        startDemoDrive,
        stopDemoDrive,
        toggleEvLayer,
        cycleCameraMode,
        navigateTo: (lat, lng, name, simulate = false) => loadRouteTo(lat, lng, name || 'Destination', simulate),
        updateTelemetry: (lat, lng, speedMps, heading) => applyIncomingTelemetry({ lat, lng, speedMps, heading }, 'COMPANION'),
        applySettings: applyExternalSettings,
        openSettings: () => openSettingsModal(false)
    };

    /* ========================================================================
     * 11. UI WIRING, VOICE GUIDANCE, SETTINGS & TESLA FULLSCREEN HELPER
     * ======================================================================== */
    function bindEvents() {
        // Search
        el.searchInput.addEventListener('input', () => {
            const val = el.searchInput.value;
            el.searchClear.classList.toggle('hidden', val.length === 0);
            clearTimeout(searchTimer);
            searchTimer = setTimeout(() => performSearch(val), 280);
        });

        el.searchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                clearTimeout(searchTimer);
                performSearch(el.searchInput.value);
            }
        });

        el.searchClear.addEventListener('click', () => {
            el.searchInput.value = '';
            el.searchClear.classList.add('hidden');
            el.searchResults.classList.add('hidden');
        });

        // Quick POI Chips
        document.querySelectorAll('.poi-chip').forEach((chip) => {
            chip.addEventListener('click', () => {
                const poi = chip.dataset.poi;
                if (poi === 'supercharger') {
                    toggleEvLayer();
                } else {
                    el.searchInput.value = poi;
                    el.searchClear.classList.remove('hidden');
                    performSearch(poi);
                }
            });
        });

        // Demo Quick Button
        el.btnDemoQuick.addEventListener('click', startDemoDrive);

        // Right Dock Buttons
        el.btnCameraMode.addEventListener('click', cycleCameraMode);

        el.btnLayers.addEventListener('click', () => {
            el.stylePopover.classList.toggle('hidden');
        });

        document.querySelectorAll('.style-option').forEach((btn) => {
            btn.addEventListener('click', () => setMapStyle(btn.dataset.style));
        });

        el.btnEv.addEventListener('click', () => toggleEvLayer());

        el.btnVoice.addEventListener('click', () => {
            state.voiceEnabled = !state.voiceEnabled;
            localStorage.setItem('mtvm_voice', String(state.voiceEnabled));
            updateVoiceButton();
            showToast(state.voiceEnabled ? 'Voice guidance enabled' : 'Voice guidance muted');
        });

        el.btnRecenter.addEventListener('click', () => {
            state.cameraLocked = true;
            el.btnRecenter.classList.add('active');
            updateVehicleVisuals();
            showToast('Camera locked to vehicle');
        });

        el.btnSettings.addEventListener('click', () => openSettingsModal(false));

        // Trip Bar Buttons
        el.btnSteps.addEventListener('click', () => el.stepsDrawer.classList.toggle('hidden'));
        el.btnCloseSteps.addEventListener('click', () => el.stepsDrawer.classList.add('hidden'));
        el.btnEndTrip.addEventListener('click', clearRoute);

        // Place Card Buttons
        el.btnClosePlace.addEventListener('click', () => el.placeCard.classList.add('hidden'));
        el.btnRoutePlace.addEventListener('click', () => {
            if (!state.selectedPlace) return;
            loadRouteTo(state.selectedPlace.lat, state.selectedPlace.lng, state.selectedPlace.name, false);
        });
        el.btnDemoPlace.addEventListener('click', () => {
            if (!state.selectedPlace) return;
            loadRouteTo(state.selectedPlace.lat, state.selectedPlace.lng, state.selectedPlace.name, true);
        });

        // Settings Modal
        el.btnCloseSettings.addEventListener('click', () => el.settingsModal.classList.add('hidden'));
        el.settingsModal.addEventListener('click', (e) => {
            if (e.target === el.settingsModal) el.settingsModal.classList.add('hidden');
        });

        el.unitToggle.querySelectorAll('button').forEach((btn) => {
            btn.addEventListener('click', () => setUnits(btn.dataset.unit));
        });

        el.pitchSlider.addEventListener('input', () => {
            state.pitch = Number(el.pitchSlider.value);
            el.pitchVal.textContent = `${state.pitch}°`;
            localStorage.setItem('mtvm_pitch', String(state.pitch));
            updateVehicleVisuals();
        });

        el.toggle3dBuildings.addEventListener('change', () => {
            state.buildings3d = el.toggle3dBuildings.checked;
            localStorage.setItem('mtvm_3d_buildings', String(state.buildings3d));
            if (state.styleId !== 'google-earth' && state.map) {
                state.map.setStyle(buildVectorStyle(state.styleId));
            }
        });

        el.toggleTextOnlyMode.addEventListener('change', () => {
            setTextOnlyMode(el.toggleTextOnlyMode.checked, true);
        });

        el.btnTextHudSettings.addEventListener('click', () => openSettingsModal(false));
        el.btnExitTextHud.addEventListener('click', () => setTextOnlyMode(false, true));
        el.btnTextHudMap.addEventListener('click', () => setTextOnlyMode(false, true));
        el.btnTextHudDemo.addEventListener('click', () => startDemoDrive());

        el.btnSaveGkey.addEventListener('click', () => {
            const key = el.googleApiKeyInput.value.trim();
            state.googleApiKey = key;
            localStorage.setItem('mtvm_google_key', key);
            if (window.TeslaAndroidBridge && typeof window.TeslaAndroidBridge.saveGoogleApiKey === 'function') {
                window.TeslaAndroidBridge.saveGoogleApiKey(key);
            }
            el.settingsModal.classList.add('hidden');
            if (key.length >= 10) {
                setMapStyle('google-earth');
            } else {
                showToast('Google Maps 3D API key cleared');
            }
        });

        el.btnTeslaTheater.addEventListener('click', () => {
            const targetUrl = window.location.href;
            window.location.href = `https://www.youtube.com/redirect?q=${encodeURIComponent(targetUrl)}`;
        });

        el.btnBrowserFs.addEventListener('click', () => {
            if (!document.fullscreenElement) {
                document.documentElement.requestFullscreen?.().catch(() => {});
            } else {
                document.exitFullscreen?.().catch(() => {});
            }
            el.settingsModal.classList.add('hidden');
        });
    }

    function openSettingsModal(focusGoogleKey = false) {
        el.stylePopover.classList.add('hidden');
        el.googleApiKeyInput.value = state.googleApiKey;
        el.pitchSlider.value = String(state.pitch);
        el.pitchVal.textContent = `${state.pitch}°`;
        el.toggle3dBuildings.checked = state.buildings3d;
        el.toggleTextOnlyMode.checked = state.textOnlyMode;
        el.settingsModal.classList.remove('hidden');
        if (focusGoogleKey) {
            setTimeout(() => el.googleApiKeyInput.focus(), 100);
        }
    }

    function setTextOnlyMode(enabled, notifyBridge = true) {
        state.textOnlyMode = Boolean(enabled);
        localStorage.setItem('mtvm_text_only_mode', String(state.textOnlyMode));
        document.body.classList.toggle('text-only-mode', state.textOnlyMode);
        el.textOnlyHud.classList.toggle('hidden', !state.textOnlyMode);
        if (el.toggleTextOnlyMode) {
            el.toggleTextOnlyMode.checked = state.textOnlyMode;
        }
        if (state.textOnlyMode) {
            closePopovers();
            syncTextOnlyHud({ hasRoute: Boolean(state.route) });
            if (state.route) updateNavHud(state.demoProgressMeters);
            showToast('Large Navigation Text-Only Mode ON');
        } else {
            showToast('3D Virtual Map View Restored');
            if (state.map) state.map.resize();
        }
        if (notifyBridge && window.TeslaAndroidBridge && typeof window.TeslaAndroidBridge.saveTextOnlyMode === 'function') {
            window.TeslaAndroidBridge.saveTextOnlyMode(state.textOnlyMode);
        }
    }

    function syncTextOnlyHud(info) {
        if (!el.textOnlyHud) return;
        const hasRoute = Boolean(info && info.hasRoute && state.route);
        el.textHudHero.classList.toggle('hidden', !hasRoute);
        el.textHudIdle.classList.toggle('hidden', hasRoute);
        if (!hasRoute) {
            el.textHudDest.textContent = 'NAVIGATION TEXT-ONLY HUD';
            el.textHudEta.textContent = '--';
            el.textHudRemDist.textContent = '--';
            el.textHudArrival.textContent = '--:--';
            return;
        }
        if (info.destName) el.textHudDest.textContent = info.destName.toUpperCase();
        if (info.iconHtml) el.textHudIcon.innerHTML = info.iconHtml;
        if (info.maneuverDist) el.textHudDistance.textContent = info.maneuverDist;
        if (info.instruction) el.textHudInstruction.textContent = info.instruction;
        if (info.nextStepText) el.textHudNext.textContent = info.nextStepText;
        if (info.etaText) el.textHudEta.textContent = info.etaText;
        if (info.remDistText) el.textHudRemDist.textContent = info.remDistText;
        if (info.arrivalText) el.textHudArrival.textContent = info.arrivalText;
    }

    function setUnits(unit) {
        state.units = unit;
        localStorage.setItem('mtvm_units', unit);
        el.unitToggle.querySelectorAll('button').forEach((b) => {
            b.classList.toggle('active', b.dataset.unit === unit);
        });
        updateTelemetryHud();
        if (state.route) updateNavHud(state.demoProgressMeters);
    }

    function updateVoiceButton() {
        el.btnVoice.classList.toggle('active', state.voiceEnabled);
        el.voiceIconOn.classList.toggle('hidden', !state.voiceEnabled);
        el.voiceIconOff.classList.toggle('hidden', state.voiceEnabled);
    }

    function closePopovers() {
        el.stylePopover.classList.add('hidden');
        el.searchResults.classList.add('hidden');
    }

    function speak(text) {
        if (!state.voiceEnabled || !('speechSynthesis' in window)) return;
        try {
            window.speechSynthesis.cancel();
            const utter = new SpeechSynthesisUtterance(text);
            utter.rate = 1.02;
            utter.pitch = 1.0;
            window.speechSynthesis.speak(utter);
        } catch (_) {}
    }

    let toastTimer = null;
    function showToast(msg) {
        el.toast.textContent = msg;
        el.toast.classList.remove('hidden');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => el.toast.classList.add('hidden'), 3000);
    }

    function updateClock() {
        el.clockPill.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }

    /* ========================================================================
     * 12. GEO & MATH UTILITIES
     * ======================================================================== */
    function formatDistance(meters) {
        if (state.units === 'metric') {
            if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
            return `${(meters / 1000).toFixed(1)} km`;
        }
        const feet = meters * 3.28084;
        if (feet < 950) return `${Math.max(50, Math.round(feet / 50) * 50)} ft`;
        return `${(meters / 1609.34).toFixed(1)} mi`;
    }

    function haversineMeters(lat1, lng1, lat2, lng2) {
        const R = 6371000;
        const toRad = (d) => (d * Math.PI) / 180;
        const dLat = toRad(lat2 - lat1);
        const dLng = toRad(lng2 - lng1);
        const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
        return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    function computeBearing(lat1, lng1, lat2, lng2) {
        const toRad = (d) => (d * Math.PI) / 180;
        const toDeg = (r) => (r * 180) / Math.PI;
        const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
        const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
            Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
        return (toDeg(Math.atan2(y, x)) + 360) % 360;
    }

    function lerpAngle(a, b, t) {
        let diff = ((b - a + 540) % 360) - 180;
        return (a + diff * t + 360) % 360;
    }

    function samplePolylineAtDistance(coords, cumDist, dist) {
        if (coords.length < 2) return { lat: DEFAULT_POS.lat, lng: DEFAULT_POS.lng, bearing: 0 };
        for (let i = 1; i < coords.length; i++) {
            if (dist <= cumDist[i] || i === coords.length - 1) {
                const segStart = cumDist[i - 1];
                const segLen = Math.max(0.001, cumDist[i] - segStart);
                const frac = Math.min(1, Math.max(0, (dist - segStart) / segLen));
                const [lng1, lat1] = coords[i - 1];
                const [lng2, lat2] = coords[i];
                return {
                    lng: lng1 + (lng2 - lng1) * frac,
                    lat: lat1 + (lat2 - lat1) * frac,
                    bearing: computeBearing(lat1, lng1, lat2, lng2)
                };
            }
        }
        return { lat: coords[0][1], lng: coords[0][0], bearing: 0 };
    }

    function getManeuverSvg(type, modifier) {
        if (type === 'arrive') {
            return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>`;
        }
        if (/left/i.test(modifier || '')) {
            return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M16 20V11a3 3 0 0 0-3-3H6"/><polyline points="10 4 6 8 10 12"/></svg>`;
        }
        if (/right/i.test(modifier || '')) {
            return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 20V11a3 3 0 0 1 3-3h7"/><polyline points="14 4 18 8 14 12"/></svg>`;
        }
        return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="20" x2="12" y2="5"/><polyline points="7 10 12 5 17 10"/></svg>`;
    }

    function escapeHtml(str) {
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    /* ========================================================================
     * 13. BOOTSTRAP
     * ======================================================================== */
    function boot() {
        updateClock();
        setInterval(updateClock, 15000);
        updateVoiceButton();
        setUnits(state.units);
        updateSourceBadge();
        bindEvents();
        if (state.textOnlyMode) {
            setTextOnlyMode(true, false);
        }
        initMap();
        connectCompanionStream();
        startBrowserGeolocation();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();
