/* ============================================================================
 * VoltNav 3D — Seasonal & Weather Visual Effects Engine (60fps Canvas)
 * Non-blocking full-screen overlay (pointer-events: none) that layers cleanly
 * over BOTH the 3D Virtual Map AND the 3D Car Toy Spinner!
 * Modes:
 *   off | snow | rain | storm | fall | christmas | halloween | spring
 * ============================================================================ */
(() => {
    'use strict';

    const SEASON_MODES = {
        off:       { id: 'off',       icon: '☀️', label: 'Off / Clear',  desc: 'Clean unobstructed view' },
        snow:      { id: 'snow',      icon: '❄️', label: 'Snow',         desc: 'Gentle winter snowfall top to bottom' },
        rain:      { id: 'rain',      icon: '🌧️', label: 'Rainy',        desc: 'Diagonal rain streaks & mist ripples' },
        storm:     { id: 'storm',     icon: '⛈️', label: 'Storm',        desc: 'Heavy storm rain & forked lightning' },
        fall:      { id: 'fall',      icon: '🍂', label: 'Fall',         desc: 'Drifting autumn maple & oak leaves' },
        christmas: { id: 'christmas', icon: '🎄', label: 'Christmas',    desc: 'Snowfall, glowing fairy lights & gold stars' },
        halloween: { id: 'halloween', icon: '🎃', label: 'Halloween',    desc: 'Swooping bats, spooky mist & glowing embers' },
        spring:    { id: 'spring',    icon: '🌸', label: 'Spring',       desc: 'Drifting pink cherry blossom petals' }
    };

    const INTENSITY_MULT = { light: 0.55, medium: 1.0, heavy: 1.55 };

    function createSeasonFxController(canvas) {
        const ctx = canvas.getContext('2d');
        let mode = localStorage.getItem('mtvm_season_fx') || 'off';
        if (!SEASON_MODES[mode]) mode = 'off';
        let intensity = localStorage.getItem('mtvm_season_intensity') || 'medium';
        if (!INTENSITY_MULT[intensity]) intensity = 'medium';

        let rafId = null;
        let running = false;
        let width = 0;
        let height = 0;
        let lastTs = performance.now();

        let particles = [];
        let splashes = [];
        let bats = [];
        let lightningAlpha = 0;
        let lightningBolt = null;
        let nextLightningMs = 2600;

        function resize() {
            const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
            width = window.innerWidth;
            height = window.innerHeight;
            canvas.width = Math.max(1, Math.floor(width * dpr));
            canvas.height = Math.max(1, Math.floor(height * dpr));
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }

        function rand(min, max) {
            return min + Math.random() * (max - min);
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
            lightningAlpha = 0;
            lightningBolt = null;
            if (mode === 'off') return;

            const mult = INTENSITY_MULT[intensity] || 1.0;
            const areaFactor = Math.min(1.5, Math.max(0.65, (width * height) / (1280 * 720)));
            const baseCounts = {
                snow: 95,
                rain: 125,
                storm: 175,
                fall: 54,
                christmas: 92,
                halloween: 64,
                spring: 68
            };
            const target = Math.max(18, Math.round((baseCounts[mode] || 75) * mult * areaFactor));
            for (let i = 0; i < target; i++) {
                particles.push(spawnParticle(true));
            }
            if (mode === 'halloween') {
                const batCount = Math.max(4, Math.round(7 * mult));
                for (let i = 0; i < batCount; i++) bats.push(spawnBat(true));
            }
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
            // Optional secondary branch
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

        function drawLeaf(p) {
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            ctx.scale(1, Math.max(0.25, Math.abs(Math.cos(p.flip))));
            ctx.fillStyle = p.color;
            const s = p.size;
            ctx.beginPath();
            ctx.moveTo(0, -s);
            ctx.quadraticCurveTo(s * 0.95, -s * 0.25, s * 0.35, s * 0.55);
            ctx.lineTo(0, s);
            ctx.lineTo(-s * 0.35, s * 0.55);
            ctx.quadraticCurveTo(-s * 0.95, -s * 0.25, 0, -s);
            ctx.closePath();
            ctx.fill();
            // Center vein
            ctx.strokeStyle = 'rgba(255,245,220,0.35)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(0, -s * 0.75);
            ctx.lineTo(0, s * 0.9);
            ctx.stroke();
            ctx.restore();
        }

        function drawPetal(p) {
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            ctx.fillStyle = p.color;
            const s = p.size;
            ctx.beginPath();
            ctx.ellipse(0, 0, s, s * 0.52, 0, 0, Math.PI * 2);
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
            // Tiny glowing amber eyes
            ctx.fillStyle = '#fb923c';
            ctx.fillRect(-3, -1, 2, 2);
            ctx.fillRect(1, -1, 2, 2);
            ctx.restore();
        }

        function drawChristmasGarland(timeSec) {
            const bulbs = Math.max(12, Math.floor(width / 54));
            const colors = ['#ff3b5c', '#ffd166', '#22c55e', '#38bdf8', '#f472b6'];
            ctx.save();
            // Subtle curved cord along top edge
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

        function tick(now) {
            if (!running) return;
            rafId = requestAnimationFrame(tick);

            const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) * 0.001));
            lastTs = now;
            const timeSec = now * 0.001;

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

            // Update & draw particles
            for (let i = 0; i < particles.length; i++) {
                const p = particles[i];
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

                    if (p.y > height + 30) {
                        if (splashes.length < 28 && Math.random() < 0.25) {
                            splashes.push({ x: p.x, y: height - rand(6, 28), r: 1, maxR: rand(8, 18), alpha: 0.42 });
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

                    if (p.y > height + 24 || p.x < -60 || p.x > width + 60) {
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

                    if (p.y > height + 36 || p.x < -80 || p.x > width + 80) {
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

                    if (p.y > height + 30 || p.x > width + 80) {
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

                    if (p.y > height + 35 || p.y < -45) {
                        particles[i] = spawnParticle(false);
                    }
                }
            }

            // Rain splashes along bottom edge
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
            rebuildPool();
            running = true;
            lastTs = performance.now();
            canvas.classList.remove('hidden');
            rafId = requestAnimationFrame(tick);
        }

        function stopLoop() {
            running = false;
            if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
            ctx.clearRect(0, 0, width, height);
            canvas.classList.add('hidden');
        }

        window.addEventListener('resize', () => {
            if (!running) return;
            resize();
            rebuildPool();
        });

        function setMode(nextMode) {
            mode = SEASON_MODES[nextMode] ? nextMode : 'off';
            localStorage.setItem('mtvm_season_fx', mode);
            if (mode === 'off') {
                stopLoop();
            } else {
                if (!running) startLoop();
                else rebuildPool();
            }
            return mode;
        }

        function setIntensity(nextIntensity) {
            if (!INTENSITY_MULT[nextIntensity]) return intensity;
            intensity = nextIntensity;
            localStorage.setItem('mtvm_season_intensity', intensity);
            if (running) rebuildPool();
            return intensity;
        }

        if (mode !== 'off') {
            startLoop();
        } else {
            canvas.classList.add('hidden');
        }

        return {
            setMode,
            setIntensity,
            getMode: () => mode,
            getIntensity: () => intensity,
            MODES: SEASON_MODES
        };
    }

    window.VoltNavSeasons = {
        MODES: SEASON_MODES,
        create: createSeasonFxController
    };
})();
