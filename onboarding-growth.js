/* ============================================================================
 * VoltNav 3D — Dynamic Spotlight Onboarding, Contextual Tips, Help Center,
 * Share App, Google Play In-App Review & Direct Feedback Suite (v2.10.0)
 * ============================================================================ */
(function initVoltNavGrowthSuite() {
    'use strict';

    const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.jgytec.voltnav3d';
    const WEB_APP_URL = 'https://jeffrix123077.github.io/myVirtualMap/';

    const LS_TOUR_DONE = 'mtvm_spotlight_tour_v210_done';
    const LS_CTX_TIPS = 'mtvm_ctx_tips_seen_v210';
    const LS_SESSIONS = 'mtvm_growth_sessions';
    const LS_RATED = 'mtvm_growth_rated';
    const LS_RATE_SNOOZE = 'mtvm_growth_rate_snooze_until';
    const LS_RATE_NEVER = 'mtvm_growth_rate_never';

    const SHARE_TEMPLATES = {
        ev: `Check out VoltNav 3D — a 100% free Cyber-Neon 3D EV virtual map with live Police/Traffic alerts, multi-stop EV routing & Grok AI voice! ⚡\n\nGoogle Play: ${PLAY_STORE_URL}\nWeb App: ${WEB_APP_URL}`,
        rideshare: `Driving for Uber or Lyft? Try VoltNav 3D — it turns your screen into a live 3D Cyber-Neon cockpit with a built-in Rideshare Passenger Lounge, live ETA bar, cabin comfort chips & Wi-Fi QR! 🚖\n\nFree on Google Play: ${PLAY_STORE_URL}`,
        roadtrip: `Upgrade your next road trip with VoltNav 3D! Stunning 3D navigation, live road hazard radar, 360° 3D EV Car Toy studio & seasonal weather FX — completely free! 🗺️\n\nGet it here: ${PLAY_STORE_URL}`
    };

    const CONTEXTUAL_TIPS = {
        report: {
            ico: '🚨',
            title: 'Live Road Alerts Radar',
            text: 'Tap any tile (Police, Traffic, Hazard, Camera) to drop a glowing 3D alert pin ahead on your route.'
        },
        rider: {
            ico: '🚖',
            title: 'Uber & Lyft Passenger Lounge',
            text: 'Customize your driver name, theme, and Wi-Fi QR so riders see live trip ETA & one-tap cabin comfort controls.'
        },
        ev: {
            ico: '🏎️',
            title: '3D Car Toy & Snow Shovel',
            text: 'Drag to spin your EV 360°, customize paint & neon underglow, or swipe to shovel live snow!'
        },
        grok: {
            ico: '🤖',
            title: 'Grok AI Voice Co-Pilot',
            text: 'Ask hands-free for nearby 250kW chargers, coffee, or dining to auto-redirect your 3D route.'
        },
        seasons: {
            ico: '❄️',
            title: 'Live 60fps Seasonal FX',
            text: 'Turn on Snow, Rain, Storm, Autumn Leaves, or Sakura — driving in Snow stacks frost live on screen!'
        },
        nav: {
            ico: '🧭',
            title: 'Multi-Stop EV Route Planner',
            text: 'Add multiple stops to see arrival EV battery % predictions and automatic fast-charger suggestions.'
        }
    };

    const TOUR_STEPS = [
        {
            selector: '#cyber-speed-cluster',
            fallbackSelector: '#cyber-top-bar',
            icon: '⚡',
            title: 'Live Cyber-Neon Telemetry',
            desc: 'See your real-time GPS speed, P R N D gear indicator, and local speed limit badge. Tap this cluster anytime to switch between MPH and KM/H.',
            tryAction: () => document.getElementById('cyber-speed-cluster')?.click()
        },
        {
            selector: '#btn-cyber-radar',
            fallbackSelector: '#dock-app-report',
            icon: '🚨',
            title: 'Live Police, Traffic & Hazard Radar',
            desc: 'View floating neon road alerts ahead and tap the cyan Radar button anytime to report Police, Traffic delays, Construction, or Speed Cameras.',
            tryAction: () => document.getElementById('btn-cyber-radar')?.click()
        },
        {
            selector: '#dock-app-nav',
            fallbackSelector: '#cyber-eta-capsule',
            icon: '🧭',
            title: '3D Navigation & Multi-Stop EV Planner',
            desc: 'Search any destination, add multi-stop EV waypoints with live arrival battery estimates, or toggle the large Text-Only HUD for effortless glanceability.',
            tryAction: () => document.getElementById('dock-app-nav')?.click()
        },
        {
            selector: '#dock-app-rider',
            fallbackSelector: '#cyber-app-dock',
            icon: '🚖',
            title: 'Uber & Lyft Passenger Lounge',
            desc: 'Turn your display into an executive backseat hub with live trip ETA bar, one-tap cabin comfort chips (AC, Quiet Ride, Music), Wi-Fi QR, and 5-star tip prompt.',
            tryAction: () => document.getElementById('dock-app-rider')?.click()
        },
        {
            selector: '#dock-app-ev',
            fallbackSelector: '#dock-app-grok',
            icon: '🏎️',
            title: '3D EV Studio, Grok AI & Seasonal FX',
            desc: 'Spin and customize your 3D EV in the showroom, ask Grok AI Voice hands-free for stops along your route, or activate 60fps Snow, Rain, and Cherry Blossom weather.',
            tryAction: () => document.getElementById('dock-app-ev')?.click()
        },
        {
            selector: '#dock-app-setup',
            fallbackSelector: '#btn-settings',
            icon: '⚙️',
            title: 'Settings, Help, Share & Feedback',
            desc: 'Open Setup anytime to adjust Smart Borders, Portrait/Landscape fit, replay this tour, share VoltNav 3D with friends, rate on Google Play, or send suggestions!',
            tryAction: () => {
                const s = document.getElementById('settings-modal');
                if (s) s.classList.remove('hidden');
            }
        }
    ];

    let tourActive = false;
    let tourIdx = 0;
    let ctxTipTimer = null;
    let selectedFbCategory = 'Feature Idea';
    let selectedFbStars = 5;
    let selectedRateStars = 5;
    let ratePromptChecked = false;

    function getSeenTips() {
        try {
            const parsed = JSON.parse(localStorage.getItem(LS_CTX_TIPS) || '{}');
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (_) {
            return {};
        }
    }

    function markTipSeen(key) {
        const seen = getSeenTips();
        seen[key] = true;
        try {
            localStorage.setItem(LS_CTX_TIPS, JSON.stringify(seen));
        } catch (_) {}
    }

    function showMiniToast(msg) {
        const toast = document.getElementById('toast');
        if (!toast) return;
        toast.textContent = msg;
        toast.classList.remove('hidden');
        clearTimeout(toast._growthTimer);
        toast._growthTimer = setTimeout(() => toast.classList.add('hidden'), 3200);
    }

    function hideSettingsIfOpen() {
        document.getElementById('settings-modal')?.classList.add('hidden');
    }

    function closeAllGrowthModals() {
        let closed = false;
        if (tourActive) {
            closeSpotlightTour(true);
            return true;
        }
        const ids = ['help-guide-modal', 'share-app-modal', 'feedback-modal', 'rate-prompt-modal'];
        for (const id of ids) {
            const el = document.getElementById(id);
            if (el && !el.classList.contains('hidden')) {
                el.classList.add('hidden');
                closed = true;
            }
        }
        const tip = document.getElementById('ctx-tip-banner');
        if (tip && !tip.classList.contains('hidden')) {
            tip.classList.add('hidden');
            closed = true;
        }
        return closed;
    }

    /* ========================================================================
     * 1. DYNAMIC LIVE-HUD SPOTLIGHT WALKTHROUGH
     * ======================================================================== */
    function isElementVisible(el) {
        if (!el) return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 4 && rect.height > 4;
    }

    function positionSpotlightStep() {
        if (!tourActive) return;
        const step = TOUR_STEPS[tourIdx];
        const overlay = document.getElementById('spotlight-tour');
        const ring = document.getElementById('spotlight-ring');
        const card = document.getElementById('spotlight-card');
        if (!overlay || !ring || !card || !step) return;

        let target = document.querySelector(step.selector);
        if (!isElementVisible(target) && step.fallbackSelector) {
            target = document.querySelector(step.fallbackSelector);
        }

        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const pad = 8;

        if (isElementVisible(target)) {
            const r = target.getBoundingClientRect();
            const left = Math.max(4, r.left - pad);
            const top = Math.max(4, r.top - pad);
            const width = Math.min(vw - left - 4, r.width + pad * 2);
            const height = Math.min(vh - top - 4, r.height + pad * 2);

            ring.style.display = 'block';
            ring.style.left = `${Math.round(left)}px`;
            ring.style.top = `${Math.round(top)}px`;
            ring.style.width = `${Math.round(width)}px`;
            ring.style.height = `${Math.round(height)}px`;

            // Smart card placement so it never overlaps the spotlighted element or clips off-screen
            card.style.left = '';
            card.style.top = '';
            card.style.bottom = '';
            card.style.transform = '';

            const targetCenterY = r.top + r.height / 2;
            const spaceBelow = vh - (top + height);
            const spaceAbove = top;
            const cardWidth = Math.min(370, vw - 24);
            let cardLeft = Math.round(r.left + r.width / 2 - cardWidth / 2);
            cardLeft = Math.max(12, Math.min(vw - cardWidth - 12, cardLeft));

            card.style.width = `${cardWidth}px`;
            card.style.left = `${cardLeft}px`;

            if (targetCenterY < vh * 0.45 && spaceBelow >= 210) {
                card.style.top = `${Math.min(vh - 210, Math.round(top + height + 14))}px`;
            } else if (spaceAbove >= 210) {
                card.style.bottom = `${Math.min(vh - 210, Math.round(vh - top + 14))}px`;
            } else {
                card.style.top = `${Math.max(16, Math.round((vh - 220) / 2))}px`;
            }
        } else {
            ring.style.display = 'none';
            const cardWidth = Math.min(370, vw - 24);
            card.style.width = `${cardWidth}px`;
            card.style.left = `${Math.round((vw - cardWidth) / 2)}px`;
            card.style.top = `${Math.max(24, Math.round((vh - 240) / 2))}px`;
            card.style.bottom = '';
        }
    }

    function renderSpotlightStep() {
        const step = TOUR_STEPS[tourIdx];
        if (!step) return;
        const badge = document.getElementById('spotlight-step-badge');
        const icon = document.getElementById('spotlight-icon');
        const title = document.getElementById('spotlight-title');
        const desc = document.getElementById('spotlight-desc');
        const dots = document.getElementById('spotlight-dots');
        const prevBtn = document.getElementById('btn-spotlight-prev');
        const nextBtn = document.getElementById('btn-spotlight-next');

        if (badge) badge.textContent = `STEP ${tourIdx + 1} OF ${TOUR_STEPS.length}`;
        if (icon) icon.textContent = step.icon;
        if (title) title.textContent = step.title;
        if (desc) desc.textContent = step.desc;
        if (prevBtn) prevBtn.disabled = tourIdx === 0;
        if (nextBtn) nextBtn.textContent = tourIdx === TOUR_STEPS.length - 1 ? 'Done ✓' : 'Next ▶';

        if (dots) {
            dots.innerHTML = TOUR_STEPS.map((_, idx) =>
                `<button type="button" class="spotlight-dot ${idx === tourIdx ? 'active' : ''}" data-tour-dot="${idx}" aria-label="Step ${idx + 1}"></button>`
            ).join('');
            dots.querySelectorAll('[data-tour-dot]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    tourIdx = Number(btn.dataset.tourDot || 0);
                    renderSpotlightStep();
                });
            });
        }
        requestAnimationFrame(positionSpotlightStep);
    }

    function startSpotlightTour(startIndex = 0) {
        hideSettingsIfOpen();
        document.getElementById('help-guide-modal')?.classList.add('hidden');
        document.getElementById('tutorial-modal')?.classList.add('hidden');
        document.getElementById('where-to-modal')?.classList.add('hidden');
        document.getElementById('ctx-tip-banner')?.classList.add('hidden');

        // Ensure Cyber Cockpit is visible so HUD targets exist
        document.body.classList.add('cyber-cockpit-on');
        document.body.classList.remove('all-clear-pure', 'text-only-mode');

        tourIdx = Math.max(0, Math.min(TOUR_STEPS.length - 1, Number(startIndex) || 0));
        tourActive = true;
        document.getElementById('spotlight-tour')?.classList.remove('hidden');
        renderSpotlightStep();
    }

    function closeSpotlightTour(markDone = true) {
        tourActive = false;
        document.getElementById('spotlight-tour')?.classList.add('hidden');
        if (markDone) {
            try {
                localStorage.setItem(LS_TOUR_DONE, '1');
            } catch (_) {}
        }
    }

    /* ========================================================================
     * 2. SMART CONTEXTUAL FEATURE TIPS
     * ======================================================================== */
    function showContextualTip(key, force = false) {
        const tip = CONTEXTUAL_TIPS[key];
        if (!tip || tourActive) return;
        const seen = getSeenTips();
        if (!force && seen[key]) return;

        const banner = document.getElementById('ctx-tip-banner');
        const icoEl = document.getElementById('ctx-tip-ico');
        const titleEl = document.getElementById('ctx-tip-title');
        const textEl = document.getElementById('ctx-tip-text');
        if (!banner || !titleEl || !textEl) return;

        if (icoEl) icoEl.textContent = tip.ico;
        titleEl.textContent = `Tip: ${tip.title}`;
        textEl.textContent = tip.text;
        banner.dataset.tipKey = key;
        banner.classList.remove('hidden');
        markTipSeen(key);

        clearTimeout(ctxTipTimer);
        ctxTipTimer = setTimeout(() => {
            banner.classList.add('hidden');
        }, 7200);
    }

    function resetContextualTips() {
        try {
            localStorage.removeItem(LS_CTX_TIPS);
            localStorage.removeItem(LS_TOUR_DONE);
        } catch (_) {}
        showMiniToast('💡 Contextual tips & onboarding tour reset!');
    }

    /* ========================================================================
     * 3. SHARE VOLTNAV 3D APP (TEMPLATES + NATIVE ANDROID SHARE SHEET)
     * ======================================================================== */
    function applyShareTemplate(key) {
        const msgEl = document.getElementById('share-app-message');
        if (msgEl) msgEl.value = SHARE_TEMPLATES[key] || SHARE_TEMPLATES.ev;
        document.querySelectorAll('#share-template-chips [data-share-tpl]').forEach((btn) => {
            const active = btn.dataset.shareTpl === key;
            btn.classList.toggle('active', active);
            btn.classList.toggle('pill-btn-cyan', active);
        });
    }

    function openShareAppModal() {
        hideSettingsIfOpen();
        document.getElementById('help-guide-modal')?.classList.add('hidden');
        applyShareTemplate('ev');
        document.getElementById('share-app-modal')?.classList.remove('hidden');
    }

    async function triggerNativeShareApp() {
        const msgEl = document.getElementById('share-app-message');
        const message = (msgEl?.value || SHARE_TEMPLATES.ev).trim();
        const title = 'VoltNav 3D — Cyber-Neon EV Virtual Map';

        if (window.VoltNavAndroidBridge?.shareApp) {
            window.VoltNavAndroidBridge.shareApp(title, message);
            showMiniToast('📤 Opening Android Share Sheet...');
            return;
        }
        if (window.VoltNavAndroidBridge?.shareText) {
            window.VoltNavAndroidBridge.shareText(title, message);
            showMiniToast('📤 Opening Android Share Sheet...');
            return;
        }
        if (navigator.share) {
            try {
                await navigator.share({ title, text: message, url: PLAY_STORE_URL });
                showMiniToast('✅ Shared VoltNav 3D!');
                return;
            } catch (_) {}
        }
        await copyTextFallback(message, '📋 Share message copied! Paste anywhere to invite friends.');
    }

    async function copyTextFallback(text, successMsg) {
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);
                showMiniToast(successMsg);
                return true;
            }
        } catch (_) {}
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
            document.execCommand('copy');
            showMiniToast(successMsg);
        } catch (_) {}
        ta.remove();
        return true;
    }

    /* ========================================================================
     * 4. RATE YOUR APP (GOOGLE PLAY IN-APP REVIEW + TIMELY PROMPT)
     * ======================================================================== */
    function launchPlayStoreRating(fromPrompt = false) {
        try {
            localStorage.setItem(LS_RATED, '1');
        } catch (_) {}
        document.getElementById('rate-prompt-modal')?.classList.add('hidden');
        if (window.VoltNavAndroidBridge?.requestInAppReview) {
            window.VoltNavAndroidBridge.requestInAppReview(true);
            showMiniToast('⭐ Thank you for rating VoltNav 3D!');
            return;
        }
        if (window.VoltNavAndroidBridge?.openPlayStore) {
            window.VoltNavAndroidBridge.openPlayStore();
            return;
        }
        window.open(PLAY_STORE_URL, '_blank', 'noopener,noreferrer');
        if (!fromPrompt) showMiniToast('⭐ Opening VoltNav 3D on Google Play...');
    }

    function updateStarPicker(containerId, attrName, value) {
        document.querySelectorAll(`#${containerId} [${attrName}]`).forEach((btn) => {
            const v = Number(btn.getAttribute(attrName) || 0);
            btn.classList.toggle('active', v <= value);
        });
    }

    function openRatePromptModal() {
        selectedRateStars = 5;
        updateStarPicker('rate-prompt-stars', 'data-rstar', 5);
        const cta = document.getElementById('btn-rate-prompt-now');
        if (cta) cta.textContent = '⭐ Rate on Google Play';
        document.getElementById('rate-prompt-modal')?.classList.remove('hidden');
    }

    function maybeShowTimelyRatePrompt(reason = 'session') {
        if (ratePromptChecked || tourActive) return;
        try {
            if (localStorage.getItem(LS_RATED) === '1') return;
            if (localStorage.getItem(LS_RATE_NEVER) === '1') return;
            const snoozeUntil = Number(localStorage.getItem(LS_RATE_SNOOZE) || 0);
            if (snoozeUntil > Date.now()) return;
        } catch (_) {}

        // Never interrupt if another modal or safety disclaimer is currently open
        const busyModal = document.querySelector(
            '.modal-backdrop:not(.hidden), .disclaimer-backdrop:not(.hidden)'
        );
        if (busyModal) return;

        // Only prompt when parked (speed === 0) so we never distract an active driver
        const speedText = document.getElementById('cyber-speed-val')?.textContent?.trim();
        if (speedText && Number(speedText) > 2) return;

        const sessions = Number(localStorage.getItem(LS_SESSIONS) || 1);
        if (reason === 'milestone' || sessions >= 3) {
            ratePromptChecked = true;
            openRatePromptModal();
        }
    }

    /* ========================================================================
     * 5. IN-APP FEEDBACK & SUGGESTIONS MODAL
     * ======================================================================== */
    function openFeedbackModal(prefillStars = 5, prefillCat = 'Feature Idea') {
        hideSettingsIfOpen();
        document.getElementById('help-guide-modal')?.classList.add('hidden');
        document.getElementById('rate-prompt-modal')?.classList.add('hidden');
        selectedFbStars = prefillStars;
        selectedFbCategory = prefillCat;
        updateStarPicker('feedback-stars', 'data-star', selectedFbStars);
        document.querySelectorAll('#feedback-cat-group [data-fb-cat]').forEach((btn) => {
            const active = btn.dataset.fbCat === selectedFbCategory;
            btn.classList.toggle('active', active);
            btn.classList.toggle('pill-btn-cyan', active);
        });
        document.getElementById('feedback-modal')?.classList.remove('hidden');
    }

    function submitFeedback() {
        const msgEl = document.getElementById('feedback-message');
        const message = (msgEl?.value || '').trim();
        if (!message) {
            showMiniToast('✏️ Please enter your suggestion or feedback first.');
            msgEl?.focus();
            return;
        }

        const vp = window.VoltNavViewport?.getProfile?.();
        const deviceInfo = vp
            ? `${vp.label} (${vp.orientation}, ${vp.width}x${vp.height})`
            : `${window.innerWidth}x${window.innerHeight}`;

        if (window.VoltNavAndroidBridge?.sendFeedback) {
            window.VoltNavAndroidBridge.sendFeedback(
                selectedFbCategory,
                selectedFbStars,
                message,
                deviceInfo
            );
            document.getElementById('feedback-modal')?.classList.add('hidden');
            if (msgEl) msgEl.value = '';
            showMiniToast('💙 Thank you! Opening your mail/share app to send feedback.');
            return;
        }

        const subject = encodeURIComponent(`[VoltNav 3D v2.10.0] ${selectedFbCategory} (${selectedFbStars}/5★)`);
        const body = encodeURIComponent(
            `Category: ${selectedFbCategory}\nRating: ${selectedFbStars}/5\nViewport: ${deviceInfo}\n\n${message}`
        );
        window.location.href = `mailto:jgytec.support@gmail.com?subject=${subject}&body=${body}`;
        document.getElementById('feedback-modal')?.classList.add('hidden');
        if (msgEl) msgEl.value = '';
        showMiniToast('💙 Thank you for helping improve VoltNav 3D!');
    }

    /* ========================================================================
     * 6. HELP CENTER & EVENT WIRING
     * ======================================================================== */
    function openHelpCenterModal() {
        hideSettingsIfOpen();
        document.getElementById('help-guide-modal')?.classList.remove('hidden');
    }

    function bindGrowthEvents() {
        // Increment session counter for timely rating prompts
        try {
            const sessions = Number(localStorage.getItem(LS_SESSIONS) || 0) + 1;
            localStorage.setItem(LS_SESSIONS, String(sessions));
        } catch (_) {}

        // Update version badge from native bridge when running inside Android app
        const verEl = document.getElementById('settings-version-badge');
        if (verEl && window.VoltNavAndroidBridge?.getAppVersion) {
            try {
                const v = window.VoltNavAndroidBridge.getAppVersion();
                if (v) verEl.textContent = `⚡ VoltNav 3D v${v} • All Devices`;
            } catch (_) {}
        }

        // Settings buttons
        document.getElementById('btn-start-spotlight-tour')?.addEventListener('click', () => startSpotlightTour(0));
        document.getElementById('btn-open-help-center')?.addEventListener('click', openHelpCenterModal);
        document.getElementById('btn-settings-share-app')?.addEventListener('click', openShareAppModal);
        document.getElementById('btn-settings-rate-app')?.addEventListener('click', () => launchPlayStoreRating(false));
        document.getElementById('btn-settings-feedback')?.addEventListener('click', () => openFeedbackModal(5, 'Feature Idea'));
        document.getElementById('btn-reset-contextual-tips')?.addEventListener('click', resetContextualTips);

        // Help Center modal actions
        document.getElementById('btn-close-help-guide')?.addEventListener('click', () => {
            document.getElementById('help-guide-modal')?.classList.add('hidden');
        });
        document.getElementById('help-guide-modal')?.addEventListener('click', (e) => {
            if (e.target.id === 'help-guide-modal') e.target.classList.add('hidden');
        });
        document.getElementById('btn-help-launch-tour')?.addEventListener('click', () => startSpotlightTour(0));
        document.getElementById('btn-help-launch-slides')?.addEventListener('click', () => {
            document.getElementById('help-guide-modal')?.classList.add('hidden');
            window.VoltNavApi?.openTutorial?.(0);
        });
        document.getElementById('btn-help-open-share')?.addEventListener('click', openShareAppModal);
        document.getElementById('btn-help-open-rate')?.addEventListener('click', () => launchPlayStoreRating(false));
        document.getElementById('btn-help-open-feedback')?.addEventListener('click', () => openFeedbackModal(5, 'Feature Idea'));

        // Spotlight tour controls
        document.getElementById('btn-spotlight-skip')?.addEventListener('click', () => closeSpotlightTour(true));
        document.getElementById('btn-spotlight-prev')?.addEventListener('click', () => {
            if (tourIdx > 0) {
                tourIdx--;
                renderSpotlightStep();
            }
        });
        document.getElementById('btn-spotlight-next')?.addEventListener('click', () => {
            if (tourIdx < TOUR_STEPS.length - 1) {
                tourIdx++;
                renderSpotlightStep();
            } else {
                closeSpotlightTour(true);
                showMiniToast('🚀 Tour complete! Replay anytime in Settings → Help & Guide.');
            }
        });
        document.getElementById('btn-spotlight-try')?.addEventListener('click', () => {
            const action = TOUR_STEPS[tourIdx]?.tryAction;
            closeSpotlightTour(true);
            if (typeof action === 'function') {
                setTimeout(action, 120);
            }
        });

        // Contextual tip dismiss
        document.getElementById('btn-ctx-tip-ok')?.addEventListener('click', () => {
            document.getElementById('ctx-tip-banner')?.classList.add('hidden');
            clearTimeout(ctxTipTimer);
        });

        // Share App modal controls
        document.getElementById('btn-close-share-app')?.addEventListener('click', () => {
            document.getElementById('share-app-modal')?.classList.add('hidden');
        });
        document.getElementById('share-app-modal')?.addEventListener('click', (e) => {
            if (e.target.id === 'share-app-modal') e.target.classList.add('hidden');
        });
        document.querySelectorAll('#share-template-chips [data-share-tpl]').forEach((btn) => {
            btn.addEventListener('click', () => applyShareTemplate(btn.dataset.shareTpl));
        });
        document.getElementById('btn-share-app-send')?.addEventListener('click', triggerNativeShareApp);
        document.getElementById('btn-share-app-copy')?.addEventListener('click', () => {
            const msg = (document.getElementById('share-app-message')?.value || SHARE_TEMPLATES.ev).trim();
            copyTextFallback(msg, '📋 Promotional message & Play Store link copied!');
        });

        // Feedback modal controls
        document.getElementById('btn-close-feedback')?.addEventListener('click', () => {
            document.getElementById('feedback-modal')?.classList.add('hidden');
        });
        document.getElementById('btn-feedback-cancel')?.addEventListener('click', () => {
            document.getElementById('feedback-modal')?.classList.add('hidden');
        });
        document.getElementById('feedback-modal')?.addEventListener('click', (e) => {
            if (e.target.id === 'feedback-modal') e.target.classList.add('hidden');
        });
        document.querySelectorAll('#feedback-cat-group [data-fb-cat]').forEach((btn) => {
            btn.addEventListener('click', () => {
                selectedFbCategory = btn.dataset.fbCat || 'Feature Idea';
                document.querySelectorAll('#feedback-cat-group [data-fb-cat]').forEach((b) => {
                    const active = b === btn;
                    b.classList.toggle('active', active);
                    b.classList.toggle('pill-btn-cyan', active);
                });
            });
        });
        document.querySelectorAll('#feedback-stars [data-star]').forEach((btn) => {
            btn.addEventListener('click', () => {
                selectedFbStars = Number(btn.dataset.star || 5);
                updateStarPicker('feedback-stars', 'data-star', selectedFbStars);
            });
        });
        document.getElementById('btn-feedback-submit')?.addEventListener('click', submitFeedback);

        // Timely Rate Prompt modal controls
        document.querySelectorAll('#rate-prompt-stars [data-rstar]').forEach((btn) => {
            btn.addEventListener('click', () => {
                selectedRateStars = Number(btn.dataset.rstar || 5);
                updateStarPicker('rate-prompt-stars', 'data-rstar', selectedRateStars);
                const cta = document.getElementById('btn-rate-prompt-now');
                if (cta) {
                    cta.textContent = selectedRateStars >= 4
                        ? '⭐ Rate on Google Play'
                        : '💬 Tell Us How to Improve';
                }
            });
        });
        document.getElementById('btn-rate-prompt-now')?.addEventListener('click', () => {
            if (selectedRateStars >= 4) {
                launchPlayStoreRating(true);
            } else {
                openFeedbackModal(selectedRateStars, 'UI & Usability');
            }
        });
        document.getElementById('btn-rate-prompt-later')?.addEventListener('click', () => {
            try {
                localStorage.setItem(LS_RATE_SNOOZE, String(Date.now() + 7 * 24 * 3600 * 1000));
            } catch (_) {}
            document.getElementById('rate-prompt-modal')?.classList.add('hidden');
        });
        document.getElementById('btn-rate-prompt-never')?.addEventListener('click', () => {
            try {
                localStorage.setItem(LS_RATE_NEVER, '1');
            } catch (_) {}
            document.getElementById('rate-prompt-modal')?.classList.add('hidden');
        });

        // Wire Contextual Tips when users first visit core cockpit features
        const tipBindings = [
            ['dock-app-report', 'report'],
            ['btn-cyber-radar', 'report'],
            ['dock-app-rider', 'rider'],
            ['dock-app-ev', 'ev'],
            ['dock-app-grok', 'grok'],
            ['dock-app-seasons', 'seasons'],
            ['dock-app-nav', 'nav']
        ];
        tipBindings.forEach(([id, tipKey]) => {
            document.getElementById(id)?.addEventListener('click', () => {
                setTimeout(() => showContextualTip(tipKey), 380);
            });
        });

        // Auto-launch Dynamic Live-HUD Walkthrough for brand-new users right after accepting the Safety Disclaimer
        document.getElementById('btn-accept-disclaimer')?.addEventListener('click', () => {
            let tourDone = false;
            try {
                tourDone = localStorage.getItem(LS_TOUR_DONE) === '1';
            } catch (_) {}
            if (!tourDone) {
                setTimeout(() => startSpotlightTour(0), 420);
            }
        });

        // Re-align spotlight cutout smoothly on orientation / foldable / window resize
        window.addEventListener('resize', () => {
            if (tourActive) requestAnimationFrame(positionSpotlightStep);
        }, { passive: true });

        // Chain into Android native Back handler so Back dismisses tour/growth modals cleanly
        const prevNativeBack = window.VoltNavNativeBack;
        window.VoltNavNativeBack = function handleGrowthAndAppBack() {
            if (closeAllGrowthModals()) return true;
            return typeof prevNativeBack === 'function' ? Boolean(prevNativeBack()) : false;
        };

        // Schedule polite timely rating check after 55 seconds of active app use (session >= 3)
        setTimeout(() => maybeShowTimelyRatePrompt('session'), 55000);
    }

    window.VoltNavGrowth = {
        startTour: startSpotlightTour,
        closeTour: closeSpotlightTour,
        showTip: showContextualTip,
        resetTips: resetContextualTips,
        openHelp: openHelpCenterModal,
        openShare: openShareAppModal,
        openRate: () => launchPlayStoreRating(false),
        openRatePrompt: openRatePromptModal,
        openFeedback: openFeedbackModal,
        triggerMilestonePrompt: () => maybeShowTimelyRatePrompt('milestone')
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bindGrowthEvents);
    } else {
        bindGrowthEvents();
    }
})();
