/* ============================================================================
 * myTesla Virtual Map 3D — Waze-Style Multi-Stop 3D Navigation Engine
 * Features:
 *  - Waze-inspired 3D Night/Day vector maps, Satellite 3D & Google Earth 3D
 *  - Full Multi-Stop Route Planner: Start, multiple in-between Stops, End
 *  - Touch + Mouse Drag-to-Reorder, Inline Edit & Remove for every stop
 *  - Automatic Parked Location detection & persistence as default Start
 *  - Navigation History with Date, Time, Start/Stops/Destination & 1-Tap Re-Run
 *  - Extra-Large Navigation Text-Only HUD toggleable in Settings
 * ============================================================================ */

(() => {
    'use strict';

    const DEFAULT_POS = { lat: 37.7895, lng: -122.4018, heading: 46, speedMps: 0 };

    const DEFAULT_PARKED = {
        name: 'Parked • Market St & 2nd St',
        subtitle: '525 Market St, San Francisco, CA',
        lat: 37.7895,
        lng: -122.4018,
        parkedAt: Date.now()
    };

    const DEMO_MID_STOP = {
        name: 'Tesla Supercharger — Embarcadero Center',
        subtitle: '250 kW V3 • 4 Embarcadero Ctr, San Francisco, CA',
        lat: 37.7946,
        lng: -122.3995
    };

    const DEMO_DESTINATION = {
        name: 'Ferry Building Marketplace',
        subtitle: '1 Ferry Building, San Francisco, CA',
        lat: 37.7955,
        lng: -122.3937
    };

    // Quick offline/instant recognizable SF places for fallback search if offline
    const QUICK_PLACES = [
        { name: 'Ferry Building Marketplace', subtitle: '1 Ferry Building, San Francisco, CA', lat: 37.7955, lng: -122.3937 },
        { name: 'Salesforce Tower', subtitle: '415 Mission St, San Francisco, CA', lat: 37.7897, lng: -122.3969 },
        { name: 'Transamerica Pyramid', subtitle: '600 Montgomery St, San Francisco, CA', lat: 37.7952, lng: -122.4027 },
        { name: 'Tesla Supercharger — Embarcadero Center', subtitle: '250 kW V3 • 12 stalls • San Francisco, CA', lat: 37.7946, lng: -122.3995 },
        { name: 'Tesla Supercharger — Market St', subtitle: '250 kW V3 • 16 stalls • San Francisco, CA', lat: 37.7866, lng: -122.4052 },
        { name: 'Tesla Supercharger — SOMA Harrison St', subtitle: '325 kW V4 • 24 stalls • San Francisco, CA', lat: 37.7798, lng: -122.3976 },
        { name: 'Golden Gate Bridge Vista', subtitle: 'Golden Gate Bridge, San Francisco, CA', lat: 37.8199, lng: -122.4783 },
        { name: 'Union Square', subtitle: '333 Post St, San Francisco, CA', lat: 37.7880, lng: -122.4075 },
        { name: 'Fisherman\'s Wharf', subtitle: 'Jefferson St, San Francisco, CA', lat: 37.8080, lng: -122.4177 },
        { name: 'Chase Center — Mission Bay', subtitle: '1 Warriors Way, San Francisco, CA', lat: 37.7680, lng: -122.3877 }
    ];

    const CURATED_SUPERCHARGERS = [
        { name: 'Tesla Supercharger — San Francisco Market St', lat: 37.7866, lng: -122.4052, power: '250 kW V3', stalls: '16 stalls', tesla: true },
        { name: 'Tesla Supercharger — Embarcadero Center', lat: 37.7946, lng: -122.3995, power: '250 kW V3', stalls: '12 stalls', tesla: true },
        { name: 'Tesla Supercharger — Fisherman\'s Wharf', lat: 37.8065, lng: -122.4163, power: '250 kW V3', stalls: '20 stalls', tesla: true },
        { name: 'Tesla Supercharger — SOMA Harrison St', lat: 37.7798, lng: -122.3976, power: '325 kW V4', stalls: '24 stalls', tesla: true },
        { name: 'Tesla Supercharger — Mission Bay', lat: 37.7702, lng: -122.3915, power: '250 kW V3', stalls: '18 stalls', tesla: true },
        { name: 'Tesla Supercharger — Daly City', lat: 37.6879, lng: -122.4702, power: '250 kW V3', stalls: '20 stalls', tesla: true },
        { name: 'Tesla Supercharger — Palo Alto Town & Country', lat: 37.4383, lng: -122.1591, power: '250 kW V3', stalls: '16 stalls', tesla: true }
    ];

    function loadJsonStorage(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : fallback;
        } catch (_) {
            return fallback;
        }
    }

    function saveJsonStorage(key, val) {
        try {
            localStorage.setItem(key, JSON.stringify(val));
        } catch (_) {}
    }

    function genStopId() {
        return `stop_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    }

    // Load saved Parked Location (always defaults Start on launch!)
    const initialParked = loadJsonStorage('mtvm_parked_location', DEFAULT_PARKED);

    // Load Navigation History (seed 2 clean initial examples on first ever run)
    function loadInitialHistory() {
        const stored = loadJsonStorage('mtvm_nav_history', null);
        if (Array.isArray(stored)) return stored;
        const now = Date.now();
        const seeded = [
            {
                id: 'hist_seed_1',
                timestamp: now - 1000 * 60 * 95,
                distance: 2150,
                duration: 320,
                stops: [
                    { name: 'Parked • Market St & 2nd St', subtitle: '525 Market St, San Francisco, CA', lat: 37.7895, lng: -122.4018 },
                    { name: 'Tesla Supercharger — Embarcadero Center', subtitle: '250 kW V3 • San Francisco, CA', lat: 37.7946, lng: -122.3995 },
                    { name: 'Ferry Building Marketplace', subtitle: '1 Ferry Building, San Francisco, CA', lat: 37.7955, lng: -122.3937 }
                ]
            },
            {
                id: 'hist_seed_2',
                timestamp: now - 1000 * 60 * 60 * 18,
                distance: 8450,
                duration: 1080,
                stops: [
                    { name: 'Parked • Market St & 2nd St', subtitle: '525 Market St, San Francisco, CA', lat: 37.7895, lng: -122.4018 },
                    { name: 'Golden Gate Bridge Vista', subtitle: 'San Francisco, CA', lat: 37.8199, lng: -122.4783 }
                ]
            }
        ];
        saveJsonStorage('mtvm_nav_history', seeded);
        return seeded;
    }

    // Application State
    const state = {
        styleId: localStorage.getItem('mtvm_style') || 'tesla-dark',
        units: localStorage.getItem('mtvm_units') || 'imperial',
        pitch: Number(localStorage.getItem('mtvm_pitch') || 64),
        buildings3d: localStorage.getItem('mtvm_3d_buildings') !== 'false',
        textOnlyMode: localStorage.getItem('mtvm_text_only_mode') === 'true',
        voiceEnabled: localStorage.getItem('mtvm_voice') !== 'false',
        googleApiKey: localStorage.getItem('mtvm_google_key') || '',
        cameraMode: 'chase',
        cameraLocked: true,
        evVisible: false,

        // Vehicle & Auto-Parking State
        pos: {
            lat: initialParked.lat,
            lng: initialParked.lng,
            heading: DEFAULT_POS.heading,
            speedMps: 0
        },
        parkedLocation: initialParked,
        wasDriving: false,
        stationarySinceMs: 0,
        sourceMode: 'READY',
        gear: 'P',

        // Multi-Stop Planner State (Always starts with user's Parked Location!)
        stops: [
            {
                id: genStopId(),
                name: initialParked.name,
                subtitle: initialParked.subtitle,
                lat: initialParked.lat,
                lng: initialParked.lng,
                isParkedStart: true
            },
            {
                id: genStopId(),
                name: DEMO_MID_STOP.name,
                subtitle: DEMO_MID_STOP.subtitle,
                lat: DEMO_MID_STOP.lat,
                lng: DEMO_MID_STOP.lng
            },
            {
                id: genStopId(),
                name: DEMO_DESTINATION.name,
                subtitle: DEMO_DESTINATION.subtitle,
                lat: DEMO_DESTINATION.lat,
                lng: DEMO_DESTINATION.lng
            }
        ],
        editingStopId: null,
        history: loadInitialHistory(),

        // Active Route State
        route: null, // { coords, cumDist, polylineLen, totalDist, totalDur, steps, stops, destName }
        activeStepIdx: 0,
        lastSpokenStep: -1,
        selectedPlace: null,

        // Demo Simulation State
        demoRunning: false,
        demoProgressMeters: 0,
        demoLastTs: 0,
        demoAnimFrame: null,

        // Map & Markers
        map: null,
        mapReady: false,
        carMarker: null,
        parkedMarker: null,
        stopMarkers: [],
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
        navStopPill: document.getElementById('nav-stop-pill'),
        navInstruction: document.getElementById('nav-instruction'),
        navNextStep: document.getElementById('nav-next-step'),
        searchInput: document.getElementById('search-input'),
        searchClear: document.getElementById('search-clear'),
        searchResults: document.getElementById('search-results'),
        btnOpenPlannerTop: document.getElementById('btn-open-planner-top'),
        chipPlannerQuick: document.getElementById('chip-planner-quick'),
        chipHistoryQuick: document.getElementById('chip-history-quick'),
        btnDemoQuick: document.getElementById('btn-demo-quick'),
        demoQuickLabel: document.getElementById('demo-quick-label'),
        parkedPillText: document.getElementById('parked-pill-text'),
        sourceDot: document.getElementById('source-dot'),
        sourceLabel: document.getElementById('source-label'),
        clockPill: document.getElementById('clock-pill'),
        btnPlanner: document.getElementById('btn-planner'),
        btnHistory: document.getElementById('btn-history'),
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
        tripStopsBadge: document.getElementById('trip-stops-badge'),
        tripEta: document.getElementById('trip-eta'),
        tripDistance: document.getElementById('trip-distance'),
        tripArrival: document.getElementById('trip-arrival'),
        tripBattery: document.getElementById('trip-battery'),
        tripProgressFill: document.getElementById('trip-progress-fill'),
        btnTripEdit: document.getElementById('btn-trip-edit'),
        btnSteps: document.getElementById('btn-steps'),
        btnEndTrip: document.getElementById('btn-end-trip'),
        // Planner Modal
        plannerDrawer: document.getElementById('planner-drawer'),
        btnClosePlanner: document.getElementById('btn-close-planner'),
        parkedBannerAddr: document.getElementById('parked-banner-addr'),
        btnSaveParkedNow: document.getElementById('btn-save-parked-now'),
        stopsList: document.getElementById('stops-list'),
        plannerAutocomplete: document.getElementById('planner-autocomplete'),
        btnAddStop: document.getElementById('btn-add-stop'),
        btnReverseStops: document.getElementById('btn-reverse-stops'),
        btnResetParkedStart: document.getElementById('btn-reset-parked-start'),
        btnPlannerGo: document.getElementById('btn-planner-go'),
        btnPlannerDemo: document.getElementById('btn-planner-demo'),
        // History Modal
        historyDrawer: document.getElementById('history-drawer'),
        btnCloseHistory: document.getElementById('btn-close-history'),
        btnClearHistory: document.getElementById('btn-clear-history'),
        historySearch: document.getElementById('history-search'),
        historyList: document.getElementById('history-list'),
        // Steps & Place
        stepsDrawer: document.getElementById('steps-drawer'),
        stepsList: document.getElementById('steps-list'),
        btnCloseSteps: document.getElementById('btn-close-steps'),
        placeCard: document.getElementById('place-card'),
        placeBadge: document.getElementById('place-badge'),
        placeTitle: document.getElementById('place-title'),
        placeSubtitle: document.getElementById('place-subtitle'),
        btnClosePlace: document.getElementById('btn-close-place'),
        btnRoutePlace: document.getElementById('btn-route-place'),
        btnAddPlaceStop: document.getElementById('btn-add-place-stop'),
        btnDemoPlace: document.getElementById('btn-demo-place'),
        // Settings & Text-Only HUD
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
        btnTextHudPlanner: document.getElementById('btn-text-hud-planner'),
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
     * 1. BUILT-IN HIGH-DETAIL 3D CITY + WAZE NIGHT/DAY PALETTE + GLOBAL TILES
     * ======================================================================== */
    let livePlanetAvailable = null;

    function makeRectPoly(cx, cy, wDeg, hDeg, angleDeg = 0) {
        const rad = (angleDeg * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const hw = wDeg / 2;
        const hh = hDeg / 2;
        return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh], [-hw, -hh]].map(([dx, dy]) => [
            cx + dx * cos - dy * sin,
            cy + dx * sin + dy * cos
        ]);
    }

    function buildLocal3DCityData() {
        const buildings = [];
        const addTower = (lng, lat, w, h, height, angle = 0) => {
            buildings.push({
                type: 'Feature',
                properties: { render_height: height, render_min_height: 0 },
                geometry: { type: 'Polygon', coordinates: [makeRectPoly(lng, lat, w, h, angle)] }
            });
        };

        // Iconic San Francisco Financial District & SOMA Towers
        addTower(-122.3969, 37.7897, 0.00058, 0.00058, 326, 38);
        addTower(-122.3956, 37.7896, 0.00048, 0.00044, 244, 38);
        addTower(-122.4038, 37.7923, 0.00062, 0.00048, 237, 0);
        addTower(-122.4027, 37.7952, 0.00050, 0.00050, 260, 0);
        addTower(-122.3961, 37.7905, 0.00050, 0.00046, 197, 38);
        addTower(-122.3988, 37.7949, 0.00068, 0.00042, 173, 0);
        addTower(-122.3976, 37.7950, 0.00068, 0.00042, 173, 0);
        addTower(-122.3964, 37.7952, 0.00068, 0.00042, 173, 0);
        addTower(-122.3951, 37.7953, 0.00068, 0.00044, 174, 0);
        addTower(-122.3999, 37.7918, 0.00058, 0.00046, 183, 0);
        addTower(-122.4008, 37.7908, 0.00056, 0.00048, 170, 0);
        addTower(-122.3994, 37.7902, 0.00055, 0.00045, 165, 38);
        addTower(-122.3979, 37.7914, 0.00054, 0.00044, 162, 38);
        addTower(-122.3968, 37.7924, 0.00054, 0.00046, 155, 38);
        addTower(-122.3948, 37.7932, 0.00060, 0.00045, 138, 38);
        addTower(-122.3936, 37.7955, 0.00032, 0.00145, 32, 38);
        addTower(-122.3934, 37.7955, 0.00018, 0.00018, 76, 38);
        addTower(-122.4030, 37.7888, 0.00055, 0.00046, 148, 38);
        addTower(-122.4017, 37.7878, 0.00052, 0.00044, 154, 38);
        addTower(-122.3984, 37.7885, 0.00058, 0.00044, 168, 38);
        addTower(-122.3921, 37.7866, 0.00056, 0.00056, 195, 38);
        addTower(-122.3943, 37.7885, 0.00052, 0.00046, 140, 38);

        let seed = 42;
        const rand = () => {
            seed = (seed * 16807) % 2147483647;
            return (seed - 1) / 2147483646;
        };

        for (let gx = -122.411; gx <= -122.3925; gx += 0.00135) {
            for (let gy = 37.7825; gy <= 37.8015; gy += 0.00115) {
                const waterBoundaryLng = -122.3935 - Math.max(0, (gy - 37.7952) * 0.72);
                if (gx > waterBoundaryLng - 0.0007) continue;
                const marketLatAtGx = 37.7895 + (gx - (-122.4018)) * 0.75;
                if (Math.abs(gy - marketLatAtGx) < 0.00075) continue;
                const distToCore = Math.hypot((gx + 122.399) * 1.1, gy - 37.7918);
                const baseH = distToCore < 0.0045 ? 65 + rand() * 115 : 22 + rand() * 58;
                addTower(gx, gy, 0.00042 + rand() * 0.00032, 0.00036 + rand() * 0.00028, Math.round(baseH), gy < marketLatAtGx ? 38 : 0);
            }
        }

        const water = {
            type: 'FeatureCollection',
            features: [{
                type: 'Feature',
                properties: {},
                geometry: {
                    type: 'Polygon',
                    coordinates: [[
                        [-122.3922, 37.770], [-122.3880, 37.786], [-122.3928, 37.7956],
                        [-122.3980, 37.8018], [-122.4060, 37.8085], [-122.4220, 37.8105],
                        [-122.4220, 37.8350], [-122.3500, 37.8350], [-122.3500, 37.7700], [-122.3922, 37.770]
                    ]]
                }
            }]
        };

        const parks = {
            type: 'FeatureCollection',
            features: [
                { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [makeRectPoly(-122.4024, 37.7852, 0.0018, 0.0014, 38)] } },
                { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [makeRectPoly(-122.3955, 37.7950, 0.0012, 0.0009, 0)] } },
                { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [makeRectPoly(-122.3968, 37.7966, 0.0013, 0.0010, 0)] } }
            ]
        };

        const roads = {
            type: 'FeatureCollection',
            features: [
                { type: 'Feature', properties: { cls: 'motorway' }, geometry: { type: 'LineString', coordinates: [[-122.4160, 37.7785], [-122.4018, 37.7895], [-122.3941, 37.7952]] } },
                { type: 'Feature', properties: { cls: 'motorway' }, geometry: { type: 'LineString', coordinates: [[-122.3885, 37.7810], [-122.3912, 37.7905], [-122.3934, 37.7960], [-122.3992, 37.8018], [-122.4065, 37.8075]] } },
                { type: 'Feature', properties: { cls: 'motorway' }, geometry: { type: 'LineString', coordinates: [[-122.4060, 37.7740], [-122.3940, 37.7842], [-122.3760, 37.7980]] } },
                { type: 'Feature', properties: { cls: 'primary' }, geometry: { type: 'LineString', coordinates: [[-122.4140, 37.7770], [-122.3995, 37.7885], [-122.3924, 37.7940]] } },
                { type: 'Feature', properties: { cls: 'primary' }, geometry: { type: 'LineString', coordinates: [[-122.4125, 37.7758], [-122.3978, 37.7873], [-122.3910, 37.7927]] } },
                { type: 'Feature', properties: { cls: 'primary' }, geometry: { type: 'LineString', coordinates: [[-122.4150, 37.7910], [-122.4018, 37.7928], [-122.3942, 37.7938]] } },
                { type: 'Feature', properties: { cls: 'secondary' }, geometry: { type: 'LineString', coordinates: [[-122.4021, 37.7885], [-122.4036, 37.8020]] } },
                { type: 'Feature', properties: { cls: 'secondary' }, geometry: { type: 'LineString', coordinates: [[-122.4008, 37.7895], [-122.4023, 37.8030]] } },
                { type: 'Feature', properties: { cls: 'secondary' }, geometry: { type: 'LineString', coordinates: [[-122.3996, 37.7905], [-122.4010, 37.8035]] } },
                { type: 'Feature', properties: { cls: 'secondary' }, geometry: { type: 'LineString', coordinates: [[-122.3983, 37.7914], [-122.3997, 37.8025]] } },
                { type: 'Feature', properties: { cls: 'secondary' }, geometry: { type: 'LineString', coordinates: [[-122.3974, 37.7920], [-122.3915, 37.7860]] } },
                { type: 'Feature', properties: { cls: 'secondary' }, geometry: { type: 'LineString', coordinates: [[-122.3961, 37.7930], [-122.3902, 37.7870]] } },
                { type: 'Feature', properties: { cls: 'secondary' }, geometry: { type: 'LineString', coordinates: [[-122.3948, 37.7940], [-122.3890, 37.7882]] } }
            ]
        };

        return { buildings: { type: 'FeatureCollection', features: buildings }, water, parks, roads };
    }

    const LOCAL_3D_CITY = buildLocal3DCityData();

    // Waze Night & Day Color Palettes
    function getThemePalette(mode) {
        const isDark = mode !== 'tesla-day';
        return isDark
            ? {
                bg: '#131926',
                water: '#0c2744',
                waterEdge: '#33ccff',
                park: '#12342c',
                roadMinor: '#263147',
                roadMajor: '#354463',
                roadPrimary: '#455a85',
                roadMotorway: '#33ccff',
                roadMotorwayCasing: '#134e6f',
                labelColor: '#e2e8f0',
                labelHalo: '#111622',
                bldgLow: '#1d273c',
                bldgMid: '#283858',
                bldgTall: '#374e7a',
                bldgSkyscraper: '#5072b0',
                bldgOpacity: 0.90,
                skyColor: '#0b101d',
                horizonColor: '#1d2d4e'
            }
            : {
                bg: '#f2f4f8',
                water: '#8ee3ff',
                waterEdge: '#38bdf8',
                park: '#c6f6d5',
                roadMinor: '#ffffff',
                roadMajor: '#ffffff',
                roadPrimary: '#fef08a',
                roadMotorway: '#33ccff',
                roadMotorwayCasing: '#0284c7',
                labelColor: '#1e293b',
                labelHalo: '#ffffff',
                bldgLow: '#e2e8f0',
                bldgMid: '#cbd5e1',
                bldgTall: '#b4c6dd',
                bldgSkyscraper: '#94aed0',
                bldgOpacity: 0.88,
                skyColor: '#bae6fd',
                horizonColor: '#f8fafc'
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
                tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
                tileSize: 256,
                attribution: 'Esri World Imagery'
            };
        }

        const layers = [
            { id: 'background', type: 'background', paint: { 'background-color': isSat ? '#0c1b1e' : palette.bg } },
            { id: 'local-parks-fill', type: 'fill', source: 'local-parks', paint: { 'fill-color': isSat ? '#153b2e' : palette.park, 'fill-opacity': 0.88 } },
            { id: 'local-water-fill', type: 'fill', source: 'local-water', paint: { 'fill-color': isSat ? '#062038' : palette.water } },
            { id: 'local-water-edge', type: 'line', source: 'local-water', paint: { 'line-color': palette.waterEdge, 'line-width': 2.5, 'line-opacity': 0.6 } }
        ];

        if (isSat) {
            layers.push({ id: 'satellite-imagery', type: 'raster', source: 'esriSat', paint: { 'raster-contrast': 0.08, 'raster-saturation': 0.14 } });
        }

        layers.push(
            {
                id: 'local-road-secondary', type: 'line', source: 'local-roads', filter: ['==', ['get', 'cls'], 'secondary'],
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: { 'line-color': isSat ? 'rgba(203,213,225,0.45)' : palette.roadMajor, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 12, 2.5, 16, 8, 19, 20] }
            },
            {
                id: 'local-road-primary', type: 'line', source: 'local-roads', filter: ['==', ['get', 'cls'], 'primary'],
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: { 'line-color': isSat ? 'rgba(51,204,255,0.65)' : palette.roadPrimary, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 12, 3.5, 16, 10, 19, 26] }
            },
            {
                id: 'local-road-motorway-casing', type: 'line', source: 'local-roads', filter: ['==', ['get', 'cls'], 'motorway'],
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: { 'line-color': palette.roadMotorwayCasing, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 12, 6, 16, 16, 19, 34] }
            },
            {
                id: 'local-road-motorway', type: 'line', source: 'local-roads', filter: ['==', ['get', 'cls'], 'motorway'],
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: { 'line-color': palette.roadMotorway, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 12, 3.5, 16, 11, 19, 24] }
            }
        );

        if (state.buildings3d) {
            layers.push({
                id: 'local-building-3d',
                type: 'fill-extrusion',
                source: 'local-buildings',
                paint: {
                    'fill-extrusion-color': isSat
                        ? ['interpolate', ['linear'], ['get', 'render_height'], 0, '#173452', 80, '#2a5a8a', 220, '#33ccff']
                        : ['interpolate', ['linear'], ['get', 'render_height'], 0, palette.bldgLow, 55, palette.bldgMid, 135, palette.bldgTall, 240, palette.bldgSkyscraper],
                    'fill-extrusion-height': ['get', 'render_height'],
                    'fill-extrusion-base': 0,
                    'fill-extrusion-opacity': isSat ? 0.6 : palette.bldgOpacity,
                    'fill-extrusion-vertical-gradient': true
                }
            });
        }

        return {
            version: 8,
            name: `myTesla-Waze-${mode}`,
            glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
            light: { anchor: 'viewport', color: isDark ? '#bae6fd' : '#ffffff', intensity: isDark ? 0.5 : 0.36, position: [1.3, 210, 35] },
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
        const isSat = mode === 'satellite-3d';
        const palette = getThemePalette(mode);
        try {
            m.addSource('openmaptiles', { type: 'vector', url: 'https://tiles.openfreemap.org/planet' });
            const beforeRoute = m.getLayer('route-glow') ? 'route-glow' : undefined;
            if (!isSat) {
                m.addLayer({ id: 'om-landuse', type: 'fill', source: 'openmaptiles', 'source-layer': 'landuse', paint: { 'fill-color': palette.bg, 'fill-opacity': 0.5 } }, beforeRoute);
                m.addLayer({ id: 'om-park', type: 'fill', source: 'openmaptiles', 'source-layer': 'park', paint: { 'fill-color': palette.park, 'fill-opacity': 0.78 } }, beforeRoute);
                m.addLayer({ id: 'om-water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water', paint: { 'fill-color': palette.water } }, beforeRoute);
            }
            m.addLayer({
                id: 'om-road-minor', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation',
                filter: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'street']]],
                paint: { 'line-color': isSat ? 'rgba(148,163,184,0.35)' : palette.roadMinor, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 12, 1.2, 16, 5, 19, 15] }
            }, beforeRoute);
            m.addLayer({
                id: 'om-road-major', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation',
                filter: ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'tertiary', 'trunk']]],
                paint: { 'line-color': isSat ? 'rgba(51,204,255,0.65)' : palette.roadPrimary, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 10, 1.8, 16, 9, 19, 24] }
            }, beforeRoute);
            m.addLayer({
                id: 'om-road-motorway', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation',
                filter: ['==', ['get', 'class'], 'motorway'],
                paint: { 'line-color': palette.roadMotorway, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 8, 1.6, 15, 8, 19, 22] }
            }, beforeRoute);

            if (state.buildings3d) {
                if (m.getLayer('local-building-3d')) m.setLayoutProperty('local-building-3d', 'visibility', 'none');
                m.addLayer({
                    id: 'building-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building',
                    minzoom: 13.5, filter: ['!', ['has', 'hide_3d']],
                    paint: {
                        'fill-extrusion-color': isSat
                            ? ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 12], 0, 'rgba(30,58,95,0.55)', 60, 'rgba(51,204,255,0.68)', 180, 'rgba(125,211,252,0.8)']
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
                layout: { 'symbol-placement': 'line', 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']], 'text-font': ['Noto Sans Regular'], 'text-size': 12.5 },
                paint: { 'text-color': isSat ? '#f8fafc' : palette.labelColor, 'text-halo-color': isSat ? '#020617' : palette.labelHalo, 'text-halo-width': 1.6 }
            });
        } catch (_) {}
    }

    /* ========================================================================
     * 2. INITIALIZE MAPLIBRE 3D ENGINE & WAZE PURPLE ROUTE RIBBON
     * ======================================================================== */
    function initMap() {
        const initialStyle = state.styleId === 'google-earth' ? 'tesla-dark' : state.styleId;
        updateBodyTheme(initialStyle);

        state.map = new maplibregl.Map({
            container: 'map',
            style: buildVectorStyle(initialStyle),
            center: [state.pos.lng, state.pos.lat],
            zoom: 16.4,
            pitch: state.pitch,
            bearing: state.pos.heading,
            antialias: true,
            maxPitch: 75,
            attributionControl: true
        });

        state.map.on('error', () => {});

        state.map.on('load', () => {
            state.mapReady = true;
            ensureRouteLayers();
            ensureCarMarker();
            renderParkedMarker();
            attachLivePlanetTilesIfOnline();

            if (state.evVisible) renderEvMarkers();

            // Pre-load initial multi-stop route starting from the user's Parked Location
            computeMultiStopRoute(state.stops, false, false);
        });

        state.map.on('style.load', () => {
            ensureRouteLayers();
            if (state.route) renderRouteOnMap();
            attachLivePlanetTilesIfOnline();
        });

        state.map.on('dragstart', () => {
            if (state.cameraLocked) {
                state.cameraLocked = false;
                el.btnRecenter.classList.remove('active');
            }
        });

        state.map.on('click', (e) => {
            closePopovers();
            const { lng, lat } = e.lngLat;
            selectPlace({
                name: 'Pinned Location',
                subtitle: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
                lat,
                lng,
                isEv: false
            });
            reverseGeocodeIntoPlace(lat, lng);
        });
    }

    // Waze Iconic Electric Purple Route with Luminous White Casing!
    function ensureRouteLayers() {
        const m = state.map;
        if (!m) return;

        if (!m.getSource('route-src')) {
            m.addSource('route-src', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        }

        const beforeId = m.getLayer('building-3d')
            ? 'building-3d'
            : (m.getLayer('local-building-3d') ? 'local-building-3d' : undefined);

        if (!m.getLayer('route-glow')) {
            m.addLayer({
                id: 'route-glow', type: 'line', source: 'route-src',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': '#9c4dff',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 11, 14, 16, 28, 19, 42],
                    'line-opacity': 0.34,
                    'line-blur': 12
                }
            }, beforeId);
        }

        if (!m.getLayer('route-casing')) {
            m.addLayer({
                id: 'route-casing', type: 'line', source: 'route-src',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': '#ffffff',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 11, 8, 16, 16, 19, 25],
                    'line-opacity': 0.9
                }
            }, beforeId);
        }

        if (!m.getLayer('route-core')) {
            m.addLayer({
                id: 'route-core', type: 'line', source: 'route-src',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': '#9c4dff',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 11, 5, 16, 11, 19, 18]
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
            <svg width="38" height="64" viewBox="0 0 36 62" fill="none" xmlns="http://www.w3.org/2000/svg" style="position:relative;z-index:2;filter:drop-shadow(0 6px 12px rgba(0,0,0,0.65));">
                <path d="M9 12 C9 5, 14 2, 18 2 C22 2, 27 5, 27 12 L29 22 C30 28, 30 44, 28 53 C27 58, 23 60, 18 60 C13 60, 9 58, 8 53 C6 44, 6 28, 7 22 Z" fill="#ffffff" stroke="#33ccff" stroke-width="2"/>
                <path d="M10.5 18 C13 15, 23 15, 25.5 18 L24.5 45 C22 48, 14 48, 11.5 45 Z" fill="#0f172a"/>
                <path d="M13 22 C16 20, 20 20, 23 22 L22 36 C19 37.5, 17 37.5, 14 36 Z" fill="#1e293b"/>
                <path d="M10 7.5 L14.5 5.5" stroke="#33ccff" stroke-width="2.4" stroke-linecap="round"/>
                <path d="M26 7.5 L21.5 5.5" stroke="#33ccff" stroke-width="2.4" stroke-linecap="round"/>
                <path d="M10.5 57.5 Q18 59.5 25.5 57.5" stroke="#ff4d6d" stroke-width="2.6" stroke-linecap="round"/>
            </svg>
        `;
        state.carMarker = new maplibregl.Marker({ element: container, rotationAlignment: 'map', pitchAlignment: 'map' })
            .setLngLat([state.pos.lng, state.pos.lat])
            .setRotation(state.pos.heading)
            .addTo(state.map);
    }

    /* ========================================================================
     * 3. AUTO PARKED LOCATION MANAGEMENT (ALWAYS START WHERE PARKED!)
     * ======================================================================== */
    function renderParkedMarker() {
        if (!state.map || !state.parkedLocation) return;
        if (state.parkedMarker) state.parkedMarker.remove();
        const node = document.createElement('div');
        node.className = 'parked-map-marker';
        node.textContent = 'P';
        node.title = state.parkedLocation.name;
        state.parkedMarker = new maplibregl.Marker({ element: node })
            .setLngLat([state.parkedLocation.lng, state.parkedLocation.lat])
            .addTo(state.map);
        updateParkedUiLabels();
    }

    function updateParkedUiLabels() {
        const p = state.parkedLocation;
        if (!p) return;
        const timeStr = p.parkedAt
            ? new Date(p.parkedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
            : '';
        const shortName = p.name.replace(/^Parked\s*•\s*/i, '');
        if (el.parkedPillText) el.parkedPillText.textContent = `Parked: ${shortName}`;
        if (el.parkedBannerAddr) el.parkedBannerAddr.textContent = `${p.subtitle || shortName}${timeStr ? ` • Saved ${timeStr}` : ''}`;
    }

    async function saveParkedLocation(lat, lng, silent = false) {
        let addrName = `Parked • ${lat.toFixed(4)}, ${lng.toFixed(4)}`;
        let addrSub = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

        // Reverse geocode real street name if online
        try {
            const res = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}`);
            if (res.ok) {
                const json = await res.json();
                const p = json.features?.[0]?.properties;
                if (p) {
                    const street = [p.housenumber, p.street].filter(Boolean).join(' ') || p.name;
                    if (street) addrName = `Parked • ${street}`;
                    const sub = [street, p.city || p.locality, p.state].filter(Boolean).join(', ');
                    if (sub) addrSub = sub;
                }
            }
        } catch (_) {}

        state.parkedLocation = {
            name: addrName,
            subtitle: addrSub,
            lat,
            lng,
            parkedAt: Date.now()
        };
        saveJsonStorage('mtvm_parked_location', state.parkedLocation);

        // Automatically update Start stop (index 0) to the newly parked location
        if (state.stops.length > 0 && state.stops[0].isParkedStart) {
            state.stops[0] = {
                ...state.stops[0],
                name: state.parkedLocation.name,
                subtitle: state.parkedLocation.subtitle,
                lat,
                lng,
                isParkedStart: true
            };
        }

        renderParkedMarker();
        renderStopsList();
        if (!silent) showToast(`🅿️ Parked location saved: ${addrName.replace(/^Parked\s*•\s*/i, '')}`);
    }

    function resetStartToParked() {
        const p = state.parkedLocation || DEFAULT_PARKED;
        const startStop = {
            id: state.stops[0]?.id || genStopId(),
            name: p.name,
            subtitle: p.subtitle,
            lat: p.lat,
            lng: p.lng,
            isParkedStart: true
        };
        if (state.stops.length === 0) {
            state.stops.push(startStop);
        } else {
            state.stops[0] = startStop;
        }
        renderStopsList();
        showToast('Start set to your Parked Location');
    }

    /* ========================================================================
     * 4. MULTI-STOP ROUTE PLANNER (ADD, EDIT, REMOVE, DRAG-TO-REORDER)
     * ======================================================================== */
    let plannerSearchTimer = null;
    let dragSrcIndex = null;

    function openPlannerModal() {
        closePopovers();
        updateParkedUiLabels();
        renderStopsList();
        el.plannerAutocomplete.classList.add('hidden');
        el.plannerDrawer.classList.remove('hidden');
    }

    function renderStopsList() {
        if (!el.stopsList) return;
        const total = state.stops.length;

        el.stopsList.innerHTML = state.stops.map((stop, idx) => {
            const isStart = idx === 0;
            const isEnd = idx === total - 1 && total > 1;
            const badgeClass = isStart ? 'start' : (isEnd ? 'end' : 'via');
            const badgeText = isStart ? 'A' : (isEnd ? 'B' : String(idx));
            const roleLabel = isStart
                ? (stop.isParkedStart ? 'START • PARKED LOCATION' : 'START ADDRESS')
                : (isEnd ? 'FINAL DESTINATION' : `STOP ${idx}`);
            const isEditing = state.editingStopId === stop.id;

            return `
                <div class="stop-row ${isEditing ? 'editing' : ''}" data-index="${idx}" data-id="${stop.id}" draggable="true">
                    <div class="drag-handle" title="Drag to reorder" aria-label="Drag stop ${idx + 1}">⋮⋮</div>
                    <div class="stop-pin-badge ${badgeClass}">${badgeText}</div>
                    <div class="stop-body">
                        <div class="stop-role-label">${roleLabel}</div>
                        ${isEditing
                            ? `<input class="stop-edit-input" data-stop-id="${stop.id}" type="text" value="${escapeHtml(stop.name === 'New Stop' ? '' : stop.name)}" placeholder="Type address, street, or Supercharger..." autocomplete="off" />`
                            : `<div class="stop-address-text">${escapeHtml(stop.name)}</div>
                               <div class="stop-sub-text">${escapeHtml(stop.subtitle || '')}</div>`
                        }
                    </div>
                    <div class="stop-actions">
                        ${idx > 0 ? `<button class="stop-action-btn move-up" data-idx="${idx}" title="Move up">↑</button>` : ''}
                        ${idx < total - 1 ? `<button class="stop-action-btn move-down" data-idx="${idx}" title="Move down">↓</button>` : ''}
                        <button class="stop-action-btn edit-stop" data-id="${stop.id}" title="Edit address">${isEditing ? '✓' : '✎'}</button>
                        <button class="stop-action-btn delete remove-stop" data-id="${stop.id}" title="Remove stop">✕</button>
                    </div>
                </div>
            `;
        }).join('');

        bindStopRowEvents();
    }

    function bindStopRowEvents() {
        const rows = el.stopsList.querySelectorAll('.stop-row');

        rows.forEach((row) => {
            const idx = Number(row.dataset.index);
            const id = row.dataset.id;

            // HTML5 Mouse Drag-and-Drop
            row.addEventListener('dragstart', (e) => {
                if (e.target.tagName === 'INPUT') { e.preventDefault(); return; }
                dragSrcIndex = idx;
                row.classList.add('dragging');
                e.dataTransfer.effectAllowed = 'move';
            });
            row.addEventListener('dragover', (e) => {
                e.preventDefault();
                row.classList.add('drag-over');
            });
            row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
            row.addEventListener('drop', (e) => {
                e.preventDefault();
                row.classList.remove('drag-over');
                const targetIdx = Number(row.dataset.index);
                if (dragSrcIndex !== null && dragSrcIndex !== targetIdx) {
                    reorderStops(dragSrcIndex, targetIdx);
                }
                dragSrcIndex = null;
            });
            row.addEventListener('dragend', () => {
                row.classList.remove('dragging');
                dragSrcIndex = null;
            });

            // Pointer/Touch Drag-to-Reorder on the ⋮⋮ handle (Tesla & Android Touchscreen)
            const handle = row.querySelector('.drag-handle');
            if (handle) {
                handle.addEventListener('pointerdown', (e) => {
                    e.preventDefault();
                    let currentIdx = idx;
                    row.classList.add('dragging');
                    handle.setPointerCapture?.(e.pointerId);

                    const onMove = (ev) => {
                        const allRows = Array.from(el.stopsList.querySelectorAll('.stop-row'));
                        for (let i = 0; i < allRows.length; i++) {
                            const rect = allRows[i].getBoundingClientRect();
                            if (ev.clientY >= rect.top && ev.clientY <= rect.bottom && i !== currentIdx) {
                                reorderStops(currentIdx, i, true);
                                currentIdx = i;
                                break;
                            }
                        }
                    };
                    const onUp = () => {
                        row.classList.remove('dragging');
                        window.removeEventListener('pointermove', onMove);
                        window.removeEventListener('pointerup', onUp);
                        renderStopsList();
                    };
                    window.addEventListener('pointermove', onMove);
                    window.addEventListener('pointerup', onUp);
                });
            }

            // Tap body to edit
            const body = row.querySelector('.stop-body');
            if (body && state.editingStopId !== id) {
                body.addEventListener('click', () => startEditingStop(id));
            }
        });

        // Up / Down quick reorder buttons
        el.stopsList.querySelectorAll('.move-up').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const i = Number(btn.dataset.idx);
                if (i > 0) reorderStops(i, i - 1);
            });
        });
        el.stopsList.querySelectorAll('.move-down').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const i = Number(btn.dataset.idx);
                if (i < state.stops.length - 1) reorderStops(i, i + 1);
            });
        });

        // Edit buttons
        el.stopsList.querySelectorAll('.edit-stop').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                if (state.editingStopId === id) {
                    state.editingStopId = null;
                    el.plannerAutocomplete.classList.add('hidden');
                    renderStopsList();
                } else {
                    startEditingStop(id);
                }
            });
        });

        // Remove buttons
        el.stopsList.querySelectorAll('.remove-stop').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                removeStopById(btn.dataset.id);
            });
        });

        // Active inline input autocomplete
        const editInput = el.stopsList.querySelector('.stop-edit-input');
        if (editInput) {
            editInput.focus();
            editInput.select();
            editInput.addEventListener('input', () => {
                clearTimeout(plannerSearchTimer);
                plannerSearchTimer = setTimeout(() => searchForStopEdit(editInput.dataset.stopId, editInput.value), 250);
            });
            editInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    clearTimeout(plannerSearchTimer);
                    searchForStopEdit(editInput.dataset.stopId, editInput.value);
                }
            });
            // Show immediate helpful choices (Parked Location + Quick Places)
            searchForStopEdit(editInput.dataset.stopId, editInput.value);
        }
    }

    function startEditingStop(id) {
        state.editingStopId = id;
        renderStopsList();
    }

    function reorderStops(fromIdx, toIdx, silentRender = false) {
        if (fromIdx < 0 || toIdx < 0 || fromIdx >= state.stops.length || toIdx >= state.stops.length) return;
        const [moved] = state.stops.splice(fromIdx, 1);
        state.stops.splice(toIdx, 0, moved);
        // If user dragged another address to index 0, clear its parked badge unless it IS parked
        if (!silentRender) renderStopsList();
    }

    function addIntermediateStop(prefillPlace = null) {
        const newStop = prefillPlace
            ? { id: genStopId(), name: prefillPlace.name, subtitle: prefillPlace.subtitle || '', lat: prefillPlace.lat, lng: prefillPlace.lng }
            : { id: genStopId(), name: 'New Stop', subtitle: 'Type an address to search...', lat: null, lng: null };

        // Insert right before the final destination so it's an in-between stop
        const insertAt = Math.max(1, state.stops.length - 1);
        state.stops.splice(insertAt, 0, newStop);

        if (!prefillPlace) {
            state.editingStopId = newStop.id;
        }
        renderStopsList();
        showToast(prefillPlace ? `Added stop: ${prefillPlace.name}` : 'Enter address for new stop');
    }

    function removeStopById(id) {
        if (state.stops.length <= 2) {
            // Keep at least Start + End slots; clear the target slot so user can type a new one
            const idx = state.stops.findIndex((s) => s.id === id);
            if (idx === 0) {
                resetStartToParked();
            } else if (idx > 0) {
                state.stops[idx] = { id: genStopId(), name: 'New Stop', subtitle: 'Enter destination address', lat: null, lng: null };
                state.editingStopId = state.stops[idx].id;
                renderStopsList();
            }
            return;
        }
        state.stops = state.stops.filter((s) => s.id !== id);
        if (state.editingStopId === id) {
            state.editingStopId = null;
            el.plannerAutocomplete.classList.add('hidden');
        }
        renderStopsList();
        showToast('Stop removed');
    }

    async function searchForStopEdit(stopId, query) {
        const trimmed = (query || '').trim();
        let results = [];

        // Always offer quick Parked Location shortcut at top when editing
        const parkedShortcut = {
            name: state.parkedLocation.name,
            subtitle: `Use Parked Location • ${state.parkedLocation.subtitle}`,
            lat: state.parkedLocation.lat,
            lng: state.parkedLocation.lng,
            isParkedStart: true
        };

        if (trimmed.length >= 2) {
            results = await geocodeAddress(trimmed);
        } else {
            results = [parkedShortcut, ...QUICK_PLACES.slice(0, 5)];
        }

        if (trimmed.length >= 2 && results.length === 0) {
            // Match local quick places if offline
            const lower = trimmed.toLowerCase();
            results = QUICK_PLACES.filter((p) => p.name.toLowerCase().includes(lower) || p.subtitle.toLowerCase().includes(lower));
        }

        if (results.length === 0) {
            el.plannerAutocomplete.innerHTML = `<div class="search-result-item"><span class="search-result-sub">No matching addresses found</span></div>`;
        } else {
            el.plannerAutocomplete.innerHTML = results.map((r, i) => `
                <button class="search-result-item" data-idx="${i}">
                    <span class="search-result-title">${escapeHtml(r.name)}</span>
                    <span class="search-result-sub">${escapeHtml(r.subtitle || '')}</span>
                </button>
            `).join('');

            el.plannerAutocomplete.querySelectorAll('.search-result-item').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const picked = results[Number(btn.dataset.idx)];
                    const stopIdx = state.stops.findIndex((s) => s.id === stopId);
                    if (stopIdx !== -1) {
                        state.stops[stopIdx] = {
                            ...state.stops[stopIdx],
                            name: picked.name,
                            subtitle: picked.subtitle,
                            lat: picked.lat,
                            lng: picked.lng,
                            isParkedStart: Boolean(picked.isParkedStart)
                        };
                    }
                    state.editingStopId = null;
                    el.plannerAutocomplete.classList.add('hidden');
                    renderStopsList();
                });
            });
        }
        el.plannerAutocomplete.classList.remove('hidden');
    }

    /* ========================================================================
     * 5. NAVIGATION HISTORY (DATES, TIMES, FULL MULTI-STOP ADDRESSES)
     * ======================================================================== */
    function recordTripInHistory(stops, totalDist, totalDur) {
        if (!stops || stops.length < 2) return;
        const entry = {
            id: `hist_${Date.now()}`,
            timestamp: Date.now(),
            distance: totalDist,
            duration: totalDur,
            stops: stops.map((s) => ({ name: s.name, subtitle: s.subtitle || '', lat: s.lat, lng: s.lng }))
        };
        state.history.unshift(entry);
        if (state.history.length > 50) state.history = state.history.slice(0, 50);
        saveJsonStorage('mtvm_nav_history', state.history);
    }

    function openHistoryModal() {
        closePopovers();
        el.historySearch.value = '';
        renderHistoryList('');
        el.historyDrawer.classList.remove('hidden');
    }

    function renderHistoryList(filterText = '') {
        const q = filterText.trim().toLowerCase();
        const filtered = state.history.filter((item) => {
            if (!q) return true;
            const dStr = formatHistoryDateTime(item.timestamp).toLowerCase();
            const stopsText = item.stops.map((s) => `${s.name} ${s.subtitle}`).join(' ').toLowerCase();
            return dStr.includes(q) || stopsText.includes(q);
        });

        if (filtered.length === 0) {
            el.historyList.innerHTML = `<div class="history-empty">No saved trips match your filter. Start any route to record it here with date &amp; time.</div>`;
            return;
        }

        el.historyList.innerHTML = filtered.map((item) => {
            const dt = formatHistoryDateTime(item.timestamp);
            const mins = Math.max(1, Math.ceil((item.duration || 60) / 60));
            const stopsHtml = item.stops.map((s, idx) => {
                const cls = idx === 0 ? 'start' : (idx === item.stops.length - 1 ? 'end' : 'via');
                return `
                    <div class="history-stop-line">
                        <span class="history-dot ${cls}"></span>
                        <span>${escapeHtml(s.name)}</span>
                    </div>
                `;
            }).join('');

            return `
                <div class="history-item" data-id="${item.id}">
                    <div class="history-item-top">
                        <span class="history-datetime">📅 ${escapeHtml(dt)}</span>
                        <span class="history-metrics">${formatDistance(item.distance || 0)} • ${mins} min</span>
                    </div>
                    <div class="history-route-chain">${stopsHtml}</div>
                    <div class="history-item-actions">
                        <button class="pill-btn pill-btn-cyan hist-go" data-id="${item.id}">GO Again</button>
                        <button class="pill-btn pill-btn-purple hist-edit" data-id="${item.id}">Edit Stops</button>
                        <button class="pill-btn pill-btn-danger hist-del" data-id="${item.id}">Delete</button>
                    </div>
                </div>
            `;
        }).join('');

        el.historyList.querySelectorAll('.hist-go').forEach((btn) => {
            btn.addEventListener('click', () => {
                const entry = state.history.find((h) => h.id === btn.dataset.id);
                if (!entry) return;
                state.stops = entry.stops.map((s, i) => ({
                    id: genStopId(),
                    ...s,
                    isParkedStart: i === 0 && /parked/i.test(s.name)
                }));
                el.historyDrawer.classList.add('hidden');
                computeMultiStopRoute(state.stops, false, true);
            });
        });

        el.historyList.querySelectorAll('.hist-edit').forEach((btn) => {
            btn.addEventListener('click', () => {
                const entry = state.history.find((h) => h.id === btn.dataset.id);
                if (!entry) return;
                state.stops = entry.stops.map((s, i) => ({
                    id: genStopId(),
                    ...s,
                    isParkedStart: i === 0 && /parked/i.test(s.name)
                }));
                el.historyDrawer.classList.add('hidden');
                openPlannerModal();
            });
        });

        el.historyList.querySelectorAll('.hist-del').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.history = state.history.filter((h) => h.id !== btn.dataset.id);
                saveJsonStorage('mtvm_nav_history', state.history);
                renderHistoryList(el.historySearch.value);
                showToast('Trip removed from history');
            });
        });
    }

    function formatHistoryDateTime(ts) {
        const d = new Date(ts);
        return `${d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} • ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
    }

    /* ========================================================================
     * 6. MULTI-STOP OSRM ROUTING ENGINE + TURN-BY-TURN + VOICE GUIDANCE
     * ======================================================================== */
    async function computeMultiStopRoute(rawStops, autoStartDemo = false, recordHistory = true) {
        const validStops = (rawStops || []).filter((s) => typeof s.lat === 'number' && typeof s.lng === 'number');
        if (validStops.length < 2) {
            showToast('Please set both a Start and Destination address');
            return;
        }

        let routeData = null;
        const coordStr = validStops.map((s) => `${s.lng},${s.lat}`).join(';');

        try {
            const url = `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson&steps=true`;
            const res = await fetch(url);
            if (res.ok) {
                const json = await res.json();
                if (json.routes && json.routes.length > 0) {
                    const r = json.routes[0];
                    const steps = [];
                    (r.legs || []).forEach((leg, legIdx) => {
                        (leg.steps || []).forEach((s) => {
                            const isArrive = s.maneuver?.type === 'arrive';
                            const targetStop = validStops[legIdx + 1];
                            steps.push({
                                instruction: isArrive && targetStop
                                    ? (legIdx < r.legs.length - 1 ? `Arrive at Stop ${legIdx + 1}: ${targetStop.name}` : `Arrive at ${targetStop.name}`)
                                    : formatOsrmStep(s),
                                name: s.name || targetStop?.name || 'Road',
                                distance: s.distance || 0,
                                maneuver: s.maneuver || { type: 'continue', modifier: 'straight' },
                                location: s.maneuver?.location || [targetStop.lng, targetStop.lat],
                                stopIndex: legIdx + 1
                            });
                        });
                    });
                    const last = validStops[validStops.length - 1];
                    routeData = {
                        coords: r.geometry.coordinates,
                        totalDist: r.distance,
                        totalDur: r.duration,
                        steps,
                        stops: validStops,
                        destName: last.name,
                        destLat: last.lat,
                        destLng: last.lng
                    };
                }
            }
        } catch (err) {
            console.warn('OSRM multi-stop fallback:', err);
        }

        if (!routeData) {
            routeData = buildFallbackMultiStopRoute(validStops);
        }

        // Precompute cumulative distance along polyline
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

        // Place car at start when starting a fresh planned route in demo/ready mode
        if (state.sourceMode === 'READY' || autoStartDemo) {
            state.pos.lat = validStops[0].lat;
            state.pos.lng = validStops[0].lng;
        }

        if (recordHistory) {
            recordTripInHistory(validStops, routeData.totalDist, routeData.totalDur);
        }

        el.placeCard.classList.add('hidden');
        el.plannerDrawer.classList.add('hidden');
        renderRouteOnMap();
        renderStepsDrawer();
        updateNavHud(0);
        el.navCard.classList.remove('hidden');
        el.tripBar.classList.remove('hidden');

        if (state.styleId === 'google-earth') syncGoogleEarthRoute();

        if (autoStartDemo) {
            beginDemoLoop();
        } else {
            if (routeData.coords.length >= 2) {
                const [lng1, lat1] = routeData.coords[0];
                const [lng2, lat2] = routeData.coords[1];
                state.pos.heading = computeBearing(lat1, lng1, lat2, lng2);
                updateVehicleVisuals();
            }
            const midCount = Math.max(0, validStops.length - 2);
            const viaMsg = midCount > 0 ? ` with ${midCount} stop${midCount > 1 ? 's' : ''}` : '';
            speak(`Route to ${routeData.destName}${viaMsg} ready. ${formatDistance(routeData.totalDist)}.`);
        }
    }

    function buildFallbackMultiStopRoute(stops) {
        const coords = [];
        const steps = [];
        let totalDist = 0;

        for (let i = 0; i < stops.length - 1; i++) {
            const a = stops[i];
            const b = stops[i + 1];
            const segDist = Math.max(80, haversineMeters(a.lat, a.lng, b.lat, b.lng));
            totalDist += segDist;

            // Interpolate smooth street-like bend between each stop pair
            const midLng = (a.lng + b.lng) / 2;
            const midLat = (a.lat + b.lat) / 2 + 0.0005;
            const segPts = [[a.lng, a.lat], [midLng, midLat], [b.lng, b.lat]];
            segPts.forEach((pt, pIdx) => {
                if (i > 0 && pIdx === 0) return;
                coords.push(pt);
            });

            const bearing = computeBearing(a.lat, a.lng, b.lat, b.lng);
            const dirWord = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round(bearing / 45) % 8];
            steps.push({
                instruction: i === 0 ? `Head ${dirWord} toward ${b.name}` : `Continue ${dirWord} toward ${b.name}`,
                name: b.name,
                distance: Math.round(segDist * 0.65),
                maneuver: { type: i === 0 ? 'depart' : 'turn', modifier: i % 2 === 0 ? 'straight' : 'right' },
                location: [a.lng, a.lat],
                stopIndex: i + 1
            });
            steps.push({
                instruction: i < stops.length - 2 ? `Arrive at Stop ${i + 1}: ${b.name}` : `Arrive at ${b.name}`,
                name: b.name,
                distance: Math.round(segDist * 0.35),
                maneuver: { type: 'arrive', modifier: 'right' },
                location: [b.lng, b.lat],
                stopIndex: i + 1
            });
        }

        const last = stops[stops.length - 1];
        return {
            coords,
            totalDist,
            totalDur: Math.max(90, Math.round(totalDist / 10.5)),
            steps,
            stops,
            destName: last.name,
            destLat: last.lat,
            destLng: last.lng
        };
    }

    // Convenience single-destination route starting from current/parked position
    async function loadRouteTo(destLat, destLng, destName, autoStartDemo = false) {
        const start = state.stops[0] || {
            id: genStopId(),
            name: state.parkedLocation.name,
            subtitle: state.parkedLocation.subtitle,
            lat: state.pos.lat,
            lng: state.pos.lng,
            isParkedStart: true
        };
        state.stops = [
            start,
            { id: genStopId(), name: destName, subtitle: `${destLat.toFixed(4)}, ${destLng.toFixed(4)}`, lat: destLat, lng: destLng }
        ];
        await computeMultiStopRoute(state.stops, autoStartDemo, true);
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
            src.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: state.route.coords } });
        }

        // Clear old stop pins & draw numbered pins for all intermediate stops + final destination
        state.stopMarkers.forEach((m) => m.remove());
        state.stopMarkers = [];

        const stops = state.route.stops || [];
        stops.forEach((s, idx) => {
            if (idx === 0) return; // Start uses Parked / Car marker
            const isEnd = idx === stops.length - 1;
            const node = document.createElement('div');
            node.className = `stop-map-marker ${isEnd ? 'end' : ''}`;
            node.textContent = isEnd ? 'B' : String(idx);
            node.title = s.name;
            const m = new maplibregl.Marker({ element: node }).setLngLat([s.lng, s.lat]).addTo(state.map);
            state.stopMarkers.push(m);
        });
    }

    function clearRoute() {
        stopDemoDrive();
        state.route = null;
        el.navCard.classList.add('hidden');
        el.tripBar.classList.add('hidden');
        el.stepsDrawer.classList.add('hidden');
        state.stopMarkers.forEach((m) => m.remove());
        state.stopMarkers = [];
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
        const progressPct = Math.min(100, Math.max(3, (traveledMeters / Math.max(1, r.totalDist)) * 100));
        const ratio = remainingMeters / Math.max(1, r.totalDist);
        const remainingSec = Math.max(0, Math.round(r.totalDur * ratio));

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
        const totalVia = Math.max(0, (r.stops?.length || 2) - 2);

        el.navDistance.textContent = formatDistance(distToManeuver);
        el.navStopPill.textContent = totalVia > 0 ? `STOP ${curStep.stopIndex || 1}/${r.stops.length - 1}` : '3D WAZE';
        el.navInstruction.textContent = curStep.instruction;
        el.navNextStep.textContent = nextStep ? `Then → ${nextStep.instruction}` : `Destination → ${r.destName}`;
        el.navIcon.innerHTML = getManeuverSvg(curStep.maneuver?.type, curStep.maneuver?.modifier);

        el.tripDestName.textContent = r.destName;
        if (totalVia > 0) {
            el.tripStopsBadge.textContent = `+${totalVia} stop${totalVia > 1 ? 's' : ''}`;
            el.tripStopsBadge.classList.remove('hidden');
        } else {
            el.tripStopsBadge.classList.add('hidden');
        }

        const mins = Math.max(1, Math.ceil(remainingSec / 60));
        const arrivalDate = new Date(Date.now() + remainingSec * 1000);
        const arrivalStr = arrivalDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        const estBattery = Math.max(12, Math.round(82 - (remainingMeters / 1609.34) * 0.45));

        el.tripEta.textContent = remainingMeters < 25 ? 'Arrived' : `${mins} min`;
        el.tripArrival.textContent = arrivalStr;
        el.tripDistance.textContent = formatDistance(remainingMeters);
        el.tripBattery.textContent = `⚡ ${estBattery}%`;
        el.tripProgressFill.style.width = `${progressPct.toFixed(1)}%`;

        syncTextOnlyHud({
            hasRoute: true,
            destName: totalVia > 0 ? `STOP ${curStep.stopIndex || 1}/${r.stops.length - 1} • ${r.destName}` : r.destName,
            iconHtml: getManeuverSvg(curStep.maneuver?.type, curStep.maneuver?.modifier),
            maneuverDist: formatDistance(distToManeuver),
            instruction: curStep.instruction,
            nextStepText: nextStep ? `Then → ${nextStep.instruction}` : `Destination → ${r.destName}`,
            etaText: remainingMeters < 25 ? 'Arrived' : `${mins} min`,
            remDistText: formatDistance(remainingMeters),
            arrivalText: arrivalStr
        });

        el.stepsList.querySelectorAll('.step-item').forEach((node, idx) => {
            node.classList.toggle('active', idx === stepIdx);
        });

        if ((state.demoRunning || state.sourceMode === 'GPS' || state.sourceMode === 'COMPANION') && stepIdx !== state.lastSpokenStep) {
            state.lastSpokenStep = stepIdx;
            speak(`In ${formatDistance(distToManeuver)}, ${curStep.instruction}`);
        }
    }

    function renderStepsDrawer() {
        if (!state.route) return;
        el.stepsList.innerHTML = state.route.steps.map((s, idx) => `
            <li class="step-item ${idx === state.activeStepIdx ? 'active' : ''}">
                <span>${escapeHtml(s.instruction)}</span>
                <span class="step-item-dist">${formatDistance(s.distance)}</span>
            </li>
        `).join('');
    }

    /* ========================================================================
     * 7. GOOGLE EARTH PHOTOREALISTIC 3D TILES MODE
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
        } catch (_) {
            showToast('Google Earth 3D key error — falling back to Satellite 3D');
            el.google3d.classList.add('hidden');
            el.map.classList.remove('hidden');
            setMapStyle('satellite-3d');
            return false;
        }
    }

    function loadGoogleMaps3DScript(apiKey) {
        return new Promise((resolve, reject) => {
            if (window.google?.maps?.importLibrary) { resolve(); return; }
            const script = document.createElement('script');
            script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=beta&libraries=maps3d`;
            script.async = true;
            script.onload = resolve;
            script.onerror = () => reject(new Error('Google Maps 3D load failed'));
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
        if (state.google3dPolyline) { state.google3dPolyline.remove(); state.google3dPolyline = null; }
        if (!state.route) return;
        const poly = new state.GooglePolyline3D({
            strokeColor: '#9c4dff',
            outerColor: '#ffffff',
            strokeWidth: 9,
            outerWidth: 0.35,
            altitudeMode: 'CLAMP_TO_GROUND',
            drawsOccludedSegments: true,
            coordinates: state.route.coords.map(([lng, lat]) => ({ lat, lng }))
        });
        state.google3dMap.append(poly);
        state.google3dPolyline = poly;
    }

    /* ========================================================================
     * 8. DEMO DRIVE, VEHICLE RENDERING, STYLES & CAMERA MODES
     * ======================================================================== */
    async function startDemoDrive() {
        if (state.demoRunning) { stopDemoDrive(); return; }
        if (!state.route) {
            await computeMultiStopRoute(state.stops, true, true);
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
        showToast('Waze 3D Demo Drive Active');

        const stepFrame = (now) => {
            if (!state.demoRunning || !state.route) return;
            const dt = Math.min(0.1, (now - state.demoLastTs) / 1000);
            state.demoLastTs = now;
            const speedMps = 13.8 + Math.sin(now * 0.0007) * 2.6;
            state.demoProgressMeters += speedMps * dt;
            if (state.demoProgressMeters >= state.route.polylineLen) state.demoProgressMeters = 0;

            const sample = samplePolylineAtDistance(state.route.coords, state.route.cumDist, state.demoProgressMeters);
            state.pos.lat = sample.lat;
            state.pos.lng = sample.lng;
            state.pos.heading = lerpAngle(state.pos.heading, sample.bearing, Math.min(1, dt * 4.5));
            state.pos.speedMps = speedMps;

            updateVehicleVisuals();
            updateNavHud(state.demoProgressMeters);
            state.demoAnimFrame = requestAnimationFrame(stepFrame);
        };
        state.demoAnimFrame = requestAnimationFrame(stepFrame);
    }

    function stopDemoDrive() {
        state.demoRunning = false;
        if (state.demoAnimFrame) { cancelAnimationFrame(state.demoAnimFrame); state.demoAnimFrame = null; }
        state.pos.speedMps = 0;
        el.btnDemoQuick.classList.remove('running');
        el.demoQuickLabel.textContent = 'Demo';
        if (state.sourceMode === 'DEMO') { state.sourceMode = 'READY'; updateSourceBadge(); }
        updateTelemetryHud();
    }

    function updateVehicleVisuals() {
        if (state.carMarker) {
            state.carMarker.setLngLat([state.pos.lng, state.pos.lat]);
            state.carMarker.setRotation(state.pos.heading);
        }
        if (state.styleId === 'google-earth') {
            if (state.cameraLocked) syncGoogleEarthCamera();
        } else if (state.map && state.cameraLocked) {
            const speedMph = state.pos.speedMps * 2.23694;
            const dynamicZoom = state.cameraMode === 'top2d' ? 15.2 : Math.max(15.2, Math.min(17.0, 16.8 - (speedMph / 85) * 1.4));
            const bearing = state.cameraMode === 'top2d'
                ? 0
                : state.cameraMode === 'orbit'
                    ? (state.pos.heading + ((performance.now() * 0.008) % 360)) % 360
                    : state.pos.heading;
            state.map.jumpTo({ center: [state.pos.lng, state.pos.lat], zoom: dynamicZoom, pitch: state.cameraMode === 'top2d' ? 0 : state.pitch, bearing });
        }
        updateTelemetryHud();
    }

    function updateTelemetryHud() {
        const isMetric = state.units === 'metric';
        const speedVal = isMetric ? Math.round(state.pos.speedMps * 3.6) : Math.round(state.pos.speedMps * 2.23694);
        el.speedValue.textContent = String(speedVal);
        el.speedUnit.textContent = isMetric ? 'KM/H' : 'MPH';
        el.speedLimit.textContent = isMetric ? '55' : '35';
        if (el.textHudSpeed) el.textHudSpeed.textContent = String(speedVal);
        if (el.textHudSpeedUnit) el.textHudSpeedUnit.textContent = isMetric ? 'KM/H' : 'MPH';

        const h = ((Math.round(state.pos.heading) % 360) + 360) % 360;
        const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
        el.compassDir.textContent = dirs[Math.round(h / 45) % 8];
        el.compassDeg.textContent = `${h}°`;
        if (!state.demoRunning) setGear(speedVal > 1 ? 'D' : 'P');
    }

    function setGear(gear) {
        state.gear = gear;
        el.gearStrip.querySelectorAll('span').forEach((s) => s.classList.toggle('active', s.dataset.gear === gear));
    }

    function updateSourceBadge() {
        el.sourceDot.className = 'status-dot';
        if (state.sourceMode === 'COMPANION') { el.sourceDot.classList.add('companion'); el.sourceLabel.textContent = 'COMPANION GPS'; }
        else if (state.sourceMode === 'DEMO') { el.sourceDot.classList.add('demo'); el.sourceLabel.textContent = 'WAZE 3D DEMO'; }
        else if (state.sourceMode === 'GPS') { el.sourceDot.classList.add('companion'); el.sourceLabel.textContent = 'LIVE GPS'; }
        else { el.sourceLabel.textContent = '3D READY'; }
    }

    function updateBodyTheme(styleId) {
        document.body.classList.toggle('theme-light', styleId === 'tesla-day');
        document.body.classList.toggle('theme-dark', styleId !== 'tesla-day');
    }

    async function setMapStyle(styleId) {
        const labels = { 'tesla-dark': 'Waze', 'tesla-day': 'Day', 'satellite-3d': 'Sat3D', 'google-earth': 'Earth' };
        if (styleId === 'google-earth') {
            state.styleId = 'google-earth';
            const ok = await activateGoogleEarth3D();
            if (!ok) return;
        } else {
            state.styleId = styleId;
            el.google3d.classList.add('hidden');
            el.map.classList.remove('hidden');
            updateBodyTheme(styleId);
            if (state.map) state.map.setStyle(buildVectorStyle(styleId));
        }
        localStorage.setItem('mtvm_style', state.styleId);
        el.styleShortLabel.textContent = labels[state.styleId] || 'Waze';
        document.querySelectorAll('.style-option').forEach((btn) => btn.classList.toggle('active', btn.dataset.style === state.styleId));
        el.stylePopover.classList.add('hidden');
    }

    function cycleCameraMode() {
        const order = ['chase', 'orbit', 'top2d'];
        state.cameraMode = order[(order.indexOf(state.cameraMode) + 1) % order.length];
        state.cameraLocked = true;
        el.btnRecenter.classList.add('active');
        el.cameraModeLabel.textContent = { chase: '3D', orbit: 'Orbit', top2d: '2D' }[state.cameraMode];
        updateVehicleVisuals();
        showToast(`Camera: ${state.cameraMode === 'chase' ? '3D Chase View' : state.cameraMode === 'orbit' ? '3D Orbit' : '2D North-Up'}`);
    }

    /* ========================================================================
     * 9. GEOCODING (PHOTON + NOMINATIM) & EV SUPERCHARGER OVERLAY
     * ======================================================================== */
    async function geocodeAddress(query) {
        const c = state.map ? state.map.getCenter() : { lat: state.pos.lat, lng: state.pos.lng };
        let items = [];
        try {
            const res = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&lat=${c.lat}&lon=${c.lng}&limit=6`);
            if (res.ok) {
                const json = await res.json();
                items = (json.features || []).map((f) => {
                    const p = f.properties || {};
                    const streetAddr = [p.housenumber, p.street].filter(Boolean).join(' ');
                    const title = p.name || streetAddr || p.city || query;
                    const parts = [p.name ? streetAddr : '', p.city || p.locality, p.state, p.postcode, p.country].filter(Boolean);
                    return { name: title, subtitle: parts.join(', ') || 'Location', lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] };
                });
            }
        } catch (_) {}

        if (items.length === 0) {
            try {
                const nomRes = await fetch(`https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=6&q=${encodeURIComponent(query)}`);
                if (nomRes.ok) {
                    const nomJson = await nomRes.json();
                    items = (nomJson || []).map((row) => {
                        const a = row.address || {};
                        const streetAddr = [a.house_number, a.road].filter(Boolean).join(' ');
                        return { name: row.name || streetAddr || row.display_name.split(',')[0], subtitle: row.display_name, lat: parseFloat(row.lat), lng: parseFloat(row.lon) };
                    });
                }
            } catch (_) {}
        }
        return items;
    }

    let searchTimer = null;
    async function performTopSearch(query) {
        const trimmed = query.trim();
        if (trimmed.length < 2) { el.searchResults.classList.add('hidden'); return; }
        let items = await geocodeAddress(trimmed);
        if (items.length === 0) {
            const lower = trimmed.toLowerCase();
            items = QUICK_PLACES.filter((p) => p.name.toLowerCase().includes(lower) || p.subtitle.toLowerCase().includes(lower));
        }
        if (items.length === 0) {
            el.searchResults.innerHTML = `<div class="search-result-item"><span class="search-result-sub">No matching places found</span></div>`;
        } else {
            el.searchResults.innerHTML = items.map((it, i) => `
                <button class="search-result-item" data-idx="${i}">
                    <span class="search-result-title">${escapeHtml(it.name)}</span>
                    <span class="search-result-sub">${escapeHtml(it.subtitle)}</span>
                </button>
            `).join('');
            el.searchResults.querySelectorAll('.search-result-item').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const picked = items[Number(btn.dataset.idx)];
                    el.searchResults.classList.add('hidden');
                    el.searchInput.value = picked.name;
                    el.searchClear.classList.remove('hidden');
                    selectPlace({ ...picked, isEv: /charger|tesla/i.test(picked.name) });
                    if (state.map) {
                        state.cameraLocked = false;
                        state.map.flyTo({ center: [picked.lng, picked.lat], zoom: 16.2, pitch: 60, duration: 850 });
                    }
                });
            });
        }
        el.searchResults.classList.remove('hidden');
    }

    async function reverseGeocodeIntoPlace(lat, lng) {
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
        el.placeBadge.textContent = place.isEv ? '⚡ EV SUPERCHARGER' : 'WAZE 3D DESTINATION';
        el.placeBadge.classList.toggle('ev', Boolean(place.isEv));
        el.placeTitle.textContent = place.name;
        el.placeSubtitle.textContent = place.subtitle || '';
        el.placeCard.classList.remove('hidden');
    }

    async function toggleEvLayer(forceState = null) {
        state.evVisible = forceState !== null ? forceState : !state.evVisible;
        el.btnEv.classList.toggle('active', state.evVisible);
        document.querySelector('[data-poi="supercharger"]')?.classList.toggle('active', state.evVisible);
        if (!state.evVisible) { clearEvMarkers(); return; }
        renderEvMarkers(CURATED_SUPERCHARGERS);
        showToast('Showing Tesla Superchargers & EV Stations');
        try {
            const c = state.map ? state.map.getCenter() : { lat: state.pos.lat, lng: state.pos.lng };
            const query = `[out:json][timeout:6];node["amenity"="charging_station"](around:8000,${c.lat},${c.lng});out body 25;`;
            const res = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: `data=${encodeURIComponent(query)}` });
            if (res.ok) {
                const data = await res.json();
                const live = (data.elements || []).map((n) => {
                    const name = n.tags?.name || n.tags?.operator || 'EV Charging Station';
                    const isTesla = /tesla|supercharger/i.test(`${name} ${n.tags?.network || ''} ${n.tags?.brand || ''}`);
                    return { name: isTesla ? `Tesla Supercharger — ${name.replace(/tesla/ig, '').trim() || 'Station'}` : name, lat: n.lat, lng: n.lon, power: isTesla ? '250 kW V3' : '150 kW DC', stalls: n.tags?.capacity ? `${n.tags.capacity} stalls` : 'Fast Charger', tesla: isTesla };
                });
                if (live.length > 0 && state.evVisible) renderEvMarkers([...CURATED_SUPERCHARGERS, ...live]);
            }
        } catch (_) {}
    }

    function clearEvMarkers() { state.evMarkers.forEach((m) => m.remove()); state.evMarkers = []; }

    function renderEvMarkers(stations = CURATED_SUPERCHARGERS) {
        clearEvMarkers();
        if (!state.map) return;
        stations.forEach((st) => {
            const node = document.createElement('div');
            node.className = `ev-marker ${st.tesla ? '' : 'non-tesla'}`;
            node.textContent = '⚡';
            node.addEventListener('click', (ev) => {
                ev.stopPropagation();
                selectPlace({ name: st.name, subtitle: `${st.power} • ${st.stalls}`, lat: st.lat, lng: st.lng, isEv: true });
            });
            state.evMarkers.push(new maplibregl.Marker({ element: node }).setLngLat([st.lng, st.lat]).addTo(state.map));
        });
    }

    /* ========================================================================
     * 10. LIVE GPS, AUTO-PARK DETECTION & COMPANION SSE STREAM
     * ======================================================================== */
    function connectCompanionStream() {
        if (!window.EventSource || window.location.protocol === 'file:') return;
        try {
            const es = new EventSource('/api/events');
            es.addEventListener('telemetry', (ev) => applyIncomingTelemetry(JSON.parse(ev.data), 'COMPANION'));
            es.addEventListener('destination', (ev) => {
                const d = JSON.parse(ev.data);
                if (d.lat && d.lng) {
                    showToast(`Destination from phone: ${d.name || 'Location'}`);
                    loadRouteTo(d.lat, d.lng, d.name || 'Phone Destination', false);
                }
            });
            es.addEventListener('settings', (ev) => applyExternalSettings(JSON.parse(ev.data)));
        } catch (_) {}
    }

    function startBrowserGeolocation() {
        if (!navigator.geolocation) return;
        navigator.geolocation.watchPosition(
            (pos) => {
                if (state.demoRunning || state.sourceMode === 'COMPANION') return;
                const { latitude, longitude, speed, heading } = pos.coords;
                applyIncomingTelemetry({ lat: latitude, lng: longitude, speedMps: speed || 0, heading: typeof heading === 'number' && !Number.isNaN(heading) ? heading : state.pos.heading }, 'GPS');
            },
            () => {},
            { enableHighAccuracy: true, maximumAge: 1500, timeout: 8000 }
        );
    }

    let lastRerouteTs = 0;

    function projectOntoRoute(lat, lng, route) {
        let bestDist = Infinity;
        let bestTraveled = 0;
        for (let i = 0; i < route.coords.length; i++) {
            const [cLng, cLat] = route.coords[i];
            const d = haversineMeters(lat, lng, cLat, cLng);
            if (d < bestDist) { bestDist = d; bestTraveled = route.cumDist[i] || 0; }
        }
        return { offRouteMeters: bestDist, traveledMeters: bestTraveled };
    }

    function applyIncomingTelemetry(data, source) {
        if (state.demoRunning) return;
        if (typeof data.lat !== 'number' || typeof data.lng !== 'number') return;
        if (Math.abs(data.lat) < 0.001 && Math.abs(data.lng) < 0.001) return;

        const wasUnfixed = state.sourceMode === 'READY';
        state.sourceMode = source;
        updateSourceBadge();

        let nextHeading = state.pos.heading;
        if (typeof data.heading === 'number' && data.heading >= 0 && (data.speedMps || 0) > 0.8) {
            nextHeading = data.heading;
        } else if (haversineMeters(state.pos.lat, state.pos.lng, data.lat, data.lng) > 3) {
            nextHeading = computeBearing(state.pos.lat, state.pos.lng, data.lat, data.lng);
        }

        const speed = Math.max(0, data.speedMps || 0);
        state.pos.lat = data.lat;
        state.pos.lng = data.lng;
        state.pos.speedMps = speed;
        state.pos.heading = lerpAngle(state.pos.heading, nextHeading, 0.45);

        // Automatic Parked Car Detection:
        // 1) On first live GPS fix while stationary, update Parked Start if moved >40m from stored parked spot
        if (wasUnfixed && speed < 0.8 && haversineMeters(data.lat, data.lng, state.parkedLocation.lat, state.parkedLocation.lng) > 40) {
            saveParkedLocation(data.lat, data.lng, true);
        }
        // 2) Whenever the car transitions from driving (>2.2 m/s) to parked (<0.5 m/s for 4s), save new Parked Location!
        if (speed > 2.2) {
            state.wasDriving = true;
            state.stationarySinceMs = 0;
        } else if (state.wasDriving && speed < 0.5) {
            if (state.stationarySinceMs === 0) {
                state.stationarySinceMs = Date.now();
            } else if (Date.now() - state.stationarySinceMs >= 4000) {
                state.wasDriving = false;
                state.stationarySinceMs = 0;
                saveParkedLocation(data.lat, data.lng, false);
            }
        }

        if (wasUnfixed && state.route && state.route.destName === DEMO_DESTINATION.name) {
            if (haversineMeters(data.lat, data.lng, DEMO_DESTINATION.lat, DEMO_DESTINATION.lng) > 50000) clearRoute();
        }

        if (state.route) {
            const proj = projectOntoRoute(data.lat, data.lng, state.route);
            const distToDest = haversineMeters(data.lat, data.lng, state.route.destLat, state.route.destLng);
            if (distToDest < 30) {
                updateNavHud(state.route.totalDist);
                speak(`You have arrived at ${state.route.destName}`);
                showToast(`Arrived at ${state.route.destName}`);
            } else if (proj.offRouteMeters > 90 && Date.now() - lastRerouteTs > 10000) {
                lastRerouteTs = Date.now();
                showToast('Recalculating multi-stop route...');
                const updatedStops = [{ ...state.stops[0], lat: data.lat, lng: data.lng }, ...state.stops.slice(1)];
                computeMultiStopRoute(updatedStops, false, false);
            } else {
                updateNavHud(proj.traveledMeters);
            }
        }
        updateVehicleVisuals();
    }

    function applyExternalSettings(cfg) {
        if (!cfg) return;
        if (cfg.units && (cfg.units === 'imperial' || cfg.units === 'metric')) setUnits(cfg.units);
        if (typeof cfg.googleApiKey === 'string' && cfg.googleApiKey.length > 0) {
            state.googleApiKey = cfg.googleApiKey;
            localStorage.setItem('mtvm_google_key', cfg.googleApiKey);
            el.googleApiKeyInput.value = cfg.googleApiKey;
        }
        if (cfg.styleId && cfg.styleId !== state.styleId) setMapStyle(cfg.styleId);
        if (typeof cfg.textOnlyMode === 'boolean' && cfg.textOnlyMode !== state.textOnlyMode) setTextOnlyMode(cfg.textOnlyMode, false);
    }

    window.TeslaVirtualMap = {
        setMapStyle,
        setTextOnlyMode: (enabled) => setTextOnlyMode(Boolean(enabled), false),
        openPlanner: openPlannerModal,
        openHistory: openHistoryModal,
        saveParkedNow: () => saveParkedLocation(state.pos.lat, state.pos.lng, false),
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
     * 11. EVENT BINDINGS, SETTINGS & TEXT-ONLY LARGE HUD
     * ======================================================================== */
    function bindEvents() {
        // Top Search
        el.searchInput.addEventListener('input', () => {
            const val = el.searchInput.value;
            el.searchClear.classList.toggle('hidden', val.length === 0);
            clearTimeout(searchTimer);
            searchTimer = setTimeout(() => performTopSearch(val), 260);
        });
        el.searchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { clearTimeout(searchTimer); performTopSearch(el.searchInput.value); }
        });
        el.searchClear.addEventListener('click', () => {
            el.searchInput.value = '';
            el.searchClear.classList.add('hidden');
            el.searchResults.classList.add('hidden');
        });

        // Quick Chips & Planner / History triggers
        el.btnOpenPlannerTop.addEventListener('click', openPlannerModal);
        el.chipPlannerQuick.addEventListener('click', openPlannerModal);
        el.chipHistoryQuick.addEventListener('click', openHistoryModal);
        el.btnPlanner.addEventListener('click', openPlannerModal);
        el.btnHistory.addEventListener('click', openHistoryModal);
        el.btnTripEdit.addEventListener('click', openPlannerModal);

        document.querySelectorAll('.poi-chip[data-poi]').forEach((chip) => {
            chip.addEventListener('click', () => {
                const poi = chip.dataset.poi;
                if (poi === 'supercharger') toggleEvLayer();
                else {
                    el.searchInput.value = poi;
                    el.searchClear.classList.remove('hidden');
                    performTopSearch(poi);
                }
            });
        });

        // Planner Modal Actions
        el.btnClosePlanner.addEventListener('click', () => {
            state.editingStopId = null;
            el.plannerAutocomplete.classList.add('hidden');
            el.plannerDrawer.classList.add('hidden');
        });
        el.plannerDrawer.addEventListener('click', (e) => {
            if (e.target === el.plannerDrawer) el.plannerDrawer.classList.add('hidden');
        });
        el.btnSaveParkedNow.addEventListener('click', () => saveParkedLocation(state.pos.lat, state.pos.lng, false));
        el.btnAddStop.addEventListener('click', () => addIntermediateStop());
        el.btnReverseStops.addEventListener('click', () => {
            state.stops.reverse();
            renderStopsList();
            showToast('Route order reversed');
        });
        el.btnResetParkedStart.addEventListener('click', resetStartToParked);
        el.btnPlannerGo.addEventListener('click', () => computeMultiStopRoute(state.stops, false, true));
        el.btnPlannerDemo.addEventListener('click', () => computeMultiStopRoute(state.stops, true, true));

        // History Modal Actions
        el.btnCloseHistory.addEventListener('click', () => el.historyDrawer.classList.add('hidden'));
        el.historyDrawer.addEventListener('click', (e) => {
            if (e.target === el.historyDrawer) el.historyDrawer.classList.add('hidden');
        });
        el.historySearch.addEventListener('input', () => renderHistoryList(el.historySearch.value));
        el.btnClearHistory.addEventListener('click', () => {
            state.history = [];
            saveJsonStorage('mtvm_nav_history', []);
            renderHistoryList('');
            showToast('Navigation history cleared');
        });

        // Demo, Dock & Trip controls
        el.btnDemoQuick.addEventListener('click', startDemoDrive);
        el.btnCameraMode.addEventListener('click', cycleCameraMode);
        el.btnLayers.addEventListener('click', () => el.stylePopover.classList.toggle('hidden'));
        document.querySelectorAll('.style-option').forEach((btn) => btn.addEventListener('click', () => setMapStyle(btn.dataset.style)));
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
        el.btnSteps.addEventListener('click', () => el.stepsDrawer.classList.toggle('hidden'));
        el.btnCloseSteps.addEventListener('click', () => el.stepsDrawer.classList.add('hidden'));
        el.btnEndTrip.addEventListener('click', clearRoute);

        // Place Card Actions
        el.btnClosePlace.addEventListener('click', () => el.placeCard.classList.add('hidden'));
        el.btnRoutePlace.addEventListener('click', () => {
            if (!state.selectedPlace) return;
            loadRouteTo(state.selectedPlace.lat, state.selectedPlace.lng, state.selectedPlace.name, false);
        });
        el.btnAddPlaceStop.addEventListener('click', () => {
            if (!state.selectedPlace) return;
            addIntermediateStop(state.selectedPlace);
            el.placeCard.classList.add('hidden');
            openPlannerModal();
        });
        el.btnDemoPlace.addEventListener('click', () => {
            if (!state.selectedPlace) return;
            loadRouteTo(state.selectedPlace.lat, state.selectedPlace.lng, state.selectedPlace.name, true);
        });

        // Settings Modal
        el.btnCloseSettings.addEventListener('click', () => el.settingsModal.classList.add('hidden'));
        el.settingsModal.addEventListener('click', (e) => { if (e.target === el.settingsModal) el.settingsModal.classList.add('hidden'); });
        el.unitToggle.querySelectorAll('button').forEach((btn) => btn.addEventListener('click', () => setUnits(btn.dataset.unit)));
        el.pitchSlider.addEventListener('input', () => {
            state.pitch = Number(el.pitchSlider.value);
            el.pitchVal.textContent = `${state.pitch}°`;
            localStorage.setItem('mtvm_pitch', String(state.pitch));
            updateVehicleVisuals();
        });
        el.toggle3dBuildings.addEventListener('change', () => {
            state.buildings3d = el.toggle3dBuildings.checked;
            localStorage.setItem('mtvm_3d_buildings', String(state.buildings3d));
            if (state.styleId !== 'google-earth' && state.map) state.map.setStyle(buildVectorStyle(state.styleId));
        });
        el.toggleTextOnlyMode.addEventListener('change', () => setTextOnlyMode(el.toggleTextOnlyMode.checked, true));
        el.btnTextHudPlanner.addEventListener('click', openPlannerModal);
        el.btnTextHudSettings.addEventListener('click', () => openSettingsModal(false));
        el.btnExitTextHud.addEventListener('click', () => setTextOnlyMode(false, true));
        el.btnTextHudMap.addEventListener('click', () => setTextOnlyMode(false, true));
        el.btnTextHudDemo.addEventListener('click', () => startDemoDrive());

        el.btnSaveGkey.addEventListener('click', () => {
            const key = el.googleApiKeyInput.value.trim();
            state.googleApiKey = key;
            localStorage.setItem('mtvm_google_key', key);
            window.TeslaAndroidBridge?.saveGoogleApiKey?.(key);
            el.settingsModal.classList.add('hidden');
            if (key.length >= 10) setMapStyle('google-earth');
            else showToast('Google Maps 3D API key cleared');
        });
        el.btnTeslaTheater.addEventListener('click', () => {
            window.location.href = `https://www.youtube.com/redirect?q=${encodeURIComponent(window.location.href)}`;
        });
        el.btnBrowserFs.addEventListener('click', () => {
            if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
            else document.exitFullscreen?.().catch(() => {});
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
        if (focusGoogleKey) setTimeout(() => el.googleApiKeyInput.focus(), 100);
    }

    function setTextOnlyMode(enabled, notifyBridge = true) {
        state.textOnlyMode = Boolean(enabled);
        localStorage.setItem('mtvm_text_only_mode', String(state.textOnlyMode));
        document.body.classList.toggle('text-only-mode', state.textOnlyMode);
        el.textOnlyHud.classList.toggle('hidden', !state.textOnlyMode);
        if (el.toggleTextOnlyMode) el.toggleTextOnlyMode.checked = state.textOnlyMode;
        if (state.textOnlyMode) {
            closePopovers();
            syncTextOnlyHud({ hasRoute: Boolean(state.route) });
            if (state.route) updateNavHud(state.demoProgressMeters);
            showToast('Large Navigation Text-Only Mode ON');
        } else {
            showToast('3D Virtual Map View Restored');
            if (state.map) state.map.resize();
        }
        if (notifyBridge) window.TeslaAndroidBridge?.saveTextOnlyMode?.(state.textOnlyMode);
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
        el.unitToggle.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.unit === unit));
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
        const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) - Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
        return (toDeg(Math.atan2(y, x)) + 360) % 360;
    }

    function lerpAngle(a, b, t) {
        const diff = ((b - a + 540) % 360) - 180;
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
                return { lng: lng1 + (lng2 - lng1) * frac, lat: lat1 + (lat2 - lat1) * frac, bearing: computeBearing(lat1, lng1, lat2, lng2) };
            }
        }
        return { lat: coords[0][1], lng: coords[0][0], bearing: 0 };
    }

    function getManeuverSvg(type, modifier) {
        if (type === 'arrive') {
            return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>`;
        }
        if (/left/i.test(modifier || '')) {
            return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 20V11a3 3 0 0 0-3-3H6"/><polyline points="10 4 6 8 10 12"/></svg>`;
        }
        if (/right/i.test(modifier || '')) {
            return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 20V11a3 3 0 0 1 3-3h7"/><polyline points="14 4 18 8 14 12"/></svg>`;
        }
        return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="20" x2="12" y2="5"/><polyline points="7 10 12 5 17 10"/></svg>`;
    }

    function escapeHtml(str) {
        return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function boot() {
        updateClock();
        setInterval(updateClock, 15000);
        updateVoiceButton();
        setUnits(state.units);
        updateSourceBadge();
        updateParkedUiLabels();
        bindEvents();
        if (state.textOnlyMode) setTextOnlyMode(true, false);
        initMap();
        connectCompanionStream();
        startBrowserGeolocation();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
})();
