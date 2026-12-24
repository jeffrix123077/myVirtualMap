/* ============================================================================
 * VoltNav 3D — Seasonal & Weather Visual Effects + Driving-Time Accumulation
 * 60fps Canvas Engine (Non-blocking overlay over 3D Map & 3D Car Toy Spinner)
 *
 * Modes (ALL 7 support ground-sticking & driving-time full-screen stacking):
 *   off | snow | rain | storm | fall | christmas | halloween | spring
 *
 * How Accumulation Works:
 *   - Tracks active driving minutes strictly from live GPS vehicle movement.
 *   - Falling particles physically stick when they hit the rising ground contour.
 *   - Stack rises smoothly from 0% -> buries the 3D car (~55%) -> fills 100% screen!
 *   - Triggers milestone callbacks so VoltNav 3D auto-saves Driving Summary
 *     History Snapshots ready for sharing to Facebook & social apps.
 * ============================================================================ */
(() => {
    'use strict';

    const SEASON_MODES = {
        off:       { id: 'off',       icon: '☀️', label: 'Off / Clear',  desc: 'Clean unobstructed view',                    stackNoun: 'Clear' },
        snow:      { id: 'snow',      icon: '❄️', label: 'Snow',         desc: 'Snowflakes stick & stack up the screen',     stackNoun: 'Snowdrift' },
        rain:      { id: 'rain',      icon: '🌧️', label: 'Rainy',        desc: 'Raindrops pool & flood up the screen',       stackNoun: 'Rainwater' },
        storm:     { id: 'storm',     icon: '⛈️', label: 'Storm',        desc: 'Surging storm waves & forked lightning',     stackNoun: 'Storm Surge' },
        fall:      { id: 'fall',      icon: '🍂', label: 'Fall',         desc: 'Autumn leaves pile & stack up the screen',   stackNoun: 'Leaf Pile' },
        christmas: { id: 'christmas', icon: '🎄', label: 'Christmas',    desc: 'Snowdrift, ornaments & glowing fairy lights', stackNoun: 'Holiday Drift' },
        halloween: { id: 'halloween', icon: '🎃', label: 'Halloween',    desc: 'Haunted mist, bats & stacked pumpkins',      stackNoun: 'Spooky Tide' },
        spring:    { id: 'spring',    icon: '🌸', label: 'Spring',       desc: 'Cherry blossom petals blanket the screen',   stackNoun: 'Petal Drift' }
    };

    const INTENSITY_MULT = { light: 0.55, medium: 1.0, heavy: 1.55 };
    const VALID_GOAL_MINS = [1, 5, 15, 30, 60];
    const GROUND_BINS = 72;

    function createSeasonFxController(canvas, options = {}) {
        const ctx = canvas.getContext('2d');
        const getDriveTelemetry = typeof options.getDriveTelemetry === 'function'
            ? options.getDriveTelemetry
            : () => ({ isDriving: false, speedMps: 0 });
        const onAccumulationUpdate = typeof options.onAccumulationUpdate === 'function'
            ? options.onAccumulationUpdate
            : null;
        const onCarBuried = typeof options.onCarBuried === 'function'
            ? options.onCarBuried
            : null;
        const onFullScreenReached = typeof options.onFullScreenReached === 'function'
            ? options.onFullScreenReached
            : null;

        let mode = localStorage.getItem('mtvm_season_fx') || 'off';
        if (!SEASON_MODES[mode]) mode = 'off';

        let intensity = localStorage.getItem('mtvm_season_intensity') || 'medium';
        if (!INTENSITY_MULT[intensity]) intensity = 'medium';

        let accumulateEnabled = localStorage.getItem('mtvm_season_accum_enabled') !== 'false';
        // Strictly stack ONLY while driving — always stops when parked or not moving
        let driveOnlyStacking = true;
        let fillGoalMinutes = Number(localStorage.getItem('mtvm_season_accum_goal_min') || 15);
        if (!VALID_GOAL_MINS.includes(fillGoalMinutes)) fillGoalMinutes = 15;

        let drivingSeconds = Math.max(0, Number(localStorage.getItem('mtvm_season_accum_secs') || 0));
        let displayedFillRatio = Math.min(1, drivingSeconds / (fillGoalMinutes * 60));
        let carBuriedNotified = displayedFillRatio >= 0.56;
        let fullScreenNotified = displayedFillRatio >= 0.995;

        let rafId = null;
        let running = false;
        let width = 0;
        let height = 0;
        let lastTs = performance.now();
        let lastPersistTs = 0;
        let lastUiEmitTs = 0;
        let lastIsDriving = false;

        let particles = [];
        let splashes = [];
        let bats = [];
        let lightningAlpha = 0;
        let lightningBolt = null;
        let nextLightningMs = 2600;

        // Organic ground contour offsets (normalized wave + local particle impact bumps)
        let groundBins = new Float32Array(GROUND_BINS);
        let impactBumps = new Float32Array(GROUND_BINS);
        // Embedded/stuck objects rendered inside the rising accumulation mass
        let embeddedItems = [];
        // Fresh stick bursts right where particles touch the surface
        let stickFlashes = [];

        function rand(min, max) {
            return min + Math.random() * (max - min);
        }

        function computeTargetFillRatio() {
            if (!accumulateEnabled || mode === 'off') return 0;
            const goalSec = Math.max(30, fillGoalMinutes * 60);
            return Math.max(0, Math.min(1, drivingSeconds / goalSec));
        }

        function buildEmbeddedItems() {
            embeddedItems = [];
            if (mode === 'off') return;

            const count = (mode === 'fall' || mode === 'spring') ? 220
                : (mode === 'christmas' || mode === 'halloween') ? 95
                : (mode === 'snow') ? 130
                : 80; // rain / storm bubbles

            const leafCols = ['#f97316', '#ea580c', '#dc2626', '#eab308', '#d97706', '#b45309', '#f59e0b'];
            const petalCols = ['#fda4af', '#fbcfe8', '#f9a8d4', '#fff1f2', '#f472b6'];
            const ornamentCols = ['#ef4444', '#facc15', '#22c55e', '#38bdf8', '#f472b6', '#a855f7'];

            for (let i = 0; i < count; i++) {
                // nx: 0..1 across width, ny: 0..1 from bottom (0) to crest (1)
                const nx = Math.random();
                const ny = Math.pow(Math.random(), 0.85);
                const item = {
                    nx,
                    ny,
                    size: rand(5, 14),
                    rot: rand(0, Math.PI * 2),
                    phase: rand(0, Math.PI * 2),
                    alpha: rand(0.65, 0.98),
                    color: '#ffffff',
                    variant: Math.floor(Math.random() * 4)
                };
                if (mode === 'fall') {
                    item.color = leafCols[Math.floor(Math.random() * leafCols.length)];
                    item.size = rand(9, 19);
                } else if (mode === 'spring') {
                    item.color = petalCols[Math.floor(Math.random() * petalCols.length)];
                    item.size = rand(7, 15);
                } else if (mode === 'christmas') {
                    item.color = ornamentCols[Math.floor(Math.random() * ornamentCols.length)];
                    item.size = item.variant === 0 ? rand(6.5, 11.5) : rand(3.5, 7.5);
                } else if (mode === 'halloween') {
                    item.color = item.variant === 0 ? '#ff7b00' : (item.variant === 1 ? '#a855f7' : '#facc15');
                    item.size = item.variant === 0 ? rand(11, 20) : rand(4, 9);
                } else if (mode === 'snow') {
                    item.size = rand(2.2, 6.2);
                } else {
                    // rain / storm rising bubbles
                    item.size = rand(2.0, 5.5);
                    item.speed = rand(0.05, 0.16);
                }
                embeddedItems.push(item);
            }
        }

        function resetContour() {
            for (let i = 0; i < GROUND_BINS; i++) {
                const t = i / (GROUND_BINS - 1);
                // Natural gentle rolling hill/drift silhouette across width
                groundBins[i] =
                    Math.sin(t * Math.PI * 2.4 + 0.6) * 0.45 +
                    Math.cos(t * Math.PI * 5.2 - 0.8) * 0.28 +
                    Math.sin(t * Math.PI * 1.1) * 0.27;
                impactBumps[i] = 0;
            }
        }

        function getSurfaceYAt(x, timeSec) {
            if (!accumulateEnabled || displayedFillRatio <= 0.0005) {
                return height + 2;
            }
            const clampedX = Math.max(0, Math.min(width, x));
            const fIdx = (clampedX / Math.max(1, width)) * (GROUND_BINS - 1);
            const i0 = Math.floor(fIdx);
            const i1 = Math.min(GROUND_BINS - 1, i0 + 1);
            const frac = fIdx - i0;

            const contour = groundBins[i0] * (1 - frac) + groundBins[i1] * frac;
            const bump = impactBumps[i0] * (1 - frac) + impactBumps[i1] * frac;

            // Scale base height smoothly from thin ground carpet up to full 100% screen coverage
            const baseHeight = Math.max(
                drivingSeconds > 0.2 ? 6 : 0,
                displayedFillRatio * (height * 1.04)
            );
            // Taper wave amplitude near 0% and 100% so screen fills edge-to-edge cleanly
            const edgeTaper = Math.sin(Math.min(1, Math.max(0, displayedFillRatio)) * Math.PI);
            const isLiquid = mode === 'rain' || mode === 'storm';
            const isMist = mode === 'halloween';

            let dynamicWave = 0;
            if (isLiquid) {
                const waveAmp = (mode === 'storm' ? 18 : 9) * (0.35 + 0.65 * edgeTaper);
                const waveFreq = mode === 'storm' ? 4.4 : 2.6;
                dynamicWave =
                    Math.sin((clampedX / Math.max(1, width)) * Math.PI * 4.5 + timeSec * waveFreq) * waveAmp +
                    Math.cos((clampedX / Math.max(1, width)) * Math.PI * 8.0 - timeSec * (waveFreq * 1.35)) * (waveAmp * 0.42);
            } else if (isMist) {
                const mistAmp = 18 * (0.35 + 0.65 * edgeTaper);
                dynamicWave =
                    Math.sin((clampedX / Math.max(1, width)) * Math.PI * 3.5 + timeSec * 1.3) * mistAmp +
                    Math.cos((clampedX / Math.max(1, width)) * Math.PI * 6.5 - timeSec * 0.9) * (mistAmp * 0.45);
            } else {
                const driftAmp = 24 * (0.28 + 0.72 * edgeTaper);
                dynamicWave = contour * driftAmp;
            }

            const totalH = baseHeight + dynamicWave + bump;
            return Math.max(-24, Math.min(height + 2, height - totalH));
        }

        function registerParticleStick(x, y, color, radius) {
            if (!accumulateEnabled || mode === 'off') return;
            const idx = Math.max(0, Math.min(GROUND_BINS - 1, Math.round((x / Math.max(1, width)) * (GROUND_BINS - 1))));
            const isLiquid = mode === 'rain' || mode === 'storm';
            const bumpAmt = isLiquid ? 1.4 : 2.2;
            impactBumps[idx] = Math.min(26, impactBumps[idx] + bumpAmt);
            if (idx > 0) impactBumps[idx - 1] = Math.min(26, impactBumps[idx - 1] + bumpAmt * 0.55);
            if (idx < GROUND_BINS - 1) impactBumps[idx + 1] = Math.min(26, impactBumps[idx + 1] + bumpAmt * 0.55);

            if (stickFlashes.length < 38) {
                stickFlashes.push({
                    x,
                    y: Math.min(height - 2, Math.max(4, y)),
                    r: Math.max(2, radius || 3),
                    maxR: isLiquid ? rand(10, 22) : rand(5, 12),
                    alpha: isLiquid ? 0.55 : 0.75,
                    color: color || '#ffffff',
                    isLiquid
                });
            }
        }

        function resize() {
            const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
            width = window.innerWidth;
            height = window.innerHeight;
            canvas.width = Math.max(1, Math.floor(width * dpr));
            canvas.height = Math.max(1, Math.floor(height * dpr));
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }

        function spawnParticle(randomY = false) {
            const y = randomY ? rand(-20, height) : rand(-60, -10);
            const x = rand(-40, width + 40);

            if (mode === 'snow' || mode === 'christmas') {
                const isStar = mode === 'christmas' && Math.random() < 0.16;
                return {
                    kind: isStar ? 'star' : (Math.random() < 0.25 ? 'crystal' : 'flake'),
                    x, y,
                    r: isStar ? rand(3.5, 6.8) : rand(1.8, 5.4),
                    vy: rand(38, 118),
                    vx: rand(-14, 18),
                    swayAmp: rand(12, 42),
                    swayFreq: rand(0.7, 2.0),
                    phase: rand(0, Math.PI * 2),
                    rot: rand(0, Math.PI * 2),
                    vrot: rand(-1.4, 1.4),
                    alpha: rand(0.45, 0.95),
                    color: isStar
                        ? ['#ffd166', '#ff4d6d', '#4ade80', '#38bdf8'][Math.floor(Math.random() * 4)]
                        : '#ffffff'
                };
            }

            if (mode === 'rain' || mode === 'storm') {
                const heavy = mode === 'storm';
                return {
                    kind: 'rain',
                    x: rand(-120, width + 120),
                    y: randomY ? rand(0, height) : rand(-90, -10),
                    len: heavy ? rand(22, 44) : rand(14, 28),
                    vy: heavy ? rand(760, 1150) : rand(520, 820),
                    vx: heavy ? rand(-230, -140) : rand(-95, -45),
                    alpha: heavy ? rand(0.32, 0.72) : rand(0.24, 0.58),
                    w: heavy ? rand(1.2, 2.2) : rand(1.0, 1.6)
                };
            }

            if (mode === 'fall') {
                const colors = ['#f97316', '#ea580c', '#dc2626', '#eab308', '#d97706', '#b45309'];
                return {
                    kind: 'leaf',
                    x, y,
                    size: rand(7, 15),
                    vy: rand(44, 110),
                    vx: rand(-26, 36),
                    swayAmp: rand(22, 62),
                    swayFreq: rand(0.8, 2.2),
                    phase: rand(0, Math.PI * 2),
                    rot: rand(0, Math.PI * 2),
                    vrot: rand(-2.8, 2.8),
                    flip: rand(0, Math.PI * 2),
                    vflip: rand(1.8, 4.2),
                    alpha: rand(0.72, 0.96),
                    color: colors[Math.floor(Math.random() * colors.length)]
                };
            }

            if (mode === 'halloween') {
                const isEmber = Math.random() < 0.75;
                return {
                    kind: isEmber ? 'ember' : 'pumpkin-spark',
                    x, y: randomY ? rand(0, height) : (isEmber ? rand(-40, -10) : height + 20),
                    r: isEmber ? rand(2.2, 5.5) : rand(4.0, 7.5),
                    vy: isEmber ? rand(30, 88) : rand(-55, -22),
                    vx: rand(-22, 22),
                    swayAmp: rand(18, 48),
                    swayFreq: rand(0.7, 1.9),
                    phase: rand(0, Math.PI * 2),
                    alpha: rand(0.55, 0.95),
                    color: ['#ff7b00', '#a855f7', '#fb923c', '#facc15'][Math.floor(Math.random() * 4)]
                };
            }

            // Spring cherry blossoms
            return {
                kind: 'petal',
                x, y,
                size: rand(5.5, 11.5),
                vy: rand(34, 86),
                vx: rand(16, 48),
                swayAmp: rand(18, 46),
                swayFreq: rand(0.9, 2.2),
                phase: rand(0, Math.PI * 2),
                rot: rand(0, Math.PI * 2),
                vrot: rand(-2.2, 2.2),
                alpha: rand(0.62, 0.94),
                color: ['#fda4af', '#fbcfe8', '#f9a8d4', '#fff1f2'][Math.floor(Math.random() * 4)]
            };
        }

        function spawnBat(randomX = false) {
            const fromLeft = Math.random() < 0.5;
            return {
                x: randomX ? rand(0, width) : (fromLeft ? -50 : width + 50),
                y: rand(height * 0.08, height * 0.52),
                vx: (fromLeft ? 1 : -1) * rand(85, 190),
                vyBase: rand(-18, 18),
                scale: rand(0.65, 1.35),
                wingPhase: rand(0, Math.PI * 2),
                wingSpeed: rand(10, 16),
                alpha: rand(0.58, 0.88)
            };
        }

        function rebuildPool() {
            particles = [];
            splashes = [];
            bats = [];
            stickFlashes = [];
            lightningAlpha = 0;
            lightningBolt = null;
            if (mode === 'off') return;

            const mult = INTENSITY_MULT[intensity] || 1.0;
            const areaFactor = Math.min(1.5, Math.max(0.65, (width * height) / (1280 * 720)));
            const baseCounts = {
                snow: 95,
                rain: 125,
                storm: 175,
                fall: 58,
                christmas: 92,
                halloween: 64,
                spring: 72
            };
            const target = Math.max(18, Math.round((baseCounts[mode] || 75) * mult * areaFactor));
            for (let i = 0; i < target; i++) {
                particles.push(spawnParticle(true));
            }
            if (mode === 'halloween') {
                const batCount = Math.max(4, Math.round(7 * mult));
                for (let i = 0; i < batCount; i++) bats.push(spawnBat(true));
            }
            buildEmbeddedItems();
        }

        function createLightningBolt() {
            const pts = [];
            let x = rand(width * 0.14, width * 0.86);
            let y = 0;
            pts.push([x, y]);
            const segs = 10 + Math.floor(Math.random() * 6);
            const stepY = (height * rand(0.45, 0.78)) / segs;
            for (let i = 0; i < segs; i++) {
                x += rand(-42, 42);
                y += stepY;
                pts.push([x, y]);
            }
            const branchIdx = Math.floor(segs * 0.4);
            const branch = [pts[branchIdx]];
            let bx = pts[branchIdx][0], by = pts[branchIdx][1];
            for (let j = 0; j < 4; j++) {
                bx += rand(18, 48) * (Math.random() < 0.5 ? -1 : 1);
                by += stepY * 0.78;
                branch.push([bx, by]);
            }
            return { main: pts, branch };
        }

        function drawCrystalSnowflake(x, y, r, rot) {
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(rot);
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = Math.max(1, r * 0.22);
            ctx.beginPath();
            for (let i = 0; i < 6; i++) {
                const a = (i / 6) * Math.PI * 2;
                ctx.moveTo(0, 0);
                ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
            }
            ctx.stroke();
            ctx.restore();
        }

        function drawStarSparkle(x, y, r, rot, color) {
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(rot);
            ctx.fillStyle = color;
            ctx.beginPath();
            for (let i = 0; i < 4; i++) {
                const a = (i / 4) * Math.PI * 2;
                const aMid = a + Math.PI / 4;
                if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
                else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
                ctx.lineTo(Math.cos(aMid) * r * 0.34, Math.sin(aMid) * r * 0.34);
            }
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        }

        function drawLeafAt(x, y, size, rot, flipCos, color) {
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(rot);
            ctx.scale(1, Math.max(0.32, flipCos));
            ctx.fillStyle = color;
            const s = size;
            ctx.beginPath();
            ctx.moveTo(0, -s);
            ctx.quadraticCurveTo(s * 0.95, -s * 0.25, s * 0.35, s * 0.55);
            ctx.lineTo(0, s);
            ctx.lineTo(-s * 0.35, s * 0.55);
            ctx.quadraticCurveTo(-s * 0.95, -s * 0.25, 0, -s);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = 'rgba(255,245,220,0.32)';
            ctx.lineWidth = 0.9;
            ctx.beginPath();
            ctx.moveTo(0, -s * 0.72);
            ctx.lineTo(0, s * 0.85);
            ctx.stroke();
            ctx.restore();
        }

        function drawLeaf(p) {
            drawLeafAt(p.x, p.y, p.size, p.rot, Math.abs(Math.cos(p.flip)), p.color);
        }

        function drawPetalAt(x, y, size, rot, color) {
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(rot);
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.ellipse(0, 0, size, size * 0.52, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        function drawPetal(p) {
            drawPetalAt(p.x, p.y, p.size, p.rot, p.color);
        }

        function drawJackOLantern(x, y, r, rot, pulse) {
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(rot * 0.14);
            // Pumpkin body
            const g = ctx.createRadialGradient(-r * 0.25, -r * 0.25, r * 0.1, 0, 0, r);
            g.addColorStop(0, '#fb923c');
            g.addColorStop(0.65, '#ea580c');
            g.addColorStop(1, '#7c2d12');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.ellipse(0, 0, r * 1.12, r * 0.88, 0, 0, Math.PI * 2);
            ctx.fill();
            // Stem
            ctx.fillStyle = '#365314';
            ctx.fillRect(-r * 0.14, -r * 1.12, r * 0.28, r * 0.34);
            // Glowing triangular eyes & grin
            ctx.fillStyle = `rgba(254, 240, 138, ${0.72 + pulse * 0.28})`;
            ctx.beginPath();
            ctx.moveTo(-r * 0.45, -r * 0.1);
            ctx.lineTo(-r * 0.18, -r * 0.36);
            ctx.lineTo(-r * 0.08, -r * 0.06);
            ctx.closePath();
            ctx.moveTo(r * 0.45, -r * 0.1);
            ctx.lineTo(r * 0.18, -r * 0.36);
            ctx.lineTo(r * 0.08, -r * 0.06);
            ctx.closePath();
            ctx.fill();
            ctx.beginPath();
            ctx.arc(0, r * 0.16, r * 0.45, 0.15 * Math.PI, 0.85 * Math.PI);
            ctx.lineTo(0, r * 0.24);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        }

        function drawBat(b) {
            const flap = Math.sin(b.wingPhase) * 7;
            ctx.save();
            ctx.translate(b.x, b.y);
            ctx.scale(b.scale * (b.vx >= 0 ? 1 : -1), b.scale);
            ctx.globalAlpha = b.alpha;
            ctx.fillStyle = '#0f0719';
            ctx.beginPath();
            ctx.moveTo(0, -3);
            ctx.quadraticCurveTo(-12, -12 + flap, -22, -2 + flap);
            ctx.quadraticCurveTo(-14, 3, -9, 5);
            ctx.quadraticCurveTo(-4, 2, 0, 5);
            ctx.quadraticCurveTo(4, 2, 9, 5);
            ctx.quadraticCurveTo(14, 3, 22, -2 + flap);
            ctx.quadraticCurveTo(12, -12 + flap, 0, -3);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#fb923c';
            ctx.fillRect(-3, -1, 2, 2);
            ctx.fillRect(1, -1, 2, 2);
            ctx.restore();
        }

        function drawChristmasGarland(timeSec) {
            const bulbs = Math.max(12, Math.floor(width / 54));
            const colors = ['#ff3b5c', '#ffd166', '#22c55e', '#38bdf8', '#f472b6'];
            ctx.save();
            ctx.strokeStyle = 'rgba(20, 48, 34, 0.78)';
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            for (let i = 0; i <= bulbs; i++) {
                const bx = (i / bulbs) * width;
                const sag = Math.sin((i / bulbs) * Math.PI * 4) * 5 + 9;
                if (i === 0) ctx.moveTo(bx, sag);
                else ctx.lineTo(bx, sag);
            }
            ctx.stroke();

            for (let i = 0; i <= bulbs; i++) {
                const bx = (i / bulbs) * width;
                const by = Math.sin((i / bulbs) * Math.PI * 4) * 5 + 11;
                const col = colors[i % colors.length];
                const twinkle = 0.58 + 0.42 * Math.sin(timeSec * 3.8 + i * 1.15);

                const g = ctx.createRadialGradient(bx, by, 1, bx, by, 15);
                g.addColorStop(0, col);
                g.addColorStop(1, 'rgba(0,0,0,0)');
                ctx.globalAlpha = twinkle * 0.65;
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.arc(bx, by, 15, 0, Math.PI * 2);
                ctx.fill();

                ctx.globalAlpha = 0.85 + twinkle * 0.15;
                ctx.fillStyle = col;
                ctx.beginPath();
                ctx.ellipse(bx, by, 3.6, 5.2, 0, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.restore();
        }

        /* --------------------------------------------------------------------
         * DRIVING-TIME GROUND ACCUMULATION RENDERER (ALL 7 SEASONAL EFFECTS)
         * Particles land, stick, and rise from bottom -> over the car -> 100%!
         * -------------------------------------------------------------------- */
        function traceSurfacePath(offsetY, timeSec, phaseShift = 0) {
            ctx.beginPath();
            ctx.moveTo(0, height + 4);
            const steps = 64;
            for (let s = 0; s <= steps; s++) {
                const px = (s / steps) * width;
                const py = getSurfaceYAt(px, timeSec + phaseShift) + offsetY;
                ctx.lineTo(px, py);
            }
            ctx.lineTo(width, height + 4);
            ctx.closePath();
        }

        function drawAccumulationLayer(timeSec) {
            if (!accumulateEnabled || mode === 'off' || displayedFillRatio <= 0.0005) return;

            const topYApprox = Math.max(0, height - displayedFillRatio * height);
            const pilePx = Math.max(1, height - topYApprox);

            ctx.save();

            // 1. Background secondary ridge for 3D depth
            if (displayedFillRatio > 0.03) {
                traceSurfacePath(-Math.min(18, pilePx * 0.14), timeSec, 1.35);
                if (mode === 'snow' || mode === 'christmas') {
                    ctx.fillStyle = 'rgba(203, 225, 245, 0.42)';
                } else if (mode === 'rain') {
                    ctx.fillStyle = 'rgba(14, 116, 144, 0.34)';
                } else if (mode === 'storm') {
                    ctx.fillStyle = 'rgba(15, 23, 62, 0.46)';
                } else if (mode === 'fall') {
                    ctx.fillStyle = 'rgba(124, 45, 18, 0.55)';
                } else if (mode === 'halloween') {
                    ctx.fillStyle = 'rgba(88, 28, 135, 0.44)';
                } else if (mode === 'spring') {
                    ctx.fillStyle = 'rgba(244, 114, 182, 0.38)';
                }
                ctx.fill();
            }

            // 2. Main rising accumulation body clipped to the organic crest
            traceSurfacePath(0, timeSec, 0);

            const bodyGrad = ctx.createLinearGradient(0, topYApprox, 0, height);
            if (mode === 'snow' || mode === 'christmas') {
                bodyGrad.addColorStop(0, 'rgba(248, 252, 255, 0.96)');
                bodyGrad.addColorStop(0.28, 'rgba(226, 240, 252, 0.96)');
                bodyGrad.addColorStop(1, 'rgba(186, 214, 240, 0.98)');
            } else if (mode === 'rain') {
                bodyGrad.addColorStop(0, 'rgba(56, 189, 248, 0.66)');
                bodyGrad.addColorStop(0.25, 'rgba(14, 116, 144, 0.78)');
                bodyGrad.addColorStop(1, 'rgba(8, 47, 73, 0.92)');
            } else if (mode === 'storm') {
                const flashBoost = lightningAlpha * 0.28;
                bodyGrad.addColorStop(0, `rgba(125, 211, 252, ${0.58 + flashBoost})`);
                bodyGrad.addColorStop(0.22, `rgba(30, 58, 138, ${0.82 + flashBoost * 0.4})`);
                bodyGrad.addColorStop(1, 'rgba(10, 18, 44, 0.95)');
            } else if (mode === 'fall') {
                bodyGrad.addColorStop(0, 'rgba(217, 119, 6, 0.90)');
                bodyGrad.addColorStop(0.35, 'rgba(154, 52, 18, 0.94)');
                bodyGrad.addColorStop(1, 'rgba(69, 26, 3, 0.97)');
            } else if (mode === 'halloween') {
                bodyGrad.addColorStop(0, 'rgba(168, 85, 247, 0.78)');
                bodyGrad.addColorStop(0.35, 'rgba(88, 28, 135, 0.88)');
                bodyGrad.addColorStop(0.75, 'rgba(154, 52, 18, 0.92)');
                bodyGrad.addColorStop(1, 'rgba(24, 10, 36, 0.97)');
            } else if (mode === 'spring') {
                bodyGrad.addColorStop(0, 'rgba(255, 241, 242, 0.94)');
                bodyGrad.addColorStop(0.32, 'rgba(251, 207, 232, 0.95)');
                bodyGrad.addColorStop(1, 'rgba(244, 114, 182, 0.96)');
            }

            ctx.fillStyle = bodyGrad;
            ctx.fill();

            // Clip inside the rising layer to draw rich textures, leaves, ornaments, pumpkins, bubbles, petals!
            ctx.save();
            ctx.clip();

            if (mode === 'rain' || mode === 'storm') {
                // Underwater shimmer caustic beams
                const rays = mode === 'storm' ? 7 : 5;
                for (let r = 0; r < rays; r++) {
                    const rx = ((r + 0.5) / rays) * width + Math.sin(timeSec * 0.9 + r * 1.7) * 32;
                    const rayGrad = ctx.createLinearGradient(rx, topYApprox, rx - 35, height);
                    const rayAlpha = mode === 'storm' ? (0.09 + lightningAlpha * 0.25) : 0.13;
                    rayGrad.addColorStop(0, `rgba(186, 230, 253, ${rayAlpha})`);
                    rayGrad.addColorStop(1, 'rgba(186, 230, 253, 0)');
                    ctx.fillStyle = rayGrad;
                    ctx.beginPath();
                    ctx.moveTo(rx - 18, topYApprox - 10);
                    ctx.lineTo(rx + 26, topYApprox - 10);
                    ctx.lineTo(rx - 15, height);
                    ctx.lineTo(rx - 68, height);
                    ctx.closePath();
                    ctx.fill();
                }
                // Rising air bubbles trapped underwater
                for (let i = 0; i < embeddedItems.length; i++) {
                    const it = embeddedItems[i];
                    const bx = it.nx * width + Math.sin(timeSec * 2 + it.phase) * 6;
                    const surfY = getSurfaceYAt(bx, timeSec);
                    const depth = height - surfY;
                    if (depth < 14) continue;
                    const progress = (it.ny + timeSec * (it.speed || 0.08)) % 1;
                    const by = height - progress * (depth - 8);
                    ctx.strokeStyle = `rgba(224, 242, 254, ${0.42 * it.alpha})`;
                    ctx.lineWidth = 1;
                    ctx.beginPath();
                    ctx.arc(bx, by, it.size, 0, Math.PI * 2);
                    ctx.stroke();
                }
            } else if (mode === 'snow') {
                // Embedded crystalline snow sparkles & soft drift shadows
                for (let i = 0; i < embeddedItems.length; i++) {
                    const it = embeddedItems[i];
                    const sx = it.nx * width;
                    const surfY = getSurfaceYAt(sx, timeSec);
                    const sy = surfY + 4 + (1 - it.ny) * Math.max(4, height - surfY);
                    if (sy < surfY - 2) continue;
                    const twinkle = 0.4 + 0.6 * Math.abs(Math.sin(timeSec * 2.2 + it.phase));
                    ctx.globalAlpha = twinkle * 0.85;
                    if (it.variant === 0) {
                        drawStarSparkle(sx, sy, it.size, it.rot + timeSec * 0.25, '#e0f2fe');
                    } else {
                        ctx.fillStyle = '#ffffff';
                        ctx.beginPath();
                        ctx.arc(sx, sy, it.size * 0.65, 0, Math.PI * 2);
                        ctx.fill();
                    }
                }
            } else if (mode === 'christmas') {
                // Festive snowdrift packed with glowing ornaments & gold stars
                for (let i = 0; i < embeddedItems.length; i++) {
                    const it = embeddedItems[i];
                    const sx = it.nx * width;
                    const surfY = getSurfaceYAt(sx, timeSec);
                    const sy = surfY + 6 + (1 - it.ny) * Math.max(4, height - surfY);
                    if (sy < surfY - 2) continue;
                    const twinkle = 0.6 + 0.4 * Math.sin(timeSec * 3.1 + it.phase);
                    if (it.variant === 0) {
                        // Glossy Christmas ornament bauble
                        ctx.globalAlpha = 0.92;
                        const g = ctx.createRadialGradient(sx - it.size * 0.3, sy - it.size * 0.3, 1, sx, sy, it.size);
                        g.addColorStop(0, '#ffffff');
                        g.addColorStop(0.32, it.color);
                        g.addColorStop(1, 'rgba(15, 23, 42, 0.55)');
                        ctx.fillStyle = g;
                        ctx.beginPath();
                        ctx.arc(sx, sy, it.size, 0, Math.PI * 2);
                        ctx.fill();
                        // Gold cap
                        ctx.fillStyle = '#fde047';
                        ctx.fillRect(sx - it.size * 0.24, sy - it.size - 2, it.size * 0.48, 3);
                    } else {
                        ctx.globalAlpha = twinkle * 0.88;
                        drawStarSparkle(sx, sy, it.size, it.rot + timeSec * 0.4, it.color);
                    }
                }
            } else if (mode === 'fall') {
                // Densely layered fallen maple & oak leaves filling the rising mound
                for (let i = 0; i < embeddedItems.length; i++) {
                    const it = embeddedItems[i];
                    const lx = it.nx * width;
                    const surfY = getSurfaceYAt(lx, timeSec);
                    const ly = surfY + 2 + (1 - it.ny) * Math.max(4, height - surfY);
                    if (ly < surfY - 6) continue;
                    ctx.globalAlpha = it.alpha;
                    drawLeafAt(lx, ly, it.size, it.rot, 0.72, it.color);
                }
            } else if (mode === 'spring') {
                // Soft stacked pink & white cherry blossom petals
                for (let i = 0; i < embeddedItems.length; i++) {
                    const it = embeddedItems[i];
                    const px = it.nx * width;
                    const surfY = getSurfaceYAt(px, timeSec);
                    const py = surfY + 2 + (1 - it.ny) * Math.max(4, height - surfY);
                    if (py < surfY - 6) continue;
                    ctx.globalAlpha = it.alpha;
                    drawPetalAt(px, py, it.size, it.rot, it.color);
                }
            } else if (mode === 'halloween') {
                // Rising glowing jack-o'-lanterns & haunted spectral wisps
                for (let i = 0; i < embeddedItems.length; i++) {
                    const it = embeddedItems[i];
                    const hx = it.nx * width;
                    const surfY = getSurfaceYAt(hx, timeSec);
                    const hy = surfY + 12 + (1 - it.ny) * Math.max(4, height - surfY);
                    if (hy < surfY - 4) continue;
                    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 3.4 + it.phase);
                    if (it.variant === 0) {
                        ctx.globalAlpha = 0.94;
                        drawJackOLantern(hx, hy, it.size, it.rot, pulse);
                    } else {
                        const g = ctx.createRadialGradient(hx, hy, 1, hx, hy, it.size * 2.2);
                        g.addColorStop(0, it.color);
                        g.addColorStop(1, 'rgba(0,0,0,0)');
                        ctx.globalAlpha = 0.35 + pulse * 0.45;
                        ctx.fillStyle = g;
                        ctx.beginPath();
                        ctx.arc(hx, hy, it.size * 2.2, 0, Math.PI * 2);
                        ctx.fill();
                    }
                }
            }

            ctx.restore(); // unclip

            // 3. Crisp Luminous Surface Rim / Foam Crest along the top contour
            ctx.beginPath();
            const steps = 64;
            for (let s = 0; s <= steps; s++) {
                const px = (s / steps) * width;
                const py = getSurfaceYAt(px, timeSec);
                if (s === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            }
            if (mode === 'snow' || mode === 'christmas') {
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
                ctx.lineWidth = 3.2;
                ctx.shadowColor = 'rgba(186, 230, 253, 0.8)';
                ctx.shadowBlur = 10;
            } else if (mode === 'rain') {
                ctx.strokeStyle = 'rgba(224, 242, 254, 0.85)';
                ctx.lineWidth = 2.6;
                ctx.shadowColor = 'rgba(56, 189, 248, 0.7)';
                ctx.shadowBlur = 8;
            } else if (mode === 'storm') {
                ctx.strokeStyle = `rgba(240, 249, 255, ${0.78 + lightningAlpha * 0.22})`;
                ctx.lineWidth = 3.6;
                ctx.shadowColor = '#38bdf8';
                ctx.shadowBlur = 14;
            } else if (mode === 'fall') {
                ctx.strokeStyle = 'rgba(251, 191, 36, 0.82)';
                ctx.lineWidth = 2.8;
            } else if (mode === 'halloween') {
                ctx.strokeStyle = 'rgba(251, 146, 60, 0.82)';
                ctx.lineWidth = 3.0;
                ctx.shadowColor = '#a855f7';
                ctx.shadowBlur = 14;
            } else if (mode === 'spring') {
                ctx.strokeStyle = 'rgba(255, 241, 242, 0.94)';
                ctx.lineWidth = 2.8;
                ctx.shadowColor = 'rgba(244, 114, 182, 0.65)';
                ctx.shadowBlur = 8;
            }
            ctx.stroke();

            ctx.restore();
        }

        function drawAtmosphereTint(timeSec) {
            if (mode === 'snow' || mode === 'christmas') {
                const g = ctx.createLinearGradient(0, 0, 0, height * 0.22);
                g.addColorStop(0, 'rgba(186, 230, 253, 0.14)');
                g.addColorStop(1, 'rgba(186, 230, 253, 0)');
                ctx.fillStyle = g;
                ctx.fillRect(0, 0, width, height * 0.22);
            } else if (mode === 'storm') {
                ctx.fillStyle = 'rgba(10, 18, 36, 0.16)';
                ctx.fillRect(0, 0, width, height);
            } else if (mode === 'halloween') {
                const pulse = 0.13 + 0.05 * Math.sin(timeSec * 1.4);
                const topG = ctx.createLinearGradient(0, 0, 0, height * 0.28);
                topG.addColorStop(0, `rgba(126, 34, 206, ${pulse + 0.08})`);
                topG.addColorStop(1, 'rgba(126, 34, 206, 0)');
                ctx.fillStyle = topG;
                ctx.fillRect(0, 0, width, height * 0.28);

                const botG = ctx.createLinearGradient(0, height * 0.76, 0, height);
                botG.addColorStop(0, 'rgba(234, 88, 12, 0)');
                botG.addColorStop(1, `rgba(234, 88, 12, ${pulse})`);
                ctx.fillStyle = botG;
                ctx.fillRect(0, height * 0.76, width, height * 0.24);
            } else if (mode === 'fall') {
                const topG = ctx.createLinearGradient(0, 0, 0, height * 0.18);
                topG.addColorStop(0, 'rgba(217, 119, 6, 0.10)');
                topG.addColorStop(1, 'rgba(217, 119, 6, 0)');
                ctx.fillStyle = topG;
                ctx.fillRect(0, 0, width, height * 0.18);
            }
        }

        function getAccumulationStatus() {
            const fillRatio = computeTargetFillRatio();
            const info = SEASON_MODES[mode] || SEASON_MODES.off;
            const isStackingActive = accumulateEnabled && mode !== 'off' && lastIsDriving;
            return {
                mode,
                icon: info.icon,
                label: info.label,
                stackNoun: info.stackNoun,
                enabled: accumulateEnabled,
                driveOnlyStacking: true,
                isStackingActive,
                drivingSeconds,
                drivingMinutes: drivingSeconds / 60,
                fillGoalMinutes,
                fillRatio,
                fillPercent: Math.round(fillRatio * 100),
                isDriving: lastIsDriving,
                carBuried: fillRatio >= 0.56,
                fullScreen: fillRatio >= 0.995
            };
        }

        function tick(now) {
            if (!running) return;
            rafId = requestAnimationFrame(tick);

            const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) * 0.001));
            lastTs = now;
            const timeSec = now * 0.001;

            // Strictly advance stacking ONLY when the car is actively driving.
            // Immediately pauses whenever parked or not moving at all.
            let canStackNow = false;
            if (accumulateEnabled && mode !== 'off') {
                const tele = getDriveTelemetry() || {};
                const speedMps = Number(tele.speedMps || 0);
                const isDriving = Boolean(tele.isDriving) && speedMps >= 1.2;
                const driveStateChanged = isDriving !== lastIsDriving;
                lastIsDriving = isDriving;
                canStackNow = isDriving;

                if (canStackNow) {
                    const goalSec = Math.max(30, fillGoalMinutes * 60);
                    // Accumulate real driving seconds (capped smoothly slightly past 100% so user can keep driving)
                    drivingSeconds = Math.min(goalSec * 1.05, drivingSeconds + dt);
                }

                // Relax local particle impact bumps smoothly so mounds stay natural
                for (let b = 0; b < GROUND_BINS; b++) {
                    if (impactBumps[b] > 0.02) {
                        impactBumps[b] *= Math.pow(0.45, dt);
                    } else {
                        impactBumps[b] = 0;
                    }
                }

                const targetFill = computeTargetFillRatio();
                displayedFillRatio += (targetFill - displayedFillRatio) * Math.min(1, dt * 4.5);

                // Milestones: Car Buried (~56%) & Full Screen (100%)
                if (!carBuriedNotified && targetFill >= 0.56) {
                    carBuriedNotified = true;
                    onCarBuried?.(getAccumulationStatus());
                }
                if (!fullScreenNotified && targetFill >= 0.995) {
                    fullScreenNotified = true;
                    onFullScreenReached?.(getAccumulationStatus());
                }

                if (now - lastPersistTs > 3000) {
                    lastPersistTs = now;
                    try { localStorage.setItem('mtvm_season_accum_secs', drivingSeconds.toFixed(1)); } catch (_) {}
                }
                if (onAccumulationUpdate && (driveStateChanged || now - lastUiEmitTs > 260)) {
                    lastUiEmitTs = now;
                    onAccumulationUpdate(getAccumulationStatus());
                }
            } else {
                lastIsDriving = false;
                displayedFillRatio *= Math.pow(0.05, dt);
            }

            ctx.clearRect(0, 0, width, height);
            drawAtmosphereTint(timeSec);

            // Storm lightning flash & forked bolt
            if (mode === 'storm') {
                nextLightningMs -= dt * 1000;
                if (nextLightningMs <= 0) {
                    lightningAlpha = rand(0.55, 0.85);
                    lightningBolt = createLightningBolt();
                    window.VoltNavSfx?.playThunder();
                    nextLightningMs = rand(3200, 7600) / (INTENSITY_MULT[intensity] || 1);
                }
                if (lightningAlpha > 0.01) {
                    ctx.save();
                    ctx.fillStyle = `rgba(210, 232, 255, ${lightningAlpha * 0.34})`;
                    ctx.fillRect(0, 0, width, height);
                    if (lightningBolt) {
                        const drawStroke = (pts, lw) => {
                            ctx.beginPath();
                            pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
                            ctx.strokeStyle = `rgba(230, 246, 255, ${lightningAlpha})`;
                            ctx.lineWidth = lw;
                            ctx.shadowColor = '#38bdf8';
                            ctx.shadowBlur = 18;
                            ctx.stroke();
                        };
                        drawStroke(lightningBolt.main, 2.8);
                        drawStroke(lightningBolt.branch, 1.5);
                    }
                    ctx.restore();
                    lightningAlpha *= Math.pow(0.004, dt);
                }
            }

            // Draw rising ground accumulation mound / flood / leaf pile / blossom drift
            drawAccumulationLayer(timeSec);

            // Update & draw falling particles — only stick to ground pile when actively driving (or if drive-only is off)
            for (let i = 0; i < particles.length; i++) {
                const p = particles[i];
                const surfY = (accumulateEnabled && displayedFillRatio > 0.0005) ? getSurfaceYAt(p.x, timeSec) : height + 24;

                if (p.kind === 'rain') {
                    p.x += p.vx * dt;
                    p.y += p.vy * dt;
                    ctx.save();
                    ctx.strokeStyle = `rgba(186, 230, 253, ${p.alpha})`;
                    ctx.lineWidth = p.w;
                    ctx.beginPath();
                    ctx.moveTo(p.x, p.y);
                    ctx.lineTo(p.x + p.vx * 0.028, p.y + p.len);
                    ctx.stroke();
                    ctx.restore();

                    if (p.y + p.len >= surfY || p.y > height + 24) {
                        if (canStackNow && p.y + p.len >= surfY && surfY < height + 1) {
                            registerParticleStick(p.x, surfY, '#bae6fd', 2.4);
                        } else if (splashes.length < 28 && Math.random() < 0.25) {
                            splashes.push({ x: p.x, y: Math.min(height - 6, surfY), r: 1, maxR: rand(8, 18), alpha: 0.42 });
                        }
                        particles[i] = spawnParticle(false);
                    }
                } else if (p.kind === 'flake' || p.kind === 'crystal' || p.kind === 'star') {
                    p.y += p.vy * dt;
                    p.x += (p.vx + Math.sin(timeSec * p.swayFreq + p.phase) * p.swayAmp) * dt;
                    p.rot += p.vrot * dt;

                    ctx.save();
                    ctx.globalAlpha = p.alpha;
                    if (p.kind === 'star') {
                        drawStarSparkle(p.x, p.y, p.r, p.rot, p.color);
                    } else if (p.kind === 'crystal') {
                        drawCrystalSnowflake(p.x, p.y, p.r, p.rot);
                    } else {
                        ctx.fillStyle = '#ffffff';
                        ctx.beginPath();
                        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
                        ctx.fill();
                    }
                    ctx.restore();

                    if (p.y >= surfY - 2) {
                        if (canStackNow) registerParticleStick(p.x, surfY, p.color || '#ffffff', p.r);
                        particles[i] = spawnParticle(false);
                    } else if (p.x < -60 || p.x > width + 60) {
                        particles[i] = spawnParticle(false);
                    }
                } else if (p.kind === 'leaf') {
                    p.y += p.vy * dt;
                    p.x += (p.vx + Math.sin(timeSec * p.swayFreq + p.phase) * p.swayAmp) * dt;
                    p.rot += p.vrot * dt;
                    p.flip += p.vflip * dt;
                    ctx.save();
                    ctx.globalAlpha = p.alpha;
                    drawLeaf(p);
                    ctx.restore();

                    if (p.y >= surfY - 3) {
                        if (canStackNow) registerParticleStick(p.x, surfY, p.color, p.size * 0.45);
                        particles[i] = spawnParticle(false);
                    } else if (p.x < -80 || p.x > width + 80) {
                        particles[i] = spawnParticle(false);
                    }
                } else if (p.kind === 'petal') {
                    p.y += p.vy * dt;
                    p.x += (p.vx + Math.sin(timeSec * p.swayFreq + p.phase) * p.swayAmp) * dt;
                    p.rot += p.vrot * dt;
                    ctx.save();
                    ctx.globalAlpha = p.alpha;
                    drawPetal(p);
                    ctx.restore();

                    if (p.y >= surfY - 2) {
                        if (canStackNow) registerParticleStick(p.x, surfY, p.color, p.size * 0.45);
                        particles[i] = spawnParticle(false);
                    } else if (p.x > width + 80) {
                        particles[i] = spawnParticle(false);
                        if (Math.random() < 0.35) { particles[i].x = -20; particles[i].y = rand(0, height * 0.6); }
                    }
                } else if (p.kind === 'ember' || p.kind === 'pumpkin-spark') {
                    p.y += p.vy * dt;
                    p.x += (p.vx + Math.sin(timeSec * p.swayFreq + p.phase) * p.swayAmp) * dt;
                    const pulse = 0.65 + 0.35 * Math.sin(timeSec * 5 + p.phase);
                    ctx.save();
                    const g = ctx.createRadialGradient(p.x, p.y, 0.5, p.x, p.y, p.r * 2.4);
                    g.addColorStop(0, p.color);
                    g.addColorStop(1, 'rgba(0,0,0,0)');
                    ctx.globalAlpha = p.alpha * pulse;
                    ctx.fillStyle = g;
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, p.r * 2.4, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.restore();

                    if (p.vy > 0 && p.y >= surfY - 2) {
                        if (canStackNow) registerParticleStick(p.x, surfY, p.color, p.r);
                        particles[i] = spawnParticle(false);
                    } else if (p.y > height + 35 || p.y < -45) {
                        particles[i] = spawnParticle(false);
                    }
                }
            }

            // Surface stick puffs / impact ripples
            if (stickFlashes.length > 0) {
                for (let i = stickFlashes.length - 1; i >= 0; i--) {
                    const sf = stickFlashes[i];
                    sf.r += (sf.isLiquid ? 44 : 18) * dt;
                    sf.alpha -= (sf.isLiquid ? 1.4 : 1.9) * dt;
                    if (sf.alpha <= 0 || sf.r >= sf.maxR) {
                        stickFlashes.splice(i, 1);
                        continue;
                    }
                    ctx.save();
                    if (sf.isLiquid) {
                        ctx.strokeStyle = `rgba(224, 242, 254, ${sf.alpha})`;
                        ctx.lineWidth = 1.25;
                        ctx.beginPath();
                        ctx.ellipse(sf.x, sf.y, sf.r, sf.r * 0.28, 0, 0, Math.PI * 2);
                        ctx.stroke();
                    } else {
                        ctx.globalAlpha = sf.alpha;
                        ctx.fillStyle = sf.color;
                        ctx.beginPath();
                        ctx.arc(sf.x, sf.y, Math.max(1.2, sf.r * 0.45), 0, Math.PI * 2);
                        ctx.fill();
                    }
                    ctx.restore();
                }
            }

            // Legacy rain splashes when accumulation is disabled
            if (splashes.length > 0) {
                for (let i = splashes.length - 1; i >= 0; i--) {
                    const s = splashes[i];
                    s.r += 42 * dt;
                    s.alpha -= 1.2 * dt;
                    if (s.alpha <= 0 || s.r >= s.maxR) {
                        splashes.splice(i, 1);
                        continue;
                    }
                    ctx.save();
                    ctx.strokeStyle = `rgba(186, 230, 253, ${s.alpha})`;
                    ctx.lineWidth = 1.1;
                    ctx.beginPath();
                    ctx.ellipse(s.x, s.y, s.r, s.r * 0.32, 0, 0, Math.PI * 2);
                    ctx.stroke();
                    ctx.restore();
                }
            }

            // Halloween swooping bats
            if (mode === 'halloween') {
                for (let i = 0; i < bats.length; i++) {
                    const b = bats[i];
                    b.x += b.vx * dt;
                    b.y += (b.vyBase + Math.sin(timeSec * 2.5 + i) * 28) * dt;
                    b.wingPhase += b.wingSpeed * dt;
                    drawBat(b);
                    if ((b.vx > 0 && b.x > width + 70) || (b.vx < 0 && b.x < -70)) {
                        bats[i] = spawnBat(false);
                    }
                }
            }

            // Christmas twinkling string lights garland
            if (mode === 'christmas') {
                drawChristmasGarland(timeSec);
            }
        }

        function startLoop() {
            if (running) return;
            resize();
            resetContour();
            rebuildPool();
            running = true;
            lastTs = performance.now();
            canvas.classList.remove('hidden');
            rafId = requestAnimationFrame(tick);
            onAccumulationUpdate?.(getAccumulationStatus());
        }

        function stopLoop() {
            running = false;
            if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
            ctx.clearRect(0, 0, width, height);
            canvas.classList.add('hidden');
            onAccumulationUpdate?.(getAccumulationStatus());
        }

        window.addEventListener('resize', () => {
            if (!running) return;
            resize();
            rebuildPool();
        });

        function setMode(nextMode) {
            const prevMode = mode;
            mode = SEASON_MODES[nextMode] ? nextMode : 'off';
            localStorage.setItem('mtvm_season_fx', mode);
            if (mode !== prevMode) {
                resetContour();
            }
            if (mode === 'off') {
                stopLoop();
            } else {
                if (!running) startLoop();
                else rebuildPool();
            }
            onAccumulationUpdate?.(getAccumulationStatus());
            return mode;
        }

        function setIntensity(nextIntensity) {
            if (!INTENSITY_MULT[nextIntensity]) return intensity;
            intensity = nextIntensity;
            localStorage.setItem('mtvm_season_intensity', intensity);
            if (running) rebuildPool();
            return intensity;
        }

        function setAccumulateEnabled(enabled) {
            accumulateEnabled = Boolean(enabled);
            localStorage.setItem('mtvm_season_accum_enabled', String(accumulateEnabled));
            onAccumulationUpdate?.(getAccumulationStatus());
            return accumulateEnabled;
        }

        function setDriveOnlyStacking() {
            // Always strictly enforced: stacking only works while driving
            driveOnlyStacking = true;
            try { localStorage.setItem('mtvm_season_drive_only', 'true'); } catch (_) {}
            onAccumulationUpdate?.(getAccumulationStatus());
            return true;
        }

        function setFillGoalMinutes(mins) {
            const val = Number(mins);
            if (!VALID_GOAL_MINS.includes(val)) return fillGoalMinutes;
            fillGoalMinutes = val;
            localStorage.setItem('mtvm_season_accum_goal_min', String(fillGoalMinutes));
            const ratio = computeTargetFillRatio();
            carBuriedNotified = ratio >= 0.56;
            fullScreenNotified = ratio >= 0.995;
            onAccumulationUpdate?.(getAccumulationStatus());
            return fillGoalMinutes;
        }

        function resetAccumulation() {
            drivingSeconds = 0;
            displayedFillRatio = 0;
            carBuriedNotified = false;
            fullScreenNotified = false;
            resetContour();
            try { localStorage.setItem('mtvm_season_accum_secs', '0'); } catch (_) {}
            onAccumulationUpdate?.(getAccumulationStatus());
        }

        function addDriveSeconds(seconds) {
            if (mode === 'off' || !accumulateEnabled) return getAccumulationStatus();
            const goalSec = Math.max(30, fillGoalMinutes * 60);
            drivingSeconds = Math.max(0, Math.min(goalSec, drivingSeconds + Number(seconds || 0)));
            try { localStorage.setItem('mtvm_season_accum_secs', drivingSeconds.toFixed(1)); } catch (_) {}
            const status = getAccumulationStatus();
            onAccumulationUpdate?.(status);
            if (!carBuriedNotified && status.fillRatio >= 0.56) {
                carBuriedNotified = true;
                onCarBuried?.(status);
            }
            if (!fullScreenNotified && status.fillRatio >= 0.995) {
                fullScreenNotified = true;
                onFullScreenReached?.(status);
            }
            return status;
        }

        resetContour();
        if (mode !== 'off') {
            startLoop();
        } else {
            canvas.classList.add('hidden');
        }

        return {
            setMode,
            setIntensity,
            setAccumulateEnabled,
            setDriveOnlyStacking,
            setFillGoalMinutes,
            resetAccumulation,
            addDriveSeconds,
            getMode: () => mode,
            getIntensity: () => intensity,
            isAccumulateEnabled: () => accumulateEnabled,
            isDriveOnlyStacking: () => driveOnlyStacking,
            getFillGoalMinutes: () => fillGoalMinutes,
            getAccumulationStatus,
            MODES: SEASON_MODES
        };
    }

    window.VoltNavSeasons = {
        MODES: SEASON_MODES,
        create: createSeasonFxController
    };
})();
