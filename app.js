/* ============================================================================
 * VoltNav 3D — Neon-Style Multi-Stop 3D Navigation Engine
 * Features:
 *  - Neon-inspired 3D Night/Day vector maps, Satellite 3D & Google Earth 3D
 *  - Full Multi-Stop Route Planner: Start, multiple in-between Stops, End
 *  - Touch + Mouse Drag-to-Reorder, Inline Edit & Remove for every stop
 *  - Automatic Parked Location detection & persistence as default Start
 *  - Navigation History with Date, Time, Start/Stops/Destination & 1-Tap Re-Run
 *  - Extra-Large Navigation Text-Only HUD toggleable in Settings
 * ============================================================================ */

(() => {
    'use strict';

    const DEFAULT_POS = { lat: 37.7895, lng: -122.4018, heading: 46, speedMps: 0 };

    const CURATED_EV_CHARGERS = [
        { name: 'DC Fast Charger — San Francisco Market St', lat: 37.7866, lng: -122.4052, power: '250 kW V3', stalls: '16 stalls', voltnav: true },
        { name: 'DC Fast Charger — Embarcadero Center', lat: 37.7946, lng: -122.3995, power: '250 kW V3', stalls: '12 stalls', voltnav: true },
        { name: 'DC Fast Charger — Fisherman\'s Wharf', lat: 37.8065, lng: -122.4163, power: '250 kW V3', stalls: '20 stalls', voltnav: true },
        { name: 'DC Fast Charger — SOMA Harrison St', lat: 37.7798, lng: -122.3976, power: '325 kW V4', stalls: '24 stalls', voltnav: true },
        { name: 'DC Fast Charger — Mission Bay', lat: 37.7702, lng: -122.3915, power: '250 kW V3', stalls: '18 stalls', voltnav: true },
        { name: 'DC Fast Charger — Daly City', lat: 37.6879, lng: -122.4702, power: '250 kW V3', stalls: '20 stalls', voltnav: true },
        { name: 'DC Fast Charger — Palo Alto Town & Country', lat: 37.4383, lng: -122.1591, power: '250 kW V3', stalls: '16 stalls', voltnav: true }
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

    // Load saved Parked Location (null on first install/visit — saved only from real user location!)
    const initialParked = loadJsonStorage('mtvm_parked_location', null);

    // Load Navigation History (empty until user navigates real trips)
    function loadInitialHistory() {
        const stored = loadJsonStorage('mtvm_nav_history', null);
        return Array.isArray(stored) ? stored : [];
    }

    // Load Recent User Destinations (empty on first install/visit; grows as user parks, drives, or enters addresses)
    function loadInitialRecentDestinations() {
        const stored = loadJsonStorage('mtvm_recent_destinations', null);
        return Array.isArray(stored) ? stored : [];
    }

    // Application State
    const state = {
        styleId: localStorage.getItem('mtvm_style') || 'volt-dark',
        units: localStorage.getItem('mtvm_units') || 'imperial',
        pitch: Number(localStorage.getItem('mtvm_pitch') || 74),
        carColor: localStorage.getItem('mtvm_car_color') || 'pearl-white',
        carCustomHex: localStorage.getItem('mtvm_car_custom_hex') || '#38bdf8',
        carScale: Math.min(2.5, Math.max(0.5, Number(localStorage.getItem('mtvm_car_scale') || 1.0))),
        carPinchLock: false,
        buildings3d: localStorage.getItem('mtvm_3d_buildings') !== 'false',
        textOnlyMode: localStorage.getItem('mtvm_text_only_mode') === 'true',
        voiceEnabled: localStorage.getItem('mtvm_voice') !== 'false',
        googleApiKey: localStorage.getItem('mtvm_google_key') || '',
        grokApiKey: localStorage.getItem('mtvm_grok_key') || '',
        startingBatteryPct: Math.min(100, Math.max(10, Number(localStorage.getItem('mtvm_battery_pct') || 82))),
        grokMode: localStorage.getItem('mtvm_grok_mode') || 'car-bridge',
        cameraMode: 'chase',
        cameraLocked: true,
        evVisible: false,
        extendedView: false,
        allClearMode: 0, // 0 = Full HUD, 1 = Nav-Only Clean, 2 = Pure Full Map
        autoTheme: localStorage.getItem('mtvm_auto_theme') === 'true',
        wakeLock: null,
        lastCurveWarnTs: 0,
        tripStats: {
            startMs: Date.now(),
            distanceMeters: 0,
            maxSpeedMps: 0,
            lastLat: null,
            lastLng: null,
            gpsAccuracy: null,
            altitudeMeters: null
        },
        // Hiking & Outdoor GPS Coordinates State
        hikingMode: localStorage.getItem('mtvm_hiking_mode') === 'true',
        coordFormat: localStorage.getItem('mtvm_coord_format') || 'dd', // 'dd' | 'dms' | 'utm' | 'raw'
        hikeTrailhead: loadJsonStorage('mtvm_hike_trailhead', null),
        hikeBreadcrumbs: loadJsonStorage('mtvm_hike_breadcrumbs', []),
        hikeWaypoints: loadJsonStorage('mtvm_hike_waypoints', []),
        hikerMarker: null,
        trailheadMarker: null,
        waypointMarkers: [],
        car3dLayer: null,
        carRollDeg: 0,
        carSteerDeg: 0,
        carAccelPitchDeg: 0,
        prevSpeedMps: 0,
        prevHeading: DEFAULT_POS.heading,
        isBraking: false,
        upcomingTurnDir: null,

        // Vehicle & Auto-Parking State
        pos: {
            lat: initialParked ? initialParked.lat : DEFAULT_POS.lat,
            lng: initialParked ? initialParked.lng : DEFAULT_POS.lng,
            heading: DEFAULT_POS.heading,
            speedMps: 0
        },
        parkedLocation: initialParked,
        currentAreaLabel: initialParked?.subtitle || 'Current Location',
        wasDriving: false,
        stationarySinceMs: 0,
        lastTelemetryTs: 0,
        lastMovementTs: 0,
        moveAnchorLat: null,
        moveAnchorLng: null,
        sourceMode: 'READY',
        gear: 'P',
        currentSpeedLimitMph: 35,

        // Multi-Stop Planner State (Starts with saved Parked Location once user parks, or live GPS)
        stops: [
            {
                id: genStopId(),
                name: initialParked ? initialParked.name : 'Current Location',
                subtitle: initialParked ? initialParked.subtitle : 'Waiting for GPS or enter start address',
                lat: initialParked ? initialParked.lat : DEFAULT_POS.lat,
                lng: initialParked ? initialParked.lng : DEFAULT_POS.lng,
                isParkedStart: true
            }
        ],
        editingStopId: null,
        history: loadInitialHistory(),
        recentDestinations: loadInitialRecentDestinations(),

        // Active Route & Timeline State
        route: null, // { id, coords, cumDist, polylineLen, totalDist, totalDur, steps, stops, destName }
        gpsProgressMeters: 0,
        activeStepIdx: 0,
        lastSpokenStep: -1,
        lastTimelineRenderKey: '',
        selectedPlace: null,
        isRerouting: false,
        disclaimerReviewOnly: false,

        // Grok AI Voice Bridge, Live Transcribed Nav Steps & Voice Command State
        grokPendingPlace: null,
        grokCountdownSec: 0,
        grokCountdownTimer: null,
        grokNavSteps: [],
        grokNavActiveIdx: 0,
        grokNavRawTranscript: '',
        activeListenMode: null, // 'grok_reply' | 'grok_question' | 'driver_cmd' | 'where_to_go'
        nativeVoiceAvailable: Boolean(window.VoltNavAndroidBridge?.hasNativeVoice?.()),
        companionConnected: false,

        // Map & Markers
        map: null,
        mapReady: false,
        carMarker: null,
        parkedMarker: null,
        stopMarkers: [],
        evMarkers: [],
        google3dMap: null,
        google3dPolyline: null,
        googleScriptLoaded: false,

        // 4-Edge Swipe Clean Cockpit & Auto-Hiding Search Field (v1.5.0)
        gestureHud: localStorage.getItem('mtvm_gesture_hud') !== 'false',
        drawers: {
            top: false,
            left: false,
            right: false,
            bottom: false
        },
        lastEdgeSwipeTs: 0,
        gestureHintTimer: null,

        // 3D Car Toy Spinner, Snow Shovel & Seasonal Effects (v1.6.0 / v2.4.0)
        carToy: null,
        carToySnow: null,
        toyShovelWarnTimer: null,
        carToyOpen: false,
        carToyMaximized: false,
        seasonFx: null,

        // Interactive Illustrated Vehicle Tutorial (v2.3.0)
        tutorialShowOnStart: localStorage.getItem('mtvm_tutorial_startup') !== 'false',
        tutorialSlideIdx: 0,
        tutorialVehicle: localStorage.getItem('mtvm_tutorial_vehicle') || 'tesla',
        tutorialChainToWhereToGo: false
    };

    // DOM References
    const el = {
        map: document.getElementById('map'),
        google3d: document.getElementById('google3d-container'),
        seasonFxCanvas: document.getElementById('season-fx-canvas'),
        quakeFlashOverlay: document.getElementById('quake-flash-overlay'),
        missedRouteBanner: document.getElementById('missed-route-banner'),
        missedRouteTitle: document.getElementById('missed-route-title'),
        missedRouteDetail: document.getElementById('missed-route-detail'),
        missedRouteBar: document.getElementById('missed-route-bar'),
        btnDismissMissed: document.getElementById('btn-dismiss-missed'),
        curveWarningBanner: document.getElementById('curve-warning-banner'),
        curveWarningText: document.getElementById('curve-warning-text'),
        navCard: document.getElementById('nav-card'),
        navIcon: document.getElementById('nav-icon'),
        navDistance: document.getElementById('nav-distance'),
        navStopPill: document.getElementById('nav-stop-pill'),
        navInstruction: document.getElementById('nav-instruction'),
        navLaneStrip: document.getElementById('nav-lane-strip'),
        navNextStep: document.getElementById('nav-next-step'),
        searchShell: document.getElementById('search-shell'),
        hudDockLeft: document.getElementById('hud-dock-left'),
        hudDockRight: document.getElementById('hud-dock-right'),
        bottomSwipeTray: document.getElementById('bottom-swipe-tray'),
        edgeHandleTop: document.getElementById('edge-handle-top'),
        edgeHandleLeft: document.getElementById('edge-handle-left'),
        edgeHandleRight: document.getElementById('edge-handle-right'),
        edgeHandleBottom: document.getElementById('edge-handle-bottom'),
        btnCloseTopDrawer: document.getElementById('btn-close-top-drawer'),
        btnCloseBottomDrawer: document.getElementById('btn-close-bottom-drawer'),
        gestureHintPill: document.getElementById('gesture-hint-pill'),
        btnSeasons: document.getElementById('btn-seasons'),
        seasonDockLabel: document.getElementById('season-dock-label'),
        btnCarToy: document.getElementById('btn-car-toy'),
        btnStudioOpenToy: document.getElementById('btn-studio-open-toy'),
        btnBtmWhere: document.getElementById('btn-btm-where'),
        btnBtmToy: document.getElementById('btn-btm-toy'),
        btnBtmSeasons: document.getElementById('btn-btm-seasons'),
        btnBtmPark: document.getElementById('btn-btm-park'),
        btnBtmCoords: document.getElementById('btn-btm-coords'),
        btnBtmShare: document.getElementById('btn-btm-share'),
        btnBtmRotate: document.getElementById('btn-btm-rotate'),
        btnBtmClear: document.getElementById('btn-btm-clear'),
        toggleGestureHud: document.getElementById('toggle-gesture-hud'),
        smartBorderToggle: document.getElementById('smart-border-toggle'),
        orientationModeToggle: document.getElementById('orientation-mode-toggle'),
        screenProfileVal: document.getElementById('screen-profile-val'),
        toggleSfx: document.getElementById('toggle-sfx'),
        sfxVolumeSlider: document.getElementById('sfx-volume-slider'),
        sfxVolumeVal: document.getElementById('sfx-volume-val'),
        // 3D Car Toy Spinner, Snow Shovel & Seasonal Modal Elements
        carToyShell: document.getElementById('car-toy-shell'),
        carToyStage: document.getElementById('car-toy-stage'),
        carToyCanvas: document.getElementById('car-toy-canvas'),
        carToySnowCanvas: document.getElementById('car-toy-snow-canvas'),
        toyStageHint: document.getElementById('toy-stage-hint'),
        btnToyShovel: document.getElementById('btn-toy-shovel'),
        toySnowPctBadge: document.getElementById('toy-snow-pct-badge'),
        toyLiveDot: document.getElementById('toy-live-dot'),
        toyDrivePill: document.getElementById('toy-drive-pill'),
        btnToySfx: document.getElementById('btn-toy-sfx'),
        btnToyToggleCustom: document.getElementById('btn-toy-toggle-custom'),
        btnToyOpenSeasons: document.getElementById('btn-toy-open-seasons'),
        btnToyMaximize: document.getElementById('btn-toy-maximize'),
        btnCloseToy: document.getElementById('btn-close-toy'),
        btnToyZoomOut: document.getElementById('btn-toy-zoom-out'),
        btnToyZoomIn: document.getElementById('btn-toy-zoom-in'),
        toyZoomBadge: document.getElementById('toy-zoom-badge'),
        btnToySpin: document.getElementById('btn-toy-spin'),
        btnToyAutospin: document.getElementById('btn-toy-autospin'),
        btnToyBoost: document.getElementById('btn-toy-boost'),
        btnToyHorn: document.getElementById('btn-toy-horn'),
        btnToyDriveSync: document.getElementById('btn-toy-drive-sync'),
        btnToyReset: document.getElementById('btn-toy-reset'),
        toyCustomizer: document.getElementById('toy-customizer'),
        toyPaintSwatches: document.getElementById('toy-paint-swatches'),
        toyCustomSwatch: document.getElementById('toy-custom-swatch'),
        toyCustomColor: document.getElementById('toy-custom-color'),
        toyRimGroup: document.getElementById('toy-rim-group'),
        toyUnderglowGroup: document.getElementById('toy-underglow-group'),
        toyTopperGroup: document.getElementById('toy-topper-group'),
        btnToyWing: document.getElementById('btn-toy-wing'),
        btnToyTint: document.getElementById('btn-toy-tint'),
        btnToyLights: document.getElementById('btn-toy-lights'),
        seasonsModal: document.getElementById('seasons-modal'),
        btnCloseSeasons: document.getElementById('btn-close-seasons'),
        seasonsGrid: document.getElementById('seasons-grid'),
        seasonIntensityToggle: document.getElementById('season-intensity-toggle'),
        toggleSeasonAudio: document.getElementById('toggle-season-audio'),
        btnSeasonLaunchToy: document.getElementById('btn-season-launch-toy'),
        seasonAccumPill: document.getElementById('season-accum-pill'),
        btnAccumOpenSeasons: document.getElementById('btn-accum-open-seasons'),
        accumPillIcon: document.getElementById('accum-pill-icon'),
        accumPillPct: document.getElementById('accum-pill-pct'),
        accumPillMins: document.getElementById('accum-pill-mins'),
        accumPillBarFill: document.getElementById('accum-pill-bar-fill'),
        btnAccumSnap: document.getElementById('btn-accum-snap'),
        btnAccumHistory: document.getElementById('btn-accum-history'),
        accumHistoryCount: document.getElementById('accum-history-count'),
        btnAccumClear: document.getElementById('btn-accum-clear'),
        toggleSeasonAccum: document.getElementById('toggle-season-accum'),
        toggleSeasonDriveOnly: document.getElementById('toggle-season-drive-only'),
        seasonGoalToggle: document.getElementById('season-goal-toggle'),
        seasonAccumStatusTxt: document.getElementById('season-accum-status-txt'),
        seasonAccumStageBadge: document.getElementById('season-accum-stage-badge'),
        seasonAccumFill: document.getElementById('season-accum-fill'),
        btnSeasonSnapNow: document.getElementById('btn-season-snap-now'),
        btnSeasonResetAccum: document.getElementById('btn-season-reset-accum'),
        btnOpenFxHistory: document.getElementById('btn-open-fx-history'),
        seasonHistoryCount: document.getElementById('season-history-count'),
        fxHistoryModal: document.getElementById('fx-history-modal'),
        btnCloseFxHistory: document.getElementById('btn-close-fx-history'),
        fxHistoryViewer: document.getElementById('fx-history-viewer'),
        fxViewerImg: document.getElementById('fx-viewer-img'),
        fxViewerBadge: document.getElementById('fx-viewer-badge'),
        fxViewerMeta: document.getElementById('fx-viewer-meta'),
        fxViewerSummary: document.getElementById('fx-viewer-summary'),
        btnFxShareSocial: document.getElementById('btn-fx-share-social'),
        btnFxSavePhoto: document.getElementById('btn-fx-save-photo'),
        btnFxCopyText: document.getElementById('btn-fx-copy-text'),
        btnFxDeleteItem: document.getElementById('btn-fx-delete-item'),
        fxHistoryEmpty: document.getElementById('fx-history-empty'),
        btnFxCaptureEmpty: document.getElementById('btn-fx-capture-empty'),
        fxHistoryList: document.getElementById('fx-history-list'),
        btnFxCaptureNew: document.getElementById('btn-fx-capture-new'),
        btnFxClearAll: document.getElementById('btn-fx-clear-all'),
        fxShareModal: document.getElementById('fx-share-modal'),
        btnCloseFxShare: document.getElementById('btn-close-fx-share'),
        fxShareSafetyBox: document.getElementById('fx-share-safety-box'),
        fxShareMotionAlert: document.getElementById('fx-share-motion-alert'),
        chkShareRoadSafety: document.getElementById('chk-share-road-safety'),
        fxFbStatusTxt: document.getElementById('fx-fb-status-txt'),
        btnFbLogin: document.getElementById('btn-fb-login'),
        btnFbLogout: document.getElementById('btn-fb-logout'),
        fxFbProfileRow: document.getElementById('fx-fb-profile-row'),
        inputFbName: document.getElementById('input-fb-name'),
        btnFbSaveProfile: document.getElementById('btn-fb-save-profile'),
        fxShareThumb: document.getElementById('fx-share-thumb'),
        fxSharePhotoMeta: document.getElementById('fx-share-photo-meta'),
        fxFunPostsList: document.getElementById('fx-fun-posts-list'),
        fxShareCaptionInput: document.getElementById('fx-share-caption-input'),
        btnFxConfirmFb: document.getElementById('btn-fx-confirm-fb'),
        btnFxConfirmSocial: document.getElementById('btn-fx-confirm-social'),
        btnFxCopyPost: document.getElementById('btn-fx-copy-post'),
        chipCarToy: document.getElementById('chip-car-toy'),
        chipSeasons: document.getElementById('chip-seasons'),
        searchInput: document.getElementById('search-input'),
        searchClear: document.getElementById('search-clear'),
        searchResults: document.getElementById('search-results'),
        btnVoiceCmd: document.getElementById('btn-voice-cmd'),
        btnOpenPlannerTop: document.getElementById('btn-open-planner-top'),
        chipHikeMode: document.getElementById('chip-hike-mode'),
        chipAllClear: document.getElementById('chip-all-clear'),
        chipExtendView: document.getElementById('chip-extend-view'),
        chipSafetyHub: document.getElementById('chip-safety-hub'),
        chipGrokQuick: document.getElementById('chip-grok-quick'),
        chipPlannerQuick: document.getElementById('chip-planner-quick'),
        chipHistoryQuick: document.getElementById('chip-history-quick'),
        coordsHudPill: document.getElementById('coords-hud-pill'),
        btnCoordsFormat: document.getElementById('btn-coords-format'),
        coordsGpsDot: document.getElementById('coords-gps-dot'),
        coordsHudText: document.getElementById('coords-hud-text'),
        coordsHudFormatTag: document.getElementById('coords-hud-format-tag'),
        coordsHudElev: document.getElementById('coords-hud-elev'),
        coordsHudTrailhead: document.getElementById('coords-hud-trailhead'),
        btnCoordsCopy: document.getElementById('btn-coords-copy'),
        btnCoordsShare: document.getElementById('btn-coords-share'),
        btnWhereQuick: document.getElementById('btn-where-quick'),
        // Startup Where to Go Modal Elements
        whereToGoModal: document.getElementById('where-to-go-modal'),
        btnCloseWhereToGo: document.getElementById('btn-close-where-to-go'),
        whereToGoInput: document.getElementById('where-to-go-input'),
        whereClear: document.getElementById('where-clear'),
        btnWhereVoice: document.getElementById('btn-where-voice'),
        whereVoiceBtnLabel: document.getElementById('where-voice-btn-label'),
        whereVoiceStatus: document.getElementById('where-voice-status'),
        whereVoiceStatusText: document.getElementById('where-voice-status-text'),
        whereToGoResults: document.getElementById('where-to-go-results'),
        btnWhereGo: document.getElementById('btn-where-go'),
        btnWhereGrok: document.getElementById('btn-where-grok'),
        whereRecentWrap: document.getElementById('where-recent-wrap'),
        whereRecentList: document.getElementById('where-recent-list'),
        btnWhereSkip: document.getElementById('btn-where-skip'),
        // Grok Live Transcribed Nav Steps Main HUD Banner
        grokNavBanner: document.getElementById('grok-nav-banner'),
        grokNavCounter: document.getElementById('grok-nav-counter'),
        btnGrokHudListen: document.getElementById('btn-grok-hud-listen'),
        btnGrokHudAll: document.getElementById('btn-grok-hud-all'),
        btnGrokHudClose: document.getElementById('btn-grok-hud-close'),
        grokNavIcon: document.getElementById('grok-nav-icon'),
        grokNavDist: document.getElementById('grok-nav-dist'),
        grokNavActionTag: document.getElementById('grok-nav-action-tag'),
        grokNavInstruction: document.getElementById('grok-nav-instruction'),
        grokNavThen: document.getElementById('grok-nav-then'),
        btnGrokStepPrev: document.getElementById('btn-grok-step-prev'),
        btnGrokStepSpeak: document.getElementById('btn-grok-step-speak'),
        btnGrokStepNext: document.getElementById('btn-grok-step-next'),
        parkedPillText: document.getElementById('parked-pill-text'),
        sourceDot: document.getElementById('source-dot'),
        sourceLabel: document.getElementById('source-label'),
        clockPill: document.getElementById('clock-pill'),
        btnAllClear: document.getElementById('btn-all-clear'),
        btnExtendView: document.getElementById('btn-extend-view'),
        extendViewLabel: document.getElementById('extend-view-label'),
        btnHikeMode: document.getElementById('btn-hike-mode'),
        btnSafetyHub: document.getElementById('btn-safety-hub'),
        allClearBar: document.getElementById('all-clear-bar'),
        btnAllClearCycle: document.getElementById('btn-all-clear-cycle'),
        btnAllClearRestore: document.getElementById('btn-all-clear-restore'),
        btnGrok: document.getElementById('btn-grok'),
        btnTextHudQuick: document.getElementById('btn-text-hud-quick'),
        btnPlanner: document.getElementById('btn-planner'),
        btnHistory: document.getElementById('btn-history'),
        btnCameraMode: document.getElementById('btn-camera-mode'),
        cameraModeLabel: document.getElementById('camera-mode-label'),
        btnCarStudio: document.getElementById('btn-car-studio'),
        carStudioPopover: document.getElementById('car-studio-popover'),
        btnCarReset: document.getElementById('btn-car-reset'),
        btnPinchLock: document.getElementById('btn-pinch-lock'),
        studioScaleVal: document.getElementById('studio-scale-val'),
        studioScaleSlider: document.getElementById('studio-scale-slider'),
        btnScaleDown: document.getElementById('btn-scale-down'),
        btnScaleUp: document.getElementById('btn-scale-up'),
        studioPaintSwatches: document.getElementById('studio-paint-swatches'),
        studioColorName: document.getElementById('studio-color-name'),
        studioCustomSwatch: document.getElementById('studio-custom-swatch'),
        studioCustomColor: document.getElementById('studio-custom-color'),
        carScaleHud: document.getElementById('car-scale-hud'),
        carScaleHudVal: document.getElementById('car-scale-hud-val'),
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
        speedRing: document.getElementById('speed-ring'),
        speedLimitCircle: document.getElementById('speed-limit-circle'),
        speedValue: document.getElementById('speed-value'),
        speedUnit: document.getElementById('speed-unit'),
        speedLimit: document.getElementById('speed-limit'),
        compassDir: document.getElementById('compass-dir'),
        compassDeg: document.getElementById('compass-deg'),
        tripBar: document.getElementById('trip-bar'),
        lowBatteryBanner: document.getElementById('low-battery-banner'),
        lowBatteryText: document.getElementById('low-battery-text'),
        btnInsertCharger: document.getElementById('btn-insert-charger'),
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
        // Grok AI Voice Co-Pilot Modal
        grokModal: document.getElementById('grok-modal'),
        btnCloseGrok: document.getElementById('btn-close-grok'),
        grokModeToggle: document.getElementById('grok-mode-toggle'),
        grokBridgeStatus: document.getElementById('grok-bridge-status'),
        grokQuestionInput: document.getElementById('grok-question-input'),
        btnGrokDictateQ: document.getElementById('btn-grok-dictate-q'),
        btnSpeakToGrok: document.getElementById('btn-speak-to-grok'),
        btnListenGrok: document.getElementById('btn-listen-grok'),
        grokWaveLabel: document.getElementById('grok-wave-label'),
        grokWaveBars: document.getElementById('grok-wave-bars'),
        btnClearGrokTranscript: document.getElementById('btn-clear-grok-transcript'),
        grokSpokenPrompt: document.getElementById('grok-spoken-prompt'),
        grokTranscriptInput: document.getElementById('grok-transcript-input'),
        btnParseGrok: document.getElementById('btn-parse-grok'),
        btnStopGrokVoice: document.getElementById('btn-stop-grok-voice'),
        grokStepsCard: document.getElementById('grok-steps-card'),
        grokStepsCountPill: document.getElementById('grok-steps-count-pill'),
        grokStepsList: document.getElementById('grok-steps-list'),
        btnGrokShowStepsHud: document.getElementById('btn-grok-show-steps-hud'),
        btnGrokReadSteps: document.getElementById('btn-grok-read-steps'),
        grokResultCard: document.getElementById('grok-result-card'),
        grokCountdownPill: document.getElementById('grok-countdown-pill'),
        grokMatchName: document.getElementById('grok-match-name'),
        grokMatchAddr: document.getElementById('grok-match-addr'),
        grokMatchMeta: document.getElementById('grok-match-meta'),
        btnGrokGoNow: document.getElementById('btn-grok-go-now'),
        btnGrokAddStop: document.getElementById('btn-grok-add-stop'),
        btnGrokCancelRedirect: document.getElementById('btn-grok-cancel-redirect'),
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
        // Settings & Text-Only Auto-Scrolling Timeline HUD
        settingsModal: document.getElementById('settings-modal'),
        btnCloseSettings: document.getElementById('btn-close-settings'),
        unitToggle: document.getElementById('unit-toggle'),
        batterySlider: document.getElementById('battery-slider'),
        batteryVal: document.getElementById('battery-val'),
        carPaintSwatches: document.getElementById('car-paint-swatches'),
        settingsCustomSwatch: document.getElementById('settings-custom-swatch'),
        settingsCustomColor: document.getElementById('settings-custom-color'),
        carScaleSlider: document.getElementById('car-scale-slider'),
        carScaleVal: document.getElementById('car-scale-val'),
        pitchSlider: document.getElementById('pitch-slider'),
        pitchVal: document.getElementById('pitch-val'),
        toggle3dBuildings: document.getElementById('toggle-3d-buildings'),
        toggleTextOnlyMode: document.getElementById('toggle-text-only-mode'),
        textOnlyHud: document.getElementById('text-only-hud'),
        textHudTimelineWrap: document.getElementById('text-hud-timeline-wrap'),
        textHudTimeline: document.getElementById('text-hud-timeline'),
        textHudIdle: document.getElementById('text-hud-idle'),
        textHudDest: document.getElementById('text-hud-dest'),
        textHudSpeed: document.getElementById('text-hud-speed'),
        textHudSpeedUnit: document.getElementById('text-hud-speed-unit'),
        textHudEta: document.getElementById('text-hud-eta'),
        textHudRemDist: document.getElementById('text-hud-rem-dist'),
        textHudArrival: document.getElementById('text-hud-arrival'),
        btnTextHudGrok: document.getElementById('btn-text-hud-grok'),
        btnTextHudPlanner: document.getElementById('btn-text-hud-planner'),
        btnTextHudSettings: document.getElementById('btn-text-hud-settings'),
        btnExitTextHud: document.getElementById('btn-exit-text-hud'),
        btnTextHudWhere: document.getElementById('btn-text-hud-where'),
        btnTextHudIdleGrok: document.getElementById('btn-text-hud-idle-grok'),
        btnTextHudMap: document.getElementById('btn-text-hud-map'),
        grokApiKeyInput: document.getElementById('grok-api-key'),
        btnSaveGrokKey: document.getElementById('btn-save-grok-key'),
        googleApiKeyInput: document.getElementById('google-api-key'),
        btnSaveGkey: document.getElementById('btn-save-gkey'),
        btnCarTheater: document.getElementById('btn-car-theater'),
        btnBrowserFs: document.getElementById('btn-browser-fs'),
        toggleAutoTheme: document.getElementById('toggle-auto-theme'),
        btnViewDisclaimer: document.getElementById('btn-view-disclaimer'),
        // Trip Computer & Emergency Safety Hub Modal
        safetyHubModal: document.getElementById('safety-hub-modal'),
        btnCloseSafetyHub: document.getElementById('btn-close-safety-hub'),
        btnResetTripStats: document.getElementById('btn-reset-trip-stats'),
        tcDistance: document.getElementById('tc-distance'),
        tcTime: document.getElementById('tc-time'),
        tcAvgSpeed: document.getElementById('tc-avg-speed'),
        tcMaxSpeed: document.getElementById('tc-max-speed'),
        tcGpsAcc: document.getElementById('tc-gps-acc'),
        tcAltitude: document.getElementById('tc-altitude'),
        wakelockStatus: document.getElementById('wakelock-status'),
        // Hiker & Trail GPS Hub Modal
        hikeModal: document.getElementById('hike-modal'),
        btnCloseHike: document.getElementById('btn-close-hike'),
        toggleHikeMode: document.getElementById('toggle-hike-mode'),
        hikeGpsStatus: document.getElementById('hike-gps-status'),
        hikeCoordDd: document.getElementById('hike-coord-dd'),
        hikeCoordDms: document.getElementById('hike-coord-dms'),
        hikeCoordUtm: document.getElementById('hike-coord-utm'),
        hikeElevation: document.getElementById('hike-elevation'),
        hikeHeading: document.getElementById('hike-heading'),
        hikeAccuracy: document.getElementById('hike-accuracy'),
        hikeCrumbDist: document.getElementById('hike-crumb-dist'),
        btnHikeCopy: document.getElementById('btn-hike-copy'),
        btnHikeSosShare: document.getElementById('btn-hike-sos-share'),
        hikeTrailheadStatus: document.getElementById('hike-trailhead-status'),
        btnSetTrailhead: document.getElementById('btn-set-trailhead'),
        btnBacktrackTrailhead: document.getElementById('btn-backtrack-trailhead'),
        btnDropWaypoint: document.getElementById('btn-drop-waypoint'),
        btnClearBreadcrumbs: document.getElementById('btn-clear-breadcrumbs'),
        btnClearWaypoints: document.getElementById('btn-clear-waypoints'),
        hikeWaypointsList: document.getElementById('hike-waypoints-list'),
        // Startup Safety Disclaimer Modal
        safetyDisclaimerModal: document.getElementById('safety-disclaimer-modal'),
        disclaimerCheckbox: document.getElementById('disclaimer-checkbox'),
        btnAcceptDisclaimer: document.getElementById('btn-accept-disclaimer'),
        // Interactive Illustrated Vehicle Tutorial Modal (v2.3.0)
        chipTutorial: document.getElementById('chip-tutorial'),
        toggleTutorialStartup: document.getElementById('toggle-tutorial-startup'),
        btnOpenTutorialSettings: document.getElementById('btn-open-tutorial-settings'),
        btnWhereTutorial: document.getElementById('btn-where-tutorial'),
        tutorialModal: document.getElementById('tutorial-modal'),
        tutorialStepCounter: document.getElementById('tutorial-step-counter'),
        tutorialSlideTitle: document.getElementById('tutorial-slide-title'),
        btnTutorialNarrate: document.getElementById('btn-tutorial-narrate'),
        btnTutorialSkip: document.getElementById('btn-tutorial-skip'),
        tutorialVehicleTabs: document.getElementById('tutorial-vehicle-tabs'),
        tutorialProgressFill: document.getElementById('tutorial-progress-fill'),
        tutorialGraphicStage: document.getElementById('tutorial-graphic-stage'),
        tutorialSlideDesc: document.getElementById('tutorial-slide-desc'),
        tutorialHighlights: document.getElementById('tutorial-highlights'),
        tutorialVehicleTip: document.getElementById('tutorial-vehicle-tip'),
        tutorialDots: document.getElementById('tutorial-dots'),
        btnTutorialTry: document.getElementById('btn-tutorial-try'),
        chkTutorialStartup: document.getElementById('chk-tutorial-startup'),
        btnTutorialPrev: document.getElementById('btn-tutorial-prev'),
        btnTutorialNext: document.getElementById('btn-tutorial-next'),
        toast: document.getElementById('toast')
    };

    /* ========================================================================
     * 1. BUILT-IN HIGH-DETAIL 3D CITY + VOLTNAV NIGHT/DAY PALETTE + GLOBAL TILES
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

    // Neon Night & Day Color Palettes
    function getThemePalette(mode) {
        const isDark = mode !== 'volt-day';
        return isDark
            ? {
                bg: '#070d1f',
                water: '#051c38',
                waterEdge: '#38e8ff',
                park: '#0c2a2a',
                roadMinor: '#152342',
                roadMajor: '#1e3562',
                roadPrimary: '#284a85',
                roadMotorway: '#0ea5e9',
                roadMotorwayCasing: '#075985',
                labelColor: '#e0f2fe',
                labelHalo: '#060c1a',
                bldgLow: '#101d3b',
                bldgMid: '#1a3466',
                bldgTall: '#2856a1',
                bldgSkyscraper: '#38bdf8',
                bldgOpacity: 0.92,
                skyColor: '#030816',
                horizonColor: '#0e2d66'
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
        const isDark = mode === 'volt-dark';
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
            name: `VoltNav-3D-${mode}`,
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
     * 2. INITIALIZE MAPLIBRE 3D ENGINE & NEON PURPLE ROUTE RIBBON
     * ======================================================================== */
    function initMap() {
        const initialStyle = state.styleId === 'google-earth' ? 'volt-dark' : state.styleId;
        updateBodyTheme(initialStyle);

        state.map = new maplibregl.Map({
            container: 'map',
            style: buildVectorStyle(initialStyle),
            center: [state.pos.lng, state.pos.lat],
            zoom: 17.4,
            pitch: state.pitch,
            bearing: state.pos.heading,
            antialias: true,
            preserveDrawingBuffer: true,
            maxPitch: 79,
            attributionControl: true
        });

        state.map.on('error', () => {});

        state.map.on('load', () => {
            state.mapReady = true;
            ensureRouteLayers();
            ensureHikeBreadcrumbLayer();
            ensureCarMarker();
            ensureHikerMarker();
            ensure3DCarLayer();
            renderParkedMarker();
            renderHikeBreadcrumb();
            renderHikeMarkers();
            syncHikerVehicleVisualMode();
            attachLivePlanetTilesIfOnline();
            updateVehicleVisuals();

            if (state.evVisible) renderEvMarkers();

            // Start clean without any demo route — user picks destination in "Where to Go?"
            syncTextOnlyHud({ hasRoute: false });
            cyberCockpitSuite?.onMapReady?.();
        });

        state.map.on('style.load', () => {
            ensureRouteLayers();
            ensureHikeBreadcrumbLayer();
            ensure3DCarLayer();
            renderHikeBreadcrumb();
            syncHikerVehicleVisualMode();
            if (state.route) renderRouteOnMap();
            attachLivePlanetTilesIfOnline();
        });

        state.map.on('dragstart', () => {
            if (state.cameraLocked) {
                state.cameraLocked = false;
                el.btnRecenter.classList.remove('active');
            }
            if (state.gestureHud) {
                closeAllEdgeDrawers();
            }
        });

        state.map.on('click', (e) => {
            // If any edge swipe drawer is open, tapping the map cleanly tucks it away first
            if (state.gestureHud && hasAnyOpenEdgeDrawer()) {
                closeAllEdgeDrawers();
                closePopovers();
                return;
            }
            // Tapping directly on the 3D EV car opens the 3D EV Studio (Scale & Paint)!
            if (state.map && state.styleId !== 'google-earth') {
                const carPt = state.map.project([state.pos.lng, state.pos.lat]);
                const tapDist = Math.hypot(e.point.x - carPt.x, e.point.y - carPt.y);
                if (tapDist <= Math.max(54, 52 * state.carScale)) {
                    openCarStudioPopover(true);
                    return;
                }
            }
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

        initCarPinchGestures();
    }

    // Cyber-Neon Electric Blue Glowing 3D Route Ribbon + Live Red Traffic Congestion Overlay
    function ensureRouteLayers() {
        const m = state.map;
        if (!m) return;

        if (!m.getSource('route-src')) {
            m.addSource('route-src', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        }
        if (!m.getSource('route-traffic-src')) {
            m.addSource('route-traffic-src', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        }

        const beforeId = m.getLayer('building-3d')
            ? 'building-3d'
            : (m.getLayer('local-building-3d') ? 'local-building-3d' : undefined);

        if (!m.getLayer('route-glow')) {
            m.addLayer({
                id: 'route-glow', type: 'line', source: 'route-src',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': '#00a6ff',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 11, 18, 16, 36, 19, 56],
                    'line-opacity': 0.56,
                    'line-blur': 16
                }
            }, beforeId);
        }

        if (!m.getLayer('route-casing')) {
            m.addLayer({
                id: 'route-casing', type: 'line', source: 'route-src',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': '#22e6ff',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 11, 9, 16, 18, 19, 28],
                    'line-opacity': 0.96
                }
            }, beforeId);
        }

        if (!m.getLayer('route-core')) {
            m.addLayer({
                id: 'route-core', type: 'line', source: 'route-src',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': '#e8fdff',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 11, 4, 16, 8.5, 19, 14],
                    'line-opacity': 0.95
                }
            }, beforeId);
        }

        if (!m.getLayer('route-traffic-glow')) {
            m.addLayer({
                id: 'route-traffic-glow', type: 'line', source: 'route-traffic-src',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': '#ff2244',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 11, 16, 16, 30, 19, 44],
                    'line-opacity': 0.55,
                    'line-blur': 12
                }
            }, beforeId);
        }

        if (!m.getLayer('route-traffic-core')) {
            m.addLayer({
                id: 'route-traffic-core', type: 'line', source: 'route-traffic-src',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': '#ff4d6d',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 11, 6, 16, 12, 19, 19],
                    'line-opacity': 0.95
                }
            }, beforeId);
        }
    }

    function ensureCarMarker() {
        if (state.carMarker || !state.map) return;
        const container = document.createElement('div');
        container.className = 'ev-car-marker';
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

    // Attach True 3D Procedural WebGL EV Sedan (Unreal Chase-Cam Visualization!)
    function ensure3DCarLayer() {
        const m = state.map;
        if (!m || !window.VoltNav3DCar || state.hikingMode) return;
        try {
            if (!m.getLayer('voltnav-3d-ev-car')) {
                state.car3dLayer = window.VoltNav3DCar.createLayer(() => ({
                    lat: state.pos.lat,
                    lng: state.pos.lng,
                    heading: state.pos.heading,
                    speedMps: state.pos.speedMps,
                    carColor: state.carColor,
                    customHex: state.carColor === 'custom' ? state.carCustomHex : null,
                    carScaleMultiplier: state.carScale,
                    isNight: state.styleId === 'volt-dark',
                    isBraking: state.isBraking,
                    turnSignal: state.upcomingTurnDir,
                    rollDeg: state.carRollDeg,
                    accelPitchDeg: state.carAccelPitchDeg
                }));
                m.addLayer(state.car3dLayer);
            }
            // Hide flat 2D DOM marker whenever true 3D WebGL EV car is active
            if (state.carMarker) {
                state.carMarker.getElement()?.classList.add('hidden-by-3d');
            }
        } catch (err) {
            console.warn('Fallback to 2D car marker:', err);
            if (state.carMarker) {
                state.carMarker.getElement()?.classList.remove('hidden-by-3d');
            }
        }
    }

    /* ========================================================================
     * 2B. INTERACTIVE 3D CAR PINCH-TO-SCALE & PAINT STUDIO
     * ======================================================================== */
    let carScaleHudTimer = null;

    function syncCarStudioUi() {
        const scaleStr = `${state.carScale.toFixed(2)}×`;
        if (el.studioScaleVal) el.studioScaleVal.textContent = scaleStr;
        if (el.studioScaleSlider) el.studioScaleSlider.value = String(state.carScale);
        if (el.carScaleVal) el.carScaleVal.textContent = scaleStr;
        if (el.carScaleSlider) el.carScaleSlider.value = String(state.carScale);
        if (el.btnPinchLock) el.btnPinchLock.classList.toggle('active', state.carPinchLock);

        const isCustom = state.carColor === 'custom';
        const label = isCustom
            ? `Custom (${state.carCustomHex.toUpperCase()})`
            : (window.VoltNav3DCar?.PAINT_PRESETS?.[state.carColor]?.name || 'Pearl White');
        if (el.studioColorName) el.studioColorName.textContent = label;

        [el.studioPaintSwatches, el.carPaintSwatches, el.toyPaintSwatches].forEach((group) => {
            if (!group) return;
            group.querySelectorAll('.paint-swatch[data-color]').forEach((s) => {
                s.classList.toggle('active', !isCustom && s.dataset.color === state.carColor);
            });
        });

        [el.studioCustomSwatch, el.settingsCustomSwatch, el.toyCustomSwatch].forEach((sw) => {
            if (!sw) return;
            sw.classList.toggle('active', isCustom);
            if (isCustom) sw.style.background = state.carCustomHex;
            else sw.style.background = '';
        });
        if (el.studioCustomColor) el.studioCustomColor.value = state.carCustomHex;
        if (el.settingsCustomColor) el.settingsCustomColor.value = state.carCustomHex;
        if (el.toyCustomColor) el.toyCustomColor.value = state.carCustomHex;
        state.carToy?.setPaint(state.carColor, state.carCustomHex);
    }

    function setCarScale(nextScale, showFloatingHud = false) {
        const clamped = Math.round(Math.min(2.5, Math.max(0.5, Number(nextScale) || 1.0)) * 20) / 20;
        state.carScale = clamped;
        localStorage.setItem('mtvm_car_scale', String(clamped));
        syncCarStudioUi();
        state.map?.triggerRepaint();

        if (showFloatingHud && el.carScaleHud && el.carScaleHudVal) {
            el.carScaleHudVal.textContent = `${clamped.toFixed(2)}×`;
            el.carScaleHud.classList.remove('hidden');
            clearTimeout(carScaleHudTimer);
            carScaleHudTimer = setTimeout(() => {
                el.carScaleHud?.classList.add('hidden');
            }, 1150);
        }
    }

    function setCarColor(colorId, customHex = null, announce = true) {
        if (colorId === 'custom' && customHex) {
            state.carColor = 'custom';
            state.carCustomHex = customHex;
            localStorage.setItem('mtvm_car_color', 'custom');
            localStorage.setItem('mtvm_car_custom_hex', customHex);
        } else {
            state.carColor = colorId || 'pearl-white';
            localStorage.setItem('mtvm_car_color', state.carColor);
        }
        syncCarStudioUi();
        state.map?.triggerRepaint();
        if (announce) {
            window.VoltNavSfx?.playCustomizePop(1.08);
            const label = state.carColor === 'custom'
                ? `Custom ${state.carCustomHex.toUpperCase()}`
                : (window.VoltNav3DCar?.PAINT_PRESETS?.[state.carColor]?.name || state.carColor);
            showToast(`3D EV Paint: ${label}`);
        }
    }

    function openCarStudioPopover(forceOpen = false) {
        if (!el.carStudioPopover) return;
        el.stylePopover?.classList.add('hidden');
        syncCarStudioUi();
        if (forceOpen) el.carStudioPopover.classList.remove('hidden');
        else el.carStudioPopover.classList.toggle('hidden');
        el.btnCarStudio?.classList.toggle('active', !el.carStudioPopover.classList.contains('hidden'));
    }

    // Pinch In / Out Directly on the 3D Car (Capture-phase so map zoom never hijacks it!)
    function initCarPinchGestures() {
        const mapEl = document.getElementById('map');
        if (!mapEl || mapEl.dataset.carPinchBound === '1') return;
        mapEl.dataset.carPinchBound = '1';

        let pinchingCar = false;
        let startDist = 1;
        let startScale = 1;

        function getTouchDist(t1, t2) {
            return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
        }

        function isTouchNearCar(t1, t2) {
            if (!state.map || state.styleId === 'google-earth') return false;
            if (state.carPinchLock) return true;
            if (el.carStudioPopover && !el.carStudioPopover.classList.contains('hidden')) return true;

            const rect = mapEl.getBoundingClientRect();
            const carPt = state.map.project([state.pos.lng, state.pos.lat]);
            const midX = ((t1.clientX + t2.clientX) * 0.5) - rect.left;
            const midY = ((t1.clientY + t2.clientY) * 0.5) - rect.top;
            const dMid = Math.hypot(midX - carPt.x, midY - carPt.y);
            const d1 = Math.hypot((t1.clientX - rect.left) - carPt.x, (t1.clientY - rect.top) - carPt.y);
            const d2 = Math.hypot((t2.clientX - rect.left) - carPt.x, (t2.clientY - rect.top) - carPt.y);
            const hitRadius = Math.max(155, 135 * state.carScale);
            return dMid <= hitRadius || d1 <= hitRadius * 0.85 || d2 <= hitRadius * 0.85;
        }

        mapEl.addEventListener('touchstart', (e) => {
            if (e.touches.length === 2 && isTouchNearCar(e.touches[0], e.touches[1])) {
                pinchingCar = true;
                startDist = Math.max(12, getTouchDist(e.touches[0], e.touches[1]));
                startScale = state.carScale;
                state.map?.touchZoomRotate?.disable();
                e.preventDefault();
                e.stopPropagation();
                setCarScale(startScale, true);
            }
        }, { capture: true, passive: false });

        mapEl.addEventListener('touchmove', (e) => {
            if (!pinchingCar || e.touches.length !== 2) return;
            e.preventDefault();
            e.stopPropagation();
            const curDist = getTouchDist(e.touches[0], e.touches[1]);
            const ratio = curDist / startDist;
            const targetScale = Math.min(2.5, Math.max(0.5, startScale * ratio));
            setCarScale(targetScale, true);
        }, { capture: true, passive: false });

        function endCarPinch() {
            if (!pinchingCar) return;
            pinchingCar = false;
            setTimeout(() => state.map?.touchZoomRotate?.enable(), 60);
        }

        mapEl.addEventListener('touchend', endCarPinch, { capture: true });
        mapEl.addEventListener('touchcancel', endCarPinch, { capture: true });

        // Desktop / Car Trackpad bonus: Shift + Scroll Wheel scales the 3D car smoothly
        mapEl.addEventListener('wheel', (e) => {
            const studioOpen = el.carStudioPopover && !el.carStudioPopover.classList.contains('hidden');
            if (!e.shiftKey && !(studioOpen && (e.ctrlKey || e.altKey))) return;
            e.preventDefault();
            e.stopPropagation();
            const step = e.deltaY < 0 ? 0.1 : -0.1;
            setCarScale(state.carScale + step, true);
        }, { capture: true, passive: false });
    }

    /* ========================================================================
     * 3. AUTO PARKED LOCATION & REAL USER RECENT DESTINATIONS
     * ======================================================================== */
    function saveRecentDestination(place) {
        if (!place || typeof place.lat !== 'number' || typeof place.lng !== 'number') return;
        if (!Number.isFinite(place.lat) || !Number.isFinite(place.lng)) return;
        if (Math.abs(place.lat) < 0.001 && Math.abs(place.lng) < 0.001) return;
        const cleanName = String(place.name || '').trim();
        if (!cleanName || /^current location$/i.test(cleanName) || /^parked\s*•\s*current location$/i.test(cleanName)) return;

        const cleanSubtitle = String(place.subtitle || `${place.lat.toFixed(4)}, ${place.lng.toFixed(4)}`).trim();
        const isEv = Boolean(place.isEv || /charger|supercharger|voltnav/i.test(cleanName));
        const entry = {
            name: cleanName,
            subtitle: cleanSubtitle,
            lat: place.lat,
            lng: place.lng,
            kind: place.kind || 'destination',
            isEv,
            savedAt: Date.now()
        };

        const filtered = (state.recentDestinations || []).filter((existing) => {
            const sameName = existing.name && existing.name.toLowerCase() === cleanName.toLowerCase();
            const sameCoords = typeof existing.lat === 'number' && typeof existing.lng === 'number' &&
                Math.abs(existing.lat - entry.lat) < 0.00035 &&
                Math.abs(existing.lng - entry.lng) < 0.00035;
            return !sameName && !sameCoords;
        });

        state.recentDestinations = [entry, ...filtered].slice(0, 20);
        saveJsonStorage('mtvm_recent_destinations', state.recentDestinations);
        try {
            window.VoltNavAndroidBridge?.saveRecentDestination?.(
                entry.name,
                entry.subtitle,
                entry.lat,
                entry.lng,
                entry.isEv
            );
        } catch (_) {}
        if (typeof renderWhereRecentDestinations === 'function') {
            renderWhereRecentDestinations();
        }
    }

    function renderParkedMarker() {
        if (!state.map) return;
        if (!state.parkedLocation) {
            if (state.parkedMarker) {
                state.parkedMarker.remove();
                state.parkedMarker = null;
            }
            updateParkedUiLabels();
            return;
        }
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
        if (!p) {
            if (el.parkedPillText) el.parkedPillText.textContent = 'Park: Waiting for GPS';
            if (el.parkedBannerAddr) el.parkedBannerAddr.textContent = 'Auto-saves where you park once GPS connects';
            return;
        }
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
        saveRecentDestination({
            name: state.parkedLocation.name,
            subtitle: state.parkedLocation.subtitle,
            lat,
            lng,
            kind: 'parked'
        });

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
        if (!silent) {
            window.VoltNavSfx?.playSuccessPing();
            showToast(`🅿️ Parked location saved: ${addrName.replace(/^Parked\s*•\s*/i, '')}`);
        }
    }

    function resetStartToParked() {
        const p = state.parkedLocation || {
            name: 'Current Location',
            subtitle: state.currentAreaLabel || `${state.pos.lat.toFixed(4)}, ${state.pos.lng.toFixed(4)}`,
            lat: state.pos.lat,
            lng: state.pos.lng
        };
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
        showToast(state.parkedLocation ? 'Start set to your Parked Location' : 'Start set to your Current Location');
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
                            ? `<input class="stop-edit-input" data-stop-id="${stop.id}" type="text" value="${escapeHtml(stop.name === 'New Stop' ? '' : stop.name)}" placeholder="Type address, street, or Fast Charger..." autocomplete="off" />`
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

            // Pointer/Touch Drag-to-Reorder on the ⋮⋮ handle (In-Car & Android Touchscreen)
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

        // Offer user's real Parked Location shortcut only after a parked location has been saved
        const parkedShortcut = state.parkedLocation
            ? {
                name: state.parkedLocation.name,
                subtitle: `Use Parked Location • ${state.parkedLocation.subtitle}`,
                lat: state.parkedLocation.lat,
                lng: state.parkedLocation.lng,
                isParkedStart: true
            }
            : null;

        if (trimmed.length >= 2) {
            results = await geocodeAddress(trimmed);
        } else {
            const savedList = (state.recentDestinations || []).filter((r) => {
                if (!parkedShortcut) return true;
                return r.name.toLowerCase() !== parkedShortcut.name.toLowerCase();
            });
            results = [...(parkedShortcut ? [parkedShortcut] : []), ...savedList.slice(0, 5)];
        }

        if (trimmed.length >= 2 && results.length === 0) {
            // Fall back only to user's own saved destinations if offline
            const lower = trimmed.toLowerCase();
            results = (state.recentDestinations || []).filter((p) =>
                (p.name || '').toLowerCase().includes(lower) || (p.subtitle || '').toLowerCase().includes(lower)
            );
        }

        if (results.length === 0) {
            const emptyMsg = trimmed.length >= 2
                ? 'No matching addresses found'
                : 'Type an address or place name to search';
            el.plannerAutocomplete.innerHTML = `<div class="search-result-item"><span class="search-result-sub">${emptyMsg}</span></div>`;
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
                    if (!picked.isParkedStart) {
                        saveRecentDestination({
                            name: picked.name,
                            subtitle: picked.subtitle || '',
                            lat: picked.lat,
                            lng: picked.lng,
                            kind: 'input'
                        });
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
        stops.slice(1).forEach((s) => {
            saveRecentDestination({
                name: s.name,
                subtitle: s.subtitle || '',
                lat: s.lat,
                lng: s.lng,
                kind: 'driven'
            });
        });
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
                computeMultiStopRoute(state.stops, true);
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
    async function computeMultiStopRoute(rawStops, recordHistory = true) {
        const validStops = (rawStops || []).filter((s) => typeof s.lat === 'number' && typeof s.lng === 'number');
        if (validStops.length < 2) {
            showToast('Please set both a Start and Destination address');
            return;
        }

        let routeData = null;
        const coordStr = validStops.map((s) => `${s.lng},${s.lat}`).join(';');

        try {
            const url = state.hikingMode
                ? `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${coordStr}?overview=full&geometries=geojson&steps=true`
                : `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson&steps=true`;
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
        routeData.id = `route_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        routeData.polylineLen = routeData.cumDist[routeData.cumDist.length - 1] || 1;

        state.route = routeData;
        state.activeStepIdx = 0;
        state.lastSpokenStep = -1;
        state.lastTimelineRenderKey = '';
        state.gpsProgressMeters = 0;

        // Place car at start when starting a fresh planned route in ready mode
        if (state.sourceMode === 'READY') {
            state.pos.lat = validStops[0].lat;
            state.pos.lng = validStops[0].lng;
        }

        if (recordHistory) {
            recordTripInHistory(validStops, routeData.totalDist, routeData.totalDur);
        }

        el.placeCard.classList.add('hidden');
        el.plannerDrawer.classList.add('hidden');
        el.whereToGoModal?.classList.add('hidden');
        autoHideSearchOnUse();
        renderRouteOnMap();
        renderStepsDrawer();
        updateNavHud(0);
        el.navCard.classList.remove('hidden');
        el.tripBar.classList.remove('hidden');

        if (state.styleId === 'google-earth') syncGoogleEarthRoute();

        if (routeData.coords.length >= 2) {
            const [lng1, lat1] = routeData.coords[0];
            const [lng2, lat2] = routeData.coords[1];
            state.pos.heading = computeBearing(lat1, lng1, lat2, lng2);
            updateVehicleVisuals();
        }
        const midCount = Math.max(0, validStops.length - 2);
        const viaMsg = midCount > 0 ? ` with ${midCount} stop${midCount > 1 ? 's' : ''}` : '';
        if (!state.isRerouting) {
            window.VoltNavSfx?.playNavChime();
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
    async function loadRouteTo(destLat, destLng, destName, destSubtitle = '') {
        const hasParked = state.sourceMode === 'READY' && Boolean(state.parkedLocation);
        const start = {
            id: genStopId(),
            name: hasParked ? state.parkedLocation.name : 'Current Location',
            subtitle: hasParked ? state.parkedLocation.subtitle : state.currentAreaLabel,
            lat: state.pos.lat,
            lng: state.pos.lng,
            isParkedStart: hasParked
        };
        const resolvedSub = destSubtitle || `${destLat.toFixed(4)}, ${destLng.toFixed(4)}`;
        saveRecentDestination({
            name: destName,
            subtitle: resolvedSub,
            lat: destLat,
            lng: destLng,
            kind: 'destination'
        });
        state.stops = [
            start,
            { id: genStopId(), name: destName, subtitle: resolvedSub, lat: destLat, lng: destLng }
        ];
        await computeMultiStopRoute(state.stops, true);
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

    function renderLaneGuidanceHtml(maneuver) {
        const mod = (maneuver?.modifier || 'straight').toLowerCase();
        const type = (maneuver?.type || 'continue').toLowerCase();
        const isLeft = /left/.test(mod);
        const isRight = /right/.test(mod);
        const isUturn = /uturn/.test(mod);

        const lanes = isUturn
            ? [
                { dir: 'uturn', active: true },
                { dir: 'left', active: false },
                { dir: 'straight', active: false },
                { dir: 'right', active: false }
            ]
            : isLeft
                ? [
                    { dir: 'left', active: true },
                    { dir: 'straight', active: /slight/.test(mod) },
                    { dir: 'straight', active: false },
                    { dir: 'right', active: false }
                ]
                : isRight
                    ? [
                        { dir: 'left', active: false },
                        { dir: 'straight', active: false },
                        { dir: 'straight', active: /slight/.test(mod) },
                        { dir: 'right', active: true }
                    ]
                    : [
                        { dir: 'left', active: false },
                        { dir: 'straight', active: true },
                        { dir: 'straight', active: type !== 'arrive' },
                        { dir: 'right', active: type === 'arrive' }
                    ];

        const svgFor = (dir) => {
            if (dir === 'left') {
                return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M16 20v-8a3 3 0 0 0-3-3H6"/><polyline points="10 5 6 9 10 13"/></svg>`;
            }
            if (dir === 'right') {
                return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 20v-8a3 3 0 0 1 3-3h7"/><polyline points="14 5 18 9 14 13"/></svg>`;
            }
            if (dir === 'uturn') {
                return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M17 20V10a5 5 0 0 0-10 0v6"/><polyline points="3 12 7 16 11 12"/></svg>`;
            }
            return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="20" x2="12" y2="5"/><polyline points="7 10 12 5 17 10"/></svg>`;
        };

        return lanes
            .map((l) => `<span class="lane-arrow ${l.active ? 'active' : ''}">${svgFor(l.dir)}</span>`)
            .join('');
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
        cyberCockpitSuite?.onRouteUpdated?.();
    }

    function clearRoute() {
        state.route = null;
        state.gpsProgressMeters = 0;
        state.lastTimelineRenderKey = '';
        el.navCard.classList.add('hidden');
        el.curveWarningBanner?.classList.add('hidden');
        el.tripBar.classList.add('hidden');
        el.lowBatteryBanner?.classList.add('hidden');
        el.stepsDrawer.classList.add('hidden');
        state.stopMarkers.forEach((m) => m.remove());
        state.stopMarkers = [];
        if (state.map && state.map.getSource('route-src')) {
            state.map.getSource('route-src').setData({ type: 'FeatureCollection', features: [] });
        }
        if (state.map && state.map.getSource('route-traffic-src')) {
            state.map.getSource('route-traffic-src').setData({ type: 'FeatureCollection', features: [] });
        }
        cyberCockpitSuite?.syncHud?.();
        if (state.google3dPolyline) {
            state.google3dPolyline.remove();
            state.google3dPolyline = null;
        }
        setGear('P');
        syncTextOnlyHud({ hasRoute: false });
        updateBottomEdgeHandleLabel();
        showToast('Navigation ended');
    }

    function estimateArrivalBatteryPct(remainingMeters) {
        const miles = remainingMeters / 1609.34;
        const speedMph = state.pos.speedMps * 2.23694;
        // Realistic Model 3 consumption (~0.33%/mi city, up to ~0.42%/mi highway)
        const pctPerMile = speedMph > 55 ? 0.41 : 0.34;
        return Math.max(2, Math.round(state.startingBatteryPct - miles * pctPerMile));
    }

    async function insertNearestChargerStop() {
        if (!state.route) return;
        const refLat = state.pos.lat;
        const refLng = state.pos.lng;
        let best = null;
        let bestDist = Infinity;
        CURATED_EV_CHARGERS.forEach((c) => {
            const d = haversineMeters(refLat, refLng, c.lat, c.lng);
            if (d < bestDist) { bestDist = d; best = c; }
        });
        // Also try live Overpass if far from SF
        if (bestDist > 25000) {
            try {
                const query = `[out:json][timeout:5];node["amenity"="charging_station"](around:20000,${refLat},${refLng});out body 5;`;
                const res = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: `data=${encodeURIComponent(query)}` });
                if (res.ok) {
                    const data = await res.json();
                    const first = data.elements?.[0];
                    if (first) {
                        best = {
                            name: first.tags?.name || first.tags?.operator || 'DC Fast Charger',
                            lat: first.lat,
                            lng: first.lon,
                            power: '250 kW DC',
                            stalls: 'Fast Charge'
                        };
                    }
                }
            } catch (_) {}
        }
        if (!best) { showToast('No nearby EV charger found'); return; }
        const stopObj = {
            id: genStopId(),
            name: best.name,
            subtitle: `${best.power} • ${best.stalls}`,
            lat: best.lat,
            lng: best.lng
        };
        const insertAt = Math.max(1, state.stops.length - 1);
        state.stops.splice(insertAt, 0, stopObj);
        el.lowBatteryBanner?.classList.add('hidden');
        showToast(`⚡ Added Fast Charger: ${best.name}`);
        speak(`Adding fast charger stop at ${best.name}`);
        computeMultiStopRoute(state.stops, true);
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

        // Drive automatic 3D EV rear amber turn signals when within 220m of a turn
        const mod = String(curStep.maneuver?.modifier || '').toLowerCase();
        if (distToManeuver < 220 && mod.includes('left')) state.upcomingTurnDir = 'left';
        else if (distToManeuver < 220 && mod.includes('right')) state.upcomingTurnDir = 'right';
        else state.upcomingTurnDir = null;

        // Dynamic Speed Limit hint from road name
        const roadTxt = `${curStep.name || ''} ${curStep.instruction || ''}`;
        state.currentSpeedLimitMph = /\b(I-\d+|US-\d+|Hwy|Highway|Freeway|Expressway)\b/i.test(roadTxt)
            ? 65
            : /\b(Blvd|Embarcadero|Ave|Pkwy)\b/i.test(roadTxt) ? 35 : 25;

        el.navDistance.textContent = formatDistance(distToManeuver);
        el.navStopPill.textContent = totalVia > 0 ? `STOP ${curStep.stopIndex || 1}/${r.stops.length - 1}` : '3D NAV';
        el.navInstruction.textContent = curStep.instruction;
        el.navNextStep.textContent = nextStep ? `Then → ${nextStep.instruction}` : `Destination → ${r.destName}`;
        el.navIcon.innerHTML = getManeuverSvg(curStep.maneuver?.type, curStep.maneuver?.modifier);
        if (el.navLaneStrip) {
            el.navLaneStrip.innerHTML = renderLaneGuidanceHtml(curStep.maneuver);
        }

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
        const arrivalPct = estimateArrivalBatteryPct(remainingMeters);

        el.tripEta.textContent = remainingMeters < 25 ? 'Arrived' : `${mins} min`;
        el.tripArrival.textContent = arrivalStr;
        el.tripDistance.textContent = formatDistance(remainingMeters);
        el.tripBattery.textContent = `⚡ ${state.startingBatteryPct}% → ${arrivalPct}%`;
        el.tripBattery.style.color = arrivalPct < 15 ? '#ff4d6d' : (arrivalPct < 30 ? '#ffb800' : '#4ade80');
        el.tripProgressFill.style.width = `${progressPct.toFixed(1)}%`;
        updateBottomEdgeHandleLabel(el.tripEta.textContent, el.tripDistance.textContent);

        // Low-Battery Auto-Charger Guard
        if (el.lowBatteryBanner) {
            const lowRisk = arrivalPct < 15 && remainingMeters > 1000;
            el.lowBatteryBanner.classList.toggle('hidden', !lowRisk);
            if (lowRisk && el.lowBatteryText) {
                el.lowBatteryText.textContent = `⚡ Arrival SOC ${arrivalPct}% — Insert nearest DC Fast Charger?`;
            }
        }

        // Sharp Curve Ahead Geometry Analyzer
        evaluateSharpCurveWarning(r, traveledMeters, remainingMeters);

        syncTextOnlyHud({
            hasRoute: true,
            routeId: r.id,
            stepIdx,
            steps: r.steps,
            destName: totalVia > 0 ? `STOP ${curStep.stopIndex || 1}/${r.stops.length - 1} • ${r.destName}` : r.destName,
            maneuverDist: formatDistance(distToManeuver),
            etaText: remainingMeters < 25 ? 'Arrived' : `${mins} min`,
            remDistText: formatDistance(remainingMeters),
            arrivalText: `${arrivalStr} • ${arrivalPct}%`
        });

        el.stepsList.querySelectorAll('.step-item').forEach((node, idx) => {
            node.classList.toggle('active', idx === stepIdx);
        });

        if ((state.sourceMode === 'GPS' || state.sourceMode === 'COMPANION') && stepIdx !== state.lastSpokenStep) {
            state.lastSpokenStep = stepIdx;
            if (!state.isRerouting) {
                speak(`In ${formatDistance(distToManeuver)}, ${curStep.instruction}`);
            }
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
     * 8. VEHICLE RENDERING, STYLES & CAMERA MODES
     * ======================================================================== */

    function updateVehicleVisuals() {
        // Compute realistic dynamic cornering body roll, automatic front-wheel steering & braking pitch
        let dHeading = ((state.pos.heading - state.prevHeading + 540) % 360) - 180;
        state.prevHeading = state.pos.heading;
        const targetRoll = Math.max(-5.5, Math.min(5.5, dHeading * 0.45));
        state.carRollDeg = state.carRollDeg * 0.78 + targetRoll * 0.22;

        // Automatic front-wheel steering angle (degrees): follows real heading changes + upcoming turn direction
        let targetSteer = Math.max(-32, Math.min(32, dHeading * 6.2));
        if (Math.abs(targetSteer) < 4 && state.pos.speedMps > 0.6 && state.upcomingTurnDir) {
            targetSteer += state.upcomingTurnDir === 'right' ? 9 : -9;
        }
        state.carSteerDeg = state.carSteerDeg * 0.74 + targetSteer * 0.26;
        if (Math.abs(state.carSteerDeg) < 0.15) state.carSteerDeg = 0;

        const dSpeed = state.pos.speedMps - state.prevSpeedMps;
        state.prevSpeedMps = state.pos.speedMps;
        state.isBraking = dSpeed < -0.35 || (state.pos.speedMps < 0.4 && state.gear === 'D');
        const targetPitch = Math.max(-2.5, Math.min(2.5, -dSpeed * 1.4));
        state.carAccelPitchDeg = state.carAccelPitchDeg * 0.8 + targetPitch * 0.2;

        if (state.carMarker) {
            state.carMarker.setLngLat([state.pos.lng, state.pos.lat]);
            state.carMarker.setRotation(state.pos.heading);
        }
        if (state.hikerMarker) {
            state.hikerMarker.setLngLat([state.pos.lng, state.pos.lat]);
            state.hikerMarker.setRotation(state.pos.heading);
        }
        updateLiveCoordinatesHud();
        if (state.styleId === 'google-earth') {
            if (state.cameraLocked) syncGoogleEarthCamera();
        } else if (state.map && state.cameraLocked) {
            const speedMph = state.pos.speedMps * 2.23694;
            const isExtended = state.extendedView || state.allClearMode > 0;
            // Dramatic low-angle chase-cam framing; Extended View pushes forward horizon look-ahead even farther
            const dynamicZoom = state.cameraMode === 'top2d'
                ? (isExtended ? 14.8 : 15.2)
                : isExtended
                    ? Math.max(15.65, Math.min(17.15, 16.95 - (speedMph / 90) * 1.15))
                    : Math.max(16.1, Math.min(17.5, 17.35 - (speedMph / 90) * 1.15));
            const effectivePitch = state.cameraMode === 'top2d'
                ? 0
                : (isExtended ? Math.max(state.pitch, 75) : state.pitch);
            const bearing = state.cameraMode === 'top2d'
                ? 0
                : state.cameraMode === 'orbit'
                    ? (state.pos.heading + ((performance.now() * 0.008) % 360)) % 360
                    : state.pos.heading;
            const chasePadding = state.cameraMode === 'chase'
                ? { top: Math.round(window.innerHeight * (isExtended ? 0.43 : 0.34)), bottom: 0, left: 0, right: 0 }
                : { top: 0, bottom: 0, left: 0, right: 0 };
            state.map.jumpTo({
                center: [state.pos.lng, state.pos.lat],
                zoom: dynamicZoom,
                pitch: effectivePitch,
                bearing,
                padding: chasePadding
            });
            state.map.triggerRepaint();
        } else if (state.map) {
            state.map.triggerRepaint();
        }
        updateTelemetryHud();
    }

    function updateTelemetryHud() {
        const isMetric = state.units === 'metric';
        const speedVal = isMetric ? Math.round(state.pos.speedMps * 3.6) : Math.round(state.pos.speedMps * 2.23694);
        const limitVal = isMetric ? Math.round((state.currentSpeedLimitMph || 35) * 1.60934) : (state.currentSpeedLimitMph || 35);
        const overspeedMargin = isMetric ? 8 : 5;
        const isOverspeed = speedVal > limitVal + overspeedMargin;

        el.speedValue.textContent = String(speedVal);
        el.speedUnit.textContent = isMetric ? 'KM/H' : 'MPH';
        el.speedLimit.textContent = String(limitVal);
        el.speedRing?.classList.toggle('overspeed', isOverspeed);
        el.speedLimitCircle?.classList.toggle('overspeed', isOverspeed);

        if (el.textHudSpeed) el.textHudSpeed.textContent = String(speedVal);
        if (el.textHudSpeedUnit) el.textHudSpeedUnit.textContent = isMetric ? 'KM/H' : 'MPH';

        const h = ((Math.round(state.pos.heading) % 360) + 360) % 360;
        const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
        el.compassDir.textContent = dirs[Math.round(h / 45) % 8];
        el.compassDeg.textContent = `${h}°`;
        setGear(speedVal > 1 ? 'D' : 'P');
        cyberCockpitSuite?.syncTelemetry?.(speedVal, limitVal, isOverspeed);
    }

    function setGear(gear) {
        state.gear = gear;
        el.gearStrip.querySelectorAll('span').forEach((s) => s.classList.toggle('active', s.dataset.gear === gear));
        cyberCockpitSuite?.syncGear?.(gear);
    }

    function updateSourceBadge() {
        el.sourceDot.className = 'status-dot';
        if (state.sourceMode === 'COMPANION') { el.sourceDot.classList.add('companion'); el.sourceLabel.textContent = 'COMPANION GPS'; }
        else if (state.sourceMode === 'GPS') { el.sourceDot.classList.add('companion'); el.sourceLabel.textContent = 'LIVE GPS'; }
        else { el.sourceLabel.textContent = '3D READY'; }
    }

    function updateBodyTheme(styleId) {
        document.body.classList.toggle('theme-light', styleId === 'volt-day');
        document.body.classList.toggle('theme-dark', styleId !== 'volt-day');
    }

    async function setMapStyle(styleId) {
        const labels = { 'volt-dark': 'Neon', 'volt-day': 'Day', 'satellite-3d': 'Sat3D', 'google-earth': 'Earth' };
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
        el.styleShortLabel.textContent = labels[state.styleId] || 'Neon';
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
     * 9. GEOCODING (PHOTON + NOMINATIM) & EV FAST CHARGER OVERLAY
     * ======================================================================== */
    async function geocodeAddress(query, biasLat = null, biasLng = null) {
        const c = (biasLat !== null && biasLng !== null)
            ? { lat: biasLat, lng: biasLng }
            : (state.map ? state.map.getCenter() : { lat: state.pos.lat, lng: state.pos.lng });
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

    async function refreshCurrentAreaLabel() {
        try {
            const res = await fetch(`https://photon.komoot.io/reverse?lat=${state.pos.lat}&lon=${state.pos.lng}`);
            if (res.ok) {
                const json = await res.json();
                const p = json.features?.[0]?.properties;
                if (p) {
                    const street = p.street || p.name || '';
                    const city = p.city || p.locality || p.county || '';
                    const label = [street, city].filter(Boolean).join(', ');
                    if (label) state.currentAreaLabel = label;
                }
            }
        } catch (_) {}
        return state.currentAreaLabel;
    }

    let searchTimer = null;
    async function performTopSearch(query) {
        const trimmed = query.trim();
        if (trimmed.length < 2) { el.searchResults.classList.add('hidden'); return; }
        let items = await geocodeAddress(trimmed, state.pos.lat, state.pos.lng);
        if (items.length === 0) {
            const lower = trimmed.toLowerCase();
            items = (state.recentDestinations || []).filter((p) =>
                (p.name || '').toLowerCase().includes(lower) || (p.subtitle || '').toLowerCase().includes(lower)
            );
        }
        if (items.length === 0) {
            el.searchResults.innerHTML = `<div class="search-result-item"><span class="search-result-sub">No matching places found</span></div>`;
        } else {
            el.searchResults.innerHTML = items.map((it, i) => {
                const d = haversineMeters(state.pos.lat, state.pos.lng, it.lat, it.lng);
                return `
                <button class="search-result-item" data-idx="${i}">
                    <span class="search-result-title">${escapeHtml(it.name)} <small style="color:var(--volt-cyan);font-weight:700;">• ${formatDistance(d)}</small></span>
                    <span class="search-result-sub">${escapeHtml(it.subtitle || '')}</span>
                </button>`;
            }).join('');
            el.searchResults.querySelectorAll('.search-result-item').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const picked = items[Number(btn.dataset.idx)];
                    el.searchResults.classList.add('hidden');
                    el.searchInput.value = picked.name;
                    el.searchClear.classList.remove('hidden');
                    el.searchInput.blur();
                    autoHideSearchOnUse();
                    saveRecentDestination({
                        name: picked.name,
                        subtitle: picked.subtitle || '',
                        lat: picked.lat,
                        lng: picked.lng,
                        kind: 'input',
                        isEv: /charger|voltnav/i.test(picked.name)
                    });
                    selectPlace({ ...picked, isEv: /charger|voltnav/i.test(picked.name) });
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
        el.placeBadge.textContent = place.isEv ? '⚡ EV FAST CHARGER' : '3D NAV DESTINATION';
        el.placeBadge.classList.toggle('ev', Boolean(place.isEv));
        el.placeTitle.textContent = place.name;
        el.placeSubtitle.textContent = place.subtitle || '';
        el.placeCard.classList.remove('hidden');
    }

    async function toggleEvLayer(forceState = null) {
        state.evVisible = forceState !== null ? forceState : !state.evVisible;
        el.btnEv.classList.toggle('active', state.evVisible);
        document.querySelector('[data-poi="fastcharger"]')?.classList.toggle('active', state.evVisible);
        if (!state.evVisible) { clearEvMarkers(); return; }
        renderEvMarkers(CURATED_EV_CHARGERS);
        showToast('Showing EV Fast Chargers & Stations');
        try {
            const c = state.map ? state.map.getCenter() : { lat: state.pos.lat, lng: state.pos.lng };
            const query = `[out:json][timeout:6];node["amenity"="charging_station"](around:8000,${c.lat},${c.lng});out body 25;`;
            const res = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: `data=${encodeURIComponent(query)}` });
            if (res.ok) {
                const data = await res.json();
                const live = (data.elements || []).map((n) => {
                    const name = n.tags?.name || n.tags?.operator || 'EV Charging Station';
                    const isEV = /voltnav|fastcharger/i.test(`${name} ${n.tags?.network || ''} ${n.tags?.brand || ''}`);
                    return { name: isEV ? `DC Fast Charger — ${name.replace(/voltnav/ig, '').trim() || 'Station'}` : name, lat: n.lat, lng: n.lon, power: isEV ? '250 kW V3' : '150 kW DC', stalls: n.tags?.capacity ? `${n.tags.capacity} stalls` : 'Fast Charger', voltnav: isEV };
                });
                if (live.length > 0 && state.evVisible) renderEvMarkers([...CURATED_EV_CHARGERS, ...live]);
            }
        } catch (_) {}
    }

    function clearEvMarkers() { state.evMarkers.forEach((m) => m.remove()); state.evMarkers = []; }

    function renderEvMarkers(stations = CURATED_EV_CHARGERS) {
        clearEvMarkers();
        if (!state.map) return;
        stations.forEach((st) => {
            const node = document.createElement('div');
            node.className = `ev-marker ${st.voltnav ? '' : 'standard-ev'}`;
            node.textContent = '⚡';
            node.addEventListener('click', (ev) => {
                ev.stopPropagation();
                selectPlace({ name: st.name, subtitle: `${st.power} • ${st.stalls}`, lat: st.lat, lng: st.lng, isEv: true });
            });
            state.evMarkers.push(new maplibregl.Marker({ element: node }).setLngLat([st.lng, st.lat]).addTo(state.map));
        });
    }

    /* ========================================================================
     * 10. LIVE GPS, MISSED ROUTE SCREEN QUAKE & AUTOMATIC RE-ROUTE ENGINE
     * ======================================================================== */
    let missedBannerHideTimer = null;

    function playQuakeAlertSound() {
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            const ctx = new AudioCtx();
            const now = ctx.currentTime;
            [520, 390, 520].forEach((freq, i) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sawtooth';
                osc.frequency.setValueAtTime(freq, now + i * 0.14);
                gain.gain.setValueAtTime(0.001, now + i * 0.14);
                gain.gain.exponentialRampToValueAtTime(0.14, now + i * 0.14 + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.14 + 0.12);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(now + i * 0.14);
                osc.stop(now + i * 0.14 + 0.13);
            });
            setTimeout(() => ctx.close?.().catch(() => {}), 700);
        } catch (_) {}
    }

    function triggerScreenQuakeEffect() {
        // Trigger physical vibration on Android phone (both WebView & Companion Server)
        try {
            navigator.vibrate?.([90, 35, 130, 35, 150, 40, 90]);
            if (window.VoltNavAndroidBridge?.triggerHapticQuake) {
                window.VoltNavAndroidBridge.triggerHapticQuake();
            } else if (state.companionConnected) {
                fetch('/api/haptic/quake', { method: 'POST' }).catch(() => {});
            }
        } catch (_) {}

        playQuakeAlertSound();

        // Restart CSS screen-quake animation cleanly
        document.body.classList.remove('screen-quake');
        void document.body.offsetWidth;
        document.body.classList.add('screen-quake');

        if (el.quakeFlashOverlay) {
            el.quakeFlashOverlay.classList.remove('hidden');
            setTimeout(() => el.quakeFlashOverlay?.classList.add('hidden'), 1400);
        }
        setTimeout(() => document.body.classList.remove('screen-quake'), 950);
    }

    function computeRemainingStopsForReroute(fromLat, fromLng) {
        const curRoute = state.route;
        if (!curRoute || !curRoute.stops || curRoute.stops.length < 2) {
            return state.stops;
        }
        const curStep = curRoute.steps?.[state.activeStepIdx];
        const nextStopIdx = Math.max(1, Math.min(curRoute.stops.length - 1, curStep?.stopIndex || 1));
        const remaining = curRoute.stops.slice(nextStopIdx);
        return [
            {
                id: genStopId(),
                name: 'Current Position (Rerouted)',
                subtitle: state.currentAreaLabel,
                lat: fromLat,
                lng: fromLng,
                isParkedStart: false
            },
            ...remaining
        ];
    }

    async function triggerMissedRouteAlert(reasonTitle, missedDetail, fromLat, fromLng) {
        if (state.isRerouting) return;
        state.isRerouting = true;
        clearTimeout(missedBannerHideTimer);

        triggerScreenQuakeEffect();
        window.VoltNavSfx?.playWrongTurnAlarm();

        if (el.missedRouteBanner) {
            el.missedRouteTitle.textContent = reasonTitle;
            el.missedRouteDetail.textContent = `${missedDetail} — Automatic re-route in progress...`;
            el.missedRouteBar.style.width = '30%';
            el.missedRouteBanner.classList.remove('hidden');
        }

        speak(`Wrong turn detected! ${missedDetail}. Automatically re-routing now.`);

        // Animate recalculation progress while querying fresh fastest route
        setTimeout(() => { if (el.missedRouteBar) el.missedRouteBar.style.width = '72%'; }, 250);

        const rerouteStops = computeRemainingStopsForReroute(fromLat, fromLng);
        state.stops = rerouteStops;

        try {
            await computeMultiStopRoute(rerouteStops, false);
            if (el.missedRouteBar) el.missedRouteBar.style.width = '100%';
            if (el.missedRouteTitle) el.missedRouteTitle.textContent = '✅ NEW ROUTE LOCKED';
            if (el.missedRouteDetail && state.route) {
                const firstStep = state.route.steps?.[0]?.instruction || `Continue toward ${state.route.destName}`;
                el.missedRouteDetail.textContent = `Auto-rerouted! Next: ${firstStep}`;
            }
            speak(`New route ready. ${state.route?.steps?.[0]?.instruction || ''}`);
        } finally {
            state.isRerouting = false;
            missedBannerHideTimer = setTimeout(() => {
                el.missedRouteBanner?.classList.add('hidden');
            }, 4600);
        }
    }

    function connectCompanionStream() {
        if (!window.EventSource || window.location.protocol === 'file:') return;
        try {
            const es = new EventSource('/api/events');
            es.addEventListener('open', () => {
                state.companionConnected = true;
                state.nativeVoiceAvailable = true;
            });
            es.addEventListener('telemetry', (ev) => applyIncomingTelemetry(JSON.parse(ev.data), 'COMPANION'));
            es.addEventListener('destination', (ev) => {
                const d = JSON.parse(ev.data);
                if (d.lat && d.lng) {
                    showToast(`Destination from phone: ${d.name || 'Location'}`);
                    loadRouteTo(d.lat, d.lng, d.name || 'Phone Destination');
                }
            });
            es.addEventListener('settings', (ev) => applyExternalSettings(JSON.parse(ev.data)));
            es.addEventListener('voice', (ev) => handleIncomingVoiceEvent(JSON.parse(ev.data)));
        } catch (_) {}
    }

    function startBrowserGeolocation() {
        if (!navigator.geolocation) return;
        navigator.geolocation.watchPosition(
            (pos) => {
                if (state.sourceMode === 'COMPANION') return;
                const { latitude, longitude, speed, heading, accuracy, altitude } = pos.coords;
                applyIncomingTelemetry({
                    lat: latitude,
                    lng: longitude,
                    speedMps: speed || 0,
                    heading: typeof heading === 'number' && !Number.isNaN(heading) ? heading : state.pos.heading,
                    accuracyMeters: typeof accuracy === 'number' ? accuracy : null,
                    altitudeMeters: typeof altitude === 'number' ? altitude : null
                }, 'GPS');
            },
            () => {},
            { enableHighAccuracy: true, maximumAge: 1500, timeout: 8000 }
        );
    }

    let lastRerouteTs = 0;

    function projectOntoRoute(lat, lng, route) {
        let bestDist = Infinity;
        let bestTraveled = 0;
        let bestIdx = 0;
        for (let i = 0; i < route.coords.length; i++) {
            const [cLng, cLat] = route.coords[i];
            const d = haversineMeters(lat, lng, cLat, cLng);
            if (d < bestDist) {
                bestDist = d;
                bestTraveled = route.cumDist[i] || 0;
                bestIdx = i;
            }
        }
        let routeBearing = state.pos.heading;
        const nextIdx = Math.min(route.coords.length - 1, bestIdx + 1);
        const prevIdx = Math.max(0, nextIdx - 1);
        if (nextIdx > prevIdx) {
            const [lng1, lat1] = route.coords[prevIdx];
            const [lng2, lat2] = route.coords[nextIdx];
            routeBearing = computeBearing(lat1, lng1, lat2, lng2);
        }
        return { offRouteMeters: bestDist, traveledMeters: bestTraveled, routeBearing };
    }

    function angleDiffDeg(a, b) {
        const diff = Math.abs(((a - b + 540) % 360) - 180);
        return diff;
    }

    const DRIVING_MIN_SPEED_MPS = 1.2; // ~2.7 MPH / 4.3 KM/H — filters stationary GPS jitter
    const TELEMETRY_STALE_MS = 5000;   // If no GPS update for 5s, treat vehicle as stationary/parked

    function isVehicleDrivingNow() {
        if (state.gear === 'P') return false;
        const speed = Number(state.pos.speedMps || 0);
        if (speed < DRIVING_MIN_SPEED_MPS) return false;
        const now = Date.now();
        if (!state.lastTelemetryTs || (now - state.lastTelemetryTs) > TELEMETRY_STALE_MS) {
            return false;
        }
        // For browser GPS at borderline low speeds, require actual displacement so parked GPS drift never stacks
        if (state.sourceMode === 'GPS' && speed < 2.2 && (!state.lastMovementTs || (now - state.lastMovementTs) > 6500)) {
            return false;
        }
        return true;
    }

    function applyIncomingTelemetry(data, source) {
        if (typeof data.lat !== 'number' || typeof data.lng !== 'number') return;
        if (Math.abs(data.lat) < 0.001 && Math.abs(data.lng) < 0.001) return;

        const now = Date.now();
        const wasUnfixed = state.sourceMode === 'READY';
        state.sourceMode = source;
        state.lastTelemetryTs = now;
        updateSourceBadge();

        let nextHeading = state.pos.heading;
        if (typeof data.heading === 'number' && data.heading >= 0 && (data.speedMps || 0) > 0.8) {
            nextHeading = data.heading;
        } else if (haversineMeters(state.pos.lat, state.pos.lng, data.lat, data.lng) > 3) {
            nextHeading = computeBearing(state.pos.lat, state.pos.lng, data.lat, data.lng);
        }

        const rawSpeed = Math.max(0, Number(data.speedMps) || 0);
        // Snap sub-0.5 m/s (~1.1 MPH) GPS noise cleanly to 0 so parked cars stay strictly stopped
        const speed = rawSpeed < 0.5 ? 0 : rawSpeed;
        state.pos.lat = data.lat;
        state.pos.lng = data.lng;
        state.pos.speedMps = speed;
        state.pos.heading = lerpAngle(state.pos.heading, nextHeading, 0.45);

        // Track actual physical displacement to prevent parked GPS jitter from triggering driving
        if (state.moveAnchorLat === null || state.moveAnchorLng === null) {
            state.moveAnchorLat = data.lat;
            state.moveAnchorLng = data.lng;
            if (speed >= 2.2) state.lastMovementTs = now;
        } else {
            const movedMeters = haversineMeters(state.moveAnchorLat, state.moveAnchorLng, data.lat, data.lng);
            if (movedMeters >= 4.0 || speed >= 2.2) {
                state.moveAnchorLat = data.lat;
                state.moveAnchorLng = data.lng;
                if (speed >= DRIVING_MIN_SPEED_MPS) {
                    state.lastMovementTs = now;
                }
            }
        }
        setGear(speed >= DRIVING_MIN_SPEED_MPS ? 'D' : 'P');

        const accVal = typeof data.accuracyMeters === 'number'
            ? data.accuracyMeters
            : (typeof data.accuracy === 'number' ? data.accuracy : null);
        const altVal = typeof data.altitudeMeters === 'number' ? data.altitudeMeters : null;
        updateTripComputerSample(data.lat, data.lng, speed, accVal, altVal);
        if (state.hikingMode) {
            recordHikeBreadcrumb(data.lat, data.lng);
        }

        if (wasUnfixed) {
            refreshCurrentAreaLabel();
            if (state.stops.length > 0 && state.stops[0].isParkedStart && !state.parkedLocation) {
                state.stops[0] = {
                    ...state.stops[0],
                    lat: data.lat,
                    lng: data.lng
                };
            }
        }

        // Automatic Parked Car Detection (saves real user GPS location when stationary!)
        if (wasUnfixed && speed < 0.8 && (!state.parkedLocation || haversineMeters(data.lat, data.lng, state.parkedLocation.lat, state.parkedLocation.lng) > 40)) {
            saveParkedLocation(data.lat, data.lng, true);
        }
        if (speed > 1.8) {
            autoHideSearchOnUse(true);
        }
        if (speed > 2.2) {
            state.wasDriving = true;
            state.stationarySinceMs = 0;
        } else if (state.wasDriving && speed < 0.5) {
            if (state.stationarySinceMs === 0) {
                state.stationarySinceMs = now;
            } else if (now - state.stationarySinceMs >= 4000) {
                state.wasDriving = false;
                state.stationarySinceMs = 0;
                saveParkedLocation(data.lat, data.lng, false);
            }
        }

        if (state.route && !state.isRerouting) {
            const proj = projectOntoRoute(data.lat, data.lng, state.route);
            state.gpsProgressMeters = proj.traveledMeters;
            const distToDest = haversineMeters(data.lat, data.lng, state.route.destLat, state.route.destLng);
            const headingErr = angleDiffDeg(state.pos.heading, proj.routeBearing);
            const curStep = state.route.steps?.[state.activeStepIdx];
            const missedName = curStep?.instruction || 'the planned turn';

            if (distToDest < 30) {
                state.gpsProgressMeters = state.route.totalDist;
                updateNavHud(state.route.totalDist);
                speak(`You have arrived at ${state.route.destName}`);
                showToast(`Arrived at ${state.route.destName}`);
                rideshareSuite?.onRouteArrived?.();
                setTimeout(() => window.VoltNavGrowth?.triggerMilestonePrompt?.(), 2600);
            } else if (
                (proj.offRouteMeters > 58 || (speed > 3.5 && proj.offRouteMeters > 24 && headingErr > 115)) &&
                Date.now() - lastRerouteTs > 9500
            ) {
                lastRerouteTs = Date.now();
                const isWrongDir = headingErr > 115;
                triggerMissedRouteAlert(
                    isWrongDir ? '⚠️ WRONG DIRECTION — MISSED ROUTE!' : '⚠️ WRONG TURN — WE MISSED THE TURN!',
                    isWrongDir ? `Heading away from "${missedName}"` : `We missed: "${missedName}"`,
                    data.lat,
                    data.lng
                );
            } else {
                updateNavHud(proj.traveledMeters);
            }
        }
        updateVehicleVisuals();
    }

    /* ========================================================================
     * 10B. GROK AI VOICE CO-PILOT BRIDGE & HANDS-FREE VOICE COMMANDS
     *      - Speaks clearly aloud to Tesla's Grok (with current street/city context)
     *      - Automatically transcribes Grok's spoken response via Android native
     *        SpeechRecognizer OR Web SpeechRecognition
     *      - Smartly extracts restaurant/place/address from Grok's transcript,
     *        verifies coordinates, and auto-redirects navigation!
     * ======================================================================== */
    let browserRecognition = null;

    function openGrokModal(prefillQuestion = '') {
        closePopovers();
        updateGrokModeUi();
        if (prefillQuestion) {
            el.grokQuestionInput.value = prefillQuestion;
        }
        el.grokModal.classList.remove('hidden');
        refreshCurrentAreaLabel();
    }

    function updateGrokModeUi() {
        el.grokModeToggle?.querySelectorAll('button').forEach((b) => {
            b.classList.toggle('active', b.dataset.gmode === state.grokMode);
        });
        if (el.btnSpeakToGrok) {
            el.btnSpeakToGrok.textContent = state.grokMode === 'direct-api'
                ? '⚡ Ask Grok API & Auto-Route'
                : '🔊 Speak Clearly to Grok & Listen';
        }
    }

    function setGrokStatus(label, cssState = '') {
        if (!el.grokBridgeStatus) return;
        el.grokBridgeStatus.textContent = label;
        el.grokBridgeStatus.className = `grok-status-pill ${cssState}`.trim();
        const isActiveAudio = cssState === 'listening' || cssState === 'speaking';
        el.grokWaveBars?.classList.toggle('hidden', !isActiveAudio);
        if (el.grokWaveLabel) {
            el.grokWaveLabel.textContent = cssState === 'listening'
                ? 'LISTENING TO GROK — LIVE TRANSCRIPT'
                : cssState === 'speaking'
                    ? 'SPEAKING CLEARLY TO GROK...'
                    : 'GROK TRANSCRIPT';
        }
    }

    function buildClearGrokPrompt(userNeed) {
        const cleanNeed = (userNeed || 'step-by-step directions to a great place to eat nearby').trim();
        const area = state.currentAreaLabel || state.parkedLocation?.subtitle || 'my current location';
        const destCtx = state.route ? ` on my way to ${state.route.destName}` : '';
        return `Hey Grok, I am driving near ${area}${destCtx}. Please give me clear turn-by-turn directions (such as turn left onto, turn right onto) and the street address for ${cleanNeed}.`;
    }

    async function speakPromptToGrok(customNeed = null) {
        cancelGrokRedirectCountdown();
        el.grokResultCard?.classList.add('hidden');
        const userNeed = (customNeed || el.grokQuestionInput.value || 'a great place to eat nearby').trim();
        el.grokQuestionInput.value = userNeed;

        await refreshCurrentAreaLabel();
        const promptText = buildClearGrokPrompt(userNeed);

        if (el.grokSpokenPrompt) {
            el.grokSpokenPrompt.textContent = `Spoken to Grok: "${promptText}"`;
            el.grokSpokenPrompt.classList.remove('hidden');
        }

        // Direct xAI Grok API mode if user selected it & provided an xAI key
        if (state.grokMode === 'direct-api') {
            if (!state.grokApiKey || state.grokApiKey.trim().length < 8) {
                showToast('Enter your xAI Grok API key in Setup, or use Car Grok Voice Bridge');
                state.grokMode = 'car-bridge';
                updateGrokModeUi();
            } else {
                await queryDirectGrokApi(promptText);
                return;
            }
        }

        // Acoustic Car-Grok Voice Bridge Mode: Speak clearly aloud, then auto-listen for Grok's reply!
        setGrokStatus('SPEAKING TO GROK', 'speaking');
        el.grokTranscriptInput.value = '';

        // 1) Prefer Android native TTS + auto-SpeechRecognizer (works cleanly in Android WebView & Tesla browser via phone companion!)
        if (window.VoltNavAndroidBridge?.speakAloud) {
            const ok = window.VoltNavAndroidBridge.speakAloud(promptText, 0.92, true, 'grok_reply');
            if (ok) return;
        } else if (state.companionConnected) {
            try {
                const res = await fetch('/api/voice/speak', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ text: promptText, rate: 0.92, autoListenAfter: true, listenMode: 'grok_reply' })
                });
                const json = await res.json();
                if (json.ok) return;
            } catch (_) {}
        }

        // 2) Fallback: Browser SpeechSynthesis -> auto-launch Browser SpeechRecognition
        if ('speechSynthesis' in window) {
            try {
                window.speechSynthesis.cancel();
                const utter = new SpeechSynthesisUtterance(promptText);
                utter.rate = 0.92;
                utter.pitch = 1.0;
                utter.volume = 1.0;
                utter.onend = () => {
                    setTimeout(() => startVoiceListening('grok_reply'), 450);
                };
                utter.onerror = () => startVoiceListening('grok_reply');
                window.speechSynthesis.speak(utter);
                return;
            } catch (_) {}
        }

        // 3) If no TTS, go straight to listening
        startVoiceListening('grok_reply');
    }

    async function queryDirectGrokApi(promptText) {
        setGrokStatus('ASKING GROK API...', 'speaking');
        try {
            const res = await fetch('https://api.x.ai/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${state.grokApiKey.trim()}`
                },
                body: JSON.stringify({
                    model: 'grok-3-mini',
                    temperature: 0.4,
                    messages: [
                        {
                            role: 'system',
                            content: 'You are an in-car EV navigation assistant. Reply concisely with the recommended place name, street address, and clear turn-by-turn driving steps (e.g. "Turn left onto..., then turn right onto..., arrive at...").'
                        },
                        {
                            role: 'user',
                            content: `${promptText} (GPS: ${state.pos.lat.toFixed(5)}, ${state.pos.lng.toFixed(5)})`
                        }
                    ]
                })
            });
            if (!res.ok) throw new Error(`Grok API HTTP ${res.status}`);
            const data = await res.json();
            const reply = data.choices?.[0]?.message?.content?.trim() || '';
            if (!reply) throw new Error('Empty Grok reply');
            el.grokTranscriptInput.value = reply;
            setGrokStatus('TRANSCRIBING NAV STEPS...', '');
            speak(reply);
            await extractAndRouteFromGrokText(reply);
        } catch (err) {
            setGrokStatus('API ERROR', '');
            showToast(`Grok API error: ${err.message}`);
        }
    }

    async function startVoiceListening(mode = 'grok_reply') {
        state.activeListenMode = mode;
        if (mode === 'driver_cmd') {
            el.btnVoiceCmd?.classList.add('listening');
            showToast('🎙️ Listening... Say an address, "Ask Grok...", or a command');
        } else if (mode === 'where_to_go') {
            setWhereVoiceUi(true, 'Listening — speak an address or place name...');
        } else {
            setGrokStatus(mode === 'grok_question' ? 'SPEAK YOUR QUESTION' : 'LISTENING TO GROK', 'listening');
        }

        // 1) Try native Android SpeechRecognizer via JS Bridge
        if (window.VoltNavAndroidBridge?.startListening) {
            const ok = window.VoltNavAndroidBridge.startListening(mode);
            if (ok) return;
        } else if (state.companionConnected) {
            // 2) Try Android Companion Server voice relay (powers Tesla browser via phone mic!)
            try {
                const res = await fetch('/api/voice/listen', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ mode })
                });
                const json = await res.json();
                if (json.ok) return;
            } catch (_) {}
        }

        // 3) Browser Web Speech API fallback
        const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRec) {
            state.activeListenMode = null;
            if (mode === 'driver_cmd') {
                el.btnVoiceCmd?.classList.remove('listening');
                openWhereToGoModal();
                showToast('Browser mic unavailable — type your destination or connect Android Companion');
            } else if (mode === 'where_to_go') {
                setWhereVoiceUi(false);
                showToast('Voice mic unavailable in this browser — type an address or use the Android app');
            } else {
                setGrokStatus('TYPE OR PASTE GROK REPLY', '');
                showToast('Browser mic unavailable — connect Android Companion or paste Grok reply');
            }
            return;
        }

        try {
            stopBrowserRecognition();
            const rec = new SpeechRec();
            browserRecognition = rec;
            rec.lang = 'en-US';
            rec.interimResults = true;
            rec.continuous = mode === 'grok_reply';
            let finalText = '';
            let silenceTimer = null;

            rec.onresult = (event) => {
                let interim = '';
                for (let i = event.resultIndex; i < event.results.length; i++) {
                    const chunk = event.results[i][0].transcript;
                    if (event.results[i].isFinal) finalText += `${chunk} `;
                    else interim += chunk;
                }
                const combined = `${finalText}${interim}`.trim();
                handleIncomingVoiceEvent({ type: 'transcript_partial', mode, text: combined });

                // Longer silence window for Grok multi-step spoken directions
                clearTimeout(silenceTimer);
                silenceTimer = setTimeout(() => {
                    if (combined.length > 2) {
                        rec.stop();
                    }
                }, mode === 'grok_reply' ? 4200 : (mode === 'where_to_go' ? 2000 : 1600));
            };

            rec.onerror = (ev) => {
                clearTimeout(silenceTimer);
                handleIncomingVoiceEvent({ type: 'listen_error', mode, error: `Mic error: ${ev.error}` });
            };

            rec.onend = () => {
                clearTimeout(silenceTimer);
                const finished = (
                    finalText ||
                    (mode === 'grok_reply'
                        ? el.grokTranscriptInput?.value
                        : mode === 'where_to_go'
                            ? el.whereToGoInput?.value
                            : '')
                ).trim();
                if (finished && state.activeListenMode === mode) {
                    handleIncomingVoiceEvent({ type: 'transcript_final', mode, text: finished });
                } else {
                    state.activeListenMode = null;
                    el.btnVoiceCmd?.classList.remove('listening');
                    if (mode === 'where_to_go') setWhereVoiceUi(false);
                    else if (mode !== 'driver_cmd') setGrokStatus('READY', '');
                }
            };

            rec.start();
        } catch (err) {
            handleIncomingVoiceEvent({ type: 'listen_error', mode, error: err.message || 'Mic start failed' });
        }
    }

    function stopBrowserRecognition() {
        if (browserRecognition) {
            try { browserRecognition.onend = null; browserRecognition.stop(); } catch (_) {}
            browserRecognition = null;
        }
    }

    function stopAllVoiceActivity() {
        state.activeListenMode = null;
        stopBrowserRecognition();
        el.btnVoiceCmd?.classList.remove('listening');
        setWhereVoiceUi(false);
        try { window.speechSynthesis?.cancel(); } catch (_) {}
        window.VoltNavAndroidBridge?.stopVoice?.();
        if (state.companionConnected) fetch('/api/voice/stop', { method: 'POST' }).catch(() => {});
        setGrokStatus('STOPPED', '');
    }

    function handleIncomingVoiceEvent(ev) {
        if (!ev || !ev.type) return;
        const mode = ev.mode || state.activeListenMode || 'grok_reply';

        if (ev.type === 'speaking_start') {
            setGrokStatus('SPEAKING TO GROK', 'speaking');
        } else if (ev.type === 'listening_start' || ev.type === 'speech_detected') {
            if (mode === 'driver_cmd') el.btnVoiceCmd?.classList.add('listening');
            else if (mode === 'where_to_go') setWhereVoiceUi(true, 'Listening — speak destination address...');
            else setGrokStatus(mode === 'grok_question' ? 'SPEAK QUESTION' : 'LISTENING TO GROK', 'listening');
        } else if (ev.type === 'transcript_partial') {
            const partial = ev.text || '';
            if (mode === 'grok_reply') {
                el.grokTranscriptInput.value = partial;
                previewGrokNavStepsLive(partial);
            } else if (mode === 'grok_question') {
                el.grokQuestionInput.value = partial;
            } else if (mode === 'where_to_go') {
                if (el.whereToGoInput) el.whereToGoInput.value = partial;
                el.whereClear?.classList.toggle('hidden', partial.length === 0);
                setWhereVoiceUi(true, partial ? `Heard: "${partial}"` : 'Listening — speak destination address...');
            } else if (mode === 'driver_cmd') {
                el.searchInput.value = partial;
            }
        } else if (ev.type === 'transcript_final') {
            const text = (ev.text || '').trim();
            state.activeListenMode = null;
            el.btnVoiceCmd?.classList.remove('listening');
            if (mode === 'where_to_go') setWhereVoiceUi(false);
            if (!text) return;

            if (mode === 'grok_reply') {
                el.grokTranscriptInput.value = text;
                setGrokStatus('TRANSCRIBING NAV STEPS...', '');
                extractAndRouteFromGrokText(text);
            } else if (mode === 'grok_question') {
                el.grokQuestionInput.value = text;
                setGrokStatus('READY', '');
                speakPromptToGrok(text);
            } else if (mode === 'where_to_go') {
                handleWhereToGoVoiceResult(text);
            } else if (mode === 'driver_cmd') {
                handleDriverVoiceCommand(text);
            }
        } else if (ev.type === 'listen_error' || ev.type === 'permission_required') {
            state.activeListenMode = null;
            el.btnVoiceCmd?.classList.remove('listening');
            setWhereVoiceUi(false);
            setGrokStatus('MIC READY', '');
            if (ev.error) showToast(ev.error);
        }
    }

    /**
     * Grok Spoken Turn-by-Turn Navigation Step Parser
     * Listens to Grok's transcribed reply and extracts structured on-screen driving steps
     * (e.g. "Turn left onto Market Street", "In 500 feet turn right onto Van Ness Ave",
     * "Continue straight on Oak St", "Take exit 2B", "Arrive at destination").
     */
    function classifyGrokStepManeuver(clause) {
        const lower = clause.toLowerCase();
        if (/\b(u[\s-]?turn|turn around|make a u)\b/.test(lower)) {
            return { type: 'turn', modifier: 'uturn', icon: '↩️', tag: 'U-TURN' };
        }
        if (/\b(roundabout|traffic circle|rotary)\b/.test(lower)) {
            return { type: 'roundabout', modifier: 'right', icon: '🔄', tag: 'ROUNDABOUT' };
        }
        if (/\b(arrive|you(?:'ve| have)? arrived|destination (?:is|will be)|on your (?:left|right)|you(?:'ll| will) see it)\b/.test(lower)) {
            return { type: 'arrive', modifier: /\bleft\b/.test(lower) ? 'left' : 'right', icon: '🏁', tag: 'ARRIVE' };
        }
        if (/\b(exit|off[\s-]?ramp|take the ramp|take exit)\b/.test(lower)) {
            return { type: 'off ramp', modifier: /\bleft\b/.test(lower) ? 'left' : 'right', icon: /\bleft\b/.test(lower) ? '↖️' : '↗️', tag: 'EXIT' };
        }
        if (/\b(merge|get on|enter (?:the )?(?:highway|freeway|interstate|i-\d+|us-\d+|hwy))\b/.test(lower)) {
            return { type: 'merge', modifier: /\bleft\b/.test(lower) ? 'left' : (/\bright\b/.test(lower) ? 'right' : 'straight'), icon: '🔀', tag: 'MERGE' };
        }
        if (/\b(slight left|bear left|keep left|stay left|veer left|fork left)\b/.test(lower)) {
            return { type: 'fork', modifier: 'slight left', icon: '↖️', tag: 'KEEP LEFT' };
        }
        if (/\b(slight right|bear right|keep right|stay right|veer right|fork right)\b/.test(lower)) {
            return { type: 'fork', modifier: 'slight right', icon: '↗️', tag: 'KEEP RIGHT' };
        }
        if (/\b(turn left|make a left|take a left|take the .*? left|hang a left|go left|left (?:onto|on|to|at|toward))\b/.test(lower)) {
            return { type: 'turn', modifier: 'left', icon: '⬅️', tag: 'TURN LEFT' };
        }
        if (/\b(turn right|make a right|take a right|take the .*? right|hang a right|go right|right (?:onto|on|to|at|toward))\b/.test(lower)) {
            return { type: 'turn', modifier: 'right', icon: '➡️', tag: 'TURN RIGHT' };
        }
        if (/\b(head|start|depart|leave)\s+(?:north|south|east|west|northeast|northwest|southeast|southwest|straight|out|on|down|toward)\b/.test(lower)) {
            return { type: 'depart', modifier: 'straight', icon: '🧭', tag: 'HEAD OUT' };
        }
        if (/\b(continue|go straight|keep going|keep straight|follow|stay on|proceed|drive|pass|cross)\b/.test(lower)) {
            return { type: 'continue', modifier: 'straight', icon: '⬆️', tag: 'CONTINUE' };
        }
        return null;
    }

    function extractSpokenDistanceLabel(clause) {
        const m = clause.match(/\b((?:in|for|after|about|around)\s+)?(\d+(?:\.\d+)?|a|one|half(?:\s+a)?|quarter(?:\s+a)?)\s*(miles?|mi|feet|foot|ft|meters?|m|kilometers?|km|blocks?|yards?|yd)\b/i);
        if (m) {
            return `${m[2]} ${m[3]}`.replace(/\s+/g, ' ').trim();
        }
        const landmark = clause.match(/\b(at the (?:next )?(?:traffic light|light|stop sign|intersection|corner|end of the road))\b/i);
        if (landmark) return landmark[1];
        return '';
    }

    function extractNavStepsFromGrokTranscript(rawText) {
        const normalized = String(rawText || '')
            .replace(/\r?\n+/g, '. ')
            .replace(/\s+/g, ' ')
            .trim();
        if (!normalized) return [];

        // Split by sentence breaks, numbered steps, semicolons, and spoken connectors ("then", "after that", "next")
        const rawSegments = normalized
            .split(/(?:[.!?;]+|\b(?:step\s*\d+\s*[:.)-]|\d+\s*[.):-])\s*|,?\s+\b(?:and\s+then|then|after\s+that|next|followed\s+by|finally)\b[,\s]*)/gi)
            .map((s) => s.trim())
            .filter((s) => s.length >= 6);

        // Also split chained directions joined with "and" + maneuver verb ("turn left onto Main St and turn right onto 2nd Ave")
        const expanded = [];
        rawSegments.forEach((seg) => {
            const subParts = seg.split(/,?\s+\band\s+(?=(?:turn|make\s+a|take\s+(?:a|the|exit)|keep|stay|bear|slight|merge|continue|go\s+straight|follow|head|arrive|exit|make\s+a\s+u)\b)/i);
            subParts.forEach((p) => {
                const trimmed = p.trim();
                if (trimmed.length >= 6) expanded.push(trimmed);
            });
        });

        const steps = [];
        expanded.forEach((rawClause) => {
            // Strip conversational lead-in before the maneuver verb
            let clause = rawClause
                .replace(/^(?:sure|okay|ok|alright|great|here(?:'s| are)(?: the)?(?: turn[- ]by[- ]turn)?(?: driving)? directions?(?: to [^:,-]+)?|to get there|from here|first|second|third|start by|you(?:'ll| will| should| can)?(?: want to| need to)?)\s*[,:-]?\s*/i, '')
                .replace(/^[,.\-•:\s]+|[,.\s]+$/g, '')
                .trim();

            if (clause.length < 5) return;
            const maneuver = classifyGrokStepManeuver(clause);
            if (!maneuver) return;

            const distLabel = extractSpokenDistanceLabel(clause);
            const prettyText = clause.charAt(0).toUpperCase() + clause.slice(1);

            // Avoid near-duplicate consecutive steps
            const prev = steps[steps.length - 1];
            if (prev && prev.instruction.toLowerCase() === prettyText.toLowerCase()) return;

            steps.push({
                id: `gstep_${steps.length + 1}`,
                instruction: prettyText,
                distanceText: distLabel || `Step ${steps.length + 1}`,
                icon: maneuver.icon,
                tag: maneuver.tag,
                maneuver: { type: maneuver.type, modifier: maneuver.modifier }
            });
        });

        return steps;
    }

    function renderGrokStepsCard(steps) {
        if (!el.grokStepsCard || !el.grokStepsList) return;
        if (!steps || steps.length === 0) {
            el.grokStepsCard.classList.add('hidden');
            el.grokStepsList.innerHTML = '';
            return;
        }
        el.grokStepsCard.classList.remove('hidden');
        if (el.grokStepsCountPill) {
            el.grokStepsCountPill.textContent = `${steps.length} step${steps.length === 1 ? '' : 's'} transcribed`;
        }
        el.grokStepsList.innerHTML = steps.map((s, idx) => `
            <li class="grok-step-row ${idx === state.grokNavActiveIdx ? 'active' : ''}" data-gstep-idx="${idx}">
                <span class="grok-step-num">${idx + 1}</span>
                <span class="grok-step-ico" aria-hidden="true">${s.icon}</span>
                <span class="grok-step-body">
                    <span class="grok-step-text">${escapeHtml(s.instruction)}</span>
                    <span class="grok-step-dist">${escapeHtml(s.tag)}${s.distanceText && s.distanceText !== `Step ${idx + 1}` ? ` • ${escapeHtml(s.distanceText)}` : ''}</span>
                </span>
            </li>
        `).join('');

        el.grokStepsList.querySelectorAll('.grok-step-row').forEach((row) => {
            row.addEventListener('click', () => {
                const idx = Number(row.dataset.gstepIdx || 0);
                state.grokNavActiveIdx = Math.max(0, Math.min(state.grokNavSteps.length - 1, idx));
                renderGrokNavBanner();
                renderGrokStepsCard(state.grokNavSteps);
                speak(state.grokNavSteps[state.grokNavActiveIdx]?.instruction || '');
            });
        });
    }

    function previewGrokNavStepsLive(partialText) {
        const steps = extractNavStepsFromGrokTranscript(partialText);
        if (steps.length > 0) {
            state.grokNavSteps = steps;
            if (state.grokNavActiveIdx >= steps.length) state.grokNavActiveIdx = 0;
            renderGrokStepsCard(steps);
            renderGrokNavBanner();
        }
    }

    function activateGrokNavSteps(steps, rawTranscript = '', closeModal = false) {
        state.grokNavSteps = Array.isArray(steps) ? steps : [];
        state.grokNavActiveIdx = 0;
        state.grokNavRawTranscript = rawTranscript || '';
        renderGrokStepsCard(state.grokNavSteps);
        renderGrokNavBanner();
        if (state.grokNavSteps.length > 0) {
            renderStepsDrawerFromGrok();
            syncGrokStepsToTextHud();
            if (closeModal) el.grokModal?.classList.add('hidden');
        }
    }

    function renderGrokNavBanner() {
        if (!el.grokNavBanner) return;
        const steps = state.grokNavSteps || [];
        if (steps.length === 0) {
            el.grokNavBanner.classList.add('hidden');
            return;
        }
        const idx = Math.max(0, Math.min(steps.length - 1, state.grokNavActiveIdx));
        state.grokNavActiveIdx = idx;
        const cur = steps[idx];
        const next = steps[idx + 1];

        el.grokNavBanner.classList.remove('hidden');
        if (el.grokNavCounter) el.grokNavCounter.textContent = `Step ${idx + 1} of ${steps.length}`;
        if (el.grokNavIcon) el.grokNavIcon.textContent = cur.icon || '⬆️';
        if (el.grokNavDist) el.grokNavDist.textContent = cur.distanceText || `Step ${idx + 1}`;
        if (el.grokNavActionTag) el.grokNavActionTag.textContent = cur.tag || 'GROK';
        if (el.grokNavInstruction) el.grokNavInstruction.textContent = cur.instruction;
        if (el.grokNavThen) {
            el.grokNavThen.textContent = next
                ? `Then → ${next.icon} ${next.instruction}`
                : 'Final transcribed Grok navigation step';
        }
        if (el.btnGrokStepPrev) el.btnGrokStepPrev.disabled = idx <= 0;
        if (el.btnGrokStepNext) el.btnGrokStepNext.disabled = idx >= steps.length - 1;
        syncGrokStepsToTextHud();
    }

    function renderStepsDrawerFromGrok() {
        if (!el.stepsList || state.route || state.grokNavSteps.length === 0) return;
        el.stepsList.innerHTML = state.grokNavSteps.map((s, idx) => `
            <li class="step-item ${idx === state.grokNavActiveIdx ? 'active' : ''}" data-gdrawer-idx="${idx}">
                <span>${s.icon} ${escapeHtml(s.instruction)}</span>
                <span class="step-item-dist">${escapeHtml(s.distanceText || s.tag)}</span>
            </li>
        `).join('');
        el.stepsList.querySelectorAll('.step-item[data-gdrawer-idx]').forEach((item) => {
            item.addEventListener('click', () => {
                state.grokNavActiveIdx = Number(item.dataset.gdrawerIdx || 0);
                renderGrokNavBanner();
                renderStepsDrawerFromGrok();
            });
        });
    }

    function syncGrokStepsToTextHud() {
        if (state.route || !state.grokNavSteps || state.grokNavSteps.length === 0) return;
        const syntheticRoute = {
            id: `grok_steps_${state.grokNavSteps.length}_${state.grokNavSteps[0]?.instruction?.slice(0, 12) || ''}`,
            destName: 'Grok Transcribed Route',
            stops: [{ name: state.currentAreaLabel || 'Current Location' }],
            steps: state.grokNavSteps.map((s) => ({
                instruction: s.instruction,
                distance: 0,
                distanceLabelOverride: s.distanceText || s.tag,
                maneuver: s.maneuver
            }))
        };
        syncTextOnlyHud({
            hasRoute: true,
            syntheticRoute,
            routeId: syntheticRoute.id,
            stepIdx: state.grokNavActiveIdx,
            steps: syntheticRoute.steps,
            destName: `🤖 GROK VOICE NAV • STEP ${state.grokNavActiveIdx + 1}/${state.grokNavSteps.length}`,
            maneuverDist: state.grokNavSteps[state.grokNavActiveIdx]?.distanceText || `STEP ${state.grokNavActiveIdx + 1}`,
            etaText: `${state.grokNavSteps.length} steps`,
            remDistText: 'GROK AI',
            arrivalText: 'LIVE VOICE'
        });
    }

    function stepGrokNav(delta) {
        if (!state.grokNavSteps || state.grokNavSteps.length === 0) return;
        const nextIdx = Math.max(0, Math.min(state.grokNavSteps.length - 1, state.grokNavActiveIdx + delta));
        if (nextIdx === state.grokNavActiveIdx) return;
        state.grokNavActiveIdx = nextIdx;
        renderGrokNavBanner();
        renderGrokStepsCard(state.grokNavSteps);
        renderStepsDrawerFromGrok();
        speak(state.grokNavSteps[nextIdx].instruction);
    }

    function clearGrokNavSteps() {
        state.grokNavSteps = [];
        state.grokNavActiveIdx = 0;
        state.grokNavRawTranscript = '';
        el.grokNavBanner?.classList.add('hidden');
        el.grokStepsCard?.classList.add('hidden');
        if (!state.route) {
            state.lastTimelineRenderKey = '';
            syncTextOnlyHud({ hasRoute: false });
        }
    }

    /**
     * Smart NLP Location Extractor for Grok's spoken replies.
     * Handles conversational Grok output like:
     *   "Sure! I recommend trying Hog Island Oyster Co at 1 Ferry Building, San Francisco. Great seafood!"
     *   "Check out Tartine Bakery on 600 Guerrero Street — amazing pastries."
     */
    function extractCandidateQueriesFromTranscript(rawText) {
        const text = (rawText || '').replace(/\s+/g, ' ').trim();
        if (!text) return [];
        const candidates = [];
        const addCandidate = (str, priority = 0) => {
            const cleaned = str
                .replace(/^["'`*\-•\d.)\s]+|["'`*,.:;!?)\s]+$/g, '')
                .replace(/\b(located|situated|right|just|about|around)\s*$/i, '')
                .trim();
            if (cleaned.length >= 3 && cleaned.length <= 110 && !candidates.some((c) => c.q.toLowerCase() === cleaned.toLowerCase())) {
                candidates.push({ q: cleaned, priority });
            }
        };

        // 1) Explicit numbered street addresses (highest accuracy!)
        const streetAddrRegex = /\b\d{1,5}\s+[A-Za-z0-9'.\-]+(?:\s+[A-Za-z0-9'.\-]+){0,4}\s+(?:St|Street|Ave|Avenue|Blvd|Boulevard|Rd|Road|Dr|Drive|Way|Ln|Lane|Ct|Court|Pl|Place|Pkwy|Parkway|Terrace|Cir|Circle|Sq|Square|Plaza|Building|Embarcadero)\b(?:,?\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)?/gi;
        const addrMatches = text.match(streetAddrRegex) || [];
        addrMatches.forEach((m) => addCandidate(m, 100));

        // 2) Venue + "at / on / located at" + Address/Street
        const venueAtRegex = /(?:try|recommend|check out|head to|visit|go to|stop by|how about|called|named|arrive at)\s+(?:the\s+)?([A-Za-z0-9&'.\-\s]{3,48}?)\s+(?:located\s+)?(?:at|on|near|in)\s+([A-Za-z0-9&',.\-\s]{4,60}?)(?:[.!?;]|$|\s+(?:it|they|which|for|and\s+they))/gi;
        let match;
        while ((match = venueAtRegex.exec(text)) !== null) {
            addCandidate(`${match[1].trim()} ${match[2].trim()}`, 95);
            addCandidate(match[2].trim(), 90);
            addCandidate(match[1].trim(), 85);
        }

        // 3) Quoted or **bold** names
        const quotedRegex = /["“]([^"”]{3,60})["”]|\*\*([^*]{3,60})\*\*/g;
        while ((match = quotedRegex.exec(text)) !== null) {
            addCandidate(match[1] || match[2], 82);
        }

        // 4) Conversational recommendation verb followed by place name
        const verbVenueRegex = /(?:recommend|suggest|try|check out|head to|visit|go to|stop at|eat at|how about|arrive at)\s+(?:the\s+)?([A-Z][A-Za-z0-9&'.\-]+(?:\s+(?:[A-Z][A-Za-z0-9&'.\-]+|&|of|the|at)){0,5})/g;
        while ((match = verbVenueRegex.exec(text)) !== null) {
            addCandidate(match[1], 78);
        }

        // 5) Capitalized multi-word proper nouns (excluding common greetings/fillers)
        const stopPhrases = /^(Hey Grok|Sure Thing|Great Choice|You Should|Right Now|San Francisco|United States|I Recommend|One Great|Turn Left|Turn Right|Keep Left|Keep Right|Take Exit)$/i;
        const properRegex = /\b([A-Z][A-Za-z0-9'.\-]+(?:\s+(?:[A-Z][A-Za-z0-9'.\-]+|&|Co\.?)){1,4})\b/g;
        while ((match = properRegex.exec(text)) !== null) {
            if (!stopPhrases.test(match[1].trim())) addCandidate(match[1], 65);
        }

        // 6) Fallback: raw short phrase
        if (candidates.length === 0) addCandidate(text.slice(0, 80), 40);

        return candidates.sort((a, b) => b.priority - a.priority).slice(0, 5);
    }

    async function extractAndRouteFromGrokText(transcript) {
        const clean = (transcript || '').trim();
        if (!clean) {
            showToast('No Grok transcript yet — tap Listen to Grok first');
            return;
        }
        cancelGrokRedirectCountdown();

        // 1) Extract spoken turn-by-turn navigation steps (e.g. "Turn left onto...", "Turn right onto...")
        const parsedSteps = extractNavStepsFromGrokTranscript(clean);
        if (parsedSteps.length > 0) {
            activateGrokNavSteps(parsedSteps, clean, false);
            setGrokStatus(`${parsedSteps.length} NAV STEP${parsedSteps.length > 1 ? 'S' : ''} READY`, '');
            showToast(`🧭 Transcribed ${parsedSteps.length} Grok nav step${parsedSteps.length > 1 ? 's' : ''} onto app HUD!`);
        } else {
            renderGrokStepsCard([]);
            setGrokStatus('VERIFYING ADDRESS...', '');
        }

        // 2) Also try extracting a destination place/address so user can lock onto the 3D map route
        const candidates = extractCandidateQueriesFromTranscript(clean);
        let bestPlace = null;
        let bestScore = -Infinity;

        for (const cand of candidates) {
            const lowerQ = cand.q.toLowerCase();
            const quickHit = (state.recentDestinations || []).find((p) =>
                (p.name || '').toLowerCase().includes(lowerQ) || lowerQ.includes((p.name || '').toLowerCase().split('—')[0].trim())
            );
            let hits = await geocodeAddress(cand.q, state.pos.lat, state.pos.lng);
            if (quickHit) hits = [quickHit, ...hits];

            for (const h of hits.slice(0, 3)) {
                const distMeters = haversineMeters(state.pos.lat, state.pos.lng, h.lat, h.lng);
                const proximityBonus = distMeters < 5000 ? 60 : distMeters < 25000 ? 40 : distMeters < 80000 ? 15 : -40;
                const score = cand.priority + proximityBonus - distMeters / 8000;
                if (score > bestScore) {
                    bestScore = score;
                    bestPlace = { ...h, distMeters, matchedQuery: cand.q };
                }
            }
            if (bestPlace && bestPlace.distMeters < 20000 && cand.priority >= 90) break;
        }

        if (!bestPlace) {
            if (parsedSteps.length > 0) {
                el.grokResultCard?.classList.add('hidden');
                speak(`Transcribed ${parsedSteps.length} navigation steps from Grok. First: ${parsedSteps[0].instruction}`);
            } else {
                setGrokStatus('NO STEPS OR ADDRESS FOUND', '');
                showToast('Could not detect turn steps or a place — ask Grok for turn-by-turn directions or a street address');
            }
            return;
        }

        state.grokPendingPlace = bestPlace;
        setGrokStatus(parsedSteps.length > 0 ? `${parsedSteps.length} STEPS + DESTINATION` : 'DESTINATION LOCKED', '');
        el.grokMatchName.textContent = bestPlace.name;
        el.grokMatchAddr.textContent = bestPlace.subtitle || `${bestPlace.lat.toFixed(5)}, ${bestPlace.lng.toFixed(5)}`;
        el.grokMatchMeta.textContent = `${formatDistance(bestPlace.distMeters)} away • Matched from Grok: "${bestPlace.matchedQuery}"`;
        el.grokResultCard.classList.remove('hidden');

        if (parsedSteps.length > 0) {
            // Steps are already displayed live on the app HUD; keep destination card ready for 1-tap map routing
            el.grokCountdownPill.textContent = 'Tap GO for 3D Map Route';
            speak(`Transcribed ${parsedSteps.length} Grok navigation steps. First: ${parsedSteps[0].instruction}`);
        } else {
            speak(`Grok recommended ${bestPlace.name}, ${formatDistance(bestPlace.distMeters)} away. Redirecting in 6 seconds.`);
            startGrokRedirectCountdown();
        }
    }

    function startGrokRedirectCountdown() {
        cancelGrokRedirectCountdown();
        state.grokCountdownSec = 6;
        el.grokCountdownPill.textContent = `Auto-redirecting in ${state.grokCountdownSec}s`;
        state.grokCountdownTimer = setInterval(() => {
            state.grokCountdownSec -= 1;
            if (state.grokCountdownSec <= 0) {
                cancelGrokRedirectCountdown();
                confirmGrokRedirect(false);
            } else {
                el.grokCountdownPill.textContent = `Auto-redirecting in ${state.grokCountdownSec}s`;
            }
        }, 1000);
    }

    function cancelGrokRedirectCountdown() {
        if (state.grokCountdownTimer) {
            clearInterval(state.grokCountdownTimer);
            state.grokCountdownTimer = null;
        }
    }

    async function confirmGrokRedirect(asIntermediateStop = false) {
        cancelGrokRedirectCountdown();
        const place = state.grokPendingPlace;
        if (!place) return;
        el.grokModal.classList.add('hidden');
        el.grokResultCard.classList.add('hidden');

        if (asIntermediateStop && state.stops.length >= 2) {
            addIntermediateStop(place);
            showToast(`🤖 Added Grok pick as stop: ${place.name}`);
            await computeMultiStopRoute(state.stops, true);
        } else {
            showToast(`🤖 Redirecting to Grok pick: ${place.name}`);
            await loadRouteTo(place.lat, place.lng, place.name);
        }
    }

    async function handleDriverVoiceCommand(rawCmd) {
        const cmd = rawCmd.trim();
        const lower = cmd.toLowerCase();
        showToast(`🎙️ Heard: "${cmd}"`);

        if (/\b(ask grok|hey grok|grok|good place to eat|hungry|restaurant|food|dinner|lunch|breakfast|coffee)\b/i.test(lower)) {
            const need = cmd.replace(/^(hey|ok)?\s*ask\s+grok\s*(to|for|about)?\s*/i, '').trim() || 'step-by-step directions to a great place to eat nearby';
            openGrokModal(need);
            speakPromptToGrok(need);
            return;
        }
        if (/\b(listen to grok|transcribe grok)\b/i.test(lower)) {
            openGrokModal();
            startVoiceListening('grok_reply');
            return;
        }
        if (/\b(text mode|text only|large text|big text)\b/i.test(lower)) {
            setTextOnlyMode(true, true);
            return;
        }
        if (/\b(map mode|3d map|show map)\b/i.test(lower)) {
            setTextOnlyMode(false, true);
            return;
        }
        if (/\b(all clear|clean screen|clear screen|hide controls|pure map)\b/i.test(lower)) {
            setAllClearMode(lower.includes('pure') ? 2 : 1);
            return;
        }
        if (/\b(show controls|show ui|restore ui|exit clear)\b/i.test(lower)) {
            setAllClearMode(0);
            return;
        }
        if (/\b(extend view|extended view|full screen|fullscreen)\b/i.test(lower)) {
            setExtendedView(true);
            return;
        }
        if (/\b(normal view|exit extend|exit fullscreen)\b/i.test(lower)) {
            setExtendedView(false);
            return;
        }
        if (/\b(hospital|emergency|er|urgent care)\b/i.test(lower)) {
            routeToEmergency('hospital emergency room');
            return;
        }
        if (/\b(police|police station)\b/i.test(lower)) {
            routeToEmergency('police station');
            return;
        }
        if (/\b(hike|hiking|trail mode|coordinates|where am i|my location)\b/i.test(lower)) {
            openHikeModal();
            speak(`Your coordinates are ${formatCoordsSpeech(state.pos.lat, state.pos.lng)}.`);
            return;
        }
        if (/\b(backtrack|trailhead|back to camp|back to car)\b/i.test(lower)) {
            backtrackToTrailhead();
            return;
        }
        if (/\b(drop waypoint|drop pin|mark spot)\b/i.test(lower)) {
            dropHikeWaypoint('📍 Trail Waypoint');
            return;
        }
        if (/\b(trip computer|trip stats|safety hub)\b/i.test(lower)) {
            openSafetyHubModal();
            return;
        }
        if (/\b(park here|save park|save parking)\b/i.test(lower)) {
            saveParkedLocation(state.pos.lat, state.pos.lng, false);
            return;
        }
        if (/\b(charger|supercharger|charge|ev station)\b/i.test(lower)) {
            toggleEvLayer(true);
            speak('Showing nearby EV fast chargers.');
            return;
        }
        const addStopMatch = cmd.match(/^(?:add\s+stop|stop\s+at)\s+(.+)$/i);
        if (addStopMatch) {
            const hits = await geocodeAddress(addStopMatch[1], state.pos.lat, state.pos.lng);
            if (hits[0]) {
                addIntermediateStop(hits[0]);
                computeMultiStopRoute(state.stops, true);
            }
            return;
        }
        const navMatch = cmd.match(/^(?:navigate\s+to|take\s+me\s+to|drive\s+to|go\s+to|route\s+to)\s+(.+)$/i);
        const target = navMatch ? navMatch[1] : cmd;
        const hits = await geocodeAddress(target, state.pos.lat, state.pos.lng);
        if (hits[0]) {
            await loadRouteTo(hits[0].lat, hits[0].lng, hits[0].name);
        } else {
            el.searchInput.value = target;
            performTopSearch(target);
        }
    }

    function applyExternalSettings(cfg) {
        if (!cfg) return;
        if (cfg.units && (cfg.units === 'imperial' || cfg.units === 'metric')) setUnits(cfg.units);
        if (typeof cfg.googleApiKey === 'string' && cfg.googleApiKey.length > 0) {
            state.googleApiKey = cfg.googleApiKey;
            localStorage.setItem('mtvm_google_key', cfg.googleApiKey);
            el.googleApiKeyInput.value = cfg.googleApiKey;
        }
        if (typeof cfg.grokApiKey === 'string') {
            state.grokApiKey = cfg.grokApiKey;
            localStorage.setItem('mtvm_grok_key', cfg.grokApiKey);
            if (el.grokApiKeyInput) el.grokApiKeyInput.value = cfg.grokApiKey;
        }
        if (typeof cfg.startingBatteryPct === 'number' && cfg.startingBatteryPct >= 5) {
            state.startingBatteryPct = Math.min(100, Math.max(10, Math.round(cfg.startingBatteryPct)));
            localStorage.setItem('mtvm_battery_pct', String(state.startingBatteryPct));
            if (el.batterySlider) el.batterySlider.value = String(state.startingBatteryPct);
            if (el.batteryVal) el.batteryVal.textContent = `${state.startingBatteryPct}%`;
            if (state.route) updateNavHud(state.gpsProgressMeters);
        }
        if (cfg.styleId && cfg.styleId !== state.styleId) setMapStyle(cfg.styleId);
        if (typeof cfg.textOnlyMode === 'boolean' && cfg.textOnlyMode !== state.textOnlyMode) setTextOnlyMode(cfg.textOnlyMode, false);
        if (typeof cfg.orientationMode === 'string') window.VoltNavViewport?.setOrientationMode(cfg.orientationMode, false, false);
    }

    /* ========================================================================
     * 10C. STARTUP "WHERE TO GO?" MODAL (ADDRESS INPUT, VOICE MIC & GROK)
     * ======================================================================== */
    let whereSearchTimer = null;
    let whereSelectedPlace = null;

    function openWhereToGoModal() {
        if (!el.whereToGoModal) return;
        closePopovers();
        whereSelectedPlace = null;
        if (el.whereToGoInput) el.whereToGoInput.value = '';
        el.whereClear?.classList.add('hidden');
        el.whereToGoResults?.classList.add('hidden');
        setWhereVoiceUi(false);
        renderWhereRecentDestinations();
        el.whereToGoModal.classList.remove('hidden');
    }

    function closeWhereToGoModal() {
        if (state.activeListenMode === 'where_to_go') stopAllVoiceActivity();
        el.whereToGoModal?.classList.add('hidden');
    }

    function setWhereVoiceUi(listening, statusMsg = '') {
        el.btnWhereVoice?.classList.toggle('listening', Boolean(listening));
        if (el.whereVoiceBtnLabel) {
            el.whereVoiceBtnLabel.textContent = listening ? 'Stop' : 'Voice';
        }
        if (el.whereVoiceStatus) {
            el.whereVoiceStatus.classList.toggle('hidden', !listening);
            if (listening && el.whereVoiceStatusText) {
                el.whereVoiceStatusText.textContent = statusMsg || 'Listening — speak an address or place name...';
            }
        }
    }

    function renderWhereRecentDestinations() {
        if (!el.whereRecentWrap || !el.whereRecentList) return;
        const recent = [];
        const pushUnique = (dest) => {
            if (!dest || !dest.name || typeof dest.lat !== 'number' || typeof dest.lng !== 'number') return;
            const norm = dest.name.trim().toLowerCase();
            if (!norm || norm === 'current location' || norm === 'parked • current location') return;
            const dup = recent.some((r) =>
                r.name.toLowerCase() === norm ||
                (Math.abs(r.lat - dest.lat) < 0.00035 && Math.abs(r.lng - dest.lng) < 0.00035)
            );
            if (!dup) recent.push(dest);
        };

        (state.recentDestinations || []).forEach(pushUnique);
        (state.history || []).forEach((h) => {
            const dest = h.stops?.[h.stops.length - 1];
            if (dest) pushUnique(dest);
        });
        if (state.parkedLocation) pushUnique(state.parkedLocation);

        const top = recent.slice(0, 5);
        if (top.length === 0) {
            el.whereRecentWrap.classList.add('hidden');
            el.whereRecentList.innerHTML = '';
            return;
        }
        el.whereRecentWrap.classList.remove('hidden');
        el.whereRecentList.innerHTML = top.map((dest, idx) => {
            const icon = /^parked\s*•/i.test(dest.name) ? '🅿️' : '📍';
            return `<button class="where-recent-chip" data-recent-idx="${idx}" title="${escapeHtml(dest.subtitle || dest.name)}">${icon} ${escapeHtml(dest.name)}</button>`;
        }).join('');
        el.whereRecentList.querySelectorAll('.where-recent-chip').forEach((btn) => {
            btn.addEventListener('click', () => {
                const target = top[Number(btn.dataset.recentIdx || 0)];
                if (!target) return;
                closeWhereToGoModal();
                loadRouteTo(target.lat, target.lng, target.name, target.subtitle || '');
            });
        });
    }

    async function performWhereToGoSearch(query) {
        const q = (query || '').trim();
        if (q.length < 2) {
            el.whereToGoResults?.classList.add('hidden');
            return;
        }
        const hits = await geocodeAddress(q, state.pos.lat, state.pos.lng);
        if (!el.whereToGoResults) return;
        if (!hits.length) {
            el.whereToGoResults.innerHTML = `<div class="where-result-item"><span class="where-result-title">No matching address found</span><span class="where-result-sub">Try a full street address, city, or tap Ask &amp; Listen to Grok</span></div>`;
            el.whereToGoResults.classList.remove('hidden');
            return;
        }
        el.whereToGoResults.innerHTML = hits.slice(0, 5).map((h, i) => `
            <button class="where-result-item" data-widx="${i}" role="option">
                <span class="where-result-title">${escapeHtml(h.name)}</span>
                <span class="where-result-sub">${escapeHtml(h.subtitle || `${h.lat.toFixed(4)}, ${h.lng.toFixed(4)}`)}</span>
            </button>
        `).join('');
        el.whereToGoResults.classList.remove('hidden');
        el.whereToGoResults.querySelectorAll('.where-result-item[data-widx]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const picked = hits[Number(btn.dataset.widx || 0)];
                if (!picked) return;
                whereSelectedPlace = picked;
                if (el.whereToGoInput) el.whereToGoInput.value = picked.name;
                el.whereToGoResults.classList.add('hidden');
                closeWhereToGoModal();
                loadRouteTo(picked.lat, picked.lng, picked.name, picked.subtitle || '');
            });
        });
    }

    async function submitWhereToGo() {
        if (whereSelectedPlace) {
            const p = whereSelectedPlace;
            closeWhereToGoModal();
            await loadRouteTo(p.lat, p.lng, p.name, p.subtitle || '');
            return;
        }
        const q = (el.whereToGoInput?.value || '').trim();
        if (!q) {
            showToast('Type an address or tap 🎙️ Voice to speak your destination');
            el.whereToGoInput?.focus();
            return;
        }
        showToast(`Finding route to "${q}"...`);
        const hits = await geocodeAddress(q, state.pos.lat, state.pos.lng);
        if (hits[0]) {
            closeWhereToGoModal();
            await loadRouteTo(hits[0].lat, hits[0].lng, hits[0].name, hits[0].subtitle || '');
        } else {
            showToast(`Could not locate "${q}" — try adding a street or city name`);
        }
    }

    async function handleWhereToGoVoiceResult(spokenText) {
        const clean = (spokenText || '').trim();
        if (!clean) return;
        const lower = clean.toLowerCase();

        // If user says "ask Grok..." or "listen to Grok", jump straight into Grok voice bridge!
        if (/\b(ask grok|hey grok|grok|listen to grok)\b/i.test(lower)) {
            closeWhereToGoModal();
            const need = clean.replace(/^(hey|ok)?\s*(?:ask|listen to)\s+grok\s*(to|for|about)?\s*/i, '').trim();
            openGrokModal(need);
            if (/\blisten to grok\b/i.test(lower)) startVoiceListening('grok_reply');
            else speakPromptToGrok(need || 'step-by-step directions to a great place nearby');
            return;
        }

        const stripped = clean.replace(/^(?:navigate\s+to|take\s+me\s+to|drive\s+to|go\s+to|route\s+to|directions\s+to)\s+/i, '').trim() || clean;
        if (el.whereToGoInput) el.whereToGoInput.value = stripped;
        el.whereClear?.classList.remove('hidden');
        showToast(`🎙️ Routing to "${stripped}"...`);

        const hits = await geocodeAddress(stripped, state.pos.lat, state.pos.lng);
        if (hits[0]) {
            closeWhereToGoModal();
            await loadRouteTo(hits[0].lat, hits[0].lng, hits[0].name, hits[0].subtitle || '');
        } else {
            await performWhereToGoSearch(stripped);
            showToast(`Couldn't find "${stripped}" — pick a suggestion or edit the address`);
        }
    }

    /* ========================================================================
     * 10D. INTERACTIVE ILLUSTRATED VEHICLE TUTORIAL (TESLA & OTHER CAR DISPLAYS)
     * ======================================================================== */
    const TUTORIAL_SLIDES = [
        {
            id: 'car-displays',
            title: 'VoltNav 3D on Tesla & Any Car Display',
            desc: 'Run VoltNav 3D directly on your Tesla center screen, any vehicle browser or Android head unit, or mounted phone & tablet. Smart Borders and Portrait/Landscape Auto-Layout keep every control clear and reachable.',
            tryLabel: '✨ Smart Borders',
            tryAction: () => {
                closeTutorialModal(false);
                openSettingsModal(false);
            },
            highlights: [
                { ico: '⚡', title: 'Tesla 15" Screen', sub: 'Open Companion URL in Tesla Browser or Theater full-screen' },
                { ico: '🚘', title: 'Any Car Display', sub: 'Works on Rivian, BYD, Mercedes, Android head units & tablets' },
                { ico: '📐', title: 'Smart Borders', sub: 'Auto-fits Portrait & Landscape with zero clipped buttons' }
            ],
            tips: {
                tesla: '<strong>⚡ Tesla Setup:</strong> Open the <em>Car Connect</em> tab on your Android phone, tap <strong>Start Server</strong>, connect Tesla Wi-Fi to your phone hotspot, and open the shown <code>http://...:8080</code> link in Tesla Browser.',
                'other-car': '<strong>🚘 Other Car Displays:</strong> Works on any in-car browser (BYD, Polestar, Volvo, BMW, Mercedes), Android Automotive head units, or dash-mounted tablets. Use <em>Smart Borders</em> in Settings for ultrawide screens.',
                phone: '<strong>📱 Phone & Tablet Mode:</strong> Rotate freely between Portrait and Landscape — the top nav banner, speed dial, and swipe cockpit re-flow automatically.'
            },
            svg: () => `
                <svg viewBox="0 0 540 190" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="VoltNav 3D running on Tesla screen, other vehicle head units, and phone companion">
                    <defs>
                        <linearGradient id="tGradScreen" x1="0" y1="0" x2="1" y2="1">
                            <stop offset="0%" stop-color="#0f172a"/>
                            <stop offset="100%" stop-color="#1e1b4b"/>
                        </linearGradient>
                        <linearGradient id="tGradRoute" x1="0" y1="1" x2="1" y2="0">
                            <stop offset="0%" stop-color="#38bdf8"/>
                            <stop offset="100%" stop-color="#a855f7"/>
                        </linearGradient>
                    </defs>
                    <!-- Tesla Center Touchscreen -->
                    <rect x="24" y="18" width="222" height="134" rx="14" fill="url(#tGradScreen)" stroke="#38bdf8" stroke-width="2.2"/>
                    <rect x="116" y="152" width="38" height="10" rx="3" fill="#334155"/>
                    <rect x="96" y="162" width="78" height="6" rx="3" fill="#475569"/>
                    <!-- 3D Horizon Grid Inside Tesla Screen -->
                    <path d="M36 112 L234 112 M52 94 L218 94 M74 78 L196 78" stroke="#38bdf8" stroke-opacity="0.22" stroke-width="1"/>
                    <path d="M135 58 L46 138 M135 58 L224 138" stroke="#38bdf8" stroke-opacity="0.2" stroke-width="1"/>
                    <!-- 3D Neon Route Ribbon & Car -->
                    <path d="M135 138 C135 112 112 96 154 74 C168 66 184 58 192 48" stroke="url(#tGradRoute)" stroke-width="6" stroke-linecap="round" class="tut-flow"/>
                    <rect x="125" y="122" width="20" height="11" rx="5" fill="#f8fafc" stroke="#38bdf8" stroke-width="1.5" class="tut-float"/>
                    <!-- HUD Pill inside screen -->
                    <rect x="34" y="28" width="128" height="22" rx="8" fill="#0b1224" stroke="#38bdf8" stroke-opacity="0.6"/>
                    <text x="44" y="42" fill="#7dd3fc" font-size="9.5" font-weight="800" font-family="sans-serif">⚡ TESLA 15" DISPLAY</text>
                    <circle cx="222" cy="39" r="10" fill="#0ea5e9" fill-opacity="0.22" stroke="#38bdf8" stroke-width="1.4"/>
                    <text x="215" y="42" fill="#fff" font-size="8.5" font-weight="800" font-family="sans-serif">65</text>

                    <!-- Animated Wi-Fi / Companion Data Stream -->
                    <path d="M250 84 C272 64 294 64 316 84" stroke="#34d399" stroke-width="2.6" stroke-linecap="round" class="tut-flow"/>
                    <path d="M250 96 C272 116 294 116 316 96" stroke="#38bdf8" stroke-width="2.2" stroke-linecap="round" class="tut-flow"/>
                    <circle cx="283" cy="90" r="16" fill="#0f172a" stroke="#34d399" stroke-width="1.6" class="tut-pulse"/>
                    <text x="275" y="94" fill="#34d399" font-size="11" font-weight="900" font-family="sans-serif">WiFi</text>

                    <!-- Other Car Head Unit / Ultrawide Dash Display -->
                    <rect x="322" y="24" width="124" height="72" rx="11" fill="url(#tGradScreen)" stroke="#a855f7" stroke-width="2"/>
                    <path d="M336 82 Q368 62 396 68 T434 46" stroke="#a855f7" stroke-width="3.5" stroke-linecap="round" class="tut-flow"/>
                    <text x="334" y="42" fill="#ddd6fe" font-size="9" font-weight="800" font-family="sans-serif">🚘 ANY CAR DASH</text>
                    <text x="334" y="55" fill="#94a3b8" font-size="8" font-family="sans-serif">Browser / Android Auto</text>

                    <!-- Phone Companion -->
                    <rect x="458" y="42" width="58" height="108" rx="11" fill="#0b1224" stroke="#34d399" stroke-width="2"/>
                    <rect x="478" y="48" width="18" height="3" rx="1.5" fill="#475569"/>
                    <circle cx="487" cy="84" r="14" fill="#34d399" fill-opacity="0.18" stroke="#34d399" stroke-width="1.6" class="tut-pulse"/>
                    <text x="476" y="88" fill="#6ee7b7" font-size="9" font-weight="800" font-family="sans-serif">GPS</text>
                    <text x="466" y="114" fill="#cbd5e1" font-size="7.8" font-weight="700" font-family="sans-serif">Companion</text>
                    <text x="473" y="126" fill="#34d399" font-size="7.8" font-weight="800" font-family="sans-serif">:8080</text>

                    <!-- Bottom caption pill -->
                    <rect x="322" y="108" width="124" height="42" rx="10" fill="#0b1224" stroke="#38bdf8" stroke-opacity="0.35"/>
                    <text x="332" y="125" fill="#7dd3fc" font-size="8.5" font-weight="800" font-family="sans-serif">📐 Auto Portrait/Land</text>
                    <text x="332" y="139" fill="#94a3b8" font-size="7.8" font-family="sans-serif">Smart Borders Active</text>
                </svg>
            `
        },
        {
            id: 'where-to-go',
            title: 'Where to Go? Address, Mic & Multi-Stop Routes',
            desc: 'Right after launch, type any address or tap the purple Voice Mic button to speak your destination. Add multiple stops, drag to reorder, and auto-save your Parked spot as your default Start.',
            tryLabel: '📍 Open Where to Go',
            tryAction: () => {
                closeTutorialModal(false);
                openWhereToGoModal();
            },
            highlights: [
                { ico: '🎙️', title: 'Hands-Free Mic', sub: 'Speak any street, business, or EV charger naturally' },
                { ico: '🔀', title: 'Multi-Stop Builder', sub: 'Chain Start → Stops → Destination with drag reorder' },
                { ico: '🅿️', title: 'Auto Parked Pin', sub: 'Remembers where you parked for instant return routing' }
            ],
            tips: {
                tesla: '<strong>⚡ Tesla Tip:</strong> Tap <em>Where to Go?</em> while parked, or tap the Voice Mic on your paired Android phone to launch a route directly onto the 3D map.',
                'other-car': '<strong>🚘 Other Car Displays:</strong> Tap the large <strong>📍 Where to Go?</strong> chip at the top of the screen for oversized, glove-friendly address & voice buttons.',
                phone: '<strong>📱 Phone Tip:</strong> Android native speech recognition captures addresses even in noisy cabin environments with zero typing required.'
            },
            svg: () => `
                <svg viewBox="0 0 540 190" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Where to Go search box with voice microphone and 3D multi-stop route">
                    <!-- Search Bar Card -->
                    <rect x="24" y="20" width="232" height="46" rx="13" fill="#0b1224" stroke="#38bdf8" stroke-width="2"/>
                    <text x="40" y="40" fill="#7dd3fc" font-size="10" font-weight="800" font-family="sans-serif">📍 WHERE TO GO?</text>
                    <text x="40" y="55" fill="#e2e8f0" font-size="10.5" font-weight="600" font-family="sans-serif">1 Ferry Building, San Francisco...</text>

                    <!-- Pulsing Voice Mic Button -->
                    <circle cx="294" cy="43" r="24" fill="#7c3aed" fill-opacity="0.34" stroke="#a78bfa" stroke-width="2.2" class="tut-pulse"/>
                    <rect x="289" y="30" width="10" height="16" rx="5" fill="#f8fafc"/>
                    <path d="M284 44 C284 51 304 51 304 44 M294 51 L294 56 M288 56 L300 56" stroke="#f8fafc" stroke-width="2" stroke-linecap="round"/>

                    <!-- Multi-Stop Route Visual Map -->
                    <rect x="24" y="80" width="492" height="92" rx="16" fill="#0b1224" stroke="#38bdf8" stroke-opacity="0.35"/>
                    <path d="M72 138 C135 138 158 106 232 114 C298 120 342 146 456 108" stroke="#a855f7" stroke-width="6" stroke-linecap="round" class="tut-flow"/>
                    <!-- Stop P (Parked) -->
                    <circle cx="72" cy="138" r="15" fill="#0284c7" stroke="#bae6fd" stroke-width="2"/>
                    <text x="67" y="142" fill="#fff" font-size="11" font-weight="900" font-family="sans-serif">P</text>
                    <text x="46" y="164" fill="#94a3b8" font-size="8.5" font-weight="700" font-family="sans-serif">Parked Start</text>

                    <!-- Stop 1 (EV Charger) -->
                    <circle cx="232" cy="114" r="15" fill="#059669" stroke="#6ee7b7" stroke-width="2" class="tut-float"/>
                    <text x="226" y="118" fill="#fff" font-size="11" font-weight="900" font-family="sans-serif">⚡</text>
                    <text x="196" y="142" fill="#6ee7b7" font-size="8.5" font-weight="700" font-family="sans-serif">Fast Charger</text>

                    <!-- Stop B (Destination) -->
                    <circle cx="456" cy="108" r="16" fill="#7c3aed" stroke="#e9d5ff" stroke-width="2.2" class="tut-pulse"/>
                    <text x="451" y="112" fill="#fff" font-size="11" font-weight="900" font-family="sans-serif">B</text>
                    <text x="424" y="138" fill="#e9d5ff" font-size="8.5" font-weight="800" font-family="sans-serif">Destination</text>

                    <!-- Right Badge -->
                    <rect x="336" y="20" width="180" height="46" rx="13" fill="#1e1b4b" stroke="#a78bfa" stroke-opacity="0.6"/>
                    <text x="350" y="39" fill="#ddd6fe" font-size="9.5" font-weight="800" font-family="sans-serif">⚡ OSRM Live Turn Engine</text>
                    <text x="350" y="54" fill="#7dd3fc" font-size="9" font-weight="700" font-family="sans-serif">ETA • Battery % • Lane Hints</text>
                </svg>
            `
        },
        {
            id: 'grok-voice',
            title: 'Grok AI Voice Bridge → Live Turn-by-Turn Steps',
            desc: 'Ask your car\'s Grok assistant for directions — VoltNav 3D listens to Grok\'s spoken reply, transcribes it to live text, and extracts clean turn-by-turn navigation steps right onto your HUD!',
            tryLabel: '🤖 Open Grok Bridge',
            tryAction: () => {
                closeTutorialModal(false);
                openGrokModal();
            },
            highlights: [
                { ico: '🔊', title: 'Listens to Grok', sub: 'Captures Grok cabin audio via acoustic microphone bridge' },
                { ico: '📝', title: 'Live Transcript', sub: 'Converts spoken reply into numbered turn-by-turn steps' },
                { ico: '🧭', title: 'On-Screen HUD', sub: 'Shows “⬅️ Turn left onto...” banner + step prev/next' }
            ],
            tips: {
                tesla: '<strong>⚡ Tesla Grok Bridge:</strong> Press your Tesla steering-wheel voice button to ask Grok, then tap <strong>🎧 Listen to Grok</strong> in VoltNav 3D — every turn is transcribed straight onto the map banner.',
                'other-car': '<strong>🚘 Other Car Assistants:</strong> Works with Grok, Siri, Gemini, or any cabin voice assistant! Tap <strong>🤖 Grok</strong> → <strong>Listen</strong> and VoltNav parses every turn into live steps.',
                phone: '<strong>📱 Phone Tip:</strong> You can also type or dictate a question directly inside the Grok Co-Pilot modal and paste or edit any transcribed steps.'
            },
            svg: () => `
                <svg viewBox="0 0 540 190" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Grok voice assistant audio transcribed into live turn-by-turn steps">
                    <!-- Car Grok Speaker -->
                    <rect x="20" y="34" width="128" height="120" rx="16" fill="#0b1224" stroke="#a855f7" stroke-width="2"/>
                    <circle cx="84" cy="80" r="24" fill="#7c3aed" fill-opacity="0.28" stroke="#c084fc" stroke-width="2" class="tut-pulse"/>
                    <text x="64" y="84" fill="#f5f3ff" font-size="11" font-weight="900" font-family="sans-serif">GROK</text>
                    <text x="34" y="122" fill="#ddd6fe" font-size="9" font-weight="800" font-family="sans-serif">“Turn left onto</text>
                    <text x="34" y="136" fill="#7dd3fc" font-size="9" font-weight="800" font-family="sans-serif">Market St in 0.4 mi”</text>

                    <!-- Acoustic Wave Bridge -->
                    <path d="M158 94 Q174 66 190 94 T222 94 T254 94" stroke="#38bdf8" stroke-width="3" stroke-linecap="round" class="tut-flow"/>
                    <text x="164" y="64" fill="#7dd3fc" font-size="8.5" font-weight="800" font-family="sans-serif">🎙️ LIVE TRANSCRIBE</text>

                    <!-- Live HUD Steps Card -->
                    <rect x="266" y="20" width="254" height="150" rx="16" fill="#0f172a" stroke="#38bdf8" stroke-width="2.2"/>
                    <rect x="278" y="31" width="142" height="20" rx="10" fill="#7c3aed" fill-opacity="0.35" stroke="#a78bfa"/>
                    <text x="288" y="44" fill="#ede9fe" font-size="8.5" font-weight="900" font-family="sans-serif">🤖 GROK NAV • STEP 1 / 3</text>

                    <!-- Step 1 Highlighted -->
                    <rect x="278" y="60" width="230" height="36" rx="10" fill="#0ea5e9" fill-opacity="0.22" stroke="#38bdf8" stroke-width="1.5"/>
                    <text x="290" y="82" fill="#fff" font-size="11.5" font-weight="900" font-family="sans-serif">⬅️ Turn left onto Market St</text>
                    <text x="466" y="82" fill="#7dd3fc" font-size="9.5" font-weight="800" font-family="sans-serif">0.4 mi</text>

                    <!-- Step 2 -->
                    <rect x="278" y="102" width="230" height="26" rx="8" fill="#1e293b" fill-opacity="0.8"/>
                    <text x="290" y="119" fill="#cbd5e1" font-size="9.5" font-weight="700" font-family="sans-serif">⬆️ Continue straight on Embarcadero</text>

                    <!-- Step 3 -->
                    <rect x="278" y="134" width="230" height="26" rx="8" fill="#1e293b" fill-opacity="0.55"/>
                    <text x="290" y="151" fill="#94a3b8" font-size="9.5" font-weight="700" font-family="sans-serif">🏁 Arrive at Ferry Building</text>
                </svg>
            `
        },
        {
            id: 'swipe-hud',
            title: '4-Edge Swipe Cockpit & Auto-Scroll Text HUD',
            desc: 'Enjoy an uncluttered full-screen 3D map! Swipe in from any of the 4 screen edges (or tap the slim edge handles) to slide out Search, Navigation, Map Controls, or Quick Actions — or switch to Giant Text-Only HUD.',
            tryLabel: '📖 Try Text HUD',
            tryAction: () => {
                closeTutorialModal(false);
                setTextOnlyMode(true, false);
            },
            highlights: [
                { ico: '⬇️', title: 'Top & Bottom', sub: 'Swipe down for Search; swipe up for Quick Actions tray' },
                { ico: '↔️', title: 'Left & Right', sub: 'Swipe sides for Map Styles, EV Chargers, Camera & FX' },
                { ico: '🔤', title: 'Giant Text HUD', sub: 'Past / Current / Next steps auto-scroll for quick glances' }
            ],
            tips: {
                tesla: '<strong>⚡ Tesla Screen Tip:</strong> Keep Clean Cockpit ON so the 3D Neon map fills 100% of your 15" display, and swipe the left/right edges only when you need tools.',
                'other-car': '<strong>🚘 Other Car Displays:</strong> Prefer always-visible buttons? Toggle off <em>4-Edge Swipe Clean Cockpit</em> anytime inside ⚙️ Settings.',
                phone: '<strong>📱 Phone Tip:</strong> One tap on the <strong>📖 Text</strong> chip switches to ultra-high-contrast jumbo turn instructions — ideal for bright daylight.'
            },
            svg: () => `
                <svg viewBox="0 0 540 190" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="4-Edge swipe cockpit handles and Auto-Scroll Text HUD">
                    <!-- Clean Cockpit Frame -->
                    <rect x="26" y="18" width="256" height="154" rx="18" fill="#0b1224" stroke="#38bdf8" stroke-width="2"/>
                    <!-- 4 Glowing Edge Handles -->
                    <rect x="116" y="23" width="76" height="7" rx="3.5" fill="#38bdf8" class="tut-pulse"/>
                    <rect x="116" y="160" width="76" height="7" rx="3.5" fill="#34d399" class="tut-pulse"/>
                    <rect x="31" y="66" width="7" height="58" rx="3.5" fill="#a855f7" class="tut-pulse"/>
                    <rect x="270" y="66" width="7" height="58" rx="3.5" fill="#f59e0b" class="tut-pulse"/>
                    <!-- Directional Labels -->
                    <text x="114" y="45" fill="#7dd3fc" font-size="8.5" font-weight="800" font-family="sans-serif">▼ SEARCH &amp; CHIPS</text>
                    <text x="114" y="151" fill="#6ee7b7" font-size="8.5" font-weight="800" font-family="sans-serif">▲ QUICK COMMANDS</text>
                    <text x="48" y="98" fill="#ddd6fe" font-size="8.5" font-weight="800" font-family="sans-serif">▶ TOOLS</text>
                    <text x="206" y="98" fill="#fde68a" font-size="8.5" font-weight="800" font-family="sans-serif">MAP ◀</text>
                    <!-- Center Clean Map Badge -->
                    <rect x="102" y="76" width="104" height="38" rx="10" fill="#1e293b" stroke="#38bdf8" stroke-opacity="0.45"/>
                    <text x="116" y="93" fill="#f8fafc" font-size="9.5" font-weight="900" font-family="sans-serif">CLEAN 3D MAP</text>
                    <text x="122" y="106" fill="#94a3b8" font-size="8" font-family="sans-serif">Zero Clutter</text>

                    <!-- Giant Text-Only HUD Preview -->
                    <rect x="304" y="18" width="214" height="154" rx="18" fill="#020617" stroke="#a855f7" stroke-width="2"/>
                    <text x="320" y="38" fill="#a78bfa" font-size="8.5" font-weight="900" font-family="sans-serif">AUTO-SCROLL TEXT HUD</text>
                    <text x="320" y="62" fill="#64748b" font-size="9.5" font-weight="700" font-family="sans-serif">Past: ✓ Departed Mission St</text>
                    <rect x="316" y="74" width="190" height="44" rx="11" fill="#0ea5e9" fill-opacity="0.22" stroke="#38bdf8" stroke-width="1.6"/>
                    <text x="326" y="93" fill="#fff" font-size="11.5" font-weight="900" font-family="sans-serif">0.3 mi  ↱ Turn Right</text>
                    <text x="326" y="109" fill="#7dd3fc" font-size="9.5" font-weight="700" font-family="sans-serif">onto Embarcadero Blvd</text>
                    <text x="320" y="140" fill="#94a3b8" font-size="9.5" font-weight="700" font-family="sans-serif" opacity="0.65">Next: 🏁 Ferry Building</text>
                </svg>
            `
        },
        {
            id: 'car-seasons-share',
            title: '3D Car Toy, Drive-Only Seasons FX & Safe Share',
            desc: 'Customize your 3D EV paint, scale, and headlights. Activate Snow, Sakura, Autumn, Rain, or Earthquake FX — particles stack up only while driving! Save trip snapshots to History and share to Facebook safely when parked.',
            tryLabel: '❄️ Open Seasons FX',
            tryAction: () => {
                closeTutorialModal(false);
                openSeasonsModal();
            },
            highlights: [
                { ico: '❄️', title: 'Drive-Only Stack', sub: 'Snow, leaves & rain accumulate as driving minutes grow' },
                { ico: '🏎️', title: '3D Car Studio', sub: 'Custom paint hex, 3D size slider & interactive Car Toy' },
                { ico: '📘', title: 'Safe Social Share', sub: 'Road-attention warning + scrollable captions + Facebook' }
            ],
            tips: {
                tesla: '<strong>⚡ Tesla Tip:</strong> Try <em>Snow</em> or <em>Autumn</em> on long road trips — particles build up dynamically while moving, and pause immediately when you park.',
                'other-car': '<strong>🚘 Other Car Displays:</strong> Tap the floating accumulation pill when parked to snapshot your drive card and review past driving summaries in History.',
                phone: '<strong>📱 Phone Tip:</strong> Before sharing to Facebook, VoltNav displays a Road Safety Confirmation gate and lets you scroll through fun pre-written captions.'
            },
            svg: () => `
                <svg viewBox="0 0 540 190" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="3D Car Toy with stacking snow particles and Safe Facebook Share card">
                    <!-- Left Stage: Car + Stacking Snow -->
                    <rect x="22" y="18" width="276" height="154" rx="18" fill="#0b1224" stroke="#38bdf8" stroke-width="2"/>
                    <!-- Falling Snowflakes -->
                    <circle cx="62" cy="46" r="3" fill="#e0f2fe" class="tut-float"/>
                    <circle cx="112" cy="36" r="2.5" fill="#bae6fd" class="tut-float"/>
                    <circle cx="164" cy="52" r="3.5" fill="#ffffff" class="tut-float"/>
                    <circle cx="218" cy="40" r="2.8" fill="#7dd3fc" class="tut-float"/>
                    <circle cx="262" cy="58" r="3" fill="#e0f2fe" class="tut-float"/>
                    <!-- 3D EV Car Silhouette -->
                    <path d="M88 122 L110 92 L202 92 L228 118 L244 124 L244 138 L78 138 L78 126 Z" fill="#f8fafc" stroke="#38bdf8" stroke-width="2"/>
                    <path d="M116 98 L194 98 L210 116 L104 116 Z" fill="#0f172a"/>
                    <circle cx="114" cy="138" r="13" fill="#1e293b" stroke="#38bdf8" stroke-width="2"/>
                    <circle cx="210" cy="138" r="13" fill="#1e293b" stroke="#38bdf8" stroke-width="2"/>
                    <!-- Stacked Snow Drift -->
                    <path d="M24 148 Q95 130 165 144 T296 138 L296 170 L24 170 Z" fill="#e0f2fe" fill-opacity="0.88"/>
                    <rect x="34" y="28" width="136" height="20" rx="9" fill="#0284c7" fill-opacity="0.35" stroke="#38bdf8"/>
                    <text x="44" y="41" fill="#e0f2fe" font-size="8.5" font-weight="800" font-family="sans-serif">❄️ DRIVING STACK • 42%</text>

                    <!-- Right Stage: Safe Share & Facebook Card -->
                    <rect x="314" y="18" width="204" height="154" rx="18" fill="#0f172a" stroke="#60a5fa" stroke-width="2"/>
                    <rect x="328" y="30" width="176" height="24" rx="8" fill="#f59e0b" fill-opacity="0.22" stroke="#fbbf24"/>
                    <text x="338" y="45" fill="#fde68a" font-size="8.5" font-weight="900" font-family="sans-serif">⚠️ PARKED SAFETY CHECK</text>
                    <rect x="328" y="64" width="176" height="52" rx="10" fill="#1e293b" stroke="#475569"/>
                    <text x="338" y="81" fill="#e2e8f0" font-size="8.5" font-weight="700" font-family="sans-serif">“Just drove 28 mins through a</text>
                    <text x="338" y="95" fill="#e2e8f0" font-size="8.5" font-weight="700" font-family="sans-serif">winter storm in VoltNav 3D! ❄️”</text>
                    <text x="338" y="109" fill="#7dd3fc" font-size="7.8" font-weight="700" font-family="sans-serif">↕ Scrollable fun captions</text>
                    <rect x="328" y="126" width="176" height="30" rx="10" fill="#1877f2"/>
                    <text x="364" y="145" fill="#ffffff" font-size="10" font-weight="900" font-family="sans-serif">📘 Share to Facebook</text>
                </svg>
            `
        },
        {
            id: 'car-connect',
            title: 'Car Connect Pairing Over Local Wi-Fi',
            desc: 'Switch to the Car Connect tab to pair your phone with your Tesla or in-car browser over your local phone hotspot. Keep VoltNav 3D open on your phone (screen stays awake automatically) to stream live GPS directly over LAN.',
            tryLabel: '⚙️ Open Settings',
            tryAction: () => {
                closeTutorialModal(false);
                openSettingsModal(false);
            },
            highlights: [
                { ico: '📍', title: 'Live GPS Stream', sub: 'Shares accurate speed, heading & position while open' },
                { ico: '📶', title: 'Local Wi-Fi LAN', sub: 'Direct :8080 link over phone hotspot — zero cloud relay' },
                { ico: '🛑', title: '1-Tap Control', sub: 'Start or stop the local Companion Server anytime' }
            ],
            tips: {
                tesla: '<strong>⚡ Tesla Pairing:</strong> In the Android app, tap the <strong>Car Connect</strong> tab, connect your Tesla Wi-Fi to your phone hotspot, and open the shown <code>http://...:8080</code> link in Tesla Browser.',
                'other-car': '<strong>🚘 Other Car Displays:</strong> Connect your vehicle\'s Wi-Fi to your phone hotspot and scan the QR code or type the local IP URL shown in Car Connect — 100% private local LAN.',
                phone: '<strong>📱 Privacy & Control:</strong> VoltNav 3D runs only while open on your device with no background services. Tap <em>Stop Server</em> anytime in Car Connect to disconnect.'
            },
            svg: () => `
                <svg viewBox="0 0 540 190" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="VoltNav 3D Car Connect streaming live GPS over local Wi-Fi hotspot to in-car display">
                    <!-- Phone Car Connect Card -->
                    <rect x="22" y="20" width="276" height="100" rx="16" fill="#0f172a" stroke="#34d399" stroke-width="2.2"/>
                    <circle cx="46" cy="46" r="12" fill="#059669" class="tut-pulse"/>
                    <text x="41" y="50" fill="#fff" font-size="11" font-weight="900" font-family="sans-serif">⚡</text>
                    <text x="66" y="43" fill="#f8fafc" font-size="10.5" font-weight="900" font-family="sans-serif">COMPANION SERVER ONLINE</text>
                    <text x="66" y="58" fill="#7dd3fc" font-size="8.8" font-weight="700" font-family="sans-serif">Open http://192.168.43.1:8080 in car browser</text>
                    <!-- Feature Badges -->
                    <rect x="34" y="72" width="110" height="18" rx="9" fill="#0ea5e9" fill-opacity="0.22" stroke="#38bdf8"/>
                    <text x="44" y="84" fill="#bae6fd" font-size="7.8" font-weight="800" font-family="sans-serif">📍 LIVE GPS FIX</text>
                    <rect x="152" y="72" width="120" height="18" rx="9" fill="#a855f7" fill-opacity="0.22" stroke="#c084fc"/>
                    <text x="164" y="84" fill="#e9d5ff" font-size="7.8" font-weight="800" font-family="sans-serif">📶 LOCAL WI-FI</text>
                    <!-- Stop Server Action -->
                    <rect x="34" y="96" width="94" height="17" rx="8" fill="#ef4444" fill-opacity="0.25" stroke="#f87171"/>
                    <text x="48" y="108" fill="#fecaca" font-size="8" font-weight="900" font-family="sans-serif">⏹ Stop Server</text>

                    <!-- Telemetry Flow Arrow -->
                    <path d="M304 70 L356 70" stroke="#34d399" stroke-width="3.5" stroke-linecap="round" class="tut-flow"/>
                    <path d="M348 62 L360 70 L348 78" stroke="#34d399" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>

                    <!-- Connected In-Car Browser -->
                    <rect x="366" y="20" width="152" height="100" rx="16" fill="#0b1224" stroke="#38bdf8" stroke-width="2"/>
                    <text x="380" y="42" fill="#7dd3fc" font-size="9.5" font-weight="900" font-family="sans-serif">🚗 IN-CAR BROWSER</text>
                    <text x="380" y="60" fill="#34d399" font-size="8.5" font-weight="800" font-family="sans-serif">● Connected Local LAN</text>
                    <text x="380" y="78" fill="#cbd5e1" font-size="8.2" font-family="sans-serif">Lat/Lng • Speed • Heading</text>
                    <text x="380" y="94" fill="#94a3b8" font-size="8" font-family="sans-serif">Zero external relay servers</text>

                    <!-- Bottom Transparency Strip -->
                    <rect x="22" y="132" width="496" height="38" rx="12" fill="#0b1224" stroke="#34d399" stroke-opacity="0.45"/>
                    <text x="36" y="155" fill="#d1fae5" font-size="9.5" font-weight="800" font-family="sans-serif">✓ Active while app is open  •  ✓ Screen stays awake  •  ✓ 100% local LAN</text>
                </svg>
            `
        }
    ];

    function setTutorialVehicle(veh) {
        const valid = ['tesla', 'other-car', 'phone'].includes(veh) ? veh : 'tesla';
        state.tutorialVehicle = valid;
        try {
            localStorage.setItem('mtvm_tutorial_vehicle', valid);
        } catch (_) {}
        document.querySelectorAll('#tutorial-vehicle-tabs .tut-veh-tab').forEach((btn) => {
            const isActive = btn.dataset.vehicle === valid;
            btn.classList.toggle('active', isActive);
            btn.setAttribute('aria-selected', String(isActive));
        });
        renderTutorialSlide();
    }

    function setTutorialStartupPref(enabled) {
        state.tutorialShowOnStart = Boolean(enabled);
        try {
            localStorage.setItem('mtvm_tutorial_startup', String(state.tutorialShowOnStart));
        } catch (_) {}
        if (el.chkTutorialStartup) el.chkTutorialStartup.checked = state.tutorialShowOnStart;
        if (el.toggleTutorialStartup) el.toggleTutorialStartup.checked = state.tutorialShowOnStart;
    }

    function renderTutorialSlide() {
        if (!el.tutorialModal) return;
        const total = TUTORIAL_SLIDES.length;
        const idx = Math.max(0, Math.min(total - 1, state.tutorialSlideIdx));
        state.tutorialSlideIdx = idx;
        const slide = TUTORIAL_SLIDES[idx];

        if (el.tutorialStepCounter) el.tutorialStepCounter.textContent = `${idx + 1} / ${total}`;
        if (el.tutorialSlideTitle) el.tutorialSlideTitle.textContent = slide.title;
        if (el.tutorialProgressFill) {
            el.tutorialProgressFill.style.width = `${(((idx + 1) / total) * 100).toFixed(1)}%`;
        }
        if (el.tutorialGraphicStage) {
            el.tutorialGraphicStage.innerHTML = slide.svg();
        }
        if (el.tutorialSlideDesc) el.tutorialSlideDesc.textContent = slide.desc;

        if (el.tutorialHighlights) {
            el.tutorialHighlights.innerHTML = slide.highlights.map((h) => `
                <div class="tut-hl-card">
                    <span class="tut-hl-ico">${h.ico}</span>
                    <span class="tut-hl-title">${escapeHtml(h.title)}</span>
                    <span class="tut-hl-sub">${escapeHtml(h.sub)}</span>
                </div>
            `).join('');
        }

        if (el.tutorialVehicleTip) {
            el.tutorialVehicleTip.innerHTML = slide.tips[state.tutorialVehicle] || slide.tips.tesla;
        }

        if (el.tutorialDots) {
            el.tutorialDots.innerHTML = TUTORIAL_SLIDES.map((s, i) => `
                <button class="tut-dot-btn ${i === idx ? 'active' : ''}" data-slide-idx="${i}" aria-label="Slide ${i + 1}: ${escapeHtml(s.title)}" title="${escapeHtml(s.title)}"></button>
            `).join('');
            el.tutorialDots.querySelectorAll('.tut-dot-btn').forEach((dot) => {
                dot.addEventListener('click', () => {
                    state.tutorialSlideIdx = Number(dot.dataset.slideIdx) || 0;
                    renderTutorialSlide();
                });
            });
        }

        if (el.btnTutorialTry) {
            el.btnTutorialTry.textContent = slide.tryLabel || '✨ Try Now';
        }
        if (el.btnTutorialPrev) {
            el.btnTutorialPrev.disabled = idx === 0;
        }
        if (el.btnTutorialNext) {
            const isLast = idx === total - 1;
            el.btnTutorialNext.textContent = isLast
                ? (state.tutorialChainToWhereToGo ? '📍 Where to Go ▶' : '✓ Got It!')
                : 'Next ▶';
        }
        if (el.chkTutorialStartup) el.chkTutorialStartup.checked = state.tutorialShowOnStart;

        // Sync active vehicle tab pill
        document.querySelectorAll('#tutorial-vehicle-tabs .tut-veh-tab').forEach((btn) => {
            const isActive = btn.dataset.vehicle === state.tutorialVehicle;
            btn.classList.toggle('active', isActive);
            btn.setAttribute('aria-selected', String(isActive));
        });
    }

    function openTutorialModal(chainToWhere = false, startIdx = 0) {
        if (!el.tutorialModal) return;
        closePopovers();
        state.tutorialChainToWhereToGo = Boolean(chainToWhere);
        state.tutorialSlideIdx = Math.max(0, Math.min(TUTORIAL_SLIDES.length - 1, Number(startIdx) || 0));
        renderTutorialSlide();
        el.tutorialModal.classList.remove('hidden');
    }

    function closeTutorialModal(launchWhereIfChained = true) {
        if (!el.tutorialModal) return;
        try {
            window.speechSynthesis?.cancel();
        } catch (_) {}
        const shouldChain = launchWhereIfChained && state.tutorialChainToWhereToGo;
        state.tutorialChainToWhereToGo = false;
        el.tutorialModal.classList.add('hidden');
        if (shouldChain && !state.route && state.grokNavSteps.length === 0) {
            openWhereToGoModal();
        } else if (state.gestureHud) {
            showGestureHint(3800);
        }
    }

    function narrateCurrentTutorialSlide() {
        const slide = TUTORIAL_SLIDES[state.tutorialSlideIdx];
        if (!slide) return;
        const plainTip = (slide.tips[state.tutorialVehicle] || '').replace(/<[^>]+>/g, '');
        const spoken = `${slide.title}. ${slide.desc} ${plainTip}`;
        if (window.VoltNavAndroidBridge?.speak) {
            window.VoltNavAndroidBridge.speak(spoken);
            showToast('🔊 Reading tutorial slide...');
            return;
        }
        if ('speechSynthesis' in window) {
            try {
                window.speechSynthesis.cancel();
                const u = new SpeechSynthesisUtterance(spoken);
                u.rate = 1.02;
                window.speechSynthesis.speak(u);
                showToast('🔊 Reading tutorial slide...');
            } catch (_) {}
        }
    }

    function tryCurrentTutorialAction() {
        const slide = TUTORIAL_SLIDES[state.tutorialSlideIdx];
        if (slide && typeof slide.tryAction === 'function') {
            slide.tryAction();
        }
    }

    window.VoltNavMap = {
        setMapStyle,
        setTextOnlyMode: (enabled) => setTextOnlyMode(Boolean(enabled), false),
        setExtendedView: (enabled) => setExtendedView(Boolean(enabled)),
        setAllClearMode: (mode) => setAllClearMode(Number(mode) || 0),
        setGestureHud: (enabled) => setGestureHud(Boolean(enabled)),
        setEdgeDrawer: (edge, open) => setEdgeDrawer(edge, Boolean(open)),
        closeAllEdgeDrawers: () => closeAllEdgeDrawers(),
        openCarToy: (maximized = false) => openCarToy(Boolean(maximized)),
        closeCarToy,
        setToyShovelMode: (enabled) => setToyShovelMode(Boolean(enabled)),
        toggleToyShovel: () => toggleToyShovel(),
        setSeason: (mode) => applySeasonMode(mode, true),
        openSeasons: openSeasonsModal,
        setSfxEnabled: (enabled) => {
            window.VoltNavSfx?.setEnabled(Boolean(enabled));
            syncSfxUi();
        },
        playHorn: () => window.VoltNavSfx?.playHorn(true),
        setSmartBorderMode: (mode) => window.VoltNavViewport?.setBorderMode(mode, true),
        setOrientationMode: (mode) => window.VoltNavViewport?.setOrientationMode(mode, true, true),
        cycleOrientationMode: () => window.VoltNavViewport?.cycleOrientationMode(),
        setFoldableState: (posture, hingeTop, hingeBottom, hingeLeft, hingeRight, isSeparating, hasFoldingFeature) =>
            window.VoltNavViewport?.setFoldableState(posture, hingeTop, hingeBottom, hingeLeft, hingeRight, isSeparating, hasFoldingFeature),
        getViewportProfile: () => window.VoltNavViewport?.getProfile() || null,
        setHikingMode: (enabled) => setHikingMode(Boolean(enabled)),
        openHikeHub: openHikeModal,
        copyCoordinates: copyCurrentCoordinates,
        shareCoordinates: shareCurrentCoordinates,
        dropWaypoint: (label) => dropHikeWaypoint(label || '📍 Trail Waypoint'),
        setTrailhead: () => setHikeTrailheadHere(),
        backtrackToTrailhead,
        openSafetyHub: openSafetyHubModal,
        openSafetyDisclaimer: () => openSafetyDisclaimer(true),
        openTutorial: (idx = 0) => openTutorialModal(false, idx),
        openWhereToGo: openWhereToGoModal,
        openPlanner: openPlannerModal,
        openHistory: openHistoryModal,
        openGrok: openGrokModal,
        askGrok: (q) => { openGrokModal(q); speakPromptToGrok(q); },
        listenToGrok: () => { openGrokModal(); startVoiceListening('grok_reply'); },
        parseGrokNavSteps: (txt) => extractAndRouteFromGrokText(txt),
        saveParkedNow: () => saveParkedLocation(state.pos.lat, state.pos.lng, false),
        toggleEvLayer,
        cycleCameraMode,
        navigateTo: (lat, lng, name) => loadRouteTo(lat, lng, name || 'Destination'),
        updateTelemetry: (lat, lng, speedMps, heading) => applyIncomingTelemetry({ lat, lng, speedMps, heading }, 'COMPANION'),
        applySettings: applyExternalSettings,
        openSettings: () => openSettingsModal(false)
    };

    /* ========================================================================
     * 11. EVENT BINDINGS, SETTINGS & AUTO-SCROLLING TEXT-ONLY TIMELINE HUD
     * ======================================================================== */
    function bindEvents() {
        // Top Search & Voice Copilot Mic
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
        el.btnVoiceCmd?.addEventListener('click', () => {
            if (state.activeListenMode === 'driver_cmd') stopAllVoiceActivity();
            else startVoiceListening('driver_cmd');
        });

        // Missed Route Dismiss
        el.btnDismissMissed?.addEventListener('click', () => el.missedRouteBanner?.classList.add('hidden'));

        // Low EV Battery Insert Fast Charger
        el.btnInsertCharger?.addEventListener('click', insertNearestChargerStop);

        // Quick Chips & Grok / Where to Go / Planner / History triggers
        el.chipGrokQuick?.addEventListener('click', () => openGrokModal());
        el.btnGrok?.addEventListener('click', () => openGrokModal());
        el.btnTextHudQuick?.addEventListener('click', () => setTextOnlyMode(!state.textOnlyMode, true));
        el.btnWhereQuick?.addEventListener('click', openWhereToGoModal);
        el.btnOpenPlannerTop.addEventListener('click', openPlannerModal);
        el.chipPlannerQuick.addEventListener('click', openPlannerModal);
        el.chipHistoryQuick.addEventListener('click', openHistoryModal);
        el.btnPlanner.addEventListener('click', openPlannerModal);
        el.btnHistory.addEventListener('click', openHistoryModal);
        el.btnTripEdit.addEventListener('click', openPlannerModal);

        // Startup "Where to Go?" Modal Bindings (Address, Voice Mic, Grok)
        el.btnCloseWhereToGo?.addEventListener('click', closeWhereToGoModal);
        el.btnWhereSkip?.addEventListener('click', closeWhereToGoModal);
        el.whereToGoModal?.addEventListener('click', (e) => {
            if (e.target === el.whereToGoModal) closeWhereToGoModal();
        });
        el.whereToGoInput?.addEventListener('input', () => {
            whereSelectedPlace = null;
            const val = el.whereToGoInput.value;
            el.whereClear?.classList.toggle('hidden', val.length === 0);
            clearTimeout(whereSearchTimer);
            whereSearchTimer = setTimeout(() => performWhereToGoSearch(val), 240);
        });
        el.whereToGoInput?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                clearTimeout(whereSearchTimer);
                submitWhereToGo();
            }
        });
        el.whereClear?.addEventListener('click', () => {
            whereSelectedPlace = null;
            if (el.whereToGoInput) el.whereToGoInput.value = '';
            el.whereClear.classList.add('hidden');
            el.whereToGoResults?.classList.add('hidden');
        });
        el.btnWhereVoice?.addEventListener('click', () => {
            if (state.activeListenMode === 'where_to_go') stopAllVoiceActivity();
            else startVoiceListening('where_to_go');
        });
        el.btnWhereGo?.addEventListener('click', submitWhereToGo);
        el.btnWhereGrok?.addEventListener('click', () => {
            closeWhereToGoModal();
            openGrokModal();
        });

        // Grok Live Transcribed Navigation Steps Banner Controls
        el.btnGrokStepPrev?.addEventListener('click', () => stepGrokNav(-1));
        el.btnGrokStepNext?.addEventListener('click', () => stepGrokNav(1));
        el.btnGrokStepSpeak?.addEventListener('click', () => {
            const cur = state.grokNavSteps[state.grokNavActiveIdx];
            if (cur) speak(cur.instruction);
        });
        el.btnGrokHudAll?.addEventListener('click', () => {
            renderStepsDrawerFromGrok();
            el.stepsDrawer?.classList.toggle('hidden');
        });
        el.btnGrokHudListen?.addEventListener('click', () => {
            openGrokModal();
            startVoiceListening('grok_reply');
        });
        el.btnGrokHudClose?.addEventListener('click', clearGrokNavSteps);

        document.querySelectorAll('.poi-chip[data-poi]').forEach((chip) => {
            chip.addEventListener('click', () => {
                const poi = chip.dataset.poi;
                if (poi === 'fastcharger') toggleEvLayer();
                else {
                    el.searchInput.value = poi;
                    el.searchClear.classList.remove('hidden');
                    performTopSearch(poi);
                }
            });
        });

        // Grok AI Voice Co-Pilot Modal Bindings
        el.btnCloseGrok?.addEventListener('click', () => {
            cancelGrokRedirectCountdown();
            el.grokModal.classList.add('hidden');
        });
        el.grokModal?.addEventListener('click', (e) => {
            if (e.target === el.grokModal) {
                cancelGrokRedirectCountdown();
                el.grokModal.classList.add('hidden');
            }
        });
        el.grokModeToggle?.querySelectorAll('button').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.grokMode = btn.dataset.gmode;
                localStorage.setItem('mtvm_grok_mode', state.grokMode);
                updateGrokModeUi();
            });
        });
        document.querySelectorAll('.grok-prompt-chip').forEach((chip) => {
            chip.addEventListener('click', () => speakPromptToGrok(chip.dataset.ask));
        });
        el.btnGrokDictateQ?.addEventListener('click', () => startVoiceListening('grok_question'));
        el.btnSpeakToGrok?.addEventListener('click', () => speakPromptToGrok());
        el.btnListenGrok?.addEventListener('click', () => startVoiceListening('grok_reply'));
        el.btnClearGrokTranscript?.addEventListener('click', () => {
            el.grokTranscriptInput.value = '';
            el.grokResultCard?.classList.add('hidden');
            clearGrokNavSteps();
            setGrokStatus('READY', '');
        });
        el.btnParseGrok?.addEventListener('click', () => extractAndRouteFromGrokText(el.grokTranscriptInput.value));
        el.btnStopGrokVoice?.addEventListener('click', stopAllVoiceActivity);
        el.btnGrokShowStepsHud?.addEventListener('click', () => {
            if (state.grokNavSteps.length > 0) {
                activateGrokNavSteps(state.grokNavSteps, el.grokTranscriptInput.value, true);
                showToast(`🧭 Showing ${state.grokNavSteps.length} Grok steps on app HUD`);
            }
        });
        el.btnGrokReadSteps?.addEventListener('click', () => {
            if (state.grokNavSteps.length > 0) {
                const spoken = state.grokNavSteps.map((s, i) => `Step ${i + 1}: ${s.instruction}`).join('. ');
                speak(spoken);
            }
        });
        el.btnGrokGoNow?.addEventListener('click', () => confirmGrokRedirect(false));
        el.btnGrokAddStop?.addEventListener('click', () => confirmGrokRedirect(true));
        el.btnGrokCancelRedirect?.addEventListener('click', () => {
            cancelGrokRedirectCountdown();
            el.grokResultCard.classList.add('hidden');
            setGrokStatus('CANCELLED', '');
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
        el.btnPlannerGo.addEventListener('click', () => computeMultiStopRoute(state.stops, true));

        // History Modal Actions
        el.btnCloseHistory.addEventListener('click', () => el.historyDrawer.classList.add('hidden'));
        el.historyDrawer.addEventListener('click', (e) => {
            if (e.target === el.historyDrawer) el.historyDrawer.classList.add('hidden');
        });
        el.historySearch.addEventListener('input', () => renderHistoryList(el.historySearch.value));
        el.btnClearHistory.addEventListener('click', () => {
            state.history = [];
            state.recentDestinations = [];
            saveJsonStorage('mtvm_nav_history', []);
            saveJsonStorage('mtvm_recent_destinations', []);
            try { window.VoltNavAndroidBridge?.clearRecentDestinations?.(); } catch (_) {}
            renderHistoryList('');
            renderWhereRecentDestinations();
            showToast('Navigation history & recent destinations cleared');
        });

        // Dock & Trip controls
        el.btnCameraMode.addEventListener('click', cycleCameraMode);
        el.btnCarStudio?.addEventListener('click', () => openCarStudioPopover(false));
        el.btnCarReset?.addEventListener('click', () => {
            state.carPinchLock = false;
            setCarScale(1.0, true);
            setCarColor('pearl-white', null, false);
            showToast('3D EV reset to 1.00× Pearl White');
        });
        el.btnPinchLock?.addEventListener('click', () => {
            state.carPinchLock = !state.carPinchLock;
            syncCarStudioUi();
            showToast(state.carPinchLock ? 'Pinch Lock ON — pinch anywhere to scale 3D car' : 'Pinch directly on 3D car to scale');
        });
        el.studioScaleSlider?.addEventListener('input', () => setCarScale(Number(el.studioScaleSlider.value), true));
        el.btnScaleDown?.addEventListener('click', () => setCarScale(state.carScale - 0.15, true));
        el.btnScaleUp?.addEventListener('click', () => setCarScale(state.carScale + 0.15, true));
        el.studioPaintSwatches?.querySelectorAll('.paint-swatch[data-color]').forEach((btn) => {
            btn.addEventListener('click', () => setCarColor(btn.dataset.color, null, true));
        });
        el.studioCustomColor?.addEventListener('input', (e) => setCarColor('custom', e.target.value, false));
        el.studioCustomColor?.addEventListener('change', (e) => setCarColor('custom', e.target.value, true));
        el.btnLayers.addEventListener('click', () => {
            el.carStudioPopover?.classList.add('hidden');
            el.btnCarStudio?.classList.remove('active');
            el.stylePopover.classList.toggle('hidden');
        });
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
            loadRouteTo(
                state.selectedPlace.lat,
                state.selectedPlace.lng,
                state.selectedPlace.name,
                state.selectedPlace.subtitle || ''
            );
        });
        el.btnAddPlaceStop.addEventListener('click', () => {
            if (!state.selectedPlace) return;
            addIntermediateStop(state.selectedPlace);
            el.placeCard.classList.add('hidden');
            openPlannerModal();
        });

        // Settings Modal
        el.btnCloseSettings.addEventListener('click', () => el.settingsModal.classList.add('hidden'));
        el.settingsModal.addEventListener('click', (e) => { if (e.target === el.settingsModal) el.settingsModal.classList.add('hidden'); });
        el.unitToggle.querySelectorAll('button').forEach((btn) => btn.addEventListener('click', () => setUnits(btn.dataset.unit)));
        el.batterySlider?.addEventListener('input', () => {
            state.startingBatteryPct = Number(el.batterySlider.value);
            if (el.batteryVal) el.batteryVal.textContent = `${state.startingBatteryPct}%`;
            localStorage.setItem('mtvm_battery_pct', String(state.startingBatteryPct));
            window.VoltNavAndroidBridge?.saveStartingBatteryPct?.(state.startingBatteryPct);
            if (state.route) updateNavHud(state.gpsProgressMeters);
        });
        el.carPaintSwatches?.querySelectorAll('.paint-swatch[data-color]').forEach((btn) => {
            btn.addEventListener('click', () => setCarColor(btn.dataset.color, null, true));
        });
        el.settingsCustomColor?.addEventListener('input', (e) => setCarColor('custom', e.target.value, false));
        el.settingsCustomColor?.addEventListener('change', (e) => setCarColor('custom', e.target.value, true));
        el.carScaleSlider?.addEventListener('input', () => setCarScale(Number(el.carScaleSlider.value), true));
        syncCarStudioUi();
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
        el.btnTextHudGrok?.addEventListener('click', () => openGrokModal());
        el.btnTextHudIdleGrok?.addEventListener('click', () => openGrokModal());
        el.btnTextHudPlanner.addEventListener('click', openPlannerModal);
        el.btnTextHudSettings.addEventListener('click', () => openSettingsModal(false));
        el.btnExitTextHud.addEventListener('click', () => setTextOnlyMode(false, true));
        el.btnTextHudMap.addEventListener('click', () => setTextOnlyMode(false, true));
        el.btnTextHudWhere?.addEventListener('click', openWhereToGoModal);

        el.btnSaveGrokKey?.addEventListener('click', () => {
            const key = el.grokApiKeyInput.value.trim();
            state.grokApiKey = key;
            localStorage.setItem('mtvm_grok_key', key);
            window.VoltNavAndroidBridge?.saveGrokApiKey?.(key);
            showToast(key.length >= 8 ? 'xAI Grok API key saved' : 'xAI Grok API key cleared');
        });
        el.btnSaveGkey.addEventListener('click', () => {
            const key = el.googleApiKeyInput.value.trim();
            state.googleApiKey = key;
            localStorage.setItem('mtvm_google_key', key);
            window.VoltNavAndroidBridge?.saveGoogleApiKey?.(key);
            el.settingsModal.classList.add('hidden');
            if (key.length >= 10) setMapStyle('google-earth');
            else showToast('Google Maps 3D API key cleared');
        });
        el.btnCarTheater.addEventListener('click', () => {
            window.location.href = `https://www.youtube.com/redirect?q=${encodeURIComponent(window.location.href)}`;
        });
        el.btnBrowserFs.addEventListener('click', () => {
            if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
            else document.exitFullscreen?.().catch(() => {});
            el.settingsModal.classList.add('hidden');
        });
        el.toggleAutoTheme?.addEventListener('change', () => {
            state.autoTheme = el.toggleAutoTheme.checked;
            localStorage.setItem('mtvm_auto_theme', String(state.autoTheme));
            if (state.autoTheme) {
                applyAutoDayNightTheme(true);
                showToast('Auto Day / Night theme enabled');
            } else {
                showToast('Auto Day / Night theme disabled');
            }
        });
        el.btnViewDisclaimer?.addEventListener('click', () => {
            el.settingsModal.classList.add('hidden');
            openSafetyDisclaimer(true);
        });

        // All Clear, Extended View & Safety Hub Controls
        el.btnAllClear?.addEventListener('click', () => cycleAllClearMode());
        el.chipAllClear?.addEventListener('click', () => cycleAllClearMode());
        el.btnAllClearCycle?.addEventListener('click', () => {
            setAllClearMode(state.allClearMode === 1 ? 2 : 1);
        });
        el.btnAllClearRestore?.addEventListener('click', () => setAllClearMode(0));

        el.btnExtendView?.addEventListener('click', () => setExtendedView(!state.extendedView));
        el.chipExtendView?.addEventListener('click', () => setExtendedView(!state.extendedView));

        el.btnSafetyHub?.addEventListener('click', openSafetyHubModal);
        el.chipSafetyHub?.addEventListener('click', openSafetyHubModal);
        el.btnCloseSafetyHub?.addEventListener('click', () => el.safetyHubModal?.classList.add('hidden'));
        el.safetyHubModal?.addEventListener('click', (e) => {
            if (e.target === el.safetyHubModal) el.safetyHubModal.classList.add('hidden');
        });
        el.btnResetTripStats?.addEventListener('click', resetTripComputer);
        document.querySelectorAll('.emergency-btn[data-emergency]').forEach((btn) => {
            btn.addEventListener('click', () => routeToEmergency(btn.dataset.emergency));
        });

        // Startup Driver Safety & Liability Disclaimer (Checkmark Required)
        el.disclaimerCheckbox?.addEventListener('change', () => {
            if (el.btnAcceptDisclaimer) {
                el.btnAcceptDisclaimer.disabled = !el.disclaimerCheckbox.checked;
            }
        });
        el.btnAcceptDisclaimer?.addEventListener('click', acceptSafetyDisclaimer);

        // Interactive Illustrated Vehicle Tutorial Controls (v2.3.0)
        el.chipTutorial?.addEventListener('click', () => openTutorialModal(false, 0));
        el.btnOpenTutorialSettings?.addEventListener('click', () => {
            el.settingsModal?.classList.add('hidden');
            openTutorialModal(false, 0);
        });
        el.btnWhereTutorial?.addEventListener('click', () => {
            closeWhereToGoModal();
            openTutorialModal(true, 0);
        });
        el.toggleTutorialStartup?.addEventListener('change', () => {
            setTutorialStartupPref(el.toggleTutorialStartup.checked);
        });
        el.chkTutorialStartup?.addEventListener('change', () => {
            setTutorialStartupPref(el.chkTutorialStartup.checked);
        });
        el.btnTutorialSkip?.addEventListener('click', () => closeTutorialModal(true));
        el.tutorialModal?.addEventListener('click', (e) => {
            if (e.target === el.tutorialModal) closeTutorialModal(true);
        });
        el.btnTutorialNarrate?.addEventListener('click', narrateCurrentTutorialSlide);
        el.btnTutorialTry?.addEventListener('click', tryCurrentTutorialAction);
        el.btnTutorialPrev?.addEventListener('click', () => {
            if (state.tutorialSlideIdx > 0) {
                state.tutorialSlideIdx -= 1;
                renderTutorialSlide();
            }
        });
        el.btnTutorialNext?.addEventListener('click', () => {
            if (state.tutorialSlideIdx < TUTORIAL_SLIDES.length - 1) {
                state.tutorialSlideIdx += 1;
                renderTutorialSlide();
            } else {
                closeTutorialModal(true);
            }
        });
        document.querySelectorAll('#tutorial-vehicle-tabs .tut-veh-tab').forEach((btn) => {
            btn.addEventListener('click', () => setTutorialVehicle(btn.dataset.vehicle));
        });
        // Swipe Left / Right on the Graphic Stage
        if (el.tutorialGraphicStage) {
            let tutSwipeX = 0;
            el.tutorialGraphicStage.addEventListener('touchstart', (e) => {
                if (e.touches?.[0]) tutSwipeX = e.touches[0].clientX;
            }, { passive: true });
            el.tutorialGraphicStage.addEventListener('touchend', (e) => {
                if (!tutSwipeX || !e.changedTouches?.[0]) return;
                const dx = e.changedTouches[0].clientX - tutSwipeX;
                tutSwipeX = 0;
                if (Math.abs(dx) < 42) return;
                if (dx < 0 && state.tutorialSlideIdx < TUTORIAL_SLIDES.length - 1) {
                    state.tutorialSlideIdx += 1;
                    renderTutorialSlide();
                } else if (dx > 0 && state.tutorialSlideIdx > 0) {
                    state.tutorialSlideIdx -= 1;
                    renderTutorialSlide();
                }
            }, { passive: true });
        }
        // Keyboard Navigation for Tutorial (Left / Right / Escape)
        document.addEventListener('keydown', (e) => {
            if (!el.tutorialModal || el.tutorialModal.classList.contains('hidden')) return;
            if (e.key === 'ArrowRight') {
                if (state.tutorialSlideIdx < TUTORIAL_SLIDES.length - 1) {
                    state.tutorialSlideIdx += 1;
                    renderTutorialSlide();
                } else {
                    closeTutorialModal(true);
                }
            } else if (e.key === 'ArrowLeft') {
                if (state.tutorialSlideIdx > 0) {
                    state.tutorialSlideIdx -= 1;
                    renderTutorialSlide();
                }
            } else if (e.key === 'Escape') {
                closeTutorialModal(true);
            }
        });

        // Always-Visible Live GPS Coordinates Pill & Hiking Hub Controls
        el.btnCoordsFormat?.addEventListener('click', cycleCoordFormat);
        el.btnCoordsCopy?.addEventListener('click', copyCurrentCoordinates);
        el.btnCoordsShare?.addEventListener('click', shareCurrentCoordinates);
        el.btnHikeMode?.addEventListener('click', openHikeModal);
        el.chipHikeMode?.addEventListener('click', openHikeModal);
        el.btnCloseHike?.addEventListener('click', () => el.hikeModal?.classList.add('hidden'));
        el.hikeModal?.addEventListener('click', (e) => {
            if (e.target === el.hikeModal) el.hikeModal.classList.add('hidden');
        });
        el.toggleHikeMode?.addEventListener('change', () => setHikingMode(el.toggleHikeMode.checked));
        el.btnHikeCopy?.addEventListener('click', copyCurrentCoordinates);
        el.btnHikeSosShare?.addEventListener('click', shareCurrentCoordinates);
        el.btnSetTrailhead?.addEventListener('click', setHikeTrailheadHere);
        el.btnBacktrackTrailhead?.addEventListener('click', backtrackToTrailhead);
        el.btnDropWaypoint?.addEventListener('click', () => dropHikeWaypoint());
        el.btnClearBreadcrumbs?.addEventListener('click', clearHikeBreadcrumbs);
        el.btnClearWaypoints?.addEventListener('click', clearHikeWaypoints);
        document.querySelectorAll('.hike-wp-chip[data-wp]').forEach((chip) => {
            chip.addEventListener('click', () => dropHikeWaypoint(chip.dataset.wp));
        });

        // 4-Edge Swipe Clean Cockpit, Left/Right Docks & Bottom Quick Strip Controls
        el.toggleGestureHud?.addEventListener('change', () => setGestureHud(el.toggleGestureHud.checked));
        el.btnCloseTopDrawer?.addEventListener('click', () => setEdgeDrawer('top', false));
        el.btnCloseBottomDrawer?.addEventListener('click', () => setEdgeDrawer('bottom', false));
        el.gestureHintPill?.addEventListener('click', hideGestureHint);

        // Edge Handle 1-Tap Toggles (fallback alongside natural swipe gestures)
        const wireEdgeHandleTap = (btn, edge) => {
            btn?.addEventListener('click', () => {
                if (Date.now() - state.lastEdgeSwipeTs < 280) return;
                setEdgeDrawer(edge, !state.drawers[edge]);
            });
        };
        wireEdgeHandleTap(el.edgeHandleTop, 'top');
        wireEdgeHandleTap(el.edgeHandleLeft, 'left');
        wireEdgeHandleTap(el.edgeHandleRight, 'right');
        wireEdgeHandleTap(el.edgeHandleBottom, 'bottom');

        // Bottom Swipe-Up Tray Quick Command Buttons
        el.btnBtmWhere?.addEventListener('click', () => {
            setEdgeDrawer('bottom', false);
            openWhereToGoModal();
        });
        el.btnBtmPark?.addEventListener('click', () => {
            saveParkedLocation(state.pos.lat, state.pos.lng, false);
            setEdgeDrawer('bottom', false);
        });
        el.btnBtmCoords?.addEventListener('click', () => {
            copyCurrentCoordinates();
        });
        el.btnBtmShare?.addEventListener('click', () => {
            shareCurrentCoordinates();
        });
        el.btnBtmRotate?.addEventListener('click', () => {
            window.VoltNavViewport?.cycleOrientationMode();
            window.VoltNavSfx?.playCustomizePop(1.08);
        });
        el.btnBtmClear?.addEventListener('click', () => {
            setEdgeDrawer('bottom', false);
            cycleAllClearMode();
        });
        el.btnBtmToy?.addEventListener('click', () => {
            setEdgeDrawer('bottom', false);
            openCarToy(false);
        });
        el.btnBtmSeasons?.addEventListener('click', () => {
            setEdgeDrawer('bottom', false);
            openSeasonsModal();
        });

        // 3D Car Toy Spinner & Seasons FX Controls (v1.6.0)
        el.btnCarToy?.addEventListener('click', () => {
            if (state.carToyOpen) closeCarToy();
            else openCarToy(false);
        });
        el.chipCarToy?.addEventListener('click', () => openCarToy(false));
        el.btnStudioOpenToy?.addEventListener('click', () => {
            el.carStudioPopover?.classList.add('hidden');
            openCarToy(false);
        });
        el.btnCloseToy?.addEventListener('click', closeCarToy);
        el.btnToySfx?.addEventListener('click', () => {
            const sfx = window.VoltNavSfx;
            if (!sfx) return;
            const next = !sfx.isEnabled();
            sfx.setEnabled(next);
            syncSfxUi();
            if (next) sfx.playUiTap();
            showToast(next ? '🔊 Sound Effects ON' : '🔇 Sound Effects Muted');
        });
        el.btnToyMaximize?.addEventListener('click', () => {
            window.VoltNavSfx?.playUiTap();
            setCarToyMaximized(!state.carToyMaximized);
        });
        el.btnToyToggleCustom?.addEventListener('click', () => {
            if (!el.toyCustomizer) return;
            const hidden = el.toyCustomizer.classList.toggle('hidden');
            el.carToyShell?.classList.toggle('customizer-hidden', hidden);
            el.btnToyToggleCustom.classList.toggle('active', !hidden);
            window.VoltNavSfx?.playDrawerSlide(!hidden);
        });
        el.btnToyOpenSeasons?.addEventListener('click', openSeasonsModal);
        el.btnToyZoomOut?.addEventListener('click', () => {
            const cur = state.carToy?.getConfig().zoom || 1;
            state.carToy?.setZoom(cur - 0.25);
            window.VoltNavSfx?.playCustomizePop(0.88);
        });
        el.btnToyZoomIn?.addEventListener('click', () => {
            const cur = state.carToy?.getConfig().zoom || 1;
            state.carToy?.setZoom(cur + 0.25);
            window.VoltNavSfx?.playCustomizePop(1.18);
        });
        el.btnToySpin?.addEventListener('click', () => {
            state.carToy?.spinImpulse(12.5, 2.6);
            window.VoltNavSfx?.playSpinWhoosh(1.25);
        });
        el.btnToyAutospin?.addEventListener('click', () => {
            const next = !(state.carToy?.getConfig().autoSpin);
            state.carToy?.setAutoSpin(next);
            el.btnToyAutospin?.classList.toggle('active', next);
            window.VoltNavSfx?.playCustomizePop(next ? 1.15 : 0.85);
        });
        el.btnToyBoost?.addEventListener('click', () => {
            state.carToy?.turboBoost();
            window.VoltNavSfx?.playTurboRev();
            showToast('🚀 EV Turbo Rev — Full Acceleration!');
        });
        el.btnToyHorn?.addEventListener('click', () => {
            if (state.carToy) state.carToy.hop();
            else window.VoltNavSfx?.playHorn(true);
        });
        el.btnToyDriveSync?.addEventListener('click', () => {
            const next = !(state.carToy?.getConfig().driveSync);
            state.carToy?.setDriveSync(next);
            el.btnToyDriveSync?.classList.toggle('active', next);
            window.VoltNavSfx?.playCustomizePop(next ? 1.12 : 0.9);
            showToast(next ? '🚗 Live Drive Sync ON — Toy moves when you drive' : '🚗 Live Drive Sync OFF');
        });
        el.btnToyReset?.addEventListener('click', () => {
            state.carToy?.resetView();
            el.btnToyAutospin?.classList.remove('active');
            window.VoltNavSfx?.playUiTap();
        });
        el.btnToyShovel?.addEventListener('click', () => {
            toggleToyShovel();
        });

        // 3D Toy Customizer Swatches & Mods
        el.toyPaintSwatches?.querySelectorAll('.paint-swatch[data-color]').forEach((sw) => {
            sw.addEventListener('click', () => setCarColor(sw.dataset.color, null, true));
        });
        el.toyCustomColor?.addEventListener('input', () => {
            setCarColor('custom', el.toyCustomColor.value, false);
        });
        el.toyRimGroup?.querySelectorAll('.toy-opt-chip[data-rim]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.carToy?.setRimStyle(btn.dataset.rim);
                window.VoltNavSfx?.playCustomizePop(1.04);
                syncCarToyUi();
            });
        });
        el.toyUnderglowGroup?.querySelectorAll('.toy-opt-chip[data-glow]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.carToy?.setUnderglow(btn.dataset.glow);
                window.VoltNavSfx?.playCustomizePop(1.18);
                syncCarToyUi();
            });
        });
        el.toyTopperGroup?.querySelectorAll('.toy-opt-chip[data-topper]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.carToy?.setTopper(btn.dataset.topper);
                window.VoltNavSfx?.playCustomizePop(1.26);
                syncCarToyUi();
            });
        });
        el.btnToyWing?.addEventListener('click', () => {
            const cur = Boolean(state.carToy?.getConfig().gtWing);
            state.carToy?.setGtWing(!cur);
            window.VoltNavSfx?.playCustomizePop(!cur ? 1.15 : 0.9);
            syncCarToyUi();
        });
        el.btnToyTint?.addEventListener('click', () => {
            const order = ['smoked', 'limo', 'cyber-blue', 'clear'];
            const cur = state.carToy?.getConfig().tint || 'smoked';
            const next = order[(order.indexOf(cur) + 1) % order.length];
            state.carToy?.setTint(next);
            window.VoltNavSfx?.playCustomizePop(1.0);
            syncCarToyUi();
        });
        el.btnToyLights?.addEventListener('click', () => {
            const order = ['auto', 'highbeam', 'hazards'];
            const cur = state.carToy?.getConfig().lightsMode || 'auto';
            const next = order[(order.indexOf(cur) + 1) % order.length];
            state.carToy?.setLightsMode(next);
            window.VoltNavSfx?.playCustomizePop(1.12);
            syncCarToyUi();
        });

        // Sound Effects & Weather Audio Settings Controls
        el.toggleSfx?.addEventListener('change', () => {
            const on = Boolean(el.toggleSfx.checked);
            window.VoltNavSfx?.setEnabled(on);
            syncSfxUi();
            if (on) window.VoltNavSfx?.playNavChime();
            showToast(on ? '🔊 Sound Effects Enabled' : '🔇 Sound Effects Muted');
        });
        el.smartBorderToggle?.querySelectorAll('.seg-btn[data-border]').forEach((btn) => {
            btn.addEventListener('click', () => {
                window.VoltNavViewport?.setBorderMode(btn.dataset.border, true);
                window.VoltNavSfx?.playCustomizePop(1.06);
            });
        });
        el.orientationModeToggle?.querySelectorAll('.seg-btn[data-orient]').forEach((btn) => {
            btn.addEventListener('click', () => {
                window.VoltNavViewport?.setOrientationMode(btn.dataset.orient, true, true);
                window.VoltNavSfx?.playCustomizePop(1.1);
            });
        });
        el.sfxVolumeSlider?.addEventListener('input', () => {
            const pct = Number(el.sfxVolumeSlider.value);
            window.VoltNavSfx?.setVolume(pct / 100);
            if (el.sfxVolumeVal) el.sfxVolumeVal.textContent = `${pct}%`;
        });
        el.sfxVolumeSlider?.addEventListener('change', () => {
            window.VoltNavSfx?.playCustomizePop(1.05);
        });
        el.toggleSeasonAudio?.addEventListener('change', () => {
            const on = Boolean(el.toggleSeasonAudio.checked);
            window.VoltNavSfx?.setAmbienceEnabled(on);
            syncSfxUi();
            if (on) {
                window.VoltNavSfx?.playUiTap();
                if (state.seasonFx) window.VoltNavSfx?.setSeasonAmbience(state.seasonFx.getMode());
            }
            showToast(on ? '🔊 Weather & Holiday Audio ON' : '🔇 Weather & Holiday Audio Muted');
        });

        // Seasons & Weather FX Picker Controls
        el.btnSeasons?.addEventListener('click', openSeasonsModal);
        el.chipSeasons?.addEventListener('click', openSeasonsModal);
        el.btnCloseSeasons?.addEventListener('click', () => el.seasonsModal?.classList.add('hidden'));
        el.seasonsModal?.addEventListener('click', (e) => {
            if (e.target === el.seasonsModal) el.seasonsModal.classList.add('hidden');
        });
        el.seasonsGrid?.querySelectorAll('.season-tile[data-season]').forEach((tile) => {
            tile.addEventListener('click', () => applySeasonMode(tile.dataset.season, true));
        });
        el.seasonIntensityToggle?.querySelectorAll('.seg-btn[data-intensity]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.seasonFx?.setIntensity(btn.dataset.intensity);
                window.VoltNavSfx?.playCustomizePop(1.06);
                syncSeasonsUi();
            });
        });
        el.btnSeasonLaunchToy?.addEventListener('click', () => {
            el.seasonsModal?.classList.add('hidden');
            openCarToy(false);
        });

        // Driving-Time Ground Accumulation & Snapshot History Controls
        el.toggleSeasonAccum?.addEventListener('change', () => {
            const on = Boolean(el.toggleSeasonAccum.checked);
            state.seasonFx?.setAccumulateEnabled(on);
            window.VoltNavSfx?.playUiTap();
            syncSeasonsUi();
            showToast(on ? '🏔️ Driving Ground Stacking ON' : '☀️ Ground Stacking Paused');
        });
        el.toggleSeasonDriveOnly?.addEventListener('change', () => {
            el.toggleSeasonDriveOnly.checked = true;
            state.seasonFx?.setDriveOnlyStacking(true);
            window.VoltNavSfx?.playUiTap();
            syncSeasonsUi();
            showToast('🚗 Snow stacking is locked to Driving Only — stops automatically when parked');
        });
        el.seasonGoalToggle?.querySelectorAll('.seg-btn[data-goal]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const mins = Number(btn.dataset.goal || 15);
                state.seasonFx?.setFillGoalMinutes(mins);
                window.VoltNavSfx?.playCustomizePop(1.08);
                syncSeasonsUi();
                showToast(`⏱️ Full-screen fill goal set to ${mins} min driving`);
            });
        });
        el.btnSeasonResetAccum?.addEventListener('click', () => {
            state.seasonFx?.resetAccumulation();
            window.VoltNavSfx?.playUiTap();
            syncSeasonsUi();
            showToast('🧹 Ground stack cleared — ready for your next drive!');
        });
        el.btnSeasonSnapNow?.addEventListener('click', () => {
            el.seasonsModal?.classList.add('hidden');
            setTimeout(() => {
                const item = captureSeasonalDriveSnapshot('Manual Snapshot');
                if (item) openFxHistoryModal(item.id);
            }, 90);
        });
        el.btnOpenFxHistory?.addEventListener('click', () => {
            el.seasonsModal?.classList.add('hidden');
            openFxHistoryModal();
        });

        // Live Accumulation HUD Pill Actions
        el.btnAccumOpenSeasons?.addEventListener('click', openSeasonsModal);
        el.btnAccumSnap?.addEventListener('click', () => {
            const item = captureSeasonalDriveSnapshot('Manual Snapshot');
            if (item) {
                window.VoltNavSfx?.playNavChime();
                showToast(`📸 Saved ${item.effectIcon} ${item.fillPercent}% Drive Snapshot to History!`);
            }
        });
        el.btnAccumHistory?.addEventListener('click', () => openFxHistoryModal());
        el.btnAccumClear?.addEventListener('click', () => {
            state.seasonFx?.resetAccumulation();
            window.VoltNavSfx?.playUiTap();
            syncSeasonsUi();
            showToast('🧹 Ground stack cleared');
        });

        // Drive FX History Gallery & Social Share Modal Actions
        el.btnCloseFxHistory?.addEventListener('click', () => el.fxHistoryModal?.classList.add('hidden'));
        el.fxHistoryModal?.addEventListener('click', (e) => {
            if (e.target === el.fxHistoryModal) el.fxHistoryModal.classList.add('hidden');
        });
        el.btnFxCaptureEmpty?.addEventListener('click', () => {
            el.fxHistoryModal?.classList.add('hidden');
            setTimeout(() => {
                const item = captureSeasonalDriveSnapshot('Manual Snapshot');
                if (item) openFxHistoryModal(item.id);
            }, 90);
        });
        el.btnFxCaptureNew?.addEventListener('click', () => {
            el.fxHistoryModal?.classList.add('hidden');
            setTimeout(() => {
                const item = captureSeasonalDriveSnapshot('Manual Snapshot');
                if (item) openFxHistoryModal(item.id);
            }, 90);
        });
        el.btnFxShareSocial?.addEventListener('click', () => {
            const item = getSelectedFxHistoryItem();
            if (item) openFxShareComposer(item);
        });
        el.btnFxSavePhoto?.addEventListener('click', () => {
            const item = getSelectedFxHistoryItem();
            if (item) saveFxHistoryPhoto(item);
        });
        el.btnFxCopyText?.addEventListener('click', () => {
            const item = getSelectedFxHistoryItem();
            if (!item) return;
            copyTextToClipboard(item.summaryText);
            showToast('📋 Driving summary text copied — ready to paste!');
        });

        // Road Safety Gate, Facebook Login & Fun Post Share Composer Actions
        el.btnCloseFxShare?.addEventListener('click', () => el.fxShareModal?.classList.add('hidden'));
        el.fxShareModal?.addEventListener('click', (e) => {
            if (e.target === el.fxShareModal) el.fxShareModal.classList.add('hidden');
        });
        el.chkShareRoadSafety?.addEventListener('change', syncShareSafetyGate);
        el.btnFbLogin?.addEventListener('click', startFacebookLogin);
        el.btnFbSaveProfile?.addEventListener('click', saveFacebookProfile);
        el.btnFbLogout?.addEventListener('click', logoutFacebook);
        el.btnFxConfirmFb?.addEventListener('click', () => executeSafeSocialShare('facebook'));
        el.btnFxConfirmSocial?.addEventListener('click', () => executeSafeSocialShare('social'));
        el.btnFxCopyPost?.addEventListener('click', () => {
            const txt = (el.fxShareCaptionInput?.value || '').trim();
            if (!txt) return;
            copyTextToClipboard(txt);
            showToast('📋 Fun post text copied — ready to paste!');
        });
        el.btnFxDeleteItem?.addEventListener('click', () => {
            const item = getSelectedFxHistoryItem();
            if (!item) return;
            deleteFxHistoryItem(item.id);
        });
        el.btnFxClearAll?.addEventListener('click', () => {
            clearAllFxHistory();
        });

        // Auto-tuck open edge drawers when launching full modals from top chips or side docks
        [
            el.btnGrok, el.chipGrokQuick,
            el.btnHikeMode, el.chipHikeMode,
            el.btnCarToy, el.chipCarToy,
            el.btnSeasons, el.chipSeasons,
            el.btnPlanner, el.chipPlannerQuick, el.btnOpenPlannerTop,
            el.btnHistory, el.chipHistoryQuick,
            el.btnSafetyHub, el.chipSafetyHub,
            el.btnSettings,
            el.btnAllClear, el.chipAllClear,
            el.btnTextHudQuick,
            el.btnWhereQuick
        ].forEach((node) => {
            node?.addEventListener('click', () => {
                if (state.gestureHud) closeAllEdgeDrawers();
            });
        });

        // Re-acquire Web Screen Wake Lock whenever page returns to foreground
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') acquireWakeLock();
        });
    }

    function openSettingsModal(focusGoogleKey = false) {
        el.stylePopover.classList.add('hidden');
        el.googleApiKeyInput.value = state.googleApiKey;
        if (el.grokApiKeyInput) el.grokApiKeyInput.value = state.grokApiKey;
        if (el.batterySlider) el.batterySlider.value = String(state.startingBatteryPct);
        if (el.batteryVal) el.batteryVal.textContent = `${state.startingBatteryPct}%`;
        el.pitchSlider.value = String(state.pitch);
        el.pitchVal.textContent = `${state.pitch}°`;
        syncCarStudioUi();
        el.toggle3dBuildings.checked = state.buildings3d;
        el.toggleTextOnlyMode.checked = state.textOnlyMode;
        if (el.toggleGestureHud) el.toggleGestureHud.checked = state.gestureHud;
        if (el.toggleAutoTheme) el.toggleAutoTheme.checked = state.autoTheme;
        if (el.toggleTutorialStartup) el.toggleTutorialStartup.checked = state.tutorialShowOnStart;
        syncSfxUi();
        window.VoltNavViewport?.syncUi();
        el.settingsModal.classList.remove('hidden');
        if (focusGoogleKey) setTimeout(() => el.googleApiKeyInput.focus(), 100);
    }

    function setTextOnlyMode(enabled, notifyBridge = true) {
        state.textOnlyMode = Boolean(enabled);
        localStorage.setItem('mtvm_text_only_mode', String(state.textOnlyMode));
        document.body.classList.toggle('text-only-mode', state.textOnlyMode);
        el.textOnlyHud.classList.toggle('hidden', !state.textOnlyMode);
        el.btnTextHudQuick?.classList.toggle('active', state.textOnlyMode);
        if (el.toggleTextOnlyMode) el.toggleTextOnlyMode.checked = state.textOnlyMode;
        if (state.textOnlyMode) {
            closePopovers();
            state.lastTimelineRenderKey = '';
            if (state.route) {
                syncTextOnlyHud({ hasRoute: true });
                updateNavHud(state.gpsProgressMeters);
            } else if (state.grokNavSteps.length > 0) {
                syncGrokStepsToTextHud();
            } else {
                syncTextOnlyHud({ hasRoute: false });
            }
            showToast('Auto-Scrolling Text-Only Navigation Mode ON');
        } else {
            showToast('3D Virtual Map View Restored');
            if (state.map) state.map.resize();
        }
        if (notifyBridge) window.VoltNavAndroidBridge?.saveTextOnlyMode?.(state.textOnlyMode);
    }

    /**
     * Auto-Scrolling 3-Tier Navigation Timeline:
     *  - Past / Previous step(s): Greyed out & muted (simultaneously visible above)
     *  - Current step: 100% alpha, bold distance, dynamic lane guidance & luminous focus
     *  - Next step: 50% alpha (simultaneously visible below)
     * Smoothly auto-scrolls vertically on every step transition + horizontal marquee on long text!
     */
    function syncTextOnlyHud(info) {
        if (!el.textOnlyHud) return;
        const activeRoute = (info && info.syntheticRoute) || state.route;
        const hasRoute = Boolean(info && info.hasRoute && activeRoute);
        el.textHudTimelineWrap?.classList.toggle('hidden', !hasRoute);
        el.textHudIdle?.classList.toggle('hidden', hasRoute);
        if (!hasRoute) {
            el.textHudDest.textContent = 'AUTO-SCROLL TEXT-ONLY HUD';
            el.textHudEta.textContent = '--';
            el.textHudRemDist.textContent = '--';
            el.textHudArrival.textContent = '--:--';
            return;
        }
        if (info.destName) el.textHudDest.textContent = info.destName.toUpperCase();
        if (info.etaText) el.textHudEta.textContent = info.etaText;
        if (info.remDistText) el.textHudRemDist.textContent = info.remDistText;
        if (info.arrivalText) el.textHudArrival.textContent = info.arrivalText;

        const r = activeRoute;
        const activeStepIdx = typeof info.stepIdx === 'number' ? info.stepIdx : state.activeStepIdx;
        const renderKey = `${r.id}:${activeStepIdx}`;

        if (state.lastTimelineRenderKey !== renderKey) {
            state.lastTimelineRenderKey = renderKey;
            renderTextOnlyTimeline(r, activeStepIdx, info.maneuverDist || '');
        } else if (info.maneuverDist) {
            // Update live distance countdown smoothly at 60fps without rebuilding DOM
            const curDistEl = el.textHudTimeline?.querySelector('.timeline-step.state-current .tl-step-dist');
            if (curDistEl) curDistEl.textContent = info.maneuverDist;
        }
    }

    function renderTextOnlyTimeline(route, activeStepIdx, liveManeuverDist) {
        if (!el.textHudTimeline || !route) return;
        const startName = route.stops?.[0]?.name || 'Parked Start';
        const timelineItems = [
            {
                kind: 'anchor-start',
                instruction: `Departed ${startName.replace(/^Parked\s*•\s*/i, '')}`,
                distanceText: 'PASSED',
                iconHtml: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
                maneuver: null
            },
            ...route.steps.map((s) => ({
                kind: 'step',
                instruction: s.instruction,
                distanceText: s.distanceLabelOverride || formatDistance(s.distance || 0),
                iconHtml: getManeuverSvg(s.maneuver?.type, s.maneuver?.modifier),
                maneuver: s.maneuver
            })),
            {
                kind: 'anchor-end',
                instruction: `Final Destination: ${route.destName}`,
                distanceText: 'ARRIVE',
                iconHtml: getManeuverSvg('arrive', 'straight'),
                maneuver: null
            }
        ];

        // Offset by +1 because index 0 is the virtual Departed past anchor
        const activeTimelineIdx = activeStepIdx + 1;

        el.textHudTimeline.innerHTML = timelineItems.map((item, idx) => {
            let stateClass = 'state-future';
            let roleLabel = 'UPCOMING';
            if (idx < activeTimelineIdx) {
                stateClass = 'state-past';
                roleLabel = idx === activeTimelineIdx - 1 ? '✓ PREVIOUS' : '✓ PASSED';
            } else if (idx === activeTimelineIdx) {
                stateClass = 'state-current';
                roleLabel = '● NOW';
            } else if (idx === activeTimelineIdx + 1) {
                stateClass = 'state-next';
                roleLabel = 'NEXT';
            }

            const distLabel = idx === activeTimelineIdx && liveManeuverDist
                ? liveManeuverDist
                : item.distanceText;

            const laneRow = idx === activeTimelineIdx && item.maneuver
                ? `<div class="tl-lane-row">${renderLaneGuidanceHtml(item.maneuver)}</div>`
                : '';

            return `
                <article class="timeline-step ${stateClass}" data-tl-idx="${idx}" role="listitem">
                    <div class="tl-step-icon" aria-hidden="true">${item.iconHtml}</div>
                    <div class="tl-step-body">
                        <div class="tl-step-meta">
                            <span class="tl-role-tag">${roleLabel}</span>
                            <span class="tl-step-dist">${escapeHtml(distLabel)}</span>
                        </div>
                        <div class="tl-marquee-viewport">
                            <div class="tl-step-text">${escapeHtml(item.instruction)}</div>
                        </div>
                        ${laneRow}
                    </div>
                </article>
            `;
        }).join('');

        // Auto-scroll smoothly so Previous (grey), Current (100% alpha), and Next (50% alpha) stay centered together!
        requestAnimationFrame(() => {
            const currentCard = el.textHudTimeline?.querySelector('.timeline-step.state-current');
            if (currentCard && el.textHudTimeline) {
                const containerH = el.textHudTimeline.clientHeight;
                const targetTop = currentCard.offsetTop - (containerH - currentCard.clientHeight) / 2;
                el.textHudTimeline.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
            }
            enableOverflowMarquee();
        });
    }

    function enableOverflowMarquee() {
        if (!el.textHudTimeline) return;
        el.textHudTimeline.querySelectorAll('.tl-marquee-viewport').forEach((vp) => {
            const txt = vp.querySelector('.tl-step-text');
            if (!txt) return;
            const overflowPx = txt.scrollWidth - vp.clientWidth;
            if (overflowPx > 12) {
                txt.style.setProperty('--scroll-shift', `-${overflowPx + 24}px`);
                txt.classList.add('is-scrolling');
            } else {
                txt.classList.remove('is-scrolling');
            }
        });
    }

    function setUnits(unit) {
        state.units = unit;
        localStorage.setItem('mtvm_units', unit);
        el.unitToggle.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.unit === unit));
        updateTelemetryHud();
        updateLiveCoordinatesHud();
        if (state.route) updateNavHud(state.gpsProgressMeters);
    }

    function updateVoiceButton() {
        el.btnVoice.classList.toggle('active', state.voiceEnabled);
        el.voiceIconOn.classList.toggle('hidden', !state.voiceEnabled);
        el.voiceIconOff.classList.toggle('hidden', state.voiceEnabled);
    }

    function closePopovers() {
        el.stylePopover.classList.add('hidden');
        el.carStudioPopover?.classList.add('hidden');
        el.btnCarStudio?.classList.remove('active');
        el.searchResults.classList.add('hidden');
    }

    function speak(text) {
        if (!state.voiceEnabled || !text) return;
        if (window.VoltNavAndroidBridge?.speakAloud) {
            window.VoltNavAndroidBridge.speakAloud(text, 1.02, false, '');
            return;
        }
        if (!('speechSynthesis' in window)) return;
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
        toastTimer = setTimeout(() => el.toast.classList.add('hidden'), 3200);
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

    /* ========================================================================
     * 11B. EXTENDED VIEW, ALL CLEAR MODES, STARTUP SAFETY DISCLAIMER,
     *      SHARP CURVE GUARD, LIVE TRIP COMPUTER & EMERGENCY ASSIST
     * ======================================================================== */
    function syncAndroidExtendedView() {
        const shouldImmerse = Boolean(state.extendedView || state.allClearMode > 0);
        try {
            window.VoltNavAndroidBridge?.setExtendedView?.(shouldImmerse);
        } catch (_) {}
    }

    function setExtendedView(enabled) {
        state.extendedView = Boolean(enabled);
        document.body.classList.toggle('extended-view', state.extendedView);
        el.btnExtendView?.classList.toggle('active', state.extendedView);
        el.chipExtendView?.classList.toggle('active', state.extendedView);
        if (el.extendViewLabel) {
            el.extendViewLabel.textContent = state.extendedView ? 'Normal' : 'Extend';
        }
        syncAndroidExtendedView();

        // In standalone mobile/car browsers (outside Android WebView), request fullscreen cleanly
        if (!window.VoltNavAndroidBridge) {
            try {
                if (state.extendedView && !document.fullscreenElement) {
                    document.documentElement.requestFullscreen?.().catch(() => {});
                } else if (!state.extendedView && document.fullscreenElement && state.allClearMode === 0) {
                    document.exitFullscreen?.().catch(() => {});
                }
            } catch (_) {}
        }

        setTimeout(() => {
            state.map?.resize();
            updateVehicleVisuals();
        }, 160);
        showToast(state.extendedView ? 'Extended Full-Bleed Horizon View ON' : 'Standard View Restored');
    }

    function cycleAllClearMode() {
        const nextMode = (state.allClearMode + 1) % 3;
        setAllClearMode(nextMode);
    }

    function setAllClearMode(mode) {
        const clamped = mode === 1 ? 1 : mode === 2 ? 2 : 0;
        state.allClearMode = clamped;
        closePopovers();
        if (clamped > 0 && state.textOnlyMode) {
            setTextOnlyMode(false, false);
        }
        document.body.classList.toggle('all-clear-nav', clamped === 1);
        document.body.classList.toggle('all-clear-full', clamped === 2);
        el.allClearBar?.classList.toggle('hidden', clamped === 0);
        el.btnAllClear?.classList.toggle('active', clamped > 0);

        if (el.btnAllClearCycle) {
            el.btnAllClearCycle.textContent = clamped === 1 ? '🗺️ Pure Map' : '🧭 Nav Only';
        }

        syncAndroidExtendedView();
        setTimeout(() => {
            state.map?.resize();
            updateVehicleVisuals();
        }, 160);

        if (clamped === 1) {
            showToast('All Clear: Navigation-Only Clean View');
        } else if (clamped === 2) {
            showToast('All Clear: Pure Full-Bleed 3D Map');
        } else {
            showToast('Full Cockpit Controls Restored');
        }
    }

    function openSafetyDisclaimer(reviewOnly = false) {
        if (!el.safetyDisclaimerModal) return;
        state.disclaimerReviewOnly = Boolean(reviewOnly);
        if (el.disclaimerCheckbox) {
            el.disclaimerCheckbox.checked = false;
        }
        if (el.btnAcceptDisclaimer) {
            el.btnAcceptDisclaimer.disabled = true;
            el.btnAcceptDisclaimer.textContent = reviewOnly
                ? '✓ I Acknowledge & Return to Map'
                : '✓ Accept & Continue to VoltNav 3D';
        }
        el.safetyDisclaimerModal.classList.remove('hidden');
    }

    function acceptSafetyDisclaimer() {
        if (!el.disclaimerCheckbox?.checked) return;
        const wasReviewOnly = state.disclaimerReviewOnly;
        state.disclaimerReviewOnly = false;
        try {
            sessionStorage.setItem('mtvm_disclaimer_accepted', '1');
        } catch (_) {}
        el.safetyDisclaimerModal?.classList.add('hidden');
        acquireWakeLock();
        if (!wasReviewOnly && !state.route && state.grokNavSteps.length === 0) {
            if (state.tutorialShowOnStart && el.tutorialModal) {
                openTutorialModal(true, 0);
            } else {
                openWhereToGoModal();
            }
        } else if (state.gestureHud) {
            showGestureHint(4200);
        }
    }

    function initSafetyDisclaimer() {
        let accepted = false;
        try {
            accepted = sessionStorage.getItem('mtvm_disclaimer_accepted') === '1';
        } catch (_) {}
        if (!accepted) {
            openSafetyDisclaimer(false);
        } else if (!state.route && state.grokNavSteps.length === 0) {
            if (state.tutorialShowOnStart && el.tutorialModal) {
                openTutorialModal(true, 0);
            } else {
                openWhereToGoModal();
            }
        }
    }

    async function acquireWakeLock() {
        if (window.VoltNavAndroidBridge) {
            if (el.wakelockStatus) el.wakelockStatus.textContent = '☀️ Screen Awake (Native)';
            return;
        }
        if (!('wakeLock' in navigator)) return;
        try {
            if (state.wakeLock) return;
            state.wakeLock = await navigator.wakeLock.request('screen');
            if (el.wakelockStatus) el.wakelockStatus.textContent = '☀️ Screen Awake';
            state.wakeLock.addEventListener('release', () => {
                state.wakeLock = null;
            });
        } catch (_) {}
    }

    function evaluateSharpCurveWarning(route, traveledMeters, remainingMeters) {
        if (!el.curveWarningBanner || !route || !route.coords || route.coords.length < 4 || remainingMeters < 110) {
            el.curveWarningBanner?.classList.add('hidden');
            return;
        }
        const aheadStart = samplePolylineAtDistance(route.coords, route.cumDist, Math.min(route.polylineLen, traveledMeters + 25));
        const aheadMid = samplePolylineAtDistance(route.coords, route.cumDist, Math.min(route.polylineLen, traveledMeters + 115));
        const aheadFar = samplePolylineAtDistance(route.coords, route.cumDist, Math.min(route.polylineLen, traveledMeters + 175));

        const delta1 = ((aheadMid.bearing - aheadStart.bearing + 540) % 360) - 180;
        const delta2 = ((aheadFar.bearing - aheadStart.bearing + 540) % 360) - 180;
        const maxDelta = Math.abs(delta1) >= Math.abs(delta2) ? delta1 : delta2;

        if (Math.abs(maxDelta) >= 62) {
            const dir = maxDelta < 0 ? 'LEFT' : 'RIGHT';
            if (el.curveWarningText) {
                el.curveWarningText.textContent = `SHARP ${dir} CURVE AHEAD — SLOW DOWN`;
            }
            el.curveWarningBanner.classList.remove('hidden');
            const now = Date.now();
            if (state.pos.speedMps > 5.0 && now - state.lastCurveWarnTs > 22000) {
                state.lastCurveWarnTs = now;
                speak(`Caution, sharp ${dir.toLowerCase()} curve ahead. Slow down.`);
            }
        } else {
            el.curveWarningBanner.classList.add('hidden');
        }
    }

    function updateTripComputerSample(lat, lng, speedMps, accuracyMeters = null, altitudeMeters = null) {
        const ts = state.tripStats;
        if (ts.lastLat !== null && ts.lastLng !== null) {
            const stepDist = haversineMeters(ts.lastLat, ts.lastLng, lat, lng);
            // Ignore tiny GPS jitter (< 1.2m) and huge teleport jumps (> 400m)
            if (stepDist >= 1.2 && stepDist < 400) {
                ts.distanceMeters += stepDist;
            }
        }
        ts.lastLat = lat;
        ts.lastLng = lng;
        if (speedMps > ts.maxSpeedMps) ts.maxSpeedMps = speedMps;
        if (typeof accuracyMeters === 'number' && !Number.isNaN(accuracyMeters)) ts.gpsAccuracy = accuracyMeters;
        if (typeof altitudeMeters === 'number' && !Number.isNaN(altitudeMeters)) ts.altitudeMeters = altitudeMeters;
        if (el.safetyHubModal && !el.safetyHubModal.classList.contains('hidden')) {
            renderTripComputerUi();
        }
    }

    function resetTripComputer() {
        state.tripStats = {
            startMs: Date.now(),
            distanceMeters: 0,
            maxSpeedMps: 0,
            lastLat: state.pos.lat,
            lastLng: state.pos.lng,
            gpsAccuracy: state.tripStats.gpsAccuracy,
            altitudeMeters: state.tripStats.altitudeMeters
        };
        renderTripComputerUi();
        showToast('Trip computer reset');
    }

    function renderTripComputerUi() {
        const ts = state.tripStats;
        const isMetric = state.units === 'metric';
        const elapsedSec = Math.max(1, Math.floor((Date.now() - ts.startMs) / 1000));
        const hrs = Math.floor(elapsedSec / 3600);
        const mins = Math.floor((elapsedSec % 3600) / 60);
        const secs = elapsedSec % 60;
        const pad2 = (n) => String(n).padStart(2, '0');
        const timeStr = hrs > 0 ? `${hrs}:${pad2(mins)}:${pad2(secs)}` : `${pad2(mins)}:${pad2(secs)}`;

        const avgMps = ts.distanceMeters / elapsedSec;
        const unitLabel = isMetric ? 'KM/H' : 'MPH';
        const avgVal = isMetric ? Math.round(avgMps * 3.6) : Math.round(avgMps * 2.23694);
        const maxVal = isMetric ? Math.round(ts.maxSpeedMps * 3.6) : Math.round(ts.maxSpeedMps * 2.23694);

        if (el.tcDistance) el.tcDistance.textContent = formatDistance(ts.distanceMeters);
        if (el.tcTime) el.tcTime.textContent = timeStr;
        if (el.tcAvgSpeed) el.tcAvgSpeed.textContent = `${avgVal} ${unitLabel}`;
        if (el.tcMaxSpeed) el.tcMaxSpeed.textContent = `${maxVal} ${unitLabel}`;
        if (el.tcGpsAcc) {
            el.tcGpsAcc.textContent = ts.gpsAccuracy !== null
                ? `±${Math.round(ts.gpsAccuracy)} m`
                : (state.sourceMode === 'READY' ? 'Ready' : 'Locked');
        }
        if (el.tcAltitude) {
            el.tcAltitude.textContent = ts.altitudeMeters !== null
                ? (isMetric ? `${Math.round(ts.altitudeMeters)} m` : `${Math.round(ts.altitudeMeters * 3.28084)} ft`)
                : '—';
        }
    }

    function openSafetyHubModal() {
        closePopovers();
        renderTripComputerUi();
        el.safetyHubModal?.classList.remove('hidden');
    }

    async function routeToEmergency(query) {
        el.safetyHubModal?.classList.add('hidden');
        showToast(`Searching nearest ${query}...`);

        if (query === 'ev fast charger') {
            toggleEvLayer(true);
            let nearest = CURATED_EV_CHARGERS[0];
            let bestDist = Infinity;
            for (const c of CURATED_EV_CHARGERS) {
                const d = haversineMeters(state.pos.lat, state.pos.lng, c.lat, c.lng);
                if (d < bestDist) { bestDist = d; nearest = c; }
            }
            if (nearest) {
                speak(`Routing to nearest fast charger, ${nearest.name}.`);
                await loadRouteTo(nearest.lat, nearest.lng, nearest.name);
                return;
            }
        }

        const hits = await geocodeAddress(query, state.pos.lat, state.pos.lng);
        if (hits.length > 0) {
            hits.sort((a, b) =>
                haversineMeters(state.pos.lat, state.pos.lng, a.lat, a.lng) -
                haversineMeters(state.pos.lat, state.pos.lng, b.lat, b.lng)
            );
            const target = hits[0];
            speak(`Routing immediately to nearest ${target.name}.`);
            await loadRouteTo(target.lat, target.lng, target.name);
        } else {
            showToast(`No nearby "${query}" found offline — check internet or dial emergency services`);
        }
    }

    function applyAutoDayNightTheme(forceApply = false) {
        if (!state.autoTheme) return;
        if (!forceApply && state.styleId !== 'volt-dark' && state.styleId !== 'volt-day') return;
        const now = new Date();
        const hourFloat = now.getHours() + now.getMinutes() / 60;
        const desiredStyle = (hourFloat >= 6.5 && hourFloat < 18.5) ? 'volt-day' : 'volt-dark';
        if (desiredStyle !== state.styleId) {
            setMapStyle(desiredStyle);
        }
    }

    /* ========================================================================
     * 11C. HIKER & OUTDOOR TRAIL ENGINE — LIVE COORDINATES (DD/DMS/UTM/RAW),
     *      BREADCRUMB TRAIL RECORDER, TRAILHEAD RETURN, WAYPOINTS & SOS SHARE
     * ======================================================================== */
    function formatDecimalDegrees(lat, lng) {
        const ns = lat >= 0 ? 'N' : 'S';
        const ew = lng >= 0 ? 'E' : 'W';
        return `${Math.abs(lat).toFixed(5)}° ${ns}, ${Math.abs(lng).toFixed(5)}° ${ew}`;
    }

    function toDmsPart(val, posHem, negHem) {
        const hem = val >= 0 ? posHem : negHem;
        const abs = Math.abs(val);
        const deg = Math.floor(abs);
        const minFull = (abs - deg) * 60;
        const min = Math.floor(minFull);
        const sec = ((minFull - min) * 60).toFixed(1);
        return `${deg}°${String(min).padStart(2, '0')}'${sec.padStart(4, '0')}"${hem}`;
    }

    function formatDms(lat, lng) {
        return `${toDmsPart(lat, 'N', 'S')} ${toDmsPart(lng, 'E', 'W')}`;
    }

    function formatUtm(lat, lng) {
        if (lat < -80 || lat > 84) return formatDecimalDegrees(lat, lng);
        const a = 6378137.0;
        const e2 = 0.00669437999014;
        const k0 = 0.9996;
        const zone = Math.floor((lng + 180) / 6) + 1;
        const bands = 'CDEFGHJKLMNPQRSTUVWX';
        const band = bands[Math.max(0, Math.min(bands.length - 1, Math.floor((lat + 80) / 8)))];
        const latRad = (lat * Math.PI) / 180;
        const lngRad = (lng * Math.PI) / 180;
        const lonOrigin = ((zone - 1) * 6 - 180 + 3) * (Math.PI / 180);

        const ep2 = e2 / (1 - e2);
        const N = a / Math.sqrt(1 - e2 * Math.sin(latRad) ** 2);
        const T = Math.tan(latRad) ** 2;
        const C = ep2 * Math.cos(latRad) ** 2;
        const A = Math.cos(latRad) * (lngRad - lonOrigin);
        const M = a * (
            (1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * latRad
            - ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * latRad)
            + ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * latRad)
            - ((35 * e2 ** 3) / 3072) * Math.sin(6 * latRad)
        );
        const easting = Math.round(
            k0 * N * (A + ((1 - T + C) * A ** 3) / 6 + ((5 - 18 * T + T ** 2 + 72 * C - 58 * ep2) * A ** 5) / 120) + 500000
        );
        let northing = k0 * (M + N * Math.tan(latRad) * (
            A ** 2 / 2
            + ((5 - T + 9 * C + 4 * C ** 2) * A ** 4) / 24
            + ((61 - 58 * T + T ** 2 + 600 * C - 330 * ep2) * A ** 6) / 720
        ));
        if (lat < 0) northing += 10000000;
        return `${zone}${band} ${easting}E ${Math.round(northing)}N`;
    }

    function formatCoordsByMode(lat, lng, mode = state.coordFormat) {
        if (mode === 'dms') return { text: formatDms(lat, lng), tag: 'DMS' };
        if (mode === 'utm') return { text: formatUtm(lat, lng), tag: 'UTM' };
        if (mode === 'raw') return { text: `${lat.toFixed(5)}, ${lng.toFixed(5)}`, tag: 'LAT,LNG' };
        return { text: formatDecimalDegrees(lat, lng), tag: 'DD' };
    }

    function formatCoordsSpeech(lat, lng) {
        const ns = lat >= 0 ? 'North' : 'South';
        const ew = lng >= 0 ? 'East' : 'West';
        return `${Math.abs(lat).toFixed(4)} degrees ${ns}, ${Math.abs(lng).toFixed(4)} degrees ${ew}`;
    }

    function headingToCardinal(deg) {
        const h = ((Math.round(deg) % 360) + 360) % 360;
        const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
        return `${dirs[Math.round(h / 45) % 8]} ${h}°`;
    }

    function formatElevationStr(altMeters) {
        if (typeof altMeters !== 'number' || Number.isNaN(altMeters)) return '—';
        return state.units === 'metric'
            ? `${Math.round(altMeters)} m`
            : `${Math.round(altMeters * 3.28084).toLocaleString()} ft`;
    }

    function computeBreadcrumbLengthMeters() {
        const pts = state.hikeBreadcrumbs || [];
        let total = 0;
        for (let i = 1; i < pts.length; i++) {
            total += haversineMeters(pts[i - 1][1], pts[i - 1][0], pts[i][1], pts[i][0]);
        }
        return total;
    }

    function updateLiveCoordinatesHud() {
        const { lat, lng, heading } = state.pos;
        const formatted = formatCoordsByMode(lat, lng, state.coordFormat);
        const elevStr = formatElevationStr(state.tripStats.altitudeMeters);

        if (el.coordsHudText) el.coordsHudText.textContent = formatted.text;
        if (el.coordsHudFormatTag) el.coordsHudFormatTag.textContent = formatted.tag;
        if (el.coordsHudElev) el.coordsHudElev.textContent = `⛰️ ${elevStr}`;

        if (el.coordsHudTrailhead) {
            if (state.hikeTrailhead) {
                const d = haversineMeters(lat, lng, state.hikeTrailhead.lat, state.hikeTrailhead.lng);
                const brg = computeBearing(lat, lng, state.hikeTrailhead.lat, state.hikeTrailhead.lng);
                el.coordsHudTrailhead.textContent = `⛺ ${formatDistance(d)} ${headingToCardinal(brg).split(' ')[0]}`;
                el.coordsHudTrailhead.classList.remove('hidden');
            } else {
                el.coordsHudTrailhead.classList.add('hidden');
            }
        }

        // Keep top edge handle showing live coordinates in Hiking Mode even while tucked away
        const topLabel = el.edgeHandleTop?.querySelector('.edge-handle-label');
        if (topLabel) {
            topLabel.textContent = state.hikingMode
                ? `🥾 ${formatted.text} • ↓ Search`
                : '🔍 Search';
        }

        if (el.hikeModal && !el.hikeModal.classList.contains('hidden')) {
            renderHikeModalStats();
        }
    }

    function renderHikeModalStats() {
        const { lat, lng, heading } = state.pos;
        if (el.toggleHikeMode) el.toggleHikeMode.checked = state.hikingMode;
        if (el.hikeCoordDd) el.hikeCoordDd.textContent = formatDecimalDegrees(lat, lng);
        if (el.hikeCoordDms) el.hikeCoordDms.textContent = formatDms(lat, lng);
        if (el.hikeCoordUtm) el.hikeCoordUtm.textContent = formatUtm(lat, lng);
        if (el.hikeElevation) el.hikeElevation.textContent = formatElevationStr(state.tripStats.altitudeMeters);
        if (el.hikeHeading) el.hikeHeading.textContent = headingToCardinal(heading);
        if (el.hikeAccuracy) {
            el.hikeAccuracy.textContent = state.tripStats.gpsAccuracy !== null
                ? `±${Math.round(state.tripStats.gpsAccuracy)} m`
                : 'GPS';
        }
        if (el.hikeCrumbDist) el.hikeCrumbDist.textContent = formatDistance(computeBreadcrumbLengthMeters());
        if (el.hikeGpsStatus) {
            el.hikeGpsStatus.textContent = state.sourceMode === 'GPS' || state.sourceMode === 'COMPANION'
                ? '🛰️ Live GPS Fix'
                : '🛰️ GPS Ready';
        }
        if (el.hikeTrailheadStatus) {
            if (state.hikeTrailhead) {
                const d = haversineMeters(lat, lng, state.hikeTrailhead.lat, state.hikeTrailhead.lng);
                const brg = computeBearing(lat, lng, state.hikeTrailhead.lat, state.hikeTrailhead.lng);
                el.hikeTrailheadStatus.textContent =
                    `${formatDistance(d)} away (${headingToCardinal(brg)}) • ${state.hikeTrailhead.lat.toFixed(5)}, ${state.hikeTrailhead.lng.toFixed(5)}`;
            } else {
                el.hikeTrailheadStatus.textContent = 'Not set yet — tap "Set Trailhead" at your starting point';
            }
        }
    }

    function cycleCoordFormat() {
        const order = ['dd', 'dms', 'utm', 'raw'];
        const next = order[(order.indexOf(state.coordFormat) + 1) % order.length];
        state.coordFormat = next;
        localStorage.setItem('mtvm_coord_format', next);
        updateLiveCoordinatesHud();
        const names = { dd: 'Decimal Degrees', dms: 'Degrees Minutes Seconds (DMS)', utm: 'UTM Grid', raw: 'Raw Lat, Lng' };
        showToast(`Coordinate Format: ${names[next]}`);
    }

    function buildLocationSharePayload() {
        const { lat, lng, heading } = state.pos;
        const dd = formatDecimalDegrees(lat, lng);
        const dms = formatDms(lat, lng);
        const utm = formatUtm(lat, lng);
        const elev = formatElevationStr(state.tripStats.altitudeMeters);
        const acc = state.tripStats.gpsAccuracy !== null ? `±${Math.round(state.tripStats.gpsAccuracy)} m` : 'N/A';
        const timeStr = new Date().toLocaleString();
        return [
            '📍 My Exact GPS Location (VoltNav 3D):',
            `Lat, Lng: ${lat.toFixed(6)}, ${lng.toFixed(6)}`,
            `DD: ${dd}`,
            `DMS: ${dms}`,
            `UTM: ${utm}`,
            `Elevation: ${elev} | Heading: ${headingToCardinal(heading)} | Accuracy: ${acc}`,
            `Time: ${timeStr}`,
            `Map: https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`
        ].join('\n');
    }

    async function copyCurrentCoordinates() {
        const { lat, lng } = state.pos;
        const text = `${lat.toFixed(6)}, ${lng.toFixed(6)} (${formatDms(lat, lng)})`;
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);
                window.VoltNavSfx?.playSuccessPing();
                showToast(`📋 Copied: ${lat.toFixed(5)}, ${lng.toFixed(5)}`);
                return;
            }
        } catch (_) {}
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); } catch (_) {}
        document.body.removeChild(ta);
        window.VoltNavSfx?.playSuccessPing();
        showToast(`📋 Copied: ${lat.toFixed(5)}, ${lng.toFixed(5)}`);
    }

    async function shareCurrentCoordinates() {
        const payload = buildLocationSharePayload();
        const title = 'My GPS Location — VoltNav 3D';
        if (window.VoltNavAndroidBridge?.shareText) {
            window.VoltNavAndroidBridge.shareText(title, payload);
            showToast('📤 Opening share sheet with exact GPS coordinates');
            return;
        }
        if (navigator.share) {
            try {
                await navigator.share({ title, text: payload });
                return;
            } catch (_) {}
        }
        try {
            await navigator.clipboard?.writeText(payload);
            showToast('🆘 Full SOS location & map link copied to clipboard!');
        } catch (_) {
            copyCurrentCoordinates();
        }
    }

    function ensureHikerMarker() {
        if (!state.map || state.hikerMarker) return;
        const node = document.createElement('div');
        node.className = 'hiker-beacon-marker hidden';
        node.innerHTML = `<div class="hiker-beacon-cone"></div><div class="hiker-beacon-dot"></div>`;
        state.hikerMarker = new maplibregl.Marker({ element: node, rotationAlignment: 'map', pitchAlignment: 'map' })
            .setLngLat([state.pos.lng, state.pos.lat])
            .setRotation(state.pos.heading)
            .addTo(state.map);
    }

    function syncHikerVehicleVisualMode() {
        const m = state.map;
        document.body.classList.toggle('hiking-mode', state.hikingMode);
        el.btnHikeMode?.classList.toggle('active', state.hikingMode);
        el.chipHikeMode?.classList.toggle('active', state.hikingMode);
        if (el.toggleHikeMode) el.toggleHikeMode.checked = state.hikingMode;

        if (!m) return;
        if (state.hikingMode) {
            if (m.getLayer('voltnav-3d-ev-car')) {
                try { m.removeLayer('voltnav-3d-ev-car'); } catch (_) {}
            }
            state.carMarker?.getElement()?.classList.add('hidden-by-3d');
            ensureHikerMarker();
            state.hikerMarker?.getElement()?.classList.remove('hidden');
        } else {
            state.hikerMarker?.getElement()?.classList.add('hidden');
            ensure3DCarLayer();
        }
    }

    function ensureHikeBreadcrumbLayer() {
        const m = state.map;
        if (!m) return;
        if (!m.getSource('hike-breadcrumbs')) {
            m.addSource('hike-breadcrumbs', {
                type: 'geojson',
                data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } }
            });
        }
        if (!m.getLayer('hike-breadcrumb-glow')) {
            m.addLayer({
                id: 'hike-breadcrumb-glow',
                type: 'line',
                source: 'hike-breadcrumbs',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: { 'line-color': '#34d399', 'line-width': 11, 'line-opacity': 0.28, 'line-blur': 4 }
            });
        }
        if (!m.getLayer('hike-breadcrumb-line')) {
            m.addLayer({
                id: 'hike-breadcrumb-line',
                type: 'line',
                source: 'hike-breadcrumbs',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: { 'line-color': '#10b981', 'line-width': 4.5, 'line-dasharray': [1.6, 1.1] }
            });
        }
    }

    function renderHikeBreadcrumb() {
        const m = state.map;
        if (!m || !m.getSource('hike-breadcrumbs')) return;
        const coords = Array.isArray(state.hikeBreadcrumbs) && state.hikeBreadcrumbs.length >= 2
            ? state.hikeBreadcrumbs
            : [];
        m.getSource('hike-breadcrumbs').setData({
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: coords }
        });
    }

    function recordHikeBreadcrumb(lat, lng) {
        const pts = state.hikeBreadcrumbs;
        if (pts.length > 0) {
            const [lastLng, lastLat] = pts[pts.length - 1];
            const moved = haversineMeters(lastLat, lastLng, lat, lng);
            if (moved < 6 || moved > 500) return; // record every >= 6m walked
        }
        pts.push([lng, lat]);
        if (pts.length > 2500) pts.shift();
        saveJsonStorage('mtvm_hike_breadcrumbs', pts);
        renderHikeBreadcrumb();
    }

    function clearHikeBreadcrumbs() {
        state.hikeBreadcrumbs = [];
        saveJsonStorage('mtvm_hike_breadcrumbs', []);
        renderHikeBreadcrumb();
        renderHikeModalStats();
        showToast('Breadcrumb trail cleared');
    }

    function setHikeTrailheadHere() {
        state.hikeTrailhead = {
            lat: state.pos.lat,
            lng: state.pos.lng,
            altitudeMeters: state.tripStats.altitudeMeters,
            savedAt: Date.now()
        };
        saveJsonStorage('mtvm_hike_trailhead', state.hikeTrailhead);
        if (state.hikeBreadcrumbs.length === 0) {
            state.hikeBreadcrumbs.push([state.pos.lng, state.pos.lat]);
            saveJsonStorage('mtvm_hike_breadcrumbs', state.hikeBreadcrumbs);
        }
        renderHikeMarkers();
        updateLiveCoordinatesHud();
        renderHikeModalStats();
        showToast(`⛺ Trailhead pinned at ${state.pos.lat.toFixed(5)}, ${state.pos.lng.toFixed(5)}`);
    }

    function dropHikeWaypoint(customLabel = '') {
        const label = (customLabel || `📍 Waypoint #${state.hikeWaypoints.length + 1}`).trim();
        const wp = {
            id: `wp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            name: label,
            lat: state.pos.lat,
            lng: state.pos.lng,
            altitudeMeters: state.tripStats.altitudeMeters,
            createdAt: Date.now()
        };
        state.hikeWaypoints.unshift(wp);
        if (state.hikeWaypoints.length > 50) state.hikeWaypoints.pop();
        saveJsonStorage('mtvm_hike_waypoints', state.hikeWaypoints);
        renderHikeMarkers();
        renderHikeWaypointsList();
        window.VoltNavSfx?.playSuccessPing();
        showToast(`Pinned ${label} (${wp.lat.toFixed(5)}, ${wp.lng.toFixed(5)})`);
    }

    function clearHikeWaypoints() {
        state.hikeWaypoints = [];
        saveJsonStorage('mtvm_hike_waypoints', []);
        renderHikeMarkers();
        renderHikeWaypointsList();
        showToast('Trail waypoints cleared');
    }

    function renderHikeMarkers() {
        if (state.trailheadMarker) { state.trailheadMarker.remove(); state.trailheadMarker = null; }
        state.waypointMarkers.forEach((m) => m.remove());
        state.waypointMarkers = [];
        if (!state.map) return;

        if (state.hikeTrailhead) {
            const node = document.createElement('div');
            node.className = 'hike-trailhead-marker';
            node.textContent = '⛺';
            node.title = `Trailhead (${state.hikeTrailhead.lat.toFixed(5)}, ${state.hikeTrailhead.lng.toFixed(5)})`;
            node.addEventListener('click', (ev) => {
                ev.stopPropagation();
                selectPlace({
                    name: '⛺ Trailhead / Basecamp',
                    subtitle: `${formatDecimalDegrees(state.hikeTrailhead.lat, state.hikeTrailhead.lng)}`,
                    lat: state.hikeTrailhead.lat,
                    lng: state.hikeTrailhead.lng
                });
            });
            state.trailheadMarker = new maplibregl.Marker({ element: node })
                .setLngLat([state.hikeTrailhead.lng, state.hikeTrailhead.lat])
                .addTo(state.map);
        }

        state.hikeWaypoints.forEach((wp) => {
            const node = document.createElement('div');
            node.className = 'hike-waypoint-marker';
            const firstToken = wp.name.split(' ')[0];
            node.textContent = /[^\w\s]/.test(firstToken) ? firstToken : '📍';
            node.title = `${wp.name} (${wp.lat.toFixed(5)}, ${wp.lng.toFixed(5)})`;
            node.addEventListener('click', (ev) => {
                ev.stopPropagation();
                selectPlace({
                    name: wp.name,
                    subtitle: `${formatDecimalDegrees(wp.lat, wp.lng)} • Elev ${formatElevationStr(wp.altitudeMeters)}`,
                    lat: wp.lat,
                    lng: wp.lng
                });
            });
            state.waypointMarkers.push(
                new maplibregl.Marker({ element: node }).setLngLat([wp.lng, wp.lat]).addTo(state.map)
            );
        });
    }

    function renderHikeWaypointsList() {
        if (!el.hikeWaypointsList) return;
        if (!state.hikeWaypoints.length) {
            el.hikeWaypointsList.innerHTML = `<div class="history-empty" style="padding:14px;">No trail waypoints dropped yet. Tap a Quick Pin above to save your exact GPS spot.</div>`;
            return;
        }
        el.hikeWaypointsList.innerHTML = state.hikeWaypoints.map((wp) => {
            const d = haversineMeters(state.pos.lat, state.pos.lng, wp.lat, wp.lng);
            const brg = computeBearing(state.pos.lat, state.pos.lng, wp.lat, wp.lng);
            const tStr = new Date(wp.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
            return `
            <div class="hike-wp-item">
                <div class="hike-wp-item-main">
                    <div class="hike-wp-name">${escapeHtml(wp.name)}</div>
                    <div class="hike-wp-meta">${wp.lat.toFixed(5)}, ${wp.lng.toFixed(5)} • ${formatDistance(d)} ${headingToCardinal(brg).split(' ')[0]} • ${tStr}</div>
                </div>
                <div class="hike-wp-actions">
                    <button class="pill-btn pill-btn-cyan" data-wp-go="${wp.id}">Go</button>
                    <button class="pill-btn pill-btn-danger" data-wp-del="${wp.id}">✕</button>
                </div>
            </div>`;
        }).join('');

        el.hikeWaypointsList.querySelectorAll('[data-wp-go]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const wp = state.hikeWaypoints.find((w) => w.id === btn.dataset.wpGo);
                if (!wp) return;
                el.hikeModal?.classList.add('hidden');
                loadRouteTo(wp.lat, wp.lng, wp.name);
            });
        });
        el.hikeWaypointsList.querySelectorAll('[data-wp-del]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.hikeWaypoints = state.hikeWaypoints.filter((w) => w.id !== btn.dataset.wpDel);
                saveJsonStorage('mtvm_hike_waypoints', state.hikeWaypoints);
                renderHikeMarkers();
                renderHikeWaypointsList();
            });
        });
    }

    async function backtrackToTrailhead() {
        const target = state.hikeTrailhead || (state.hikeBreadcrumbs.length > 0
            ? { lat: state.hikeBreadcrumbs[0][1], lng: state.hikeBreadcrumbs[0][0] }
            : state.parkedLocation);
        if (!target) {
            showToast('Set a Trailhead first to backtrack home');
            return;
        }
        el.hikeModal?.classList.add('hidden');
        const dist = haversineMeters(state.pos.lat, state.pos.lng, target.lat, target.lng);
        const brg = computeBearing(state.pos.lat, state.pos.lng, target.lat, target.lng);
        speak(`Backtracking to trailhead, ${formatDistance(dist)} ${headingToCardinal(brg).split(' ')[0]}.`);
        await loadRouteTo(target.lat, target.lng, '⛺ Trailhead / Basecamp');
    }

    function setHikingMode(enabled) {
        state.hikingMode = Boolean(enabled);
        localStorage.setItem('mtvm_hiking_mode', String(state.hikingMode));
        if (state.hikingMode && !state.hikeTrailhead) {
            setHikeTrailheadHere();
        }
        if (state.hikingMode) {
            recordHikeBreadcrumb(state.pos.lat, state.pos.lng);
            acquireWakeLock();
        }
        syncHikerVehicleVisualMode();
        updateLiveCoordinatesHud();
        renderHikeModalStats();
        showToast(state.hikingMode
            ? '🥾 Hiking Mode ON — Footpath routing, breadcrumbs & live coordinates active'
            : '🚗 Driving Mode Restored — 3D EV Chase-Cam active');
    }

    function openHikeModal() {
        closePopovers();
        renderHikeModalStats();
        renderHikeWaypointsList();
        el.hikeModal?.classList.remove('hidden');
    }

    /* ========================================================================
     * 14. ULTRA-CLEAN 4-EDGE SWIPE COCKPIT & AUTO-HIDING SEARCH BAR (v1.5.0)
     *  - Top Edge (Swipe Down): Search Bar, Voice Mic, Quick Chips & Coords
     *  - Left Edge (Swipe Right): Grok AI, Hike, Text HUD, Route, History, Trip
     *  - Right Edge (Swipe Left): All Clear, Extend, 3D Cam, Car Studio, Style, EV, Voice, Setup
     *  - Bottom Edge (Swipe Up): Active Trip ETA Bar & Quick Command Strip
     * ======================================================================== */
    function hasAnyOpenEdgeDrawer() {
        return Boolean(
            state.drawers.top ||
            state.drawers.left ||
            state.drawers.right ||
            state.drawers.bottom
        );
    }

    function isAnyBlockingModalOpen() {
        if (state.textOnlyMode || state.allClearMode > 0) return true;
        if (state.carToyOpen && state.carToyMaximized) return true;
        return Boolean(document.querySelector('.modal-backdrop:not(.hidden)'));
    }

    function setEdgeDrawer(edge, open) {
        if (!['top', 'left', 'right', 'bottom'].includes(edge)) return;
        const next = Boolean(open);
        const changed = state.drawers[edge] !== next;
        state.drawers[edge] = next;
        document.body.classList.toggle(`drawer-${edge}-open`, next);
        if (changed) window.VoltNavSfx?.playDrawerSlide(next);

        if (next) {
            hideGestureHint();
            // On compact screens, keep side drawers mutually exclusive with top drawer for clarity
            if (window.innerWidth < 860) {
                if (edge === 'top') {
                    setEdgeDrawer('left', false);
                    setEdgeDrawer('right', false);
                } else if (edge === 'left') {
                    setEdgeDrawer('right', false);
                } else if (edge === 'right') {
                    setEdgeDrawer('left', false);
                }
            }
            if (edge !== 'right') {
                el.stylePopover?.classList.add('hidden');
                el.carStudioPopover?.classList.add('hidden');
            }
        } else {
            if (edge === 'top') {
                el.searchResults?.classList.add('hidden');
                if (document.activeElement === el.searchInput) {
                    el.searchInput.blur();
                }
            }
            if (edge === 'right') {
                el.stylePopover?.classList.add('hidden');
                el.carStudioPopover?.classList.add('hidden');
            }
        }
    }

    function closeAllEdgeDrawers(exceptEdge = null) {
        ['top', 'left', 'right', 'bottom'].forEach((edge) => {
            if (edge === exceptEdge) return;
            if (state.drawers[edge]) setEdgeDrawer(edge, false);
        });
    }

    function autoHideSearchOnUse(respectActiveFocus = false) {
        if (!state.gestureHud) return;
        if (respectActiveFocus && document.activeElement === el.searchInput) return;
        if (state.drawers.top) {
            setEdgeDrawer('top', false);
        }
    }

    function updateBottomEdgeHandleLabel(etaText = null, distText = null) {
        const bottomLabel = el.edgeHandleBottom?.querySelector('.edge-handle-label');
        if (!bottomLabel) return;
        if (state.route && etaText && distText) {
            bottomLabel.textContent = `⌃ ${etaText} • ${distText}`;
        } else if (state.route) {
            bottomLabel.textContent = `⌃ ${el.tripEta?.textContent || 'Trip'}`;
        } else {
            bottomLabel.textContent = '⌃ Trip';
        }
    }

    function showGestureHint(durationMs = 5500) {
        if (!el.gestureHintPill || !state.gestureHud) return;
        clearTimeout(state.gestureHintTimer);
        el.gestureHintPill.classList.remove('hidden');
        state.gestureHintTimer = setTimeout(hideGestureHint, durationMs);
    }

    function hideGestureHint() {
        clearTimeout(state.gestureHintTimer);
        el.gestureHintPill?.classList.add('hidden');
    }

    function setGestureHud(enabled, silent = false) {
        state.gestureHud = Boolean(enabled);
        localStorage.setItem('mtvm_gesture_hud', String(state.gestureHud));
        document.body.classList.toggle('gesture-hud', state.gestureHud);
        if (el.toggleGestureHud) el.toggleGestureHud.checked = state.gestureHud;

        if (!state.gestureHud) {
            closeAllEdgeDrawers();
            hideGestureHint();
            if (!silent) showToast('Classic Always-Visible Cockpit Restored');
        } else {
            closeAllEdgeDrawers();
            if (!silent) {
                showToast('Clean Gesture Cockpit ON — Swipe edges for Search, Tools & Trip');
                showGestureHint(4800);
            }
        }
        setTimeout(() => state.map?.resize(), 180);
    }

    function initEdgeSwipeGestures() {
        let swipe = null;

        const beginGesture = (x, y, target) => {
            if (!state.gestureHud || isAnyBlockingModalOpen()) {
                swipe = null;
                return;
            }
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const inTopHandle = Boolean(target?.closest?.('#edge-handle-top'));
            const inLeftHandle = Boolean(target?.closest?.('#edge-handle-left'));
            const inRightHandle = Boolean(target?.closest?.('#edge-handle-right'));
            const inBottomHandle = Boolean(target?.closest?.('#edge-handle-bottom'));

            const inTopDrawer = Boolean(target?.closest?.('#search-shell'));
            const inLeftDrawer = Boolean(target?.closest?.('#hud-dock-left'));
            const inRightDrawer = Boolean(target?.closest?.('#hud-dock-right'));
            const inBottomDrawer = Boolean(target?.closest?.('#bottom-swipe-tray'));

            // Determine eligible open or close gesture
            let mode = null;
            if (inTopDrawer && state.drawers.top) mode = 'close-top';
            else if (inLeftDrawer && state.drawers.left) mode = 'close-left';
            else if (inRightDrawer && state.drawers.right) mode = 'close-right';
            else if (inBottomDrawer && state.drawers.bottom) mode = 'close-bottom';
            else if (inTopHandle || y <= 76) mode = 'open-top';
            else if (inLeftHandle || x <= 52) mode = 'open-left';
            else if (inRightHandle || x >= vw - 52) mode = 'open-right';
            else if (inBottomHandle || y >= vh - 72) mode = 'open-bottom';

            if (!mode) {
                swipe = null;
                return;
            }
            swipe = { mode, startX: x, startY: y, handled: false };
        };

        const moveGesture = (x, y, preventDefaultFn) => {
            if (!swipe || swipe.handled) return;
            const dx = x - swipe.startX;
            const dy = y - swipe.startY;
            const absX = Math.abs(dx);
            const absY = Math.abs(dy);

            let triggered = false;
            if (swipe.mode === 'open-top' && dy >= 34 && absY > absX * 1.15) {
                setEdgeDrawer('top', true);
                triggered = true;
            } else if (swipe.mode === 'close-top' && dy <= -30 && absY > absX * 1.15) {
                setEdgeDrawer('top', false);
                triggered = true;
            } else if (swipe.mode === 'open-left' && dx >= 34 && absX > absY * 1.15) {
                setEdgeDrawer('left', true);
                triggered = true;
            } else if (swipe.mode === 'close-left' && dx <= -28 && absX > absY * 1.15) {
                setEdgeDrawer('left', false);
                triggered = true;
            } else if (swipe.mode === 'open-right' && dx <= -34 && absX > absY * 1.15) {
                setEdgeDrawer('right', true);
                triggered = true;
            } else if (swipe.mode === 'close-right' && dx >= 28 && absX > absY * 1.15) {
                setEdgeDrawer('right', false);
                triggered = true;
            } else if (swipe.mode === 'open-bottom' && dy <= -34 && absY > absX * 1.15) {
                setEdgeDrawer('bottom', true);
                triggered = true;
            } else if (swipe.mode === 'close-bottom' && dy >= 30 && absY > absX * 1.15) {
                setEdgeDrawer('bottom', false);
                triggered = true;
            }

            if (triggered) {
                swipe.handled = true;
                state.lastEdgeSwipeTs = Date.now();
                if (typeof preventDefaultFn === 'function') {
                    try { preventDefaultFn(); } catch (_) {}
                }
            }
        };

        // Touch Events (single-finger only — never conflicts with 2-finger pinch-to-scale on 3D car!)
        document.addEventListener('touchstart', (e) => {
            if (e.touches.length !== 1) { swipe = null; return; }
            const t = e.touches[0];
            beginGesture(t.clientX, t.clientY, e.target);
        }, { passive: true });

        document.addEventListener('touchmove', (e) => {
            if (!swipe) return;
            if (e.touches.length !== 1) { swipe = null; return; }
            const t = e.touches[0];
            moveGesture(t.clientX, t.clientY, () => e.preventDefault());
        }, { passive: false });

        document.addEventListener('touchend', () => { swipe = null; }, { passive: true });
        document.addEventListener('touchcancel', () => { swipe = null; }, { passive: true });

        // Mouse Drag Support on Edge Handles & Open Drawers (great for desktop & in-car touchpads)
        let mouseDown = false;
        document.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            const onEdgeOrDrawer = Boolean(
                e.target?.closest?.('.edge-handle, #btn-close-top-drawer, #btn-close-bottom-drawer, #hud-dock-left, #hud-dock-right')
            );
            if (!onEdgeOrDrawer) return;
            mouseDown = true;
            beginGesture(e.clientX, e.clientY, e.target);
        });
        document.addEventListener('mousemove', (e) => {
            if (!mouseDown || !swipe) return;
            moveGesture(e.clientX, e.clientY, null);
        });
        document.addEventListener('mouseup', () => {
            mouseDown = false;
            swipe = null;
        });

        // Escape key closes any open edge drawer on keyboard/desktop
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && state.gestureHud && hasAnyOpenEdgeDrawer()) {
                closeAllEdgeDrawers();
            }
        });
    }

    /* ========================================================================
     * 15. 3D CAR TOY SPINNER & SEASONAL / WEATHER FX INTEGRATION (v1.6.0)
     * ======================================================================== */
    function syncSfxUi() {
        const sfx = window.VoltNavSfx;
        if (!sfx) return;
        const on = sfx.isEnabled();
        const amb = sfx.isAmbienceEnabled();
        const pct = Math.round(sfx.getVolume() * 100);
        if (el.btnToySfx) {
            el.btnToySfx.textContent = on ? '🔊' : '🔇';
            el.btnToySfx.classList.toggle('active', on);
        }
        if (el.toggleSfx) el.toggleSfx.checked = on;
        if (el.toggleSeasonAudio) el.toggleSeasonAudio.checked = amb;
        if (el.sfxVolumeSlider) el.sfxVolumeSlider.value = String(pct);
        if (el.sfxVolumeVal) el.sfxVolumeVal.textContent = `${pct}%`;
    }

    function initCarToyAndSeasons() {
        const readDriveTelemetry = () => {
            const driving = isVehicleDrivingNow();
            return {
                isDriving: driving,
                speedMps: driving ? state.pos.speedMps : 0,
                gear: state.gear
            };
        };
        if (el.seasonFxCanvas && window.VoltNavSeasons) {
            state.seasonFx = window.VoltNavSeasons.create(el.seasonFxCanvas, {
                getDriveTelemetry: readDriveTelemetry,
                onAccumulationUpdate: (st) => {
                    renderSeasonAccumulationUi(st);
                    if (el.fxShareModal && !el.fxShareModal.classList.contains('hidden')) {
                        syncShareSafetyGate();
                    }
                },
                onCarBuried: (st) => {
                    window.VoltNavSfx?.playNavChime();
                    showToast(`${st.icon} ${st.stackNoun} buried your car (${st.drivingMinutes.toFixed(1)} min)! Keep driving to fill the screen!`);
                },
                onFullScreenReached: (st) => {
                    window.VoltNavSfx?.playNavChime();
                    const saved = captureSeasonalDriveSnapshot('100% Full Screen Milestone');
                    if (saved) {
                        showToast(`📸 100% ${st.stackNoun} Full Screen! Drive summary saved to History`);
                    }
                }
            });
            syncSeasonsUi();
            syncFxHistoryBadges();
            window.VoltNavSfx?.setSeasonAmbience(state.seasonFx.getMode());
        }
        syncSfxUi();
        if (el.carToyCanvas && window.VoltNavCarToy) {
            let lastTelemetryUpdate = 0;
            state.carToy = window.VoltNavCarToy.create(
                el.carToyCanvas,
                () => ({
                    speedMps: state.pos.speedMps,
                    rollDeg: state.carRollDeg,
                    steerDeg: state.carSteerDeg,
                    accelPitchDeg: state.carAccelPitchDeg,
                    isBraking: state.isBraking,
                    turnSignal: state.upcomingTurnDir,
                    gear: state.gear
                }),
                {
                    paintColor: state.carColor,
                    customHex: state.carCustomHex,
                    onTapCar: () => showToast('🚗 Beep! Tap & flick to spin 360°'),
                    onFrameTelemetry: (t) => {
                        const now = performance.now();
                        if (now - lastTelemetryUpdate < 110) return;
                        lastTelemetryUpdate = now;
                        if (el.toyZoomBadge) el.toyZoomBadge.textContent = `${t.zoom.toFixed(2)}×`;
                        if (el.toyDrivePill) {
                            const spd = state.units === 'metric'
                                ? `${Math.round(t.speedMps * 3.6)} KM/H`
                                : `${Math.round(t.speedMps * 2.23694)} MPH`;
                            const absSteer = Math.round(Math.abs(t.steerDeg || 0));
                            const steerTxt = absSteer >= 3
                                ? (t.steerDeg > 0 ? ` • ↪ ${absSteer}°` : ` • ↩ ${absSteer}°`)
                                : '';
                            const syncTxt = t.isBoosting
                                ? 'TURBO BOOST'
                                : (state.carToy?.getConfig().driveSync ? 'Live Sync' : 'Free Play');
                            el.toyDrivePill.textContent = `${spd} • ${t.gear}${steerTxt} • ${syncTxt}`;
                        }
                        if (el.toyLiveDot) {
                            el.toyLiveDot.classList.toggle('driving', t.speedMps > 0.4);
                        }
                    }
                }
            );
            syncCarToyUi();
        }
        if (el.carToySnowCanvas && el.carToyStage && window.VoltNavCarToy?.createSnowShovel) {
            state.carToySnow = window.VoltNavCarToy.createSnowShovel(
                el.carToySnowCanvas,
                el.carToyStage,
                {
                    getDriveTelemetry: readDriveTelemetry,
                    onSnowChange: (st) => syncToyShovelUi(st),
                    onTopOnlyWarning: () => flashToyTopOnlyHint()
                }
            );
            syncToyShovelUi();
        }
    }

    function syncToyShovelUi(statusOverride = null) {
        const snow = state.carToySnow;
        const active = statusOverride ? statusOverride.active : Boolean(snow?.isActive());
        const shovelOn = statusOverride ? statusOverride.shovelMode : Boolean(snow?.isShovelMode());
        const driving = statusOverride && typeof statusOverride.isDriving === 'boolean'
            ? statusOverride.isDriving
            : isVehicleDrivingNow();
        const pct = statusOverride ? statusOverride.percent : (snow?.getSnowPercent() || 0);

        el.btnToyShovel?.classList.toggle('active', shovelOn);
        el.btnToyShovel?.setAttribute('aria-pressed', String(shovelOn));
        el.carToyStage?.classList.toggle('shovel-active', shovelOn);

        if (el.toySnowPctBadge) {
            el.toySnowPctBadge.classList.toggle('hidden', !active && !shovelOn);
            el.toySnowPctBadge.textContent = driving ? `❄️ ${pct}%` : `🅿️ ❄️ ${pct}%`;
        }

        if (el.toyStageHint && !el.toyStageHint.classList.contains('shovel-warn')) {
            if (shovelOn) {
                el.toyStageHint.textContent = driving
                    ? '❄️ Driving • Shovel ON: Swipe TOP snow layer by layer — fresh snow refills holes!'
                    : (pct > 0
                        ? '🅿️ Parked • Snow stacking paused (Drive to stack more) • Swipe TOP snow to scoop'
                        : '🅿️ Parked • Snow stacking pauses when stopped — Start driving to stack snow!');
            } else {
                el.toyStageHint.textContent = 'Drag 360° • Flick to spin • Pinch to zoom • Tap car to honk';
            }
        }
    }

    function flashToyTopOnlyHint() {
        if (!el.toyStageHint) return;
        el.toyStageHint.classList.add('shovel-warn');
        el.toyStageHint.textContent = '⚠️ Scoop from the TOP layer of snow only (like a snow cone)!';
        clearTimeout(state.toyShovelWarnTimer);
        state.toyShovelWarnTimer = setTimeout(() => {
            if (!el.toyStageHint) return;
            el.toyStageHint.classList.remove('shovel-warn');
            syncToyShovelUi();
        }, 1750);
    }

    function setToyShovelMode(enabled) {
        if (!state.carToySnow) return false;
        const on = state.carToySnow.setShovelMode(Boolean(enabled));
        if (on && !state.carToyOpen) openCarToy(false);
        syncToyShovelUi();
        if (on) {
            window.VoltNavSfx?.playSnowScoop(1.0);
            if (isVehicleDrivingNow()) {
                showToast('❄️ Shovel Ready! Swipe the TOP snow layer by layer — fresh snow refills holes while driving!');
            } else if ((state.carToySnow.getSnowPercent?.() || 0) > 0) {
                showToast('🅿️ Parked — Snow stacking paused. You can scoop existing snow; drive to stack more!');
            } else {
                showToast('🅿️ Parked — Snow only stacks while driving! Start driving to stack snow on your 3D EV.');
            }
        } else {
            window.VoltNavSfx?.playUiTap();
            showToast('🚗 Shovel OFF — Drag to orbit 360°');
        }
        return on;
    }

    function toggleToyShovel() {
        if (!state.carToySnow) return false;
        return setToyShovelMode(!state.carToySnow.isShovelMode());
    }

    function syncCarToyUi() {
        if (!state.carToy) return;
        const cfg = state.carToy.getConfig();
        el.toyRimGroup?.querySelectorAll('.toy-opt-chip[data-rim]').forEach((b) => {
            b.classList.toggle('active', b.dataset.rim === cfg.rimStyle);
        });
        el.toyUnderglowGroup?.querySelectorAll('.toy-opt-chip[data-glow]').forEach((b) => {
            b.classList.toggle('active', b.dataset.glow === cfg.underglow);
        });
        el.toyTopperGroup?.querySelectorAll('.toy-opt-chip[data-topper]').forEach((b) => {
            b.classList.toggle('active', b.dataset.topper === cfg.topper);
        });
        el.btnToyWing?.classList.toggle('active', cfg.gtWing);
        if (el.btnToyTint) {
            const tintName = window.VoltNavCarToy?.TINT_PRESETS?.[cfg.tint]?.name || 'Smoked';
            el.btnToyTint.textContent = `🪟 Tint: ${tintName}`;
        }
        if (el.btnToyLights) {
            const lightLabels = { auto: 'Auto', highbeam: 'High Beam', hazards: 'Hazards' };
            el.btnToyLights.textContent = `💡 Lights: ${lightLabels[cfg.lightsMode] || 'Auto'}`;
            el.btnToyLights.classList.toggle('active', cfg.lightsMode !== 'auto');
        }
        el.btnToyDriveSync?.classList.toggle('active', cfg.driveSync);
        el.btnToyAutospin?.classList.toggle('active', cfg.autoSpin);
    }

    function openCarToy(maximized = false) {
        if (!el.carToyShell) return;
        closePopovers();
        state.carToyOpen = true;
        el.carToyShell.classList.remove('hidden');
        el.btnCarToy?.classList.add('active');
        setCarToyMaximized(maximized);
        state.carToy?.setPaint(state.carColor, state.carCustomHex);
        syncCarStudioUi();
        syncCarToyUi();
        syncSfxUi();
        window.VoltNavSfx?.playNavChime();
        state.carToy?.start();
        if (state.carToySnow) {
            const seasonSt = state.seasonFx?.getAccumulationStatus?.();
            if (seasonSt) state.carToySnow.syncSeasonSnow(seasonSt.fillRatio, seasonSt.mode, seasonSt.isDriving);
            state.carToySnow.start();
            syncToyShovelUi();
        }
    }

    function closeCarToy() {
        if (!el.carToyShell) return;
        state.carToyOpen = false;
        state.carToyMaximized = false;
        el.carToyShell.classList.add('hidden');
        el.carToyShell.classList.remove('maximized');
        el.btnCarToy?.classList.remove('active');
        state.carToy?.stop();
        state.carToySnow?.stop();
    }

    function setCarToyMaximized(max) {
        state.carToyMaximized = Boolean(max);
        el.carToyShell?.classList.toggle('maximized', state.carToyMaximized);
        if (el.btnToyMaximize) {
            el.btnToyMaximize.textContent = state.carToyMaximized ? '🗗 Mini' : '⛶ Max';
        }
    }

    function syncSeasonsUi() {
        if (!state.seasonFx) return;
        const curMode = state.seasonFx.getMode();
        const curInt = state.seasonFx.getIntensity();
        const curGoal = state.seasonFx.getFillGoalMinutes();
        const accumOn = state.seasonFx.isAccumulateEnabled();
        const driveOnly = state.seasonFx.isDriveOnlyStacking();
        const info = state.seasonFx.MODES[curMode] || state.seasonFx.MODES.off;

        el.seasonsGrid?.querySelectorAll('.season-tile[data-season]').forEach((tile) => {
            tile.classList.toggle('active', tile.dataset.season === curMode);
        });
        el.seasonIntensityToggle?.querySelectorAll('.seg-btn[data-intensity]').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.intensity === curInt);
        });
        el.seasonGoalToggle?.querySelectorAll('.seg-btn[data-goal]').forEach((btn) => {
            btn.classList.toggle('active', Number(btn.dataset.goal) === curGoal);
        });
        if (el.toggleSeasonAccum) el.toggleSeasonAccum.checked = accumOn;
        if (el.toggleSeasonDriveOnly) el.toggleSeasonDriveOnly.checked = driveOnly;
        el.btnSeasons?.classList.toggle('active', curMode !== 'off');
        if (el.seasonDockLabel) {
            el.seasonDockLabel.textContent = curMode === 'off' ? 'Season' : info.icon;
        }
        renderSeasonAccumulationUi(state.seasonFx.getAccumulationStatus());
        syncFxHistoryBadges();
    }

    function renderSeasonAccumulationUi(st) {
        if (!st) return;
        const showPill = st.mode !== 'off' && st.enabled;
        if (el.seasonAccumPill) {
            el.seasonAccumPill.classList.toggle('hidden', !showPill);
            el.seasonAccumPill.classList.toggle('car-buried', st.carBuried && !st.fullScreen);
            el.seasonAccumPill.classList.toggle('full-screen', st.fullScreen);
        }
        if (el.accumPillIcon) el.accumPillIcon.textContent = st.icon;
        if (el.accumPillPct) el.accumPillPct.textContent = `${st.fillPercent}%`;
        if (el.accumPillMins) {
            const driveTag = st.driveOnlyStacking && !st.isDriving ? '🅿️ ' : '';
            el.accumPillMins.textContent = `${driveTag}${st.drivingMinutes.toFixed(1)}m`;
        }
        if (el.accumPillBarFill) el.accumPillBarFill.style.width = `${st.fillPercent}%`;

        if (el.seasonAccumStatusTxt) {
            const noun = st.mode === 'off' ? 'Pick an effect above' : `${st.icon} ${st.stackNoun} ${st.fillPercent}%`;
            el.seasonAccumStatusTxt.textContent = `${noun} • ${st.drivingMinutes.toFixed(1)} / ${st.fillGoalMinutes} min driving`;
        }
        if (el.seasonAccumFill) {
            el.seasonAccumFill.style.width = `${st.fillPercent}%`;
        }
        if (el.seasonAccumStageBadge) {
            el.seasonAccumStageBadge.classList.remove('buried', 'full');
            if (!st.enabled) {
                el.seasonAccumStageBadge.textContent = 'Paused';
            } else if (st.fullScreen) {
                el.seasonAccumStageBadge.textContent = '100% Full Screen!';
                el.seasonAccumStageBadge.classList.add('full');
            } else if (st.carBuried) {
                el.seasonAccumStageBadge.textContent = st.isStackingActive ? '🚗 Car Buried • Stacking' : '🅿️ Car Buried (Parked)';
                el.seasonAccumStageBadge.classList.add('buried');
            } else if (st.isStackingActive) {
                el.seasonAccumStageBadge.textContent = '🚗 Driving • Stacking';
            } else if (st.driveOnlyStacking) {
                el.seasonAccumStageBadge.textContent = '🅿️ Parked • Drive to Stack';
            } else {
                el.seasonAccumStageBadge.textContent = 'Ready';
            }
        }
        if (state.carToySnow) {
            state.carToySnow.syncSeasonSnow(st.fillRatio, st.mode, st.isDriving);
        }
    }

    /* ========================================================================
     * 15B. SEASONAL DRIVE SNAPSHOT COMPOSER, HISTORY GALLERY & SOCIAL SHARE
     * ======================================================================== */
    const FX_HISTORY_STORAGE_KEY = 'mtvm_fx_drive_history';
    let selectedFxHistoryId = null;

    function loadFxHistory() {
        try {
            const raw = localStorage.getItem(FX_HISTORY_STORAGE_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch (_) {
            return [];
        }
    }

    function saveFxHistoryList(list) {
        let trimmed = list.slice(0, 16);
        while (trimmed.length > 0) {
            try {
                localStorage.setItem(FX_HISTORY_STORAGE_KEY, JSON.stringify(trimmed));
                syncFxHistoryBadges(trimmed.length);
                return true;
            } catch (_) {
                // LocalStorage quota tight — drop oldest snapshot and retry
                trimmed = trimmed.slice(0, trimmed.length - 1);
            }
        }
        try { localStorage.setItem(FX_HISTORY_STORAGE_KEY, '[]'); } catch (_) {}
        syncFxHistoryBadges(0);
        return false;
    }

    function syncFxHistoryBadges(knownCount = null) {
        const count = knownCount !== null ? knownCount : loadFxHistory().length;
        if (el.seasonHistoryCount) el.seasonHistoryCount.textContent = String(count);
        if (el.accumHistoryCount) {
            el.accumHistoryCount.textContent = String(count);
            el.accumHistoryCount.classList.toggle('hidden', count <= 0);
        }
    }

    function formatDurationCompact(totalSeconds) {
        const s = Math.max(0, Math.round(totalSeconds));
        const hrs = Math.floor(s / 3600);
        const mins = Math.floor((s % 3600) / 60);
        const secs = s % 60;
        if (hrs > 0) return `${hrs}h ${mins}m`;
        if (mins > 0) return `${mins}m ${String(secs).padStart(2, '0')}s`;
        return `${secs}s`;
    }

    function drawRoundedRectPath(c, x, y, w, h, r) {
        const rad = Math.min(r, w / 2, h / 2);
        c.beginPath();
        c.moveTo(x + rad, y);
        c.arcTo(x + w, y, x + w, y + h, rad);
        c.arcTo(x + w, y + h, x, y + h, rad);
        c.arcTo(x, y + h, x, y, rad);
        c.arcTo(x, y, x + w, y, rad);
        c.closePath();
    }

    function wrapCanvasText(c, text, maxWidth) {
        const words = String(text || '').split(/\s+/);
        const lines = [];
        let line = '';
        for (let i = 0; i < words.length; i++) {
            const test = line ? `${line} ${words[i]}` : words[i];
            if (c.measureText(test).width > maxWidth && line) {
                lines.push(line);
                line = words[i];
            } else {
                line = test;
            }
        }
        if (line) lines.push(line);
        return lines;
    }

    function captureSeasonalDriveSnapshot(triggerReason = 'Manual Snapshot') {
        const st = state.seasonFx?.getAccumulationStatus() || {
            mode: 'off',
            icon: '☀️',
            label: 'Clear',
            stackNoun: 'Clear',
            drivingSeconds: 0,
            drivingMinutes: 0,
            fillGoalMinutes: 15,
            fillPercent: 0,
            carBuried: false,
            fullScreen: false
        };

        const ts = state.tripStats || { startMs: Date.now(), distanceMeters: 0, maxSpeedMps: 0 };
        const isMetric = state.units === 'metric';
        const unitLabel = isMetric ? 'KM/H' : 'MPH';
        const tripElapsedSec = Math.max(1, Math.floor((Date.now() - ts.startMs) / 1000));
        const driveSec = Math.max(st.drivingSeconds, state.pos.speedMps > 0.6 ? tripElapsedSec : st.drivingSeconds);
        const driveTimeStr = formatDurationCompact(driveSec);
        const distStr = formatDistance(ts.distanceMeters || 0);
        const avgMps = (ts.distanceMeters || 0) / Math.max(1, tripElapsedSec);
        const avgVal = isMetric ? Math.round(avgMps * 3.6) : Math.round(avgMps * 2.23694);
        const maxVal = isMetric ? Math.round((ts.maxSpeedMps || 0) * 3.6) : Math.round((ts.maxSpeedMps || 0) * 2.23694);
        const speedStr = `${avgVal} / ${maxVal} ${unitLabel}`;
        const activeDest = state.stops && state.stops.length > 0
            ? (state.stops[state.stops.length - 1].name || '')
            : '';

        const stageText = st.fullScreen
            ? '100% Full Screen Covered!'
            : (st.carBuried ? `${st.fillPercent}% — Car Buried!` : `${st.fillPercent}% Stacked`);

        const nowDate = new Date();
        const dateStamp = nowDate.toLocaleString(undefined, {
            month: 'short', day: 'numeric', year: 'numeric',
            hour: 'numeric', minute: '2-digit'
        });

        const narrative = st.mode === 'off'
            ? `Cruised ${driveTimeStr} (${distStr}) with VoltNav 3D! Avg/Max speed: ${speedStr}.`
            : `Drove ${driveTimeStr} (${distStr}) through ${st.label} in VoltNav 3D — ${st.stackNoun} stacked ${st.fillPercent}% up the screen${st.fullScreen ? ' and filled the entire windshield!' : (st.carBuried ? ' and buried the car!' : '!')}`;

        const summaryText = [
            `${st.icon} VoltNav 3D — ${st.label} Drive Summary`,
            narrative,
            `⏱️ Drive Time: ${driveTimeStr}  •  🛣️ Distance: ${distStr}`,
            `⚡ Speed (Avg/Max): ${speedStr}  •  🏔️ ${st.stackNoun}: ${stageText}`,
            activeDest ? `📍 Route: ${activeDest}` : null,
            `📅 ${dateStamp}  •  #VoltNav3D #EVDrive`
        ].filter(Boolean).join('\n');

        // Render high-res composite image (Map/Car + Seasonal Stacking FX + Summary Card)
        const vw = Math.max(360, window.innerWidth || 960);
        const vh = Math.max(480, window.innerHeight || 1200);
        const scale = Math.min(1.5, 1080 / Math.max(vw, vh));
        const outW = Math.max(640, Math.round(vw * scale));
        const outH = Math.max(640, Math.round(vh * scale));

        const out = document.createElement('canvas');
        out.width = outW;
        out.height = outH;
        const c = out.getContext('2d');

        // 1. Dark Obsidian Base
        const bgGrad = c.createLinearGradient(0, 0, 0, outH);
        bgGrad.addColorStop(0, '#070b14');
        bgGrad.addColorStop(1, '#101a2e');
        c.fillStyle = bgGrad;
        c.fillRect(0, 0, outW, outH);

        // 2. Live 3D MapLibre Canvas (includes 3D buildings, neon route & 3D EV Car)
        try {
            const mapCanvas = state.map?.getCanvas?.();
            if (mapCanvas && mapCanvas.width > 0 && mapCanvas.height > 0) {
                c.drawImage(mapCanvas, 0, 0, outW, outH);
            }
        } catch (_) {}

        // 3. If 3D Car Toy Spinner is currently open, composite it nicely over the backdrop
        if (state.carToyOpen && el.carToyCanvas && el.carToyCanvas.width > 0) {
            try {
                const toyRect = el.carToyCanvas.getBoundingClientRect();
                const sx = outW / vw;
                const sy = outH / vh;
                const tx = toyRect.left * sx;
                const ty = toyRect.top * sy;
                const tw = toyRect.width * sx;
                const th = toyRect.height * sy;
                c.save();
                drawRoundedRectPath(c, tx, ty, tw, th, 20);
                c.fillStyle = 'rgba(8, 12, 24, 0.88)';
                c.fill();
                c.clip();
                c.drawImage(el.carToyCanvas, tx, ty, tw, th);
                if (state.carToySnow?.isActive() && el.carToySnowCanvas && el.carToySnowCanvas.width > 0) {
                    c.drawImage(el.carToySnowCanvas, tx, ty, tw, th);
                }
                c.restore();
            } catch (_) {}
        }

        // 4. Full Seasonal FX + Ground Accumulation Stacking Layer
        try {
            if (el.seasonFxCanvas && !el.seasonFxCanvas.classList.contains('hidden') && el.seasonFxCanvas.width > 0) {
                c.drawImage(el.seasonFxCanvas, 0, 0, outW, outH);
            }
        } catch (_) {}

        // 5. Sleek Top Watermark Pill
        const pad = Math.round(outW * 0.035);
        c.save();
        drawRoundedRectPath(c, pad, pad, Math.min(outW - pad * 2, 290), 42, 21);
        c.fillStyle = 'rgba(8, 13, 25, 0.82)';
        c.fill();
        c.strokeStyle = 'rgba(56, 189, 248, 0.72)';
        c.lineWidth = 1.6;
        c.stroke();
        c.fillStyle = '#f8fafc';
        c.font = '800 17px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
        c.fillText(`${st.icon} VoltNav 3D  •  ${st.label}`, pad + 16, pad + 27);
        c.restore();

        // 6. Branded Driving Summary Card anchored at the bottom of the snapshot
        const cardW = outW - pad * 2;
        const fontBase = Math.max(13, Math.round(outW * 0.019));
        c.font = `600 ${fontBase}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
        const wrappedLines = wrapCanvasText(c, narrative, cardW - 36).slice(0, 3);
        const cardH = Math.round(148 + wrappedLines.length * (fontBase + 6) + (activeDest ? 22 : 0));
        const cardX = pad;
        const cardY = outH - cardH - pad;

        c.save();
        drawRoundedRectPath(c, cardX, cardY, cardW, cardH, 22);
        const cardGrad = c.createLinearGradient(cardX, cardY, cardX, cardY + cardH);
        cardGrad.addColorStop(0, 'rgba(9, 15, 28, 0.90)');
        cardGrad.addColorStop(1, 'rgba(15, 23, 42, 0.95)');
        c.fillStyle = cardGrad;
        c.fill();
        c.strokeStyle = st.fullScreen ? 'rgba(74, 222, 128, 0.85)' : 'rgba(56, 189, 248, 0.75)';
        c.lineWidth = 2;
        c.stroke();

        // Card header row
        c.fillStyle = '#f8fafc';
        c.font = `800 ${Math.round(fontBase * 1.18)}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
        c.fillText(`${st.icon} ${st.label} Drive Summary`, cardX + 18, cardY + 30);

        c.fillStyle = '#94a3b8';
        c.font = `600 ${Math.round(fontBase * 0.84)}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
        const dateW = c.measureText(dateStamp).width;
        c.fillText(dateStamp, cardX + cardW - dateW - 18, cardY + 30);

        // 4 Stat Tiles
        const stats = [
            { k: 'DRIVE TIME', v: driveTimeStr, col: '#38bdf8' },
            { k: 'DISTANCE', v: distStr, col: '#a78bfa' },
            { k: 'AVG / MAX', v: speedStr, col: '#facc15' },
            { k: st.stackNoun.toUpperCase(), v: `${st.fillPercent}%`, col: st.fullScreen ? '#4ade80' : '#38bdf8' }
        ];
        const gap = 8;
        const boxW = (cardW - 36 - gap * 3) / 4;
        const boxY = cardY + 44;
        const boxH = 54;
        stats.forEach((item, idx) => {
            const bx = cardX + 18 + idx * (boxW + gap);
            drawRoundedRectPath(c, bx, boxY, boxW, boxH, 12);
            c.fillStyle = 'rgba(30, 41, 59, 0.78)';
            c.fill();
            c.strokeStyle = 'rgba(148, 163, 184, 0.22)';
            c.lineWidth = 1;
            c.stroke();
            c.fillStyle = '#94a3b8';
            c.font = `800 ${Math.max(9, Math.round(fontBase * 0.65))}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
            c.fillText(item.k, bx + 9, boxY + 18);
            c.fillStyle = item.col;
            c.font = `900 ${Math.max(12, Math.round(fontBase * 0.98))}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
            c.fillText(item.v, bx + 9, boxY + 41, boxW - 16);
        });

        // Narrative text lines
        let textY = boxY + boxH + 22;
        c.fillStyle = '#e2e8f0';
        c.font = `600 ${fontBase}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
        wrappedLines.forEach((ln) => {
            c.fillText(ln, cardX + 18, textY);
            textY += fontBase + 6;
        });

        if (activeDest) {
            c.fillStyle = '#7dd3fc';
            c.font = `700 ${Math.round(fontBase * 0.86)}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
            c.fillText(`📍 Route: ${activeDest}`, cardX + 18, textY + 4, cardW - 36);
        }
        c.restore();

        let imageDataUrl = '';
        try {
            imageDataUrl = out.toDataURL('image/jpeg', 0.84);
        } catch (_) {
            showToast('Could not encode snapshot image');
            return null;
        }

        const entry = {
            id: `fx_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            timestamp: Date.now(),
            dateStamp,
            triggerReason,
            effectId: st.mode,
            effectIcon: st.icon,
            effectLabel: st.label,
            stackNoun: st.stackNoun,
            driveSeconds: Math.round(driveSec),
            driveTimeStr,
            distanceText: distStr,
            speedText: speedStr,
            fillPercent: st.fillPercent,
            carBuried: st.carBuried,
            fullScreen: st.fullScreen,
            destination: activeDest,
            summaryText,
            imageDataUrl
        };

        const history = loadFxHistory();
        history.unshift(entry);
        saveFxHistoryList(history);
        selectedFxHistoryId = entry.id;
        return entry;
    }

    function getSelectedFxHistoryItem() {
        const list = loadFxHistory();
        if (!list.length) return null;
        return list.find((it) => it.id === selectedFxHistoryId) || list[0];
    }

    function renderFxHistoryModal() {
        const list = loadFxHistory();
        const hasItems = list.length > 0;
        el.fxHistoryEmpty?.classList.toggle('hidden', hasItems);
        el.fxHistoryViewer?.classList.toggle('hidden', !hasItems);
        el.btnFxClearAll?.classList.toggle('hidden', !hasItems);
        syncFxHistoryBadges(list.length);

        if (!hasItems) {
            if (el.fxHistoryList) el.fxHistoryList.innerHTML = '';
            return;
        }

        const active = list.find((it) => it.id === selectedFxHistoryId) || list[0];
        selectedFxHistoryId = active.id;

        if (el.fxViewerImg) el.fxViewerImg.src = active.imageDataUrl;
        if (el.fxViewerBadge) {
            el.fxViewerBadge.textContent = `${active.effectIcon} ${active.fillPercent}% ${active.stackNoun}`;
        }
        if (el.fxViewerMeta) {
            el.fxViewerMeta.innerHTML = [
                `<span>⏱️ ${active.driveTimeStr}</span>`,
                `<span>🛣️ ${active.distanceText}</span>`,
                `<span>⚡ ${active.speedText}</span>`,
                `<span>📅 ${active.dateStamp}</span>`
            ].join('');
        }
        if (el.fxViewerSummary) {
            el.fxViewerSummary.textContent = active.summaryText;
        }

        if (el.fxHistoryList) {
            el.fxHistoryList.innerHTML = '';
            list.forEach((item) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = `fx-hist-item${item.id === active.id ? ' active' : ''}`;
                btn.innerHTML = `
                    <img class="fx-hist-thumb" src="${item.imageDataUrl}" alt="${item.effectLabel} snapshot" loading="lazy" />
                    <div class="fx-hist-body">
                        <div class="fx-hist-title">
                            <span>${item.effectIcon} ${item.effectLabel}</span>
                            <span>${item.fillPercent}%</span>
                        </div>
                        <div class="fx-hist-sub">${item.driveTimeStr} • ${item.distanceText}</div>
                        <div class="fx-hist-sub">${item.dateStamp}</div>
                    </div>
                `;
                btn.addEventListener('click', () => {
                    selectedFxHistoryId = item.id;
                    renderFxHistoryModal();
                });
                el.fxHistoryList.appendChild(btn);
            });
        }
    }

    function openFxHistoryModal(focusId = null) {
        closePopovers();
        if (focusId) selectedFxHistoryId = focusId;
        renderFxHistoryModal();
        el.fxHistoryModal?.classList.remove('hidden');
    }

    function deleteFxHistoryItem(id) {
        const next = loadFxHistory().filter((it) => it.id !== id);
        if (selectedFxHistoryId === id) {
            selectedFxHistoryId = next[0]?.id || null;
        }
        saveFxHistoryList(next);
        renderFxHistoryModal();
        showToast('🗑️ Snapshot removed from history');
    }

    function clearAllFxHistory() {
        selectedFxHistoryId = null;
        saveFxHistoryList([]);
        renderFxHistoryModal();
        showToast('🗑️ Cleared seasonal drive history');
    }

    function copyTextToClipboard(text) {
        if (!text) return;
        try {
            if (navigator.clipboard?.writeText) {
                navigator.clipboard.writeText(text);
                return;
            }
        } catch (_) {}
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
        } catch (_) {}
    }

    function dataUrlToBlob(dataUrl) {
        const parts = dataUrl.split(',');
        const mimeMatch = parts[0].match(/:(.*?);/);
        const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
        const bin = atob(parts[1] || '');
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        return new Blob([arr], { type: mime });
    }

    function triggerBrowserDownload(dataUrl, filename) {
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    }

    function saveFxHistoryPhoto(item) {
        const filename = `VoltNav3D_${item.effectId}_${item.timestamp}.jpg`;
        if (window.VoltNavAndroidBridge?.saveImageToGallery) {
            const ok = window.VoltNavAndroidBridge.saveImageToGallery(filename, item.imageDataUrl);
            showToast(ok ? '💾 Saved snapshot to Photos / Gallery!' : 'Could not save photo to Gallery');
            return;
        }
        triggerBrowserDownload(item.imageDataUrl, filename);
        showToast('💾 Snapshot image downloaded!');
    }

    /* ========================================================================
     * 15C. ROAD SAFETY GATE, FACEBOOK LOGIN & SCROLLABLE FUN POST COMPOSER
     * ======================================================================== */
    const FB_ACCOUNT_STORAGE_KEY = 'mtvm_fb_account';
    let activeShareItem = null;

    function loadFacebookAccount() {
        try {
            const raw = localStorage.getItem(FB_ACCOUNT_STORAGE_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (_) {
            return null;
        }
    }

    function syncFacebookAccountUi() {
        const acct = loadFacebookAccount();
        const connected = Boolean(acct && acct.connected);
        if (el.fxFbStatusTxt) {
            el.fxFbStatusTxt.textContent = connected
                ? `Connected to Facebook${acct.name ? ` as ${acct.name}` : ''} ✓`
                : 'Not logged in — tap Login to sign in to Facebook';
            el.fxFbStatusTxt.classList.toggle('connected', connected);
        }
        if (el.btnFbLogin) {
            el.btnFbLogin.textContent = connected ? '🔄 Switch / Open FB' : '🔑 Login to Facebook';
        }
        el.btnFbLogout?.classList.toggle('hidden', !connected);
        if (connected) {
            el.fxFbProfileRow?.classList.add('hidden');
        }
    }

    function startFacebookLogin() {
        const fbLoginUrl = 'https://m.facebook.com/login.php';
        if (window.VoltNavAndroidBridge?.openFacebookLogin) {
            window.VoltNavAndroidBridge.openFacebookLogin();
        } else {
            window.open(fbLoginUrl, '_blank', 'noopener,noreferrer');
        }
        // Reveal quick confirmation row so user can save their connected Facebook display name
        const existing = loadFacebookAccount();
        if (el.inputFbName) el.inputFbName.value = existing?.name || '';
        el.fxFbProfileRow?.classList.remove('hidden');
        el.inputFbName?.focus();
        showToast('🔑 Opened Facebook Login — sign in, then tap "Save Connected"');
    }

    function saveFacebookProfile() {
        const name = (el.inputFbName?.value || '').trim();
        const profile = {
            connected: true,
            name: name || 'Facebook Driver',
            connectedAt: Date.now()
        };
        try { localStorage.setItem(FB_ACCOUNT_STORAGE_KEY, JSON.stringify(profile)); } catch (_) {}
        syncFacebookAccountUi();
        window.VoltNavSfx?.playNavChime();
        showToast(`📘 Facebook connected${name ? ` as ${name}` : ''}!`);
    }

    function logoutFacebook() {
        try { localStorage.removeItem(FB_ACCOUNT_STORAGE_KEY); } catch (_) {}
        el.fxFbProfileRow?.classList.add('hidden');
        syncFacebookAccountUi();
        showToast('Logged out of Facebook in VoltNav 3D');
    }

    function buildFunPostsForSnapshot(item) {
        const ico = item.effectIcon || '❄️';
        const fx = item.effectLabel || 'Seasonal';
        const stack = item.stackNoun || 'Weather';
        const pct = item.fillPercent;
        const mins = item.driveTimeStr;
        const dist = item.distanceText;
        const spd = item.speedText;
        const destTxt = item.destination ? ` headed to ${item.destination}` : '';
        const buriedPhrase = item.fullScreen
            ? `filled 100% of my screen`
            : (item.carBuried ? `stacked ${pct}% and buried my 3D car` : `stacked ${pct}% up the screen`);

        const seasonalCustom = {
            snow: `Send a snowplow! ❄️🚜 I drove ${mins} (${dist}) in VoltNav 3D and the snow ${buriedPhrase}! Can anyone dig my EV out? 😂 #VoltNav3D #SnowDrive`,
            rain: `Driving through a 3D aquarium today! 🌧️🌊 ${mins} on the road (${dist}) and the rainwater ${buriedPhrase} in VoltNav 3D! #VoltNav3D #RainyDrive`,
            storm: `Storm chaser mode ACTIVATED! ⛈️⚡ Survived ${mins} (${dist}) of lightning & surging waves (${pct}% stacked) on VoltNav 3D! #VoltNav3D #StormChaser`,
            fall: `Buried in autumn magic! 🍂🍁 Drove ${mins} (${dist}) in VoltNav 3D and falling maple leaves ${buriedPhrase}! Cozy fall cruise vibes! #VoltNav3D #FallDrive`,
            christmas: `Ho Ho Ho — Santa's EV sleigh is out! 🎄🎅 ${mins} (${dist}) of holiday driving and Christmas snow & ornaments ${buriedPhrase} in VoltNav 3D! #VoltNav3D #ChristmasDrive`,
            halloween: `Spooky road trip unlocked! 🎃🦇 Drove ${mins} (${dist}) through bats & haunted pumpkins until it ${buriedPhrase} on VoltNav 3D! #VoltNav3D #HalloweenDrive`,
            spring: `Cruising through a cherry blossom dream! 🌸✨ ${mins} (${dist}) and pink petals ${buriedPhrase} in VoltNav 3D! #VoltNav3D #SpringVibes`
        };

        return [
            {
                id: 'seasonal-special',
                tag: `${ico} ${fx} Special`,
                text: seasonalCustom[item.effectId] || `Awesome ${fx} cruise in VoltNav 3D! ${ico} Drove ${mins} (${dist}) — ${stack} ${buriedPhrase}! #VoltNav3D`
            },
            {
                id: 'car-buried-comedy',
                tag: '😂 Funny / Car Disappeared',
                text: `Where did my car go?! 😂🚗 Drove ${mins} (${dist})${destTxt} and the ${stack.toLowerCase()} ${buriedPhrase} in VoltNav 3D! #VoltNav3D #EVFun`
            },
            {
                id: 'challenge-friends',
                tag: '🔥 Challenge Friends',
                text: `Beat my VoltNav 3D weather stack! 🔥 ${ico} ${pct}% ${stack} in ${mins} (${dist}, Avg/Max ${spd}). Drop your screenshot below! 👇 #VoltNav3D #DriveChallenge`
            },
            {
                id: 'high-score-unlocked',
                tag: '🏆 Achievement Unlocked',
                text: `Achievement Unlocked: ${fx} Road Warrior! 🏆${ico} Logged ${mins} & ${dist} in VoltNav 3D — ${stack} reached ${pct}%! #VoltNav3D #EVLife`
            },
            {
                id: 'ev-cruiser',
                tag: '⚡ Silent EV Cruiser',
                text: `Zero emissions, 100% cockpit fun ⚡🚗 Cruised ${dist} in ${mins} (Avg/Max ${spd}) with live 3D ${fx} effects on VoltNav 3D! #VoltNav3D #ElectricVehicle`
            },
            {
                id: 'scifi-cockpit',
                tag: '🚀 Sci-Fi Dashboard',
                text: `My 3D cockpit looks like a video game today 🚀✨ ${mins} drive • ${dist} • ${pct}% ${stack} stacked live in VoltNav 3D! #VoltNav3D #FutureOfDriving`
            },
            {
                id: 'chill-vibes',
                tag: '🎶 Chill Road Vibes',
                text: `Good tunes, smooth miles, and ${ico} ${fx} magic on screen 🎶😎 ${mins} • ${dist}${destTxt} with VoltNav 3D. #VoltNav3D #RoadTrip`
            },
            {
                id: 'commute-upgrade',
                tag: '💼 Commute Upgraded',
                text: `Turning a regular ${mins} drive (${dist}) into a 3D ${fx} adventure ${ico}🚗 Stacked ${pct}% ${stack} on VoltNav 3D! #VoltNav3D`
            },
            {
                id: 'short-punchy',
                tag: '✨ Short & Punchy',
                text: `${ico} ${pct}% ${stack} • ⏱️ ${mins} • 🛣️ ${dist} • ⚡ ${spd} — Driven with VoltNav 3D! 🚗💨 #VoltNav3D`
            },
            {
                id: 'safe-parked-note',
                tag: '🛡️ Safe Driver Check-In',
                text: `Safely parked after a fun ${mins} (${dist}) ${fx} drive! ${ico}🅿️ Look how high the ${stack.toLowerCase()} stacked (${pct}%) in VoltNav 3D! #DriveSafe #VoltNav3D`
            },
            {
                id: 'full-telemetry',
                tag: '📊 Full Driving Summary',
                text: item.summaryText
            }
        ];
    }

    function syncShareSafetyGate() {
        const confirmed = Boolean(el.chkShareRoadSafety?.checked);
        const isMovingLive = state.pos.speedMps >= 0.8;

        el.fxShareSafetyBox?.classList.toggle('confirmed', confirmed);
        el.fxShareMotionAlert?.classList.toggle('hidden', !isMovingLive);
        if (el.btnFxConfirmFb) el.btnFxConfirmFb.disabled = !confirmed;
        if (el.btnFxConfirmSocial) el.btnFxConfirmSocial.disabled = !confirmed;
    }

    function openFxShareComposer(item) {
        if (!item) return;
        activeShareItem = item;
        el.fxHistoryModal?.classList.add('hidden');

        // Reset safety confirmation every time so user ALWAYS sees the road safety warning before sharing
        if (el.chkShareRoadSafety) el.chkShareRoadSafety.checked = false;
        syncShareSafetyGate();
        syncFacebookAccountUi();

        if (el.fxShareThumb) el.fxShareThumb.src = item.imageDataUrl;
        if (el.fxSharePhotoMeta) {
            el.fxSharePhotoMeta.innerHTML = `
                <strong>${item.effectIcon} ${item.effectLabel} • ${item.fillPercent}% ${item.stackNoun}</strong>
                <span>⏱️ ${item.driveTimeStr} • 🛣️ ${item.distanceText} • ⚡ ${item.speedText}</span>
                <span>📅 ${item.dateStamp}</span>
            `;
        }

        // Render vertically scrollable pre-written fun posts
        const posts = buildFunPostsForSnapshot(item);
        if (el.fxFunPostsList) {
            el.fxFunPostsList.innerHTML = '';
            posts.forEach((post, idx) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = `fx-fun-post-option${idx === 0 ? ' active' : ''}`;
                btn.setAttribute('role', 'option');
                btn.setAttribute('aria-selected', idx === 0 ? 'true' : 'false');
                btn.innerHTML = `
                    <span class="fx-fun-post-tag">
                        <span>${post.tag}</span>
                        <span>${idx === 0 ? '✓ Selected' : 'Tap to pick'}</span>
                    </span>
                    <span class="fx-fun-post-body"></span>
                `;
                const bodyEl = btn.querySelector('.fx-fun-post-body');
                if (bodyEl) bodyEl.textContent = post.text;

                btn.addEventListener('click', () => {
                    el.fxFunPostsList?.querySelectorAll('.fx-fun-post-option').forEach((node) => {
                        node.classList.remove('active');
                        node.setAttribute('aria-selected', 'false');
                        const rightSpan = node.querySelector('.fx-fun-post-tag span:last-child');
                        if (rightSpan) rightSpan.textContent = 'Tap to pick';
                    });
                    btn.classList.add('active');
                    btn.setAttribute('aria-selected', 'true');
                    const rightSpan = btn.querySelector('.fx-fun-post-tag span:last-child');
                    if (rightSpan) rightSpan.textContent = '✓ Selected';
                    if (el.fxShareCaptionInput) el.fxShareCaptionInput.value = post.text;
                    window.VoltNavSfx?.playUiTap();
                });
                el.fxFunPostsList.appendChild(btn);
            });
            el.fxFunPostsList.scrollTop = 0;
        }
        if (el.fxShareCaptionInput && posts.length > 0) {
            el.fxShareCaptionInput.value = posts[0].text;
        }

        el.fxShareModal?.classList.remove('hidden');
        window.VoltNavSfx?.playUiTap();
    }

    async function executeSafeSocialShare(target = 'facebook') {
        if (!el.chkShareRoadSafety?.checked) {
            showToast('⚠️ Please confirm you are safely parked before sharing!');
            return;
        }
        const item = activeShareItem || getSelectedFxHistoryItem();
        if (!item) return;

        const caption = (el.fxShareCaptionInput?.value || item.summaryText || '').trim();
        const title = `${item.effectIcon} VoltNav 3D — ${item.effectLabel} Drive`;
        const filename = `VoltNav3D_${item.effectId}_${item.timestamp}.jpg`;

        // Always copy the fun post caption to clipboard too (Facebook Android ignores EXTRA_TEXT on photo shares, so 1-tap paste makes posting effortless!)
        copyTextToClipboard(caption);

        // 1. Native Android Direct Facebook Share OR Android System Share Sheet
        if (target === 'facebook' && window.VoltNavAndroidBridge?.shareImageToFacebook) {
            const ok = window.VoltNavAndroidBridge.shareImageToFacebook(title, caption, item.imageDataUrl);
            if (ok) {
                showToast('📘 Opening Facebook with your photo! (Fun post copied — paste if needed)');
                return;
            }
        }
        if (window.VoltNavAndroidBridge?.shareImage) {
            const ok = window.VoltNavAndroidBridge.shareImage(title, caption, item.imageDataUrl);
            if (ok) {
                showToast('📤 Opening Share Sheet with your photo & fun post!');
                return;
            }
        }

        // 2. Modern Mobile Browser Web Share API with image file + fun caption
        if (target !== 'facebook') {
            try {
                const blob = dataUrlToBlob(item.imageDataUrl);
                const file = new File([blob], filename, { type: 'image/jpeg' });
                if (navigator.canShare && navigator.canShare({ files: [file] })) {
                    await navigator.share({
                        title,
                        text: caption,
                        files: [file]
                    });
                    return;
                }
            } catch (err) {
                if (err && err.name === 'AbortError') return;
            }
        }

        // 3. Facebook Web / Desktop fallback: download photo + copy fun post + open Facebook composer
        triggerBrowserDownload(item.imageDataUrl, filename);
        const fbUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent('https://voltnav3d.app')}&quote=${encodeURIComponent(caption)}`;
        window.open(fbUrl, '_blank', 'noopener,noreferrer');
        showToast('📘 Photo downloaded & fun post copied — attach photo in Facebook!');
    }

    function applySeasonMode(mode, announce = true) {
        if (!state.seasonFx) return;
        const applied = state.seasonFx.setMode(mode);
        syncSeasonsUi();
        window.VoltNavSfx?.setSeasonAmbience(applied);

        // Fun seasonal tie-in: pair Christmas/Halloween with matching 3D Toy roof toppers automatically!
        if (state.carToy) {
            const curTopper = state.carToy.getConfig().topper;
            if (applied === 'christmas' && (curTopper === 'none' || curTopper === 'pumpkin')) {
                state.carToy.setTopper('santa');
                syncCarToyUi();
            } else if (applied === 'halloween' && (curTopper === 'none' || curTopper === 'santa')) {
                state.carToy.setTopper('pumpkin');
                syncCarToyUi();
            } else if (applied === 'off' && (curTopper === 'santa' || curTopper === 'pumpkin')) {
                state.carToy.setTopper('none');
                syncCarToyUi();
            }
        }

        if (announce) {
            window.VoltNavSfx?.playCustomizePop(applied === 'off' ? 0.85 : 1.15);
            const info = state.seasonFx.MODES[applied];
            showToast(applied === 'off' ? '☀️ Seasonal Effects Cleared' : `${info.icon} ${info.label} Mode Active`);
        }
    }

    function openSeasonsModal() {
        closePopovers();
        syncSeasonsUi();
        syncSfxUi();
        el.seasonsModal?.classList.remove('hidden');
    }

    /* ========================================================================
     * 16. ALL-DEVICE ADAPTIVE VIEWPORT, SMART BORDERS & FOLDABLE ENGINE (v2.5.0)
     *     Automatically detects screen class (cover phone, unfolded foldable,
     *     Book Split, Tabletop Flex Mode, tablet & wide car displays), merges
     *     native Android cutout/hinge bounds with CSS safe areas, and keeps
     *     100% of HUD controls visible and hinge-safe across every posture.
     * ======================================================================== */
    const adaptiveViewport = (() => {
        const VALID_MODES = ['auto', 'comfort', 'compact'];
        const VALID_ORIENTS = ['auto', 'portrait', 'landscape'];
        const VALID_POSTURES = ['flat', 'tabletop', 'book'];
        const PROFILE_CLASSES = [
            'vp-fold-cover',
            'vp-compact-phone',
            'vp-phone',
            'vp-fold-unfolded',
            'vp-landscape-compact',
            'vp-tablet',
            'vp-car-wide'
        ];
        const PROFILE_LABELS = {
            'vp-fold-cover': 'Foldable Cover',
            'vp-compact-phone': 'Compact Phone',
            'vp-phone': 'Phone',
            'vp-fold-unfolded': 'Foldable Unfolded',
            'vp-landscape-compact': 'Landscape Compact',
            'vp-tablet': 'Tablet',
            'vp-car-wide': 'Wide Car Display'
        };
        const POSTURE_LABELS = {
            flat: 'Flat',
            tabletop: 'Tabletop Flex',
            book: 'Book Split'
        };

        let borderMode = localStorage.getItem('mtvm_smart_border_mode') || 'auto';
        if (!VALID_MODES.includes(borderMode)) borderMode = 'auto';

        let orientationMode = localStorage.getItem('mtvm_orientation_mode') || 'auto';
        if (!VALID_ORIENTS.includes(orientationMode)) orientationMode = 'auto';

        let nativeInsets = { top: 0, right: 0, bottom: 0, left: 0, fullBleed: false };
        let foldableState = {
            posture: 'flat',
            hingeTop: 0,
            hingeBottom: 0,
            hingeLeft: 0,
            hingeRight: 0,
            isSeparating: false,
            hasFoldingFeature: false
        };
        let currentProfile = 'vp-phone';
        let currentOrientation = window.innerWidth > window.innerHeight ? 'landscape' : 'portrait';
        let currentW = window.innerWidth;
        let currentH = window.innerHeight;
        let resizeDebounce = null;

        function classifyViewport(w, h) {
            const aspect = w / Math.max(1, h);
            if (foldableState.hasFoldingFeature && w >= 540) {
                return 'vp-fold-unfolded';
            }
            if (h <= 540 && w > h) return 'vp-landscape-compact';
            if (w < 360 && h >= 580) return 'vp-fold-cover';
            if (w < 390) return 'vp-compact-phone';
            if (w >= 580 && w <= 960 && aspect >= 0.70 && aspect <= 1.38) return 'vp-fold-unfolded';
            if (w <= 780) return 'vp-phone';
            if (w < 1280) return 'vp-tablet';
            return 'vp-car-wide';
        }

        function syncUi() {
            el.smartBorderToggle?.querySelectorAll('.seg-btn[data-border]').forEach((btn) => {
                btn.classList.toggle('active', btn.dataset.border === borderMode);
            });
            el.orientationModeToggle?.querySelectorAll('.seg-btn[data-orient]').forEach((btn) => {
                btn.classList.toggle('active', btn.dataset.orient === orientationMode);
            });
            if (el.btnBtmRotate) {
                const labels = {
                    auto: currentOrientation === 'landscape' ? '🔄 Auto (Land)' : '🔄 Auto (Port)',
                    landscape: '🖥️ Landscape',
                    portrait: '📱 Portrait'
                };
                el.btnBtmRotate.textContent = labels[orientationMode] || '🔄 Auto';
            }
            if (el.screenProfileVal) {
                const orientTxt = currentOrientation === 'landscape' ? 'Landscape' : 'Portrait';
                const label = PROFILE_LABELS[currentProfile] || 'Adaptive';
                const postureSuffix = foldableState.hasFoldingFeature && foldableState.posture !== 'flat'
                    ? ` • ${POSTURE_LABELS[foldableState.posture] || foldableState.posture}`
                    : '';
                el.screenProfileVal.textContent = `${orientTxt} • ${label}${postureSuffix} • ${Math.round(currentW)}×${Math.round(currentH)}`;
            }
        }

        function applyBorderClasses() {
            document.body.classList.remove('border-mode-auto', 'border-mode-comfort', 'border-mode-compact');
            document.body.classList.add(`border-mode-${borderMode}`);
        }

        function applyOrientationClasses(orient) {
            document.body.classList.toggle('orient-landscape', orient === 'landscape');
            document.body.classList.toggle('orient-portrait', orient === 'portrait');
        }

        function applyFoldableClasses() {
            const root = document.documentElement.style;
            const hTop = Math.max(0, Math.round(foldableState.hingeTop || 0));
            const hBottom = Math.max(hTop, Math.round(foldableState.hingeBottom || 0));
            const hLeft = Math.max(0, Math.round(foldableState.hingeLeft || 0));
            const hRight = Math.max(hLeft, Math.round(foldableState.hingeRight || 0));
            const hWidth = Math.max(0, hRight - hLeft);
            const hHeight = Math.max(0, hBottom - hTop);

            root.setProperty('--fold-hinge-top', `${hTop}px`);
            root.setProperty('--fold-hinge-bottom', `${hBottom}px`);
            root.setProperty('--fold-hinge-left', `${hLeft}px`);
            root.setProperty('--fold-hinge-right', `${hRight}px`);
            root.setProperty('--fold-hinge-width', `${hWidth}px`);
            root.setProperty('--fold-hinge-height', `${hHeight}px`);

            document.body.classList.remove('fold-flat', 'fold-tabletop', 'fold-book', 'fold-has-hinge');
            document.body.classList.add(`fold-${foldableState.posture}`);
            if (foldableState.hasFoldingFeature) {
                document.body.classList.add('fold-has-hinge');
            }
        }

        function detectWebViewportSegments() {
            if (foldableState.hasFoldingFeature) return;
            try {
                const segs = window.visualViewport?.segments;
                if (Array.isArray(segs) && segs.length === 2) {
                    const [a, b] = segs;
                    if (Math.abs(a.left - b.left) > 10) {
                        const leftEnd = Math.min(a.right, b.right);
                        const rightStart = Math.max(a.left, b.left);
                        foldableState = {
                            posture: 'book',
                            hingeTop: 0,
                            hingeBottom: Math.max(a.bottom, b.bottom),
                            hingeLeft: Math.round(leftEnd),
                            hingeRight: Math.round(rightStart),
                            isSeparating: true,
                            hasFoldingFeature: true
                        };
                    } else if (Math.abs(a.top - b.top) > 10) {
                        const topEnd = Math.min(a.bottom, b.bottom);
                        const bottomStart = Math.max(a.top, b.top);
                        foldableState = {
                            posture: 'tabletop',
                            hingeTop: Math.round(topEnd),
                            hingeBottom: Math.round(bottomStart),
                            hingeLeft: 0,
                            hingeRight: Math.max(a.right, b.right),
                            isSeparating: true,
                            hasFoldingFeature: true
                        };
                    }
                }
            } catch (_) {}
        }

        function recompute(triggerMapResize = false) {
            const vv = window.visualViewport;
            const w = Math.max(240, Math.round(vv ? vv.width : window.innerWidth));
            const h = Math.max(240, Math.round(vv ? vv.height : window.innerHeight));
            currentW = w;
            currentH = h;

            detectWebViewportSegments();

            const root = document.documentElement.style;
            root.setProperty('--app-vw', `${w}px`);
            root.setProperty('--app-vh', `${h}px`);
            root.setProperty('--android-safe-top', `${Math.max(0, Math.round(nativeInsets.top))}px`);
            root.setProperty('--android-safe-right', `${Math.max(0, Math.round(nativeInsets.right))}px`);
            root.setProperty('--android-safe-bottom', `${Math.max(0, Math.round(nativeInsets.bottom))}px`);
            root.setProperty('--android-safe-left', `${Math.max(0, Math.round(nativeInsets.left))}px`);

            const nextOrient = w > h ? 'landscape' : 'portrait';
            const orientChanged = nextOrient !== currentOrientation;
            currentOrientation = nextOrient;
            applyOrientationClasses(currentOrientation);

            const nextProfile = classifyViewport(w, h);
            if (nextProfile !== currentProfile || !document.body.classList.contains(nextProfile)) {
                PROFILE_CLASSES.forEach((cls) => document.body.classList.remove(cls));
                document.body.classList.add(nextProfile);
                currentProfile = nextProfile;
            }
            applyBorderClasses();
            applyFoldableClasses();
            syncUi();

            if (triggerMapResize || orientChanged) {
                clearTimeout(resizeDebounce);
                resizeDebounce = setTimeout(() => {
                    try {
                        state.map?.resize();
                        updateVehicleVisuals();
                        window.VoltNavCarToy?.resize?.();
                    } catch (_) {}
                }, orientChanged ? 160 : 120);
            }
        }

        function setNativeInsets(top = 0, right = 0, bottom = 0, left = 0, fullBleed = false) {
            nativeInsets = {
                top: Number(top) || 0,
                right: Number(right) || 0,
                bottom: Number(bottom) || 0,
                left: Number(left) || 0,
                fullBleed: Boolean(fullBleed)
            };
            recompute(true);
        }

        function setFoldableState(
            posture = 'flat',
            hingeTop = 0,
            hingeBottom = 0,
            hingeLeft = 0,
            hingeRight = 0,
            isSeparating = false,
            hasFoldingFeature = false
        ) {
            const cleanPosture = VALID_POSTURES.includes(String(posture || 'flat').toLowerCase())
                ? String(posture).toLowerCase()
                : 'flat';
            foldableState = {
                posture: cleanPosture,
                hingeTop: Math.max(0, Number(hingeTop) || 0),
                hingeBottom: Math.max(0, Number(hingeBottom) || 0),
                hingeLeft: Math.max(0, Number(hingeLeft) || 0),
                hingeRight: Math.max(0, Number(hingeRight) || 0),
                isSeparating: Boolean(isSeparating),
                hasFoldingFeature: Boolean(hasFoldingFeature || cleanPosture !== 'flat')
            };
            recompute(true);
        }

        function setBorderMode(mode, announce = false) {
            if (!VALID_MODES.includes(mode)) return;
            borderMode = mode;
            localStorage.setItem('mtvm_smart_border_mode', borderMode);
            applyBorderClasses();
            syncUi();
            clearTimeout(resizeDebounce);
            resizeDebounce = setTimeout(() => {
                try { state.map?.resize(); } catch (_) {}
            }, 140);
            if (announce) {
                const names = {
                    auto: '✨ Smart Borders: Auto-Fit All Devices',
                    comfort: '🖼️ Smart Borders: Extra Comfort Safe Frame',
                    compact: '⛶ Smart Borders: Compact Edge-to-Edge'
                };
                showToast(names[borderMode]);
            }
        }

        function applyWebScreenOrientationLock(mode) {
            try {
                if (!window.screen?.orientation) return;
                if (mode === 'auto') {
                    if (typeof window.screen.orientation.unlock === 'function') {
                        window.screen.orientation.unlock();
                    }
                } else if (typeof window.screen.orientation.lock === 'function') {
                    const p = window.screen.orientation.lock(mode);
                    if (p && typeof p.catch === 'function') p.catch(() => {});
                }
            } catch (_) {}
        }

        function setOrientationMode(mode, announce = false, notifyBridge = true) {
            const clean = VALID_ORIENTS.includes(mode) ? mode : 'auto';
            orientationMode = clean;
            localStorage.setItem('mtvm_orientation_mode', orientationMode);
            if (notifyBridge) {
                window.VoltNavAndroidBridge?.setOrientationMode?.(orientationMode);
            }
            applyWebScreenOrientationLock(orientationMode);
            syncUi();
            setTimeout(() => recompute(true), 140);
            setTimeout(() => recompute(true), 420);
            if (announce) {
                const names = {
                    auto: '🔄 Orientation: Auto (Portrait & Landscape on All Devices)',
                    landscape: '🖥️ Orientation: Landscape Mode',
                    portrait: '📱 Orientation: Portrait Mode'
                };
                showToast(names[orientationMode]);
            }
        }

        function cycleOrientationMode() {
            const order = ['auto', 'landscape', 'portrait'];
            const next = order[(order.indexOf(orientationMode) + 1) % order.length];
            setOrientationMode(next, true, true);
        }

        function init() {
            recompute(false);
            window.addEventListener('resize', () => recompute(true), { passive: true });
            window.addEventListener('orientationchange', () => {
                setTimeout(() => recompute(true), 120);
                setTimeout(() => recompute(true), 380);
            }, { passive: true });
            try {
                window.screen?.orientation?.addEventListener?.('change', () => {
                    setTimeout(() => recompute(true), 100);
                    setTimeout(() => recompute(true), 340);
                });
            } catch (_) {}
            try {
                const mq = window.matchMedia('(orientation: landscape)');
                const onMq = () => setTimeout(() => recompute(true), 90);
                if (mq.addEventListener) mq.addEventListener('change', onMq);
                else if (mq.addListener) mq.addListener(onMq);
            } catch (_) {}
            if (window.visualViewport) {
                window.visualViewport.addEventListener('resize', () => recompute(true), { passive: true });
            }
        }

        function getProfile() {
            return {
                profile: currentProfile,
                orientation: currentOrientation,
                orientationMode,
                label: PROFILE_LABELS[currentProfile] || 'Adaptive',
                borderMode,
                width: currentW,
                height: currentH,
                nativeInsets: { ...nativeInsets },
                foldable: { ...foldableState }
            };
        }

        const api = {
            init,
            recompute,
            setNativeInsets,
            setFoldableState,
            setBorderMode,
            setOrientationMode,
            cycleOrientationMode,
            syncUi,
            getProfile
        };
        window.VoltNavViewport = api;
        return api;
    })();

    /* ========================================================================
     * 16. UBER & LYFT RIDESHARE PASSENGER MODE SUITE (v2.7.0)
     *     Turns any phone, tablet, foldable, or in-car browser into a 5-star
     *     passenger lounge with live 3D trip progress, cabin comfort controls,
     *     interactive 3D screen fun, safety trip sharing, Wi-Fi & arrival check.
     * ======================================================================== */
    const rideshareSuite = (() => {
        const STORAGE_KEY = 'mtvm_rideshare_cfg_v1';
        const DEFAULT_CFG = {
            platform: 'uber', // 'uber' | 'lyft' | 'vip'
            passengerName: '',
            driverName: '',
            vehicleInfo: '',
            wifiSsid: '',
            wifiPass: '',
            tipNote: '',
            tipHandle: '',
            voiceAlert: true
        };

        let cfg = { ...DEFAULT_CFG };
        let isOpen = false;
        let isCompact = false;
        let arrivedShown = false;
        let activeRequests = new Set();
        let driverAlertTimer = null;
        let ui = {};

        function loadConfig() {
            try {
                const raw = localStorage.getItem(STORAGE_KEY);
                if (raw) {
                    const parsed = JSON.parse(raw);
                    if (parsed && typeof parsed === 'object') {
                        cfg = { ...DEFAULT_CFG, ...parsed };
                    }
                }
            } catch (_) {}
        }

        function saveConfig() {
            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
            } catch (_) {}
        }

        function platformLabel(p) {
            if (p === 'lyft') return 'LYFT';
            if (p === 'vip') return 'VIP';
            return 'UBER';
        }

        function formatClockTime(dateObj) {
            return dateObj.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        }

        function copyTextSafe(text, toastMsg) {
            if (!text) return;
            if (navigator.clipboard?.writeText) {
                navigator.clipboard.writeText(text).then(() => showToast(toastMsg)).catch(() => {
                    showToast(toastMsg);
                });
            } else {
                showToast(toastMsg);
            }
        }

        function applyProfileToHud() {
            if (!ui.hud) return;
            ui.hud.classList.remove('rs-theme-uber', 'rs-theme-lyft', 'rs-theme-vip');
            const plat = (cfg.platform === 'lyft' || cfg.platform === 'vip') ? cfg.platform : 'uber';
            ui.hud.classList.add(`rs-theme-${plat}`);
            if (ui.platformBadge) ui.platformBadge.textContent = platformLabel(plat);

            const pName = (cfg.passengerName || '').trim();
            if (ui.welcomeTitle) {
                ui.welcomeTitle.textContent = pName ? `Welcome, ${pName}!` : 'Welcome Aboard!';
            }

            const dName = (cfg.driverName || '').trim();
            const veh = (cfg.vehicleInfo || '').trim();
            const metaParts = [];
            if (dName) metaParts.push(`Driver: ${dName}`);
            if (veh) metaParts.push(veh);
            if (!metaParts.length) metaParts.push('Live 3D Passenger Display • Tap ⚙️ to personalize');
            if (ui.driverMeta) ui.driverMeta.textContent = metaParts.join(' • ');

            // Wi-Fi & 5-Star Appreciation Card
            const ssid = (cfg.wifiSsid || '').trim();
            const pass = (cfg.wifiPass || '').trim();
            if (ui.wifiSsidDisplay) ui.wifiSsidDisplay.textContent = ssid || 'Ask your driver for Wi-Fi';
            if (ui.wifiPassDisplay) {
                ui.wifiPassDisplay.textContent = ssid
                    ? (pass ? `Password: ${pass}` : 'Open Network (No Password)')
                    : 'Configure Wi-Fi in Driver Setup ⚙️';
            }
            if (ui.btnCopyWifi) ui.btnCopyWifi.classList.toggle('hidden', !pass);

            const tipNote = (cfg.tipNote || '').trim();
            const tipHandle = (cfg.tipHandle || '').trim();
            if (ui.tipNoteDisplay) {
                ui.tipNoteDisplay.textContent = tipNote || 'Enjoying the 3D ride?';
            }
            if (ui.tipHandleDisplay) {
                ui.tipHandleDisplay.textContent = tipHandle
                    ? `Tip handle: ${tipHandle}`
                    : `5⭐ reviews & tips in the ${platformLabel(plat)} app are always appreciated!`;
            }
            if (ui.btnCopyTip) ui.btnCopyTip.classList.toggle('hidden', !tipHandle);

            if (ui.arrivalSub) {
                ui.arrivalSub.textContent = tipNote || `Thank you for riding! 5⭐ ratings & tips in the ${platformLabel(plat)} app mean the world.`;
            }
        }

        function syncLiveTrip() {
            if (!isOpen || !ui.hud) return;
            const now = new Date();
            if (ui.statClock) ui.statClock.textContent = `🕒 ${formatClockTime(now)}`;

            const speedMps = Number(state.pos?.speedMps) || 0;
            const isMetric = state.units === 'metric';
            const speedVal = Math.round(speedMps * (isMetric ? 3.6 : 2.23694));
            if (ui.statSpeed) ui.statSpeed.textContent = `${speedVal} ${isMetric ? 'km/h' : 'mph'}`;

            if (state.route && state.route.totalDist > 0) {
                const totalM = state.route.totalDist;
                const traveledM = Math.max(0, Math.min(totalM, state.gpsProgressMeters || 0));
                const remM = Math.max(0, totalM - traveledM);
                const pct = Math.max(4, Math.min(100, Math.round((traveledM / totalM) * 100)));
                const fracRem = remM / totalM;
                const remSec = Math.max(0, Math.round((state.route.totalDuration || 0) * fracRem));
                const etaDate = new Date(now.getTime() + remSec * 1000);
                const remMin = Math.max(1, Math.round(remSec / 60));

                if (ui.tripDest) ui.tripDest.textContent = state.route.destName || 'Your Destination';
                if (ui.tripEtaClock) ui.tripEtaClock.textContent = remM < 40 ? 'ARRIVED' : formatClockTime(etaDate);
                if (ui.tripEtaSub) ui.tripEtaSub.textContent = remM < 40 ? 'DROP-OFF READY' : `ETA • ${remMin} MIN`;
                if (ui.progressFill) ui.progressFill.style.width = `${pct}%`;
                if (ui.statRemaining) {
                    ui.statRemaining.textContent = remM < 40
                        ? '🏁 Arrived at destination'
                        : `📍 ${formatDistance(remM)} left (${pct}%)`;
                }
            } else {
                if (ui.tripDest) ui.tripDest.textContent = 'Live 3D Scenic Cruise';
                if (ui.tripEtaClock) ui.tripEtaClock.textContent = formatClockTime(now);
                if (ui.tripEtaSub) ui.tripEtaSub.textContent = speedVal > 2 ? 'IN MOTION' : 'READY FOR TRIP';
                if (ui.progressFill) ui.progressFill.style.width = speedVal > 2 ? '38%' : '10%';
                if (ui.statRemaining) ui.statRemaining.textContent = '🗺️ Enter a route for live ETA';
            }
        }

        function setCompact(compact) {
            isCompact = Boolean(compact);
            if (ui.hud) ui.hud.classList.toggle('compact', isCompact);
            if (ui.btnCompact) {
                ui.btnCompact.textContent = isCompact ? '⤡' : '⤢';
                ui.btnCompact.title = isCompact ? 'Expand Passenger Lounge' : 'Minimize to Compact Trip Bar';
            }
        }

        function showDriverRequestBanner(icon, label) {
            if (!ui.driverBanner) return;
            if (ui.driverAlertIcon) ui.driverAlertIcon.textContent = icon || '🚖';
            if (ui.driverAlertText) ui.driverAlertText.textContent = label;
            ui.driverBanner.classList.remove('hidden');
            clearTimeout(driverAlertTimer);
            driverAlertTimer = setTimeout(() => {
                ui.driverBanner?.classList.add('hidden');
            }, 12000);
        }

        function syncComfortButtons() {
            if (!ui.comfortGrid) return;
            const labels = [];
            ui.comfortGrid.querySelectorAll('.rs-comfort-btn').forEach((btn) => {
                const key = btn.dataset.rsReq;
                const on = activeRequests.has(key);
                btn.classList.toggle('active', on);
                if (on) labels.push(btn.dataset.rsIcon || '');
            });
            if (ui.activeReqBadge) {
                ui.activeReqBadge.textContent = labels.length
                    ? `Active: ${labels.join(' ')}`
                    : 'Tap to notify driver';
            }
        }

        function handleComfortTap(btn) {
            const key = btn.dataset.rsReq;
            const icon = btn.dataset.rsIcon || '🚖';
            const label = btn.dataset.rsLabel || key;
            if (!key) return;

            // Keep mutually exclusive comfort pairs clean
            if (key === 'cooler') activeRequests.delete('warmer');
            if (key === 'warmer') activeRequests.delete('cooler');
            if (key === 'quiet') activeRequests.delete('chat');
            if (key === 'chat') activeRequests.delete('quiet');

            if (activeRequests.has(key)) {
                activeRequests.delete(key);
                syncComfortButtons();
                showToast(`Cleared: ${label}`);
                return;
            }

            activeRequests.add(key);
            syncComfortButtons();
            window.VoltNavSfx?.playCustomizePop(1.08);
            showDriverRequestBanner(icon, label);
            if (cfg.voiceAlert) {
                speak(`Passenger requested ${label}`);
            }
        }

        function setArrivalReminder(show) {
            arrivedShown = Boolean(show);
            if (ui.arrivalBanner) ui.arrivalBanner.classList.toggle('hidden', !arrivedShown);
            if (arrivedShown && ui.wifiTipCard) {
                ui.wifiTipCard.classList.remove('hidden');
                setCompact(false);
                window.VoltNavSfx?.playCustomizePop(1.2);
            }
        }

        function onRouteArrived() {
            if (!isOpen) return;
            setArrivalReminder(true);
            syncLiveTrip();
        }

        function shareLiveTripSafety() {
            const lat = Number(state.pos?.lat || 0).toFixed(5);
            const lng = Number(state.pos?.lng || 0).toFixed(5);
            const plat = platformLabel(cfg.platform);
            const driver = (cfg.driverName || '').trim() || 'my driver';
            const veh = (cfg.vehicleInfo || '').trim();
            const dest = state.route?.destName ? `Heading to: ${state.route.destName}` : 'Live ride in progress';
            const etaTxt = ui.tripEtaClock?.textContent ? ` (ETA ${ui.tripEtaClock.textContent})` : '';
            const mapLink = `https://maps.google.com/?q=${lat},${lng}`;
            const text = [
                `🚖 Live ${plat} Trip Safety Share`,
                `Driver: ${driver}${veh ? ` (${veh})` : ''}`,
                `${dest}${etaTxt}`,
                `Current GPS Location: ${mapLink}`
            ].join('\n');

            if (window.VoltNavAndroidBridge?.shareText) {
                window.VoltNavAndroidBridge.shareText(`Live ${plat} Trip Share`, text);
                return;
            }
            if (navigator.share) {
                navigator.share({ title: `Live ${plat} Trip Share`, text }).catch(() => {
                    copyTextSafe(text, '📍 Live trip safety link copied to clipboard!');
                });
                return;
            }
            copyTextSafe(text, '📍 Live trip safety link copied to clipboard!');
        }

        function syncSetupFormFromConfig() {
            ui.platformTabs?.querySelectorAll('.rs-plat-tab').forEach((tab) => {
                tab.classList.toggle('active', tab.dataset.rsPlatform === cfg.platform);
            });
            if (ui.inputPassenger) ui.inputPassenger.value = cfg.passengerName || '';
            if (ui.inputDriver) ui.inputDriver.value = cfg.driverName || '';
            if (ui.inputVehicle) ui.inputVehicle.value = cfg.vehicleInfo || '';
            if (ui.inputWifiSsid) ui.inputWifiSsid.value = cfg.wifiSsid || '';
            if (ui.inputWifiPass) ui.inputWifiPass.value = cfg.wifiPass || '';
            if (ui.inputTipNote) ui.inputTipNote.value = cfg.tipNote || '';
            if (ui.inputTipHandle) ui.inputTipHandle.value = cfg.tipHandle || '';
            if (ui.toggleVoiceAlert) ui.toggleVoiceAlert.checked = cfg.voiceAlert !== false;
        }

        function readSetupFormToConfig() {
            cfg.passengerName = (ui.inputPassenger?.value || '').trim();
            cfg.driverName = (ui.inputDriver?.value || '').trim();
            cfg.vehicleInfo = (ui.inputVehicle?.value || '').trim();
            cfg.wifiSsid = (ui.inputWifiSsid?.value || '').trim();
            cfg.wifiPass = (ui.inputWifiPass?.value || '').trim();
            cfg.tipNote = (ui.inputTipNote?.value || '').trim();
            cfg.tipHandle = (ui.inputTipHandle?.value || '').trim();
            cfg.voiceAlert = Boolean(ui.toggleVoiceAlert?.checked);
            saveConfig();
            applyProfileToHud();
        }

        function openPassengerDisplay() {
            closePopovers();
            ui.setupModal?.classList.add('hidden');
            isOpen = true;
            setCompact(false);
            applyProfileToHud();
            syncComfortButtons();
            syncLiveTrip();
            ui.hud?.classList.remove('hidden');
            ui.btnDock?.classList.add('active');
            ui.chipTop?.classList.add('active');
        }

        function closePassengerDisplay() {
            isOpen = false;
            ui.hud?.classList.add('hidden');
            ui.driverBanner?.classList.add('hidden');
            ui.btnDock?.classList.remove('active');
            ui.chipTop?.classList.remove('active');
        }

        function openSetupModal() {
            closePopovers();
            syncSetupFormFromConfig();
            ui.setupModal?.classList.remove('hidden');
        }

        function resetForNextRider() {
            cfg.passengerName = '';
            saveConfig();
            activeRequests.clear();
            setArrivalReminder(false);
            ui.driverBanner?.classList.add('hidden');
            ui.wifiTipCard?.classList.add('hidden');
            syncSetupFormFromConfig();
            applyProfileToHud();
            syncComfortButtons();
            showToast('🔄 Ready for next passenger! Driver profile & Wi-Fi kept.');
        }

        function init() {
            loadConfig();
            ui = {
                chipTop: document.getElementById('chip-rideshare'),
                btnDock: document.getElementById('btn-rideshare-mode'),
                hud: document.getElementById('rideshare-hud'),
                platformBadge: document.getElementById('rs-platform-badge'),
                welcomeTitle: document.getElementById('rs-welcome-title'),
                driverMeta: document.getElementById('rs-driver-meta'),
                btnCompact: document.getElementById('btn-rs-compact'),
                btnOpenSetup: document.getElementById('btn-rs-open-setup'),
                btnClose: document.getElementById('btn-rs-close'),
                tripDest: document.getElementById('rs-trip-dest'),
                tripEtaClock: document.getElementById('rs-trip-eta-clock'),
                tripEtaSub: document.getElementById('rs-trip-eta-sub'),
                progressFill: document.getElementById('rs-progress-fill'),
                statRemaining: document.getElementById('rs-stat-remaining'),
                statSpeed: document.getElementById('rs-stat-speed'),
                statClock: document.getElementById('rs-stat-clock'),
                arrivalBanner: document.getElementById('rs-arrival-banner'),
                arrivalSub: document.getElementById('rs-arrival-sub'),
                comfortGrid: document.getElementById('rs-comfort-grid'),
                activeReqBadge: document.getElementById('rs-active-req-badge'),
                btnCarToy: document.getElementById('btn-rs-car-toy'),
                btnLocalFood: document.getElementById('btn-rs-local-food'),
                btnLocalCoffee: document.getElementById('btn-rs-local-coffee'),
                btnAskGuide: document.getElementById('btn-rs-ask-guide'),
                wifiTipCard: document.getElementById('rs-wifi-tip-card'),
                wifiSsidDisplay: document.getElementById('rs-wifi-ssid-display'),
                wifiPassDisplay: document.getElementById('rs-wifi-pass-display'),
                btnCopyWifi: document.getElementById('btn-rs-copy-wifi'),
                tipNoteDisplay: document.getElementById('rs-tip-note-display'),
                tipHandleDisplay: document.getElementById('rs-tip-handle-display'),
                btnCopyTip: document.getElementById('btn-rs-copy-tip'),
                btnShareTrip: document.getElementById('btn-rs-share-trip'),
                btnToggleWifi: document.getElementById('btn-rs-toggle-wifi'),
                btnArrivedQuick: document.getElementById('btn-rs-arrived-quick'),
                driverBanner: document.getElementById('rideshare-driver-banner'),
                driverAlertIcon: document.getElementById('rs-driver-alert-icon'),
                driverAlertText: document.getElementById('rs-driver-alert-text'),
                btnDriverAck: document.getElementById('btn-rs-driver-ack'),
                setupModal: document.getElementById('rideshare-setup-modal'),
                btnCloseSetup: document.getElementById('btn-close-rs-setup'),
                platformTabs: document.getElementById('rs-platform-tabs'),
                inputPassenger: document.getElementById('rs-input-passenger'),
                btnNextRider: document.getElementById('btn-rs-next-rider'),
                inputDriver: document.getElementById('rs-input-driver'),
                inputVehicle: document.getElementById('rs-input-vehicle'),
                inputWifiSsid: document.getElementById('rs-input-wifi-ssid'),
                inputWifiPass: document.getElementById('rs-input-wifi-pass'),
                inputTipNote: document.getElementById('rs-input-tip-note'),
                inputTipHandle: document.getElementById('rs-input-tip-handle'),
                toggleVoiceAlert: document.getElementById('rs-toggle-voice-alert'),
                btnLaunchDisplay: document.getElementById('btn-rs-launch-display'),
                btnTriggerArrival: document.getElementById('btn-rs-trigger-arrival')
            };

            const launchOrToggle = () => {
                if (isOpen) {
                    openSetupModal();
                } else {
                    openPassengerDisplay();
                }
            };

            ui.chipTop?.addEventListener('click', launchOrToggle);
            ui.btnDock?.addEventListener('click', launchOrToggle);
            ui.btnCompact?.addEventListener('click', () => setCompact(!isCompact));
            ui.btnOpenSetup?.addEventListener('click', openSetupModal);
            ui.btnClose?.addEventListener('click', closePassengerDisplay);
            ui.btnDriverAck?.addEventListener('click', () => ui.driverBanner?.classList.add('hidden'));

            ui.comfortGrid?.querySelectorAll('.rs-comfort-btn').forEach((btn) => {
                btn.addEventListener('click', () => handleComfortTap(btn));
            });

            ui.btnCarToy?.addEventListener('click', () => {
                setCompact(true);
                openCarToy(false);
            });

            ui.hud?.querySelectorAll('[data-rs-fx]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    applySeasonMode(btn.dataset.rsFx, true);
                });
            });

            ui.btnLocalFood?.addEventListener('click', () => {
                setCompact(true);
                if (el.searchInput) el.searchInput.value = 'restaurant';
                el.searchClear?.classList.remove('hidden');
                performTopSearch('restaurant');
            });

            ui.btnLocalCoffee?.addEventListener('click', () => {
                setCompact(true);
                if (el.searchInput) el.searchInput.value = 'coffee';
                el.searchClear?.classList.remove('hidden');
                performTopSearch('coffee');
            });

            ui.btnAskGuide?.addEventListener('click', () => {
                const area = state.route?.destName || 'my current location';
                openGrokModal(`What are the top rated local restaurants, cafes, and fun spots near ${area}?`);
            });

            ui.btnShareTrip?.addEventListener('click', shareLiveTripSafety);
            ui.btnToggleWifi?.addEventListener('click', () => {
                ui.wifiTipCard?.classList.toggle('hidden');
            });
            ui.btnCopyWifi?.addEventListener('click', () => {
                copyTextSafe(cfg.wifiPass, '📶 Wi-Fi password copied!');
            });
            ui.btnCopyTip?.addEventListener('click', () => {
                copyTextSafe(cfg.tipHandle, '⭐ Tip handle copied!');
            });
            ui.btnArrivedQuick?.addEventListener('click', () => {
                setArrivalReminder(!arrivedShown);
            });

            // Setup Modal Events
            ui.btnCloseSetup?.addEventListener('click', () => {
                readSetupFormToConfig();
                ui.setupModal?.classList.add('hidden');
            });
            ui.setupModal?.addEventListener('click', (e) => {
                if (e.target === ui.setupModal) {
                    readSetupFormToConfig();
                    ui.setupModal.classList.add('hidden');
                }
            });
            ui.platformTabs?.querySelectorAll('.rs-plat-tab').forEach((tab) => {
                tab.addEventListener('click', () => {
                    cfg.platform = tab.dataset.rsPlatform || 'uber';
                    saveConfig();
                    syncSetupFormFromConfig();
                    applyProfileToHud();
                });
            });
            ui.btnNextRider?.addEventListener('click', resetForNextRider);
            ui.btnLaunchDisplay?.addEventListener('click', () => {
                readSetupFormToConfig();
                openPassengerDisplay();
                showToast(`🚖 ${platformLabel(cfg.platform)} Passenger Mode live!`);
            });
            ui.btnTriggerArrival?.addEventListener('click', () => {
                readSetupFormToConfig();
                openPassengerDisplay();
                setArrivalReminder(true);
            });
        }

        return {
            init,
            openPassengerDisplay,
            openSetupModal,
            syncLiveTrip,
            onRouteArrived
        };
    })();

    /* ========================================================================
     * 17. CYBER-NEON 3D COCKPIT, LIVE WAZE-STYLE ROAD ALERTS, WEATHER & DOCK
     *     Powers the glowing Police/Traffic/Hazard callouts & 3D pins, red
     *     traffic segment overlay, real Open-Meteo local temperature, live ETA
     *     capsule, and glossy CarPlay/EV bottom launcher dock.
     * ======================================================================== */
    const cyberCockpitSuite = (() => {
        const STORAGE_ALERTS = 'mtvm_road_alerts_v1';
        const STORAGE_ENABLED = 'mtvm_cyber_cockpit_v1';
        const STORAGE_SEEDED = 'mtvm_road_alerts_seeded_v1';

        const ALERT_META = {
            police:       { title: 'Police Ahead',   icon: '👮', delayMin: 0,  voice: 'Police reported ahead' },
            traffic:      { title: 'Traffic',        icon: '🚗', delayMin: 12, voice: 'Heavy traffic delay ahead' },
            hazard:       { title: 'Road Hazard',    icon: '⚠️', delayMin: 0,  voice: 'Road hazard ahead' },
            construction: { title: 'Construction',   icon: '🚧', delayMin: 4,  voice: 'Road construction ahead' },
            accident:     { title: 'Crash Ahead',    icon: '💥', delayMin: 9,  voice: 'Crash reported ahead' },
            camera:       { title: 'Speed Camera',   icon: '📸', delayMin: 0,  voice: 'Speed camera ahead' }
        };

        let enabled = localStorage.getItem(STORAGE_ENABLED) !== 'false';
        let alerts = [];
        let mapMarkers = new Map();
        let reportOffsetMeters = 805; // default +0.5 mi
        let tempF = null;
        let lastWeatherLat = null;
        let lastWeatherLng = null;
        let lastWeatherFetchTs = 0;
        let ui = {};

        function loadAlerts() {
            try {
                const raw = localStorage.getItem(STORAGE_ALERTS);
                if (raw) {
                    const arr = JSON.parse(raw);
                    if (Array.isArray(arr)) {
                        const cutoff = Date.now() - 45 * 60 * 1000;
                        alerts = arr.filter((a) => a && Number.isFinite(a.lat) && Number.isFinite(a.lng) && (a.createdAt || 0) > cutoff);
                        return;
                    }
                }
            } catch (_) {}
            alerts = [];
        }

        function saveAlerts() {
            try {
                localStorage.setItem(STORAGE_ALERTS, JSON.stringify(alerts));
            } catch (_) {}
        }

        function offsetLatLng(lat, lng, distMeters, bearingDeg) {
            const R = 6371000;
            const brng = (bearingDeg * Math.PI) / 180;
            const lat1 = (lat * Math.PI) / 180;
            const lng1 = (lng * Math.PI) / 180;
            const dr = distMeters / R;
            const lat2 = Math.asin(Math.sin(lat1) * Math.cos(dr) + Math.cos(lat1) * Math.sin(dr) * Math.cos(brng));
            const lng2 = lng1 + Math.atan2(
                Math.sin(brng) * Math.sin(dr) * Math.cos(lat1),
                Math.cos(dr) - Math.sin(lat1) * Math.sin(lat2)
            );
            return { lat: (lat2 * 180) / Math.PI, lng: (lng2 * 180) / Math.PI };
        }

        function pointAlongRoute(metersAhead) {
            if (!state.route?.coords || state.route.coords.length < 2) return null;
            const coords = state.route.coords;
            const target = Math.min(state.route.totalDist * 0.88, (state.gpsProgressMeters || 0) + metersAhead);
            let acc = 0;
            for (let i = 1; i < coords.length; i++) {
                const [lng1, lat1] = coords[i - 1];
                const [lng2, lat2] = coords[i];
                const seg = haversineMeters(lat1, lng1, lat2, lng2);
                if (acc + seg >= target && seg > 0.1) {
                    const t = Math.max(0, Math.min(1, (target - acc) / seg));
                    return { lat: lat1 + (lat2 - lat1) * t, lng: lng1 + (lng2 - lng1) * t };
                }
                acc += seg;
            }
            const mid = coords[Math.floor(coords.length * 0.5)];
            return { lat: mid[1], lng: mid[0] };
        }

        function seedCyberPreviewAlerts(force = false) {
            if (!force && alerts.length > 0) return;
            const baseLat = state.pos?.lat || 37.7895;
            const baseLng = state.pos?.lng || -122.4018;
            const hdg = Number.isFinite(state.pos?.heading) ? state.pos.heading : 46;

            const pPolice = pointAlongRoute(1287) || offsetLatLng(baseLat, baseLng, 1287, hdg - 6);
            const pTraffic = pointAlongRoute(560) || offsetLatLng(baseLat, baseLng, 560, hdg + 4);
            const pHazard = pointAlongRoute(805) || offsetLatLng(baseLat, baseLng, 805, hdg + 14);

            const now = Date.now();
            alerts = [
                { id: `al_pol_${now}`, type: 'police', lat: pPolice.lat, lng: pPolice.lng, delayMin: 0, confirmations: 3, preview: true, spoken: false, createdAt: now },
                { id: `al_trf_${now + 1}`, type: 'traffic', lat: pTraffic.lat, lng: pTraffic.lng, delayMin: 12, confirmations: 7, preview: true, spoken: false, createdAt: now },
                { id: `al_haz_${now + 2}`, type: 'hazard', lat: pHazard.lat, lng: pHazard.lng, delayMin: 0, confirmations: 2, preview: true, spoken: false, createdAt: now }
            ];
            localStorage.setItem(STORAGE_SEEDED, '1');
            saveAlerts();
            renderAll();
        }

        function addRoadAlert(type) {
            const meta = ALERT_META[type] || ALERT_META.hazard;
            const baseLat = state.pos?.lat || 37.7895;
            const baseLng = state.pos?.lng || -122.4018;
            const hdg = Number.isFinite(state.pos?.heading) ? state.pos.heading : 46;

            const pt = reportOffsetMeters > 0
                ? (pointAlongRoute(reportOffsetMeters) || offsetLatLng(baseLat, baseLng, reportOffsetMeters, hdg))
                : { lat: baseLat, lng: baseLng };

            const item = {
                id: `al_${type}_${Date.now()}`,
                type,
                lat: pt.lat,
                lng: pt.lng,
                delayMin: meta.delayMin || 0,
                confirmations: 1,
                preview: false,
                spoken: false,
                createdAt: Date.now()
            };
            alerts.unshift(item);
            if (alerts.length > 10) alerts = alerts.slice(0, 10);
            saveAlerts();
            renderAll();
            window.VoltNavSfx?.playCustomizePop(1.12);
            showToast(`${meta.icon} ${meta.title} reported on 3D map!`);
            if (state.map && state.styleId !== 'google-earth') {
                state.map.easeTo({ center: [pt.lng, pt.lat], duration: 550 });
            }
            ui.reportModal?.classList.add('hidden');
        }

        function dismissAlert(id) {
            alerts = alerts.filter((a) => a.id !== id);
            saveAlerts();
            renderAll();
            showToast('Road alert cleared');
        }

        function confirmAlert(id) {
            const a = alerts.find((x) => x.id === id);
            if (!a) return;
            a.confirmations = (a.confirmations || 1) + 1;
            a.createdAt = Date.now();
            saveAlerts();
            renderAll();
            window.VoltNavSfx?.playCustomizePop(1.18);
            showToast(`👍 Confirmed (${a.confirmations} drivers)`);
        }

        function clearAllAlerts() {
            alerts = [];
            saveAlerts();
            renderAll();
            showToast('🧹 All road alerts cleared');
        }

        function formatAlertDistance(meters) {
            if (state.units === 'metric') {
                if (meters < 1000) return `In ${Math.max(50, Math.round(meters / 50) * 50)} m`;
                return `In ${(meters / 1000).toFixed(1)} km`;
            }
            const mi = meters / 1609.344;
            if (mi < 0.1) return 'Right here';
            return `In ${mi.toFixed(1)} mi`;
        }

        function updateTrafficOverlayOnMap() {
            const m = state.map;
            if (!m || !m.getSource('route-traffic-src')) return;
            const trafficAlert = alerts.find((a) => a.type === 'traffic' || a.type === 'accident');
            if (!trafficAlert) {
                m.getSource('route-traffic-src').setData({ type: 'FeatureCollection', features: [] });
                return;
            }

            let lineCoords = null;
            if (state.route?.coords && state.route.coords.length >= 4) {
                // Highlight a glowing red congested stretch along the active route around the traffic pin
                const coords = state.route.coords;
                let nearestIdx = 0;
                let bestD = Infinity;
                for (let i = 0; i < coords.length; i++) {
                    const d = haversineMeters(trafficAlert.lat, trafficAlert.lng, coords[i][1], coords[i][0]);
                    if (d < bestD) { bestD = d; nearestIdx = i; }
                }
                const startIdx = Math.max(0, nearestIdx - 3);
                const endIdx = Math.min(coords.length - 1, nearestIdx + 6);
                if (endIdx > startIdx) {
                    lineCoords = coords.slice(startIdx, endIdx + 1);
                }
            }
            if (!lineCoords) {
                // Draw a crisp red congestion strip along the road segment at the alert
                const hdg = Number.isFinite(state.pos?.heading) ? state.pos.heading : 46;
                const pStart = offsetLatLng(trafficAlert.lat, trafficAlert.lng, 120, (hdg + 180) % 360);
                const pEnd = offsetLatLng(trafficAlert.lat, trafficAlert.lng, 260, hdg);
                lineCoords = [[pStart.lng, pStart.lat], [trafficAlert.lng, trafficAlert.lat], [pEnd.lng, pEnd.lat]];
            }
            m.getSource('route-traffic-src').setData({
                type: 'Feature',
                geometry: { type: 'LineString', coordinates: lineCoords }
            });
        }

        function syncMapPins() {
            const m = state.map;
            if (!m || !state.mapReady) return;
            const keepIds = new Set(alerts.map((a) => a.id));
            for (const [id, mk] of mapMarkers.entries()) {
                if (!keepIds.has(id)) {
                    mk.remove();
                    mapMarkers.delete(id);
                }
            }
            alerts.forEach((a) => {
                const meta = ALERT_META[a.type] || ALERT_META.hazard;
                if (mapMarkers.has(a.id)) {
                    mapMarkers.get(a.id).setLngLat([a.lng, a.lat]);
                    return;
                }
                const elPin = document.createElement('div');
                elPin.className = `cyber-map-pin ptype-${a.type}`;
                elPin.title = `${meta.title} — Tap to inspect`;
                elPin.innerHTML = `<span>${meta.icon}</span>`;
                elPin.addEventListener('click', (ev) => {
                    ev.stopPropagation();
                    confirmAlert(a.id);
                });
                const mk = new maplibregl.Marker({ element: elPin, anchor: 'bottom' })
                    .setLngLat([a.lng, a.lat])
                    .addTo(m);
                mapMarkers.set(a.id, mk);
            });
            updateTrafficOverlayOnMap();
        }

        function renderCalloutsAndList() {
            const curLat = state.pos?.lat || 37.7895;
            const curLng = state.pos?.lng || -122.4018;
            const enriched = alerts.map((a) => ({
                ...a,
                distM: haversineMeters(curLat, curLng, a.lat, a.lng)
            })).sort((a, b) => a.distM - b.distM);

            // Update radar badge
            if (ui.radarCount) {
                ui.radarCount.textContent = String(enriched.length);
                ui.radarCount.classList.toggle('zero', enriched.length === 0);
            }
            if (ui.reportActiveCount) {
                ui.reportActiveCount.textContent = `${enriched.length} active`;
            }

            // Proximity voice alert when actively driving within 0.5 mi of a non-preview or active alert
            const moving = (state.pos?.speedMps || 0) > 2.2;
            if (moving) {
                enriched.forEach((a) => {
                    if (!a.spoken && a.distM < 820 && a.distM > 60) {
                        const raw = alerts.find((x) => x.id === a.id);
                        if (raw) {
                            raw.spoken = true;
                            const meta = ALERT_META[a.type] || ALERT_META.hazard;
                            speak(`${meta.voice}, ${formatAlertDistance(a.distM)}`);
                        }
                    }
                });
            }

            // Render up to 3 glowing neon floating callout cards matching the iconic cyber cockpit
            if (ui.callouts) {
                // Prioritize distinct visual slots: police/camera -> slot 0, traffic/accident -> slot 1, hazard/construction -> slot 2
                const slotOrder = [null, null, null];
                const used = new Set();
                const pick = (pred, slotIdx) => {
                    const found = enriched.find((x) => !used.has(x.id) && pred(x));
                    if (found) { slotOrder[slotIdx] = found; used.add(found.id); }
                };
                pick((x) => x.type === 'police' || x.type === 'camera', 0);
                pick((x) => x.type === 'traffic' || x.type === 'accident', 1);
                pick((x) => x.type === 'hazard' || x.type === 'construction', 2);
                for (let s = 0; s < 3; s++) {
                    if (!slotOrder[s]) {
                        const rest = enriched.find((x) => !used.has(x.id));
                        if (rest) { slotOrder[s] = rest; used.add(rest.id); }
                    }
                }

                ui.callouts.innerHTML = '';
                slotOrder.forEach((a, slotIdx) => {
                    if (!a) return;
                    const meta = ALERT_META[a.type] || ALERT_META.hazard;
                    const subText = (a.type === 'traffic' || a.type === 'accident') && a.delayMin > 0
                        ? `+${a.delayMin} min`
                        : formatAlertDistance(a.distM);
                    const card = document.createElement('div');
                    card.className = `cyber-callout slot-${slotIdx} ctype-${a.type}`;
                    card.innerHTML = `
                        <span class="cyber-callout-ico">${meta.icon}</span>
                        <span class="cyber-callout-body">
                            <span class="cyber-callout-title">${meta.title}</span>
                            <span class="cyber-callout-sub">${subText}</span>
                        </span>
                        <button type="button" class="cyber-callout-close" aria-label="Dismiss alert">✕</button>
                    `;
                    card.querySelector('.cyber-callout-close')?.addEventListener('click', (ev) => {
                        ev.stopPropagation();
                        dismissAlert(a.id);
                    });
                    card.addEventListener('click', () => {
                        if (state.map && state.styleId !== 'google-earth') {
                            state.map.easeTo({ center: [a.lng, a.lat], zoom: Math.max(state.map.getZoom(), 16.8), duration: 600 });
                        }
                        showToast(`${meta.icon} ${meta.title} (${formatAlertDistance(a.distM)}) — Tap ✕ to clear`);
                    });
                    ui.callouts.appendChild(card);
                });
            }

            // Render active list inside the Road Report modal
            if (ui.reportActiveList) {
                if (!enriched.length) {
                    ui.reportActiveList.innerHTML = '<div class="report-active-sub" style="padding:8px 4px;">Road is clear! Tap any hazard above to report.</div>';
                } else {
                    ui.reportActiveList.innerHTML = '';
                    enriched.forEach((a) => {
                        const meta = ALERT_META[a.type] || ALERT_META.hazard;
                        const row = document.createElement('div');
                        row.className = 'report-active-row';
                        const detail = (a.delayMin > 0 ? `+${a.delayMin} min • ` : '') + formatAlertDistance(a.distM) + ` • 👍 ${a.confirmations || 1}`;
                        row.innerHTML = `
                            <div class="report-active-info">
                                <span style="font-size:20px;">${meta.icon}</span>
                                <div>
                                    <div class="report-active-title">${meta.title}</div>
                                    <div class="report-active-sub">${detail}</div>
                                </div>
                            </div>
                            <div style="display:flex;gap:5px;">
                                <button type="button" class="pill-btn pill-btn-cyan pill-btn-mini" data-act="confirm">👍</button>
                                <button type="button" class="pill-btn pill-btn-danger pill-btn-mini" data-act="dismiss">✕</button>
                            </div>
                        `;
                        row.querySelector('[data-act="confirm"]')?.addEventListener('click', () => confirmAlert(a.id));
                        row.querySelector('[data-act="dismiss"]')?.addEventListener('click', () => dismissAlert(a.id));
                        ui.reportActiveList.appendChild(row);
                    });
                }
            }
        }

        function renderAll() {
            syncMapPins();
            renderCalloutsAndList();
        }

        function syncEtaCapsule() {
            if (!ui.etaText) return;
            const now = new Date();
            if (ui.clockVal) {
                ui.clockVal.textContent = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
            }
            if (state.route && state.route.totalDist > 0) {
                const totalM = state.route.totalDist;
                const remM = Math.max(0, totalM - (state.gpsProgressMeters || 0));
                const fracRem = remM / totalM;
                const remSec = Math.max(0, Math.round((state.route.totalDuration || 0) * fracRem));
                const remMin = Math.max(1, Math.round(remSec / 60));
                const etaClock = new Date(now.getTime() + remSec * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
                ui.etaText.textContent = `${remMin} min  •  ${formatDistance(remM)}  •  ${etaClock}`;
            } else {
                ui.etaText.textContent = '📍 Tap Where to?  •  Live 3D Cyber Nav';
            }
        }

        function syncTelemetry(speedVal, limitVal, isOverspeed) {
            if (ui.speedVal) ui.speedVal.textContent = String(speedVal);
            if (ui.speedUnit) ui.speedUnit.textContent = state.units === 'metric' ? 'KM/H' : 'MPH';
            if (ui.limitPill) ui.limitPill.textContent = String(limitVal);
            if (ui.speedCluster) ui.speedCluster.classList.toggle('overspeed', Boolean(isOverspeed));
        }

        function syncGear(gear) {
            if (!ui.gearStrip) return;
            ui.gearStrip.querySelectorAll('span').forEach((s) => s.classList.toggle('active', s.dataset.cgear === gear));
        }

        function renderWeatherLabel() {
            if (!ui.weatherTemp) return;
            const f = tempF !== null ? tempF : 72;
            if (state.units === 'metric') {
                const c = Math.round(((f - 32) * 5) / 9);
                ui.weatherTemp.textContent = `${c}°C`;
            } else {
                ui.weatherTemp.textContent = `${Math.round(f)}°F`;
            }
        }

        async function fetchLiveWeatherIfNeeded() {
            const lat = state.pos?.lat;
            const lng = state.pos?.lng;
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
            const now = Date.now();
            const movedFar = lastWeatherLat === null || haversineMeters(lat, lng, lastWeatherLat, lastWeatherLng) > 5000;
            if (!movedFar && (now - lastWeatherFetchTs) < 15 * 60 * 1000) return;
            lastWeatherFetchTs = now;
            lastWeatherLat = lat;
            lastWeatherLng = lng;
            try {
                const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}&current=temperature_2m&temperature_unit=fahrenheit`;
                const res = await fetch(url);
                if (!res.ok) return;
                const data = await res.json();
                const t = data?.current?.temperature_2m;
                if (Number.isFinite(t)) {
                    tempF = t;
                    renderWeatherLabel();
                }
            } catch (_) {}
        }

        function setCyberCockpitEnabled(on) {
            enabled = Boolean(on);
            localStorage.setItem(STORAGE_ENABLED, String(enabled));
            document.body.classList.toggle('cyber-cockpit-on', enabled);
            if (ui.toggleCyberCockpit) ui.toggleCyberCockpit.checked = enabled;
        }

        function onMapReady() {
            if (!alerts.length && !localStorage.getItem(STORAGE_SEEDED)) {
                seedCyberPreviewAlerts(true);
            } else {
                renderAll();
            }
            fetchLiveWeatherIfNeeded();
        }

        function onRouteUpdated() {
            // Snap any preview alerts onto the newly calculated route so Police/Traffic/Hazard glow directly on the ribbon!
            const hasOnlyPreview = alerts.length > 0 && alerts.every((a) => a.preview);
            if (hasOnlyPreview) {
                seedCyberPreviewAlerts(true);
            } else {
                renderAll();
            }
            syncEtaCapsule();
        }

        function openReportModal() {
            closePopovers();
            renderCalloutsAndList();
            ui.reportModal?.classList.remove('hidden');
        }

        function tick() {
            syncEtaCapsule();
            renderWeatherLabel();
            if (alerts.length > 0) renderCalloutsAndList();
            fetchLiveWeatherIfNeeded();
        }

        function init() {
            loadAlerts();
            ui = {
                speedCluster: document.getElementById('cyber-speed-cluster'),
                speedVal: document.getElementById('cyber-speed-val'),
                speedUnit: document.getElementById('cyber-speed-unit'),
                gearStrip: document.getElementById('cyber-gear-strip'),
                limitPill: document.getElementById('cyber-limit-pill'),
                weatherTemp: document.getElementById('cyber-weather-temp'),
                clockVal: document.getElementById('cyber-clock-val'),
                btnRadar: document.getElementById('btn-cyber-radar'),
                radarCount: document.getElementById('cyber-radar-count'),
                callouts: document.getElementById('cyber-alert-callouts'),
                etaCapsule: document.getElementById('cyber-eta-capsule'),
                etaText: document.getElementById('cyber-eta-text'),
                toggleCyberCockpit: document.getElementById('toggle-cyber-cockpit'),
                dockEv: document.getElementById('dock-app-ev'),
                dockRider: document.getElementById('dock-app-rider'),
                dockGrok: document.getElementById('dock-app-grok'),
                dockNav: document.getElementById('dock-app-nav'),
                dockReport: document.getElementById('dock-app-report'),
                dockSeasons: document.getElementById('dock-app-seasons'),
                dockSetup: document.getElementById('dock-app-setup'),
                reportModal: document.getElementById('road-report-modal'),
                btnCloseReport: document.getElementById('btn-close-road-report'),
                reportOffsetToggle: document.getElementById('report-offset-toggle'),
                reportTypeGrid: document.getElementById('report-type-grid'),
                reportActiveCount: document.getElementById('report-active-count'),
                reportActiveList: document.getElementById('report-active-list'),
                btnSeedPreview: document.getElementById('btn-report-seed-preview'),
                btnClearAll: document.getElementById('btn-report-clear-all')
            };

            setCyberCockpitEnabled(enabled);
            syncEtaCapsule();
            renderWeatherLabel();

            ui.toggleCyberCockpit?.addEventListener('change', () => {
                setCyberCockpitEnabled(ui.toggleCyberCockpit.checked);
            });

            ui.speedCluster?.addEventListener('click', () => {
                setUnits(state.units === 'metric' ? 'imperial' : 'metric');
                renderWeatherLabel();
                if (alerts.length > 0) renderCalloutsAndList();
            });

            ui.btnRadar?.addEventListener('click', openReportModal);
            ui.etaCapsule?.addEventListener('click', () => {
                if (state.route) openPlannerModal();
                else openWhereToGoModal();
            });

            // Glossy Bottom CarPlay/EV App Dock bindings
            ui.dockEv?.addEventListener('click', () => openCarToy(false));
            ui.dockRider?.addEventListener('click', () => rideshareSuite.openPassengerDisplay());
            ui.dockGrok?.addEventListener('click', () => openGrokModal());
            ui.dockNav?.addEventListener('click', () => {
                if (state.route) openPlannerModal();
                else openWhereToGoModal();
            });
            ui.dockReport?.addEventListener('click', openReportModal);
            ui.dockSeasons?.addEventListener('click', () => openSeasonsModal());
            ui.dockSetup?.addEventListener('click', () => {
                closePopovers();
                el.settingsModal?.classList.remove('hidden');
            });

            // Road Alert Reporting Modal bindings
            ui.btnCloseReport?.addEventListener('click', () => ui.reportModal?.classList.add('hidden'));
            ui.reportModal?.addEventListener('click', (e) => {
                if (e.target === ui.reportModal) ui.reportModal.classList.add('hidden');
            });
            ui.reportOffsetToggle?.querySelectorAll('button').forEach((btn) => {
                btn.addEventListener('click', () => {
                    reportOffsetMeters = Number(btn.dataset.offsetM || 0);
                    ui.reportOffsetToggle.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
                });
            });
            ui.reportTypeGrid?.querySelectorAll('.report-tile').forEach((tile) => {
                tile.addEventListener('click', () => addRoadAlert(tile.dataset.rtype));
            });
            ui.btnSeedPreview?.addEventListener('click', () => {
                seedCyberPreviewAlerts(true);
                showToast('✨ Police, Traffic & Road Hazard alerts loaded on 3D map!');
            });
            ui.btnClearAll?.addEventListener('click', clearAllAlerts);
        }

        return {
            init,
            onMapReady,
            onRouteUpdated,
            syncTelemetry,
            syncGear,
            syncHud: syncEtaCapsule,
            tick,
            openReportModal
        };
    })();

    function boot() {
        adaptiveViewport.init();
        updateClock();
        setInterval(updateClock, 15000);
        setInterval(() => {
            // Stationary / Stale GPS watchdog: if no fresh movement arrives for 5s, snap speed to 0 & Parked
            if (state.pos.speedMps > 0 && state.lastTelemetryTs > 0 && (Date.now() - state.lastTelemetryTs) > TELEMETRY_STALE_MS) {
                state.pos.speedMps = 0;
                setGear('P');
                updateTelemetryHud();
                if (state.seasonFx) {
                    renderSeasonAccumulationUi(state.seasonFx.getAccumulationStatus());
                }
                syncToyShovelUi();
            }
            if (el.safetyHubModal && !el.safetyHubModal.classList.contains('hidden')) {
                renderTripComputerUi();
            }
            if (el.hikeModal && !el.hikeModal.classList.contains('hidden')) {
                renderHikeModalStats();
            }
            rideshareSuite.syncLiveTrip();
            cyberCockpitSuite.tick();
        }, 1000);
        setInterval(() => applyAutoDayNightTheme(false), 300000);
        updateVoiceButton();
        setUnits(state.units);
        updateSourceBadge();
        updateParkedUiLabels();
        updateGrokModeUi();
        updateLiveCoordinatesHud();
        updateBottomEdgeHandleLabel();
        bindEvents();
        rideshareSuite.init();
        cyberCockpitSuite.init();
        initCarToyAndSeasons();
        setGestureHud(state.gestureHud, true);
        initEdgeSwipeGestures();
        if (state.textOnlyMode) setTextOnlyMode(true, false);
        initMap();
        if (state.autoTheme) applyAutoDayNightTheme(false);
        connectCompanionStream();
        startBrowserGeolocation();
        initSafetyDisclaimer();

        // Native Android Back gesture/button integration (v2.9.0)
        window.VoltNavNativeBack = function handleNativeBack() {
            // 1. 3D Car Toy Spinner modal
            if (state.carToyOpen) {
                if (state.carToyMaximized) {
                    setCarToyMaximized(false);
                } else {
                    closeCarToy();
                }
                return true;
            }
            // 2. Any open modal or full-screen drawer backdrop
            const openModal = document.querySelector(
                '.modal-backdrop:not(.hidden), .drawer-backdrop:not(.hidden), #planner-drawer:not(.hidden), #history-drawer:not(.hidden), #steps-drawer:not(.hidden)'
            );
            if (openModal) {
                const closeBtn = openModal.querySelector('[id^="btn-close-"], .modal-close, .icon-close');
                if (closeBtn) closeBtn.click();
                else openModal.classList.add('hidden');
                return true;
            }
            // 3. Any open floating popover (Car Studio, Map Style, Rideshare panel)
            const openPopover = document.querySelector(
                '#car-studio-popover:not(.hidden), #style-popover:not(.hidden), #rideshare-panel:not(.hidden)'
            );
            if (openPopover) {
                openPopover.classList.add('hidden');
                closePopovers();
                return true;
            }
            // 4. Any open gesture edge drawer
            if (hasAnyOpenEdgeDrawer()) {
                closeAllEdgeDrawers();
                return true;
            }
            return false;
        };
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
})();
