/* ============================================================================
 * VoltNav 3D — Procedural Web Audio Sound Effects & Seasonal Ambience Engine
 * Zero external audio assets • Instant low-latency offline playback
 * Features:
 *  - 3D Car Toy SFX: Dual-tone EV Horn, Fidget Spinner Whoosh, EV Turbo Rev
 *    whine, Car Hop Boing, Paint/Mod Pop, Relay Click
 *  - Cockpit SFX: Drawer Slide Swoosh, Nav Route Chime, Wrong-Turn Alert,
 *    Success/Waypoint Ping
 *  - Live Seasonal Soundscapes: Snow Wind, Rain Patter, Storm + Synchronized
 *    Rolling Thunder, Fall Breeze, Christmas Chimes, Halloween Spooky Drone,
 *    Spring Wind Chimes
 * ============================================================================ */
(() => {
    'use strict';

    const AudioCtx = window.AudioContext || window.webkitAudioContext;

    let ctx = null;
    let masterGain = null;
    let noiseBuffer = null;

    let enabled = localStorage.getItem('mtvm_sfx_enabled') !== 'false';
    let ambienceEnabled = localStorage.getItem('mtvm_sfx_ambience') !== 'false';
    let volume = Math.min(1, Math.max(0, Number(localStorage.getItem('mtvm_sfx_volume') ?? 0.65)));

    // Continuous seasonal ambience nodes
    let activeSeason = 'off';
    let ambienceNodes = [];
    let ambienceTimer = null;

    function ensureContext() {
        if (!AudioCtx) return null;
        if (!ctx) {
            try {
                ctx = new AudioCtx();
                masterGain = ctx.createGain();
                masterGain.gain.value = enabled ? volume : 0;
                masterGain.connect(ctx.destination);
                noiseBuffer = buildNoiseBuffer(ctx, 2.5);
            } catch (_) {
                return null;
            }
        }
        if (ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
        }
        return ctx;
    }

    function buildNoiseBuffer(audioCtx, durationSec) {
        const len = Math.floor(audioCtx.sampleRate * durationSec);
        const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
        const data = buf.getChannelData(0);
        // Smooth pink-ish filtered noise for natural rain, wind & thunder
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < len; i++) {
            const white = Math.random() * 2 - 1;
            b0 = 0.99886 * b0 + white * 0.0555179;
            b1 = 0.99332 * b1 + white * 0.0750759;
            b2 = 0.96900 * b2 + white * 0.1538520;
            b3 = 0.86650 * b3 + white * 0.3104856;
            b4 = 0.55000 * b4 + white * 0.5329522;
            b5 = -0.7616 * b5 - white * 0.0168980;
            data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11));
            b6 = white * 0.115926;
        }
        return buf;
    }

    function unlockOnGesture() {
        const c = ensureContext();
        if (c && enabled && ambienceEnabled && activeSeason !== 'off' && ambienceNodes.length === 0) {
            startSeasonAmbience(activeSeason);
        }
    }

    ['pointerdown', 'touchstart', 'keydown'].forEach((ev) => {
        window.addEventListener(ev, unlockOnGesture, { passive: true, once: false });
    });

    function canPlay() {
        if (!enabled) return false;
        const c = ensureContext();
        return Boolean(c && masterGain);
    }

    /* ------------------------------------------------------------------------
     * 1. 3D CAR TOY SOUND EFFECTS
     * ------------------------------------------------------------------------ */
    // Realistic dual-tone friendly EV Horn (beep-beep!)
    function playHorn(doubleHonk = true) {
        if (!canPlay()) return;
        const now = ctx.currentTime;
        const blasts = doubleHonk ? [[0, 0.13], [0.18, 0.16]] : [[0, 0.22]];
        blasts.forEach(([offset, dur]) => {
            const t0 = now + offset;
            const g = ctx.createGain();
            g.gain.setValueAtTime(0.0001, t0);
            g.gain.linearRampToValueAtTime(0.24, t0 + 0.018);
            g.gain.setValueAtTime(0.22, t0 + dur - 0.03);
            g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

            const filter = ctx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(1450, t0);

            g.connect(filter);
            filter.connect(masterGain);

            [400, 500].forEach((freq) => {
                const osc = ctx.createOscillator();
                osc.type = 'sawtooth';
                osc.frequency.setValueAtTime(freq, t0);
                osc.connect(g);
                osc.start(t0);
                osc.stop(t0 + dur + 0.02);
            });
        });
    }

    // Playful car hop boing + quick sparkle
    function playHop() {
        if (!canPlay()) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(210, now);
        osc.frequency.exponentialRampToValueAtTime(520, now + 0.14);
        osc.frequency.exponentialRampToValueAtTime(340, now + 0.26);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.22, now + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
        osc.connect(g);
        g.connect(masterGain);
        osc.start(now);
        osc.stop(now + 0.30);
    }

    // Fidget spinner kinetic air-whoosh + magnetic bearing hum
    function playSpinWhoosh(strength = 1.0) {
        if (!canPlay() || !noiseBuffer) return;
        const now = ctx.currentTime;
        const dur = 0.55;
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer;

        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.value = 3.2;
        bp.frequency.setValueAtTime(280, now);
        bp.frequency.exponentialRampToValueAtTime(1180 * Math.min(1.4, Math.max(0.7, strength)), now + 0.18);
        bp.frequency.exponentialRampToValueAtTime(320, now + dur);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.28 * Math.min(1.2, strength), now + 0.06);
        g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

        src.connect(bp);
        bp.connect(g);
        g.connect(masterGain);
        src.start(now);
        src.stop(now + dur + 0.02);

        // Subtle futuristic magnetic rotor shimmer
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(240, now);
        osc.frequency.exponentialRampToValueAtTime(620, now + 0.22);
        osc.frequency.exponentialRampToValueAtTime(260, now + 0.52);
        og.gain.setValueAtTime(0.0001, now);
        og.gain.linearRampToValueAtTime(0.09, now + 0.05);
        og.gain.exponentialRampToValueAtTime(0.0001, now + 0.54);
        osc.connect(og);
        og.connect(masterGain);
        osc.start(now);
        osc.stop(now + 0.56);
    }

    // Dual-motor EV Turbo Boost acceleration whine + sub thrust!
    function playTurboRev() {
        if (!canPlay()) return;
        const now = ctx.currentTime;
        const dur = 1.95;

        // Primary futuristic EV inverter harmonic sweep
        [1, 2.01].forEach((mult, idx) => {
            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            osc.type = idx === 0 ? 'sawtooth' : 'sine';
            osc.frequency.setValueAtTime(135 * mult, now);
            osc.frequency.exponentialRampToValueAtTime(560 * mult, now + 0.92);
            osc.frequency.exponentialRampToValueAtTime(195 * mult, now + dur);

            const lp = ctx.createBiquadFilter();
            lp.type = 'lowpass';
            lp.frequency.setValueAtTime(600, now);
            lp.frequency.exponentialRampToValueAtTime(2600, now + 0.88);
            lp.frequency.exponentialRampToValueAtTime(500, now + dur);

            g.gain.setValueAtTime(0.0001, now);
            g.gain.linearRampToValueAtTime(idx === 0 ? 0.14 : 0.09, now + 0.16);
            g.gain.setValueAtTime(idx === 0 ? 0.16 : 0.11, now + 0.92);
            g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

            osc.connect(lp);
            lp.connect(g);
            g.connect(masterGain);
            osc.start(now);
            osc.stop(now + dur + 0.04);
        });

        // Sub-bass torque punch
        const sub = ctx.createOscillator();
        const sg = ctx.createGain();
        sub.type = 'triangle';
        sub.frequency.setValueAtTime(58, now);
        sub.frequency.exponentialRampToValueAtTime(118, now + 0.85);
        sub.frequency.exponentialRampToValueAtTime(52, now + dur);
        sg.gain.setValueAtTime(0.0001, now);
        sg.gain.linearRampToValueAtTime(0.24, now + 0.12);
        sg.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        sub.connect(sg);
        sg.connect(masterGain);
        sub.start(now);
        sub.stop(now + dur + 0.04);

        // Aero wind rush
        if (noiseBuffer) {
            const ns = ctx.createBufferSource();
            ns.buffer = noiseBuffer;
            const nf = ctx.createBiquadFilter();
            nf.type = 'bandpass';
            nf.frequency.setValueAtTime(320, now);
            nf.frequency.exponentialRampToValueAtTime(1600, now + 0.95);
            nf.frequency.exponentialRampToValueAtTime(360, now + dur);
            const ng = ctx.createGain();
            ng.gain.setValueAtTime(0.0001, now);
            ng.gain.linearRampToValueAtTime(0.16, now + 0.55);
            ng.gain.exponentialRampToValueAtTime(0.0001, now + dur);
            ns.connect(nf);
            nf.connect(ng);
            ng.connect(masterGain);
            ns.start(now);
            ns.stop(now + dur + 0.04);
        }
    }

    // Tactile glass bubble pop for paint/rim/underglow/topper swaps
    function playCustomizePop(pitchShift = 1.0) {
        if (!canPlay()) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(420 * pitchShift, now);
        osc.frequency.exponentialRampToValueAtTime(760 * pitchShift, now + 0.075);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.16, now + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
        osc.connect(g);
        g.connect(masterGain);
        osc.start(now);
        osc.stop(now + 0.10);
    }

    // Crisp automotive switch click
    function playUiTap() {
        if (!canPlay()) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(860, now);
        osc.frequency.exponentialRampToValueAtTime(320, now + 0.032);
        g.gain.setValueAtTime(0.12, now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);
        osc.connect(g);
        g.connect(masterGain);
        osc.start(now);
        osc.stop(now + 0.045);
    }

    // Crisp snow-cone / snow-shovel layer scoop crunch (throttled for smooth dragging)
    let lastSnowScoopMs = 0;
    function playSnowScoop(intensity = 1.0) {
        if (!canPlay() || !noiseBuffer) return;
        const nowMs = performance.now();
        if (nowMs - lastSnowScoopMs < 95) return;
        lastSnowScoopMs = nowMs;

        const now = ctx.currentTime;
        const clamped = Math.min(1.3, Math.max(0.45, Number(intensity) || 1.0));
        const dur = 0.135;

        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        const offset = Math.random() * 1.4;

        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.value = 1.65;
        bp.frequency.setValueAtTime(1050, now);
        bp.frequency.exponentialRampToValueAtTime(2550 * clamped, now + 0.055);
        bp.frequency.exponentialRampToValueAtTime(1350, now + dur);

        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(680, now);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.20 * clamped, now + 0.018);
        g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

        src.connect(bp);
        bp.connect(hp);
        hp.connect(g);
        g.connect(masterGain);
        src.start(now, offset, dur + 0.02);

        // Subtle icy snow-crystal shimmer
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1900 + Math.random() * 550, now);
        osc.frequency.exponentialRampToValueAtTime(1250, now + 0.07);
        og.gain.setValueAtTime(0.0001, now);
        og.gain.linearRampToValueAtTime(0.026 * clamped, now + 0.012);
        og.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
        osc.connect(og);
        og.connect(masterGain);
        osc.start(now);
        osc.stop(now + 0.085);
    }

    /* ------------------------------------------------------------------------
     * 2. COCKPIT & NAVIGATION SOUND EFFECTS
     * ------------------------------------------------------------------------ */
    function playDrawerSlide(opening = true) {
        if (!canPlay() || !noiseBuffer) return;
        const now = ctx.currentTime;
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        const f = ctx.createBiquadFilter();
        f.type = 'bandpass';
        f.Q.value = 2.0;
        f.frequency.setValueAtTime(opening ? 340 : 880, now);
        f.frequency.exponentialRampToValueAtTime(opening ? 980 : 300, now + 0.14);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.10, now + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

        src.connect(f);
        f.connect(g);
        g.connect(masterGain);
        src.start(now);
        src.stop(now + 0.18);
    }

    function playNavChime() {
        if (!canPlay()) return;
        const now = ctx.currentTime;
        [523.25, 659.25, 783.99].forEach((freq, i) => {
            const t = now + i * 0.085;
            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, t);
            g.gain.setValueAtTime(0.0001, t);
            g.gain.linearRampToValueAtTime(0.15, t + 0.015);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
            osc.connect(g);
            g.connect(masterGain);
            osc.start(t);
            osc.stop(t + 0.36);
        });
    }

    function playSuccessPing() {
        if (!canPlay()) return;
        const now = ctx.currentTime;
        [660, 990].forEach((freq, i) => {
            const t = now + i * 0.06;
            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, t);
            g.gain.setValueAtTime(0.0001, t);
            g.gain.linearRampToValueAtTime(0.14, t + 0.01);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
            osc.connect(g);
            g.connect(masterGain);
            osc.start(t);
            osc.stop(t + 0.24);
        });
    }

    function playWrongTurnAlarm() {
        if (!canPlay()) return;
        const now = ctx.currentTime;
        [0, 0.22].forEach((offset) => {
            const t = now + offset;
            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(340, t);
            osc.frequency.setValueAtTime(255, t + 0.09);
            const lp = ctx.createBiquadFilter();
            lp.type = 'lowpass';
            lp.frequency.value = 1100;
            g.gain.setValueAtTime(0.0001, t);
            g.gain.linearRampToValueAtTime(0.18, t + 0.015);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);
            osc.connect(lp);
            lp.connect(g);
            g.connect(masterGain);
            osc.start(t);
            osc.stop(t + 0.21);
        });
    }

    /* ------------------------------------------------------------------------
     * 3. SEASONAL & WEATHER AMBIENT SOUNDSCAPES + SYNCHRONIZED STORM THUNDER
     * ------------------------------------------------------------------------ */
    function playThunder() {
        if (!canPlay() || !ambienceEnabled || !noiseBuffer) return;
        const now = ctx.currentTime;
        // Sharp initial crack + deep rolling low-pass rumble
        const dur = 2.4;
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        src.loop = true;

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(420, now);
        lp.frequency.exponentialRampToValueAtTime(95, now + dur);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.42, now + 0.06);
        g.gain.exponentialRampToValueAtTime(0.16, now + 0.55);
        g.gain.linearRampToValueAtTime(0.24, now + 0.85);
        g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

        src.connect(lp);
        lp.connect(g);
        g.connect(masterGain);
        src.start(now);
        src.stop(now + dur + 0.05);
    }

    function playSparkleNote(freq, dur = 0.7, gainPeak = 0.075, type = 'sine') {
        if (!canPlay() || !ambienceEnabled) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(gainPeak, now + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        osc.connect(g);
        g.connect(masterGain);
        osc.start(now);
        osc.stop(now + dur + 0.03);
    }

    function stopSeasonAmbience() {
        if (ambienceTimer) {
            clearInterval(ambienceTimer);
            ambienceTimer = null;
        }
        ambienceNodes.forEach((n) => {
            try { n.stop?.(); } catch (_) {}
            try { n.disconnect?.(); } catch (_) {}
        });
        ambienceNodes = [];
    }

    function startSeasonAmbience(mode) {
        stopSeasonAmbience();
        if (!enabled || !ambienceEnabled || !mode || mode === 'off') return;
        if (!ctx || ctx.state === 'suspended') return; // Will auto-start on next user tap!
        if (!noiseBuffer) return;

        const now = ctx.currentTime;

        const makeNoiseBed = (filterType, freq, qVal, gainVal, lfoRate = 0, lfoDepth = 0) => {
            const src = ctx.createBufferSource();
            src.buffer = noiseBuffer;
            src.loop = true;

            const flt = ctx.createBiquadFilter();
            flt.type = filterType;
            flt.frequency.setValueAtTime(freq, now);
            if (qVal) flt.Q.value = qVal;

            const g = ctx.createGain();
            g.gain.setValueAtTime(0.0001, now);
            g.gain.linearRampToValueAtTime(gainVal, now + 0.65);

            src.connect(flt);
            flt.connect(g);
            g.connect(masterGain);
            src.start(now);
            ambienceNodes.push(src, flt, g);

            if (lfoRate > 0 && lfoDepth > 0) {
                const lfo = ctx.createOscillator();
                const lfoGain = ctx.createGain();
                lfo.frequency.value = lfoRate;
                lfoGain.gain.value = lfoDepth;
                lfo.connect(lfoGain);
                lfoGain.connect(flt.frequency);
                lfo.start(now);
                ambienceNodes.push(lfo, lfoGain);
            }
        };

        if (mode === 'rain') {
            makeNoiseBed('bandpass', 1550, 0.7, 0.14);
            makeNoiseBed('lowpass', 420, 0.5, 0.08);
        } else if (mode === 'storm') {
            makeNoiseBed('bandpass', 1200, 0.65, 0.20, 0.18, 280);
            makeNoiseBed('lowpass', 280, 0.6, 0.15);
        } else if (mode === 'snow') {
            makeNoiseBed('bandpass', 520, 2.2, 0.07, 0.14, 180);
            const notes = [1046.5, 1318.5, 1567.98, 2093];
            ambienceTimer = setInterval(() => {
                if (Math.random() < 0.55) {
                    playSparkleNote(notes[Math.floor(Math.random() * notes.length)], 0.9, 0.035, 'sine');
                }
            }, 2400);
        } else if (mode === 'christmas') {
            makeNoiseBed('bandpass', 480, 2.0, 0.055, 0.15, 120);
            // Gentle festive celesta / sleigh-bell arpeggio hints
            const holidayNotes = [659.25, 783.99, 1046.5, 1174.66, 1318.5, 1567.98];
            ambienceTimer = setInterval(() => {
                const n = holidayNotes[Math.floor(Math.random() * holidayNotes.length)];
                playSparkleNote(n, 0.85, 0.055, 'triangle');
                if (Math.random() < 0.4) {
                    setTimeout(() => playSparkleNote(n * 1.5, 0.5, 0.03, 'sine'), 140);
                }
            }, 1550);
        } else if (mode === 'fall') {
            makeNoiseBed('bandpass', 660, 1.4, 0.085, 0.22, 240);
        } else if (mode === 'halloween') {
            makeNoiseBed('bandpass', 360, 2.8, 0.09, 0.12, 140);
            // Eerie spooky minor drone
            const drone = ctx.createOscillator();
            const dg = ctx.createGain();
            drone.type = 'triangle';
            drone.frequency.setValueAtTime(110, now);
            dg.gain.setValueAtTime(0.0001, now);
            dg.gain.linearRampToValueAtTime(0.045, now + 0.8);
            drone.connect(dg);
            dg.connect(masterGain);
            drone.start(now);
            ambienceNodes.push(drone, dg);

            const spooky = [311.13, 293.66, 466.16, 220];
            ambienceTimer = setInterval(() => {
                if (Math.random() < 0.55) {
                    playSparkleNote(spooky[Math.floor(Math.random() * spooky.length)], 1.2, 0.04, 'sine');
                }
            }, 2600);
        } else if (mode === 'spring') {
            makeNoiseBed('bandpass', 780, 1.6, 0.045, 0.16, 160);
            const pentatonic = [587.33, 659.25, 783.99, 880, 1046.5, 1174.66];
            ambienceTimer = setInterval(() => {
                if (Math.random() < 0.6) {
                    playSparkleNote(pentatonic[Math.floor(Math.random() * pentatonic.length)], 0.95, 0.04, 'sine');
                }
            }, 1900);
        }
    }

    function setSeasonAmbience(mode) {
        activeSeason = mode || 'off';
        if (activeSeason === 'off') {
            stopSeasonAmbience();
        } else {
            ensureContext();
            startSeasonAmbience(activeSeason);
        }
    }

    function setEnabled(next) {
        enabled = Boolean(next);
        localStorage.setItem('mtvm_sfx_enabled', String(enabled));
        if (masterGain && ctx) {
            masterGain.gain.setTargetAtTime(enabled ? volume : 0, ctx.currentTime, 0.03);
        }
        if (!enabled) {
            stopSeasonAmbience();
        } else if (ambienceEnabled && activeSeason !== 'off') {
            ensureContext();
            startSeasonAmbience(activeSeason);
        }
        return enabled;
    }

    function setAmbienceEnabled(next) {
        ambienceEnabled = Boolean(next);
        localStorage.setItem('mtvm_sfx_ambience', String(ambienceEnabled));
        if (!ambienceEnabled) {
            stopSeasonAmbience();
        } else if (enabled && activeSeason !== 'off') {
            ensureContext();
            startSeasonAmbience(activeSeason);
        }
        return ambienceEnabled;
    }

    function setVolume(val) {
        volume = Math.min(1, Math.max(0, Number(val) || 0));
        localStorage.setItem('mtvm_sfx_volume', String(volume));
        if (masterGain && ctx && enabled) {
            masterGain.gain.setTargetAtTime(volume, ctx.currentTime, 0.03);
        }
        return volume;
    }

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
            stopSeasonAmbience();
        } else if (enabled && ambienceEnabled && activeSeason !== 'off') {
            startSeasonAmbience(activeSeason);
        }
    });

    window.VoltNavSfx = {
        playHorn,
        playHop,
        playSpinWhoosh,
        playTurboRev,
        playCustomizePop,
        playUiTap,
        playSnowScoop,
        playDrawerSlide,
        playNavChime,
        playSuccessPing,
        playWrongTurnAlarm,
        playThunder,
        setSeasonAmbience,
        setEnabled,
        setAmbienceEnabled,
        setVolume,
        isEnabled: () => enabled,
        isAmbienceEnabled: () => ambienceEnabled,
        getVolume: () => volume
    };
})();
