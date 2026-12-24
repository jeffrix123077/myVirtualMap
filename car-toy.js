/* ============================================================================
 * VoltNav 3D — Interactive 3D EV Car Toy & 360° All-Axis Spinner Engine
 * Native WebGL • Zero external dependencies • 60fps Offline
 * Features:
 *  - True Quaternion 360° all-axis orbit & fidget-spinner flick momentum
 *  - 2-finger pinch-in / pinch-out zoom (0.45x - 2.80x) + mouse wheel zoom
 *  - Live Drive Sync: spins all 4 wheels, scrolls 3D neon road, leans in turns,
 *    flares LED brake lights & flashes turn signals whenever you drive!
 *  - Deep 3D Customizer: metallic paint + custom color, 5 wheel rim finishes,
 *    neon underglow (incl. rainbow), window tint, GT Carbon Wing, & seasonal
 *    3D roof toppers (Santa Hat, Halloween Pumpkin, Crown, Cyber Lightbar)
 * ============================================================================ */
(() => {
    'use strict';

    const RIM_PRESETS = {
        silver:  { name: 'Silver Alloy',  rgb: [0.80, 0.85, 0.92] },
        stealth: { name: 'Stealth Dark',  rgb: [0.22, 0.25, 0.30] },
        gold:    { name: 'Rally Gold',    rgb: [0.95, 0.76, 0.24] },
        cyan:    { name: 'Cyber Cyan',    rgb: [0.18, 0.88, 1.00] },
        crimson: { name: 'Crimson Sport', rgb: [0.96, 0.22, 0.32] }
    };

    const UNDERGLOW_PRESETS = {
        none:    { name: 'Off',          rgb: [0.0, 0.0, 0.0],   intensity: 0.0 },
        cyan:    { name: 'Cyber Cyan',   rgb: [0.12, 0.86, 1.0], intensity: 1.0 },
        purple:  { name: 'Neon Purple',  rgb: [0.68, 0.32, 1.0], intensity: 1.0 },
        emerald: { name: 'Volt Green',   rgb: [0.14, 0.94, 0.56], intensity: 1.0 },
        amber:   { name: 'Solar Amber',  rgb: [1.0, 0.70, 0.12], intensity: 1.0 },
        red:     { name: 'Hyper Red',    rgb: [1.0, 0.16, 0.28], intensity: 1.0 },
        rainbow: { name: 'Rainbow',      rgb: [0.12, 0.86, 1.0], intensity: 1.0, rainbow: true }
    };

    const TINT_PRESETS = {
        smoked:       { name: 'Smoked',       base: [0.05, 0.09, 0.16], alpha: 0.96 },
        limo:         { name: 'Limo Black',   base: [0.01, 0.02, 0.04], alpha: 0.99 },
        'cyber-blue': { name: 'Cyber Blue',   base: [0.06, 0.24, 0.46], alpha: 0.94 },
        clear:        { name: 'Crystal',      base: [0.22, 0.34, 0.48], alpha: 0.86 }
    };

    /* ------------------------------------------------------------------------
     * Quaternion & Matrix Math (Column-Major for WebGL)
     * ------------------------------------------------------------------------ */
    function quatNormalize(q) {
        const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
        return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
    }

    function quatFromAxisAngle(ax, ay, az, rad) {
        const half = rad * 0.5;
        const s = Math.sin(half);
        const len = Math.hypot(ax, ay, az) || 1;
        return [ax / len * s, ay / len * s, az / len * s, Math.cos(half)];
    }

    function quatMul(a, b) {
        return [
            a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
            a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
            a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
            a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
        ];
    }

    function quatSlerp(a, b, t) {
        let bx = b[0], by = b[1], bz = b[2], bw = b[3];
        let dot = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
        if (dot < 0) { dot = -dot; bx = -bx; by = -by; bz = -bz; bw = -bw; }
        if (dot > 0.9995) {
            return quatNormalize([
                a[0] + (bx - a[0]) * t,
                a[1] + (by - a[1]) * t,
                a[2] + (bz - a[2]) * t,
                a[3] + (bw - a[3]) * t
            ]);
        }
        const theta = Math.acos(Math.min(1, Math.max(-1, dot)));
        const sinT = Math.sin(theta);
        const w1 = Math.sin((1 - t) * theta) / sinT;
        const w2 = Math.sin(t * theta) / sinT;
        return [
            a[0] * w1 + bx * w2,
            a[1] * w1 + by * w2,
            a[2] * w1 + bz * w2,
            a[3] * w1 + bw * w2
        ];
    }

    function mat4FromQuat(q) {
        const [x, y, z, w] = q;
        const x2 = x + x, y2 = y + y, z2 = z + z;
        const xx = x * x2, xy = x * y2, xz = x * z2;
        const yy = y * y2, yz = y * z2, zz = z * z2;
        const wx = w * x2, wy = w * y2, wz = w * z2;
        return new Float32Array([
            1 - (yy + zz), xy + wz,       xz - wy,       0,
            xy - wz,       1 - (xx + zz), yz + wx,       0,
            xz + wy,       yz - wx,       1 - (xx + yy), 0,
            0,             0,             0,             1
        ]);
    }

    function mat4Perspective(fovRad, aspect, near, far) {
        const f = 1.0 / Math.tan(fovRad * 0.5);
        const nf = 1.0 / (near - far);
        return new Float32Array([
            f / aspect, 0, 0, 0,
            0, f, 0, 0,
            0, 0, (far + near) * nf, -1,
            0, 0, (2 * far * near) * nf, 0
        ]);
    }

    function mat4Mul(a, b) {
        const out = new Float32Array(16);
        for (let c = 0; c < 4; c++) {
            const b0 = b[c * 4 + 0], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
            out[c * 4 + 0] = a[0] * b0 + a[4] * b1 + a[8]  * b2 + a[12] * b3;
            out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9]  * b2 + a[13] * b3;
            out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
            out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
        }
        return out;
    }

    function mat4Translate(tx, ty, tz) {
        return new Float32Array([
            1, 0, 0, 0,
            0, 1, 0, 0,
            0, 0, 1, 0,
            tx, ty, tz, 1
        ]);
    }

    function mat4RotateX(rad) {
        const c = Math.cos(rad), s = Math.sin(rad);
        return new Float32Array([
            1, 0, 0, 0,
            0, c, s, 0,
            0, -s, c, 0,
            0, 0, 0, 1
        ]);
    }

    function mat4RotateY(rad) {
        const c = Math.cos(rad), s = Math.sin(rad);
        return new Float32Array([
            c, 0, -s, 0,
            0, 1, 0, 0,
            s, 0, c, 0,
            0, 0, 0, 1
        ]);
    }

    function mat4RotateZ(rad) {
        const c = Math.cos(rad), s = Math.sin(rad);
        return new Float32Array([
            c, s, 0, 0,
            -s, c, 0, 0,
            0, 0, 1, 0,
            0, 0, 0, 1
        ]);
    }

    function mat3UpperLeft(m) {
        return new Float32Array([
            m[0], m[1], m[2],
            m[4], m[5], m[6],
            m[8], m[9], m[10]
        ]);
    }

    // Hero default angle: sleek 3/4 view (front-right facing camera, slightly elevated)
    function makeDefaultQuat() {
        // Convert car Z-up into WebGL Y-up view space: rotateX(-90 deg) -> then tilt & yaw
        let q = quatFromAxisAngle(1, 0, 0, -Math.PI * 0.5);
        q = quatMul(quatFromAxisAngle(0, 1, 0, -2.42), q);
        q = quatMul(quatFromAxisAngle(1, 0, 0, 0.34), q);
        return quatNormalize(q);
    }

    /* ------------------------------------------------------------------------
     * Mesh Builder (8 floats/vertex: px, py, pz, nx, ny, nz, matId, aux)
     * matId:
     *   0 = Metallic clearcoat car body paint
     *   1 = Panoramic tinted glass
     *   2 = Matte aero carbon trim / diffuser / GT wing
     *   3 = Tire rubber
     *   4 = Metallic wheel rim (tinted by u_rimColor)
     *   5 = Emissive LED tail-light / brake / turn signal (aux: -1 left, 0 center, +1 right)
     *   6 = Emissive LED front headlights / DRL
     *   7 = Grounded contact shadow / underbody
     *   8 = Neon underglow ring & light pool
     *   9 = Animated moving highway deck (procedural grid + speed lines in frag shader)
     *  10 = Custom accessory solid color (aux encodes palette index!)
     *  11 = Flashing cyber lightbar (aux: -1 cyan left, +1 red right)
     * ------------------------------------------------------------------------ */
    function createMeshBuilder() {
        const verts = [];

        function pushVert(p, n, matId, aux) {
            verts.push(p[0], p[1], p[2], n[0], n[1], n[2], matId, aux || 0);
        }

        function crossNorm(a, b, c) {
            const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
            const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
            const nx = uy * vz - uz * vy;
            const ny = uz * vx - ux * vz;
            const nz = ux * vy - uy * vx;
            const len = Math.hypot(nx, ny, nz) || 1;
            return [nx / len, ny / len, nz / len];
        }

        function addTri(a, b, c, matId, aux, nA, nB, nC) {
            const fn = (!nA || !nB || !nC) ? crossNorm(a, b, c) : null;
            pushVert(a, nA || fn, matId, aux);
            pushVert(b, nB || fn, matId, aux);
            pushVert(c, nC || fn, matId, aux);
        }

        function addQuad(a, b, c, d, matId, aux, nA, nB, nC, nD) {
            addTri(a, b, c, matId, aux, nA, nB, nC);
            addTri(a, c, d, matId, aux, nA, nC, nD);
        }

        function addBox(cx, cy, cz, sx, sy, sz, matId, aux) {
            const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
            const p000 = [cx - hx, cy - hy, cz - hz];
            const p100 = [cx + hx, cy - hy, cz - hz];
            const p110 = [cx + hx, cy + hy, cz - hz];
            const p010 = [cx - hx, cy + hy, cz - hz];
            const p001 = [cx - hx, cy - hy, cz + hz];
            const p101 = [cx + hx, cy - hy, cz + hz];
            const p111 = [cx + hx, cy + hy, cz + hz];
            const p011 = [cx - hx, cy + hy, cz + hz];
            addQuad(p001, p101, p111, p011, matId, aux, [0,0,1], [0,0,1], [0,0,1], [0,0,1]);
            addQuad(p010, p110, p100, p000, matId, aux, [0,0,-1], [0,0,-1], [0,0,-1], [0,0,-1]);
            addQuad(p010, p011, p111, p110, matId, aux, [0,1,0], [0,1,0], [0,1,0], [0,1,0]);
            addQuad(p100, p101, p001, p000, matId, aux, [0,-1,0], [0,-1,0], [0,-1,0], [0,-1,0]);
            addQuad(p100, p110, p111, p101, matId, aux, [1,0,0], [1,0,0], [1,0,0], [1,0,0]);
            addQuad(p010, p000, p001, p011, matId, aux, [-1,0,0], [-1,0,0], [-1,0,0], [-1,0,0]);
        }

        function addLoft(rings, matFn) {
            const numRings = rings.length;
            const ringLen = rings[0].length;
            const normals = Array.from({ length: numRings }, () =>
                Array.from({ length: ringLen }, () => [0, 0, 0])
            );

            for (let i = 0; i < numRings - 1; i++) {
                for (let j = 0; j < ringLen - 1; j++) {
                    const a = rings[i][j], b = rings[i][j + 1];
                    const c = rings[i + 1][j + 1], d = rings[i + 1][j];
                    const n1 = crossNorm(a, b, c);
                    const n2 = crossNorm(a, c, d);
                    const n = [n1[0] + n2[0], n1[1] + n2[1], n1[2] + n2[2]];
                    for (const [ri, rj] of [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]]) {
                        normals[ri][rj][0] += n[0];
                        normals[ri][rj][1] += n[1];
                        normals[ri][rj][2] += n[2];
                    }
                }
            }

            for (let i = 0; i < numRings; i++) {
                for (let j = 0; j < ringLen; j++) {
                    const nv = normals[i][j];
                    const len = Math.hypot(nv[0], nv[1], nv[2]) || 1;
                    nv[0] /= len; nv[1] /= len; nv[2] /= len;
                }
            }

            for (let i = 0; i < numRings - 1; i++) {
                for (let j = 0; j < ringLen - 1; j++) {
                    const a = rings[i][j],     nA = normals[i][j];
                    const b = rings[i][j + 1], nB = normals[i][j + 1];
                    const c = rings[i + 1][j + 1], nC = normals[i + 1][j + 1];
                    const d = rings[i + 1][j], nD = normals[i + 1][j];
                    const info = matFn(i, j);
                    addQuad(a, b, c, d, info.matId, info.aux || 0, nA, nB, nC, nD);
                }
            }
        }

        function addSphere(cx, cy, cz, rx, ry, rz, matId, aux, stacks = 10, slices = 14) {
            for (let i = 0; i < stacks; i++) {
                const p0 = (i / stacks) * Math.PI - Math.PI * 0.5;
                const p1 = ((i + 1) / stacks) * Math.PI - Math.PI * 0.5;
                for (let j = 0; j < slices; j++) {
                    const t0 = (j / slices) * Math.PI * 2;
                    const t1 = ((j + 1) / slices) * Math.PI * 2;
                    const pt = (p, t) => [
                        cx + Math.cos(p) * Math.cos(t) * rx,
                        cy + Math.cos(p) * Math.sin(t) * ry,
                        cz + Math.sin(p) * rz
                    ];
                    const nr = (p, t) => [
                        Math.cos(p) * Math.cos(t),
                        Math.cos(p) * Math.sin(t),
                        Math.sin(p)
                    ];
                    addQuad(
                        pt(p0, t0), pt(p0, t1), pt(p1, t1), pt(p1, t0),
                        matId, aux,
                        nr(p0, t0), nr(p0, t1), nr(p1, t1), nr(p1, t0)
                    );
                }
            }
        }

        function addCone(cx, cy, cz, radius, height, matId, aux, segs = 16, tiltY = 0) {
            const apex = [cx, cy + tiltY, cz + height];
            const baseCenter = [cx, cy, cz];
            for (let i = 0; i < segs; i++) {
                const a0 = (i / segs) * Math.PI * 2;
                const a1 = ((i + 1) / segs) * Math.PI * 2;
                const p0 = [cx + Math.cos(a0) * radius, cy + Math.sin(a0) * radius, cz];
                const p1 = [cx + Math.cos(a1) * radius, cy + Math.sin(a1) * radius, cz];
                addTri(p0, p1, apex, matId, aux);
                addTri(baseCenter, p1, p0, matId, aux, [0, 0, -1], [0, 0, -1], [0, 0, -1]);
            }
        }

        function addTorusRing(cx, cy, cz, majorR, minorR, matId, aux, segs = 18, sides = 8) {
            for (let i = 0; i < segs; i++) {
                const a0 = (i / segs) * Math.PI * 2;
                const a1 = ((i + 1) / segs) * Math.PI * 2;
                for (let j = 0; j < sides; j++) {
                    const b0 = (j / sides) * Math.PI * 2;
                    const b1 = ((j + 1) / sides) * Math.PI * 2;
                    const pt = (a, b) => [
                        cx + (majorR + Math.cos(b) * minorR) * Math.cos(a),
                        cy + (majorR + Math.cos(b) * minorR) * Math.sin(a),
                        cz + Math.sin(b) * minorR
                    ];
                    addQuad(pt(a0, b0), pt(a1, b0), pt(a1, b1), pt(a0, b1), matId, aux);
                }
            }
        }

        function addSoftEllipse(cx, cy, cz, rx, ry, matId, centerAlpha, edgeAlpha, segs) {
            const n = [0, 0, 1];
            const center = [cx, cy, cz];
            for (let i = 0; i < segs; i++) {
                const a0 = (i / segs) * Math.PI * 2;
                const a1 = ((i + 1) / segs) * Math.PI * 2;
                const p0 = [cx + Math.cos(a0) * rx, cy + Math.sin(a0) * ry, cz];
                const p1 = [cx + Math.cos(a1) * rx, cy + Math.sin(a1) * ry, cz];
                pushVert(center, n, matId, centerAlpha);
                pushVert(p0, n, matId, edgeAlpha);
                pushVert(p1, n, matId, edgeAlpha);
            }
        }

        // Single centered 3D wheel (axis along X, centered at origin for true spin rotation!)
        function addCenteredWheel(radius, width, isRight) {
            const segs = 24;
            const halfW = width * 0.5;
            const innerX = isRight ? -halfW : halfW;
            const outerX = isRight ? halfW : -halfW;
            const sign = isRight ? 1 : -1;
            const rimR = radius * 0.68;

            for (let i = 0; i < segs; i++) {
                const a0 = (i / segs) * Math.PI * 2;
                const a1 = ((i + 1) / segs) * Math.PI * 2;
                const c0 = Math.cos(a0), s0 = Math.sin(a0);
                const c1 = Math.cos(a1), s1 = Math.sin(a1);

                // Tire tread
                const tA = [innerX, c0 * radius, s0 * radius];
                const tB = [outerX, c0 * radius, s0 * radius];
                const tC = [outerX, c1 * radius, s1 * radius];
                const tD = [innerX, c1 * radius, s1 * radius];
                addQuad(tA, tB, tC, tD, 3, 0, [0, c0, s0], [0, c0, s0], [0, c1, s1], [0, c1, s1]);

                // Inner sidewall cap
                addTri([innerX, 0, 0], [innerX, c1 * radius, s1 * radius], [innerX, c0 * radius, s0 * radius], 3, 0, [-sign, 0, 0], [-sign, 0, 0], [-sign, 0, 0]);

                // Outer tire sidewall
                const oA = [outerX, c0 * rimR, s0 * rimR];
                const oB = [outerX, c0 * radius, s0 * radius];
                const oC = [outerX, c1 * radius, s1 * radius];
                const oD = [outerX, c1 * rimR, s1 * rimR];
                addQuad(oA, oB, oC, oD, 3, 0, [sign, 0, 0], [sign, 0, 0], [sign, 0, 0], [sign, 0, 0]);

                // Distinct 6-spoke aero turbine wheel rim (clearly visible when spinning!)
                const isSpoke = (i % 4 === 0 || i % 4 === 1);
                const spokeVal = isSpoke ? 1.0 : 0.24;
                const hub = [outerX + sign * 0.022, 0, 0];
                const r0 = [outerX + sign * (isSpoke ? 0.012 : -0.01), c0 * rimR, s0 * rimR];
                const r1 = [outerX + sign * (isSpoke ? 0.012 : -0.01), c1 * rimR, s1 * rimR];
                addTri(hub, r0, r1, 4, spokeVal, [sign, 0, 0], [sign, 0, 0], [sign, 0, 0]);
            }
            // Performance red brake caliper peeking behind rim
            addBox(outerX - sign * 0.04, 0.09, 0.04, 0.05, 0.14, 0.10, 10, 1.0);
        }

        return {
            addTri,
            addQuad,
            addBox,
            addLoft,
            addSphere,
            addCone,
            addTorusRing,
            addSoftEllipse,
            addCenteredWheel,
            toFloat32Array: () => new Float32Array(verts),
            vertexCount: () => verts.length / 8
        };
    }

    function buildToyGeometrySet() {
        // 1. Moving Road Deck (radius 4.8m circular cyber-turntable road)
        const roadBuilder = createMeshBuilder();
        roadBuilder.addSoftEllipse(0, 0, -0.01, 4.9, 4.9, 9, 1.0, 0.0, 48);

        // 2. Contact Shadow + Neon Underglow Pool
        const shadowBuilder = createMeshBuilder();
        shadowBuilder.addSoftEllipse(0.0, 0.04, 0.008, 1.24, 2.58, 7, 0.78, 0.0, 28);
        shadowBuilder.addSoftEllipse(0.0, 0.02, 0.014, 1.48, 2.86, 8, 0.85, 0.0, 32);

        // 3. Sculpted Fastback EV Body Shell (with solid underside so flipping 360° looks crisp!)
        const bodyBuilder = createMeshBuilder();
        const stations = [
            { y: -2.36, wBot: 0.62, wMid: 0.66, wSh: 0.56, wRf: 0.42, zBot: 0.19, zMid: 0.36, zSh: 0.50, zRf: 0.54 },
            { y: -2.22, wBot: 0.80, wMid: 0.86, wSh: 0.76, wRf: 0.58, zBot: 0.17, zMid: 0.44, zSh: 0.63, zRf: 0.67 },
            { y: -1.90, wBot: 0.88, wMid: 0.94, wSh: 0.86, wRf: 0.64, zBot: 0.17, zMid: 0.50, zSh: 0.73, zRf: 0.77 },
            { y: -1.48, wBot: 0.91, wMid: 0.96, wSh: 0.88, wRf: 0.66, zBot: 0.17, zMid: 0.53, zSh: 0.80, zRf: 0.83 },
            { y: -1.06, wBot: 0.91, wMid: 0.95, wSh: 0.87, wRf: 0.70, zBot: 0.17, zMid: 0.55, zSh: 0.88, zRf: 0.91 },
            { y: -0.68, wBot: 0.91, wMid: 0.95, wSh: 0.86, wRf: 0.66, zBot: 0.17, zMid: 0.56, zSh: 0.91, zRf: 1.18 },
            { y: -0.26, wBot: 0.91, wMid: 0.95, wSh: 0.86, wRf: 0.62, zBot: 0.17, zMid: 0.56, zSh: 0.93, zRf: 1.40 },
            { y:  0.18, wBot: 0.91, wMid: 0.96, wSh: 0.87, wRf: 0.61, zBot: 0.17, zMid: 0.57, zSh: 0.95, zRf: 1.44 },
            { y:  0.64, wBot: 0.91, wMid: 0.97, wSh: 0.88, wRf: 0.60, zBot: 0.18, zMid: 0.58, zSh: 0.97, zRf: 1.40 },
            { y:  1.12, wBot: 0.92, wMid: 0.99, wSh: 0.90, wRf: 0.62, zBot: 0.19, zMid: 0.60, zSh: 1.00, zRf: 1.28 },
            { y:  1.54, wBot: 0.91, wMid: 0.98, wSh: 0.89, wRf: 0.65, zBot: 0.21, zMid: 0.62, zSh: 1.01, zRf: 1.13 },
            { y:  1.92, wBot: 0.87, wMid: 0.93, wSh: 0.85, wRf: 0.68, zBot: 0.23, zMid: 0.63, zSh: 0.99, zRf: 1.04 },
            { y:  2.22, wBot: 0.80, wMid: 0.87, wSh: 0.79, wRf: 0.64, zBot: 0.26, zMid: 0.61, zSh: 0.96, zRf: 1.01 },
            { y:  2.36, wBot: 0.70, wMid: 0.77, wSh: 0.72, wRf: 0.58, zBot: 0.28, zMid: 0.55, zSh: 0.88, zRf: 0.92 }
        ];

        const rings = stations.map((s) => [
            [-s.wBot * 0.86, s.y, s.zBot],
            [-s.wBot,        s.y, s.zBot + 0.08],
            [-s.wMid,        s.y, s.zMid],
            [-s.wSh,         s.y, s.zSh],
            [-s.wRf * 1.05,  s.y, (s.zSh + s.zRf) * 0.54],
            [-s.wRf,         s.y, s.zRf - 0.02],
            [ 0.0,           s.y, s.zRf + 0.025],
            [ s.wRf,         s.y, s.zRf - 0.02],
            [ s.wRf * 1.05,  s.y, (s.zSh + s.zRf) * 0.54],
            [ s.wSh,         s.y, s.zSh],
            [ s.wMid,        s.y, s.zMid],
            [ s.wBot,        s.y, s.zBot + 0.08],
            [ s.wBot * 0.86, s.y, s.zBot]
        ]);

        bodyBuilder.addLoft(rings, (i, j) => {
            if (j === 0 || j === 11) return { matId: 2, aux: 0 };
            if (i >= 4 && i <= 10 && (j === 5 || j === 6)) return { matId: 1, aux: 0 };
            if (i >= 5 && i <= 9 && (j === 3 || j === 4 || j === 7 || j === 8)) return { matId: 1, aux: 0 };
            return { matId: 0, aux: 0 };
        });

        // Closed flat EV battery floorpan underside (so flipping car upside-down looks authentic!)
        for (let i = 0; i < rings.length - 1; i++) {
            const l0 = rings[i][0], r0 = rings[i][12];
            const l1 = rings[i + 1][0], r1 = rings[i + 1][12];
            bodyBuilder.addQuad(r0, l0, l1, r1, 2, 0, [0, 0, -1], [0, 0, -1], [0, 0, -1], [0, 0, -1]);
        }
        // Underbody neon LED strip frame (glows when underglow is ON!)
        bodyBuilder.addBox(-0.76, 0.0, 0.165, 0.06, 2.75, 0.03, 8, 1.0);
        bodyBuilder.addBox( 0.76, 0.0, 0.165, 0.06, 2.75, 0.03, 8, 1.0);
        bodyBuilder.addBox( 0.0, -2.18, 0.175, 1.25, 0.06, 0.03, 8, 1.0);
        bodyBuilder.addBox( 0.0,  2.18, 0.245, 1.25, 0.06, 0.03, 8, 1.0);

        // Cap front & rear
        function capRing(ring, yNormal, matId) {
            const cy = ring[0][1];
            const cz = (ring[0][2] + ring[6][2]) * 0.5;
            const center = [0, cy, cz];
            const n = [0, yNormal, 0];
            for (let j = 0; j < ring.length - 1; j++) {
                if (yNormal > 0) bodyBuilder.addTri(center, ring[j + 1], ring[j], matId, 0, n, n, n);
                else bodyBuilder.addTri(center, ring[j], ring[j + 1], matId, 0, n, n, n);
            }
        }
        capRing(rings[0], -1, 0);
        capRing(rings[rings.length - 1], 1, 0);

        // Aero diffuser, splitter, mirrors & stock ducktail lip
        bodyBuilder.addBox(0, 2.34, 0.36, 1.38, 0.14, 0.22, 2, 0);
        bodyBuilder.addBox(0, 2.37, 0.59, 0.44, 0.04, 0.14, 2, 0);
        bodyBuilder.addBox(0, 2.24, 1.03, 1.24, 0.11, 0.035, 2, 0);
        bodyBuilder.addBox(0, -2.35, 0.24, 1.22, 0.12, 0.10, 2, 0);

        for (const side of [-1, 1]) {
            bodyBuilder.addBox(side * 0.96, -0.62, 0.91, 0.16, 0.09, 0.05, 2, 0);
            bodyBuilder.addBox(side * 1.04, -0.60, 0.95, 0.18, 0.14, 0.10, 0, 0);
        }

        // LED Tail-Light Bar + C-Lamps + 3rd Brake Light
        bodyBuilder.addBox(0.0,   2.365, 0.80, 1.38, 0.045, 0.048, 5, 0.0);
        bodyBuilder.addBox(-0.62, 2.355, 0.81, 0.34, 0.08,  0.10,  5, -1.0);
        bodyBuilder.addBox( 0.62, 2.355, 0.81, 0.34, 0.08,  0.10,  5,  1.0);
        bodyBuilder.addBox(-0.79, 2.24,  0.82, 0.07, 0.24,  0.075, 5, -1.0);
        bodyBuilder.addBox( 0.79, 2.24,  0.82, 0.07, 0.24,  0.075, 5,  1.0);
        bodyBuilder.addBox(0.0,   1.36,  1.21, 0.42, 0.06,  0.032, 5, 0.0);

        // Front LED Headlights + DRL
        bodyBuilder.addBox(-0.60, -2.27, 0.57, 0.34, 0.14, 0.075, 6, 0);
        bodyBuilder.addBox( 0.60, -2.27, 0.57, 0.34, 0.14, 0.075, 6, 0);
        bodyBuilder.addBox(-0.68, -2.31, 0.36, 0.22, 0.06, 0.04,  6, 0);
        bodyBuilder.addBox( 0.68, -2.31, 0.36, 0.22, 0.06, 0.04,  6, 0);

        // 4. Separate Centered Left & Right Wheels (so all 4 physically spin around their axles!)
        const wheelLeft = createMeshBuilder();
        wheelLeft.addCenteredWheel(0.35, 0.27, false);
        const wheelRight = createMeshBuilder();
        wheelRight.addCenteredWheel(0.35, 0.27, true);

        // 5. Optional Sport GT Carbon Wing
        const wingBuilder = createMeshBuilder();
        wingBuilder.addBox(-0.46, 2.16, 1.15, 0.05, 0.18, 0.26, 2, 0); // Left pylon
        wingBuilder.addBox( 0.46, 2.16, 1.15, 0.05, 0.18, 0.26, 2, 0); // Right pylon
        wingBuilder.addBox( 0.0,  2.22, 1.29, 1.72, 0.28, 0.045, 2, 0); // Main wing blade
        wingBuilder.addBox(-0.87, 2.22, 1.29, 0.035, 0.34, 0.20, 0, 0); // Painted left endplate
        wingBuilder.addBox( 0.87, 2.22, 1.29, 0.035, 0.34, 0.20, 0, 0); // Painted right endplate

        // 6. Seasonal & Fun 3D Roof Toppers!
        // 6a. Santa Hat (mat 10 aux: 1=red, 2=white)
        const santaBuilder = createMeshBuilder();
        santaBuilder.addTorusRing(0, 0.18, 1.48, 0.38, 0.09, 10, 2.0, 18, 8); // Fluffy white brim
        santaBuilder.addCone(0, 0.18, 1.50, 0.36, 0.72, 10, 1.0, 18, 0.26);   // Tilted red Santa cone
        santaBuilder.addSphere(0, 0.44, 2.22, 0.13, 0.13, 0.13, 10, 2.0, 8, 12); // Fluffy white pom-pom

        // 6b. Halloween Jack-o'-Lantern Pumpkin (mat 10 aux: 3=orange, 4=green stem, 5=glowing eyes)
        const pumpkinBuilder = createMeshBuilder();
        for (let rib = 0; rib < 6; rib++) {
            const ang = (rib / 6) * Math.PI;
            const ox = Math.cos(ang) * 0.09;
            const oy = Math.sin(ang) * 0.09;
            pumpkinBuilder.addSphere(ox, 0.16 + oy, 1.74, 0.30, 0.30, 0.27, 10, 3.0, 8, 10);
        }
        pumpkinBuilder.addBox(0, 0.16, 2.04, 0.08, 0.08, 0.16, 10, 4.0); // Green stem
        // Glowing eyes & grin facing front (-Y)
        pumpkinBuilder.addBox(-0.12, -0.17, 1.80, 0.09, 0.05, 0.08, 10, 5.0);
        pumpkinBuilder.addBox( 0.12, -0.17, 1.80, 0.09, 0.05, 0.08, 10, 5.0);
        pumpkinBuilder.addBox( 0.0,  -0.18, 1.66, 0.22, 0.05, 0.06, 10, 5.0);

        // 6c. Gold Royal Crown (mat 10 aux: 6=gold, 5=glowing gem)
        const crownBuilder = createMeshBuilder();
        crownBuilder.addTorusRing(0, 0.18, 1.50, 0.34, 0.065, 10, 6.0, 20, 8);
        for (let k = 0; k < 6; k++) {
            const a = (k / 6) * Math.PI * 2;
            const px = Math.cos(a) * 0.34;
            const py = 0.18 + Math.sin(a) * 0.34;
            crownBuilder.addCone(px, py, 1.54, 0.095, 0.28, 10, 6.0, 8, 0);
            crownBuilder.addSphere(px, py, 1.84, 0.055, 0.055, 0.055, 10, 5.0, 6, 8);
        }

        // 6d. Cyber Pursuit Lightbar (mat 2 housing + mat 11 flashing cyan/red domes)
        const lightbarBuilder = createMeshBuilder();
        lightbarBuilder.addBox(0, 0.12, 1.48, 0.94, 0.20, 0.07, 2, 0);
        lightbarBuilder.addBox(-0.27, 0.12, 1.54, 0.36, 0.18, 0.08, 11, -1.0);
        lightbarBuilder.addBox( 0.27, 0.12, 1.54, 0.36, 0.18, 0.08, 11,  1.0);

        return {
            road:      { data: roadBuilder.toFloat32Array(),     count: roadBuilder.vertexCount() },
            shadow:    { data: shadowBuilder.toFloat32Array(),   count: shadowBuilder.vertexCount() },
            body:      { data: bodyBuilder.toFloat32Array(),     count: bodyBuilder.vertexCount() },
            wheelL:    { data: wheelLeft.toFloat32Array(),       count: wheelLeft.vertexCount() },
            wheelR:    { data: wheelRight.toFloat32Array(),      count: wheelRight.vertexCount() },
            gtWing:    { data: wingBuilder.toFloat32Array(),     count: wingBuilder.vertexCount() },
            santa:     { data: santaBuilder.toFloat32Array(),    count: santaBuilder.vertexCount() },
            pumpkin:   { data: pumpkinBuilder.toFloat32Array(),  count: pumpkinBuilder.vertexCount() },
            crown:     { data: crownBuilder.toFloat32Array(),    count: crownBuilder.vertexCount() },
            lightbar:  { data: lightbarBuilder.toFloat32Array(), count: lightbarBuilder.vertexCount() }
        };
    }

    const VERT_SRC = `
        precision highp float;
        attribute vec3 a_pos;
        attribute vec3 a_norm;
        attribute float a_mat;
        attribute float a_aux;

        uniform mat4 u_mvp;
        uniform mat3 u_normMat;

        varying vec3 v_norm;
        varying vec3 v_localPos;
        varying float v_mat;
        varying float v_aux;

        void main() {
            v_localPos = a_pos;
            v_norm = normalize(u_normMat * a_norm);
            v_mat = a_mat;
            v_aux = a_aux;
            gl_Position = u_mvp * vec4(a_pos, 1.0);
        }
    `;

    const FRAG_SRC = `
        precision highp float;

        varying vec3 v_norm;
        varying vec3 v_localPos;
        varying float v_mat;
        varying float v_aux;

        uniform vec3 u_paintColor;
        uniform float u_paintSpec;
        uniform vec3 u_rimColor;
        uniform vec3 u_underglowColor;
        uniform float u_underglowIntensity;
        uniform vec3 u_tintBase;
        uniform float u_tintAlpha;
        uniform float u_brakeGlow;
        uniform float u_headlightBoost;
        uniform float u_turnSignal; // -1 right (-X), +1 left (+X), 2 hazards
        uniform float u_roadOffset;
        uniform float u_speedRatio;
        uniform float u_steerCurve;
        uniform float u_time;
        uniform float u_roadAlpha;

        void main() {
            int mat = int(v_mat + 0.5);

            // 9: Animated Cyber-Neon Moving Highway Turntable (curves smoothly with steering!)
            if (mat == 9) {
                float radialFade = clamp(v_aux, 0.0, 1.0);
                float r = length(v_localPos.xy);
                float ringGlow = smoothstep(0.14, 0.0, abs(r - 4.45)) * 0.65;

                // Bend road lanes in the direction the front wheels are steering
                float curvedX = v_localPos.x + u_steerCurve * (v_localPos.y * v_localPos.y) * 0.065;

                // Scrolling dashed center & side highway lines along Y
                float scrollY = v_localPos.y - u_roadOffset;
                float dash = step(0.42, fract(scrollY * 0.42));
                float centerLane = smoothstep(0.08, 0.02, abs(curvedX)) * dash * (0.28 + 0.45 * u_speedRatio);
                float sideLines = (smoothstep(0.07, 0.015, abs(abs(curvedX) - 1.52))) * 0.42;

                // Subtle moving cyber grid
                float gx = smoothstep(0.035, 0.0, abs(fract(curvedX * 0.75 + 0.5) - 0.5));
                float gy = smoothstep(0.035, 0.0, abs(fract(scrollY * 0.75 + 0.5) - 0.5));
                float grid = max(gx, gy) * 0.14;

                vec3 roadBase = vec3(0.05, 0.08, 0.14);
                vec3 cyanAccent = vec3(0.16, 0.82, 1.0);
                vec3 col = roadBase + cyanAccent * (centerLane + sideLines + grid + ringGlow);
                // Underglow bounce onto asphalt
                float ugDist = smoothstep(2.6, 0.4, length(v_localPos.xy * vec2(1.15, 0.62)));
                col += u_underglowColor * u_underglowIntensity * ugDist * 0.34;
                float alpha = radialFade * u_roadAlpha * 0.90;
                gl_FragColor = vec4(clamp(col, 0.0, 1.0), alpha);
                return;
            }

            // 7: Grounded Contact Shadow
            if (mat == 7) {
                float alpha = clamp(v_aux * 0.75 * u_roadAlpha, 0.0, 0.8);
                gl_FragColor = vec4(0.01, 0.02, 0.04, alpha);
                return;
            }

            // 8: Neon Underglow Ring & Underbody Strips
            if (mat == 8) {
                if (u_underglowIntensity < 0.02) discard;
                float pulse = 0.84 + 0.16 * sin(u_time * 4.2);
                float alpha = clamp(v_aux * u_underglowIntensity * pulse * 0.72, 0.0, 0.92);
                gl_FragColor = vec4(u_underglowColor * 1.15, alpha);
                return;
            }

            vec3 N = normalize(v_norm);
            vec3 L = normalize(vec3(0.55, 0.78, 0.65));
            vec3 L2 = normalize(vec3(-0.7, 0.35, -0.55));
            vec3 V = vec3(0.0, 0.0, 1.0);
            vec3 H = normalize(L + V);

            float ndl = max(dot(N, L), 0.0);
            float ndl2 = max(dot(N, L2), 0.0) * 0.35;
            float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
            float fresnel = pow(1.0 - ndv, 2.8);

            vec3 skyCol = vec3(0.45, 0.72, 1.0);
            vec3 groundCol = vec3(0.11, 0.14, 0.22);
            vec3 ambient = mix(groundCol, skyCol, clamp(N.y * 0.5 + 0.5, 0.0, 1.0));

            // 0: Metallic Clearcoat EV Body Paint
            if (mat == 0) {
                float specBroad = pow(max(dot(N, H), 0.0), 26.0) * 0.45;
                float specSharp = pow(max(dot(N, H), 0.0), 115.0) * 1.10 * u_paintSpec;
                vec3 diffuse = u_paintColor * (ambient * 0.68 + vec3(1.0, 0.98, 0.96) * (ndl * 0.72 + ndl2));
                vec3 rim = mix(skyCol, u_underglowColor, u_underglowIntensity * 0.45) * fresnel * 0.48;
                vec3 color = diffuse + rim + vec3(specBroad + specSharp);
                gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
                return;
            }

            // 1: Panoramic Tinted Glass
            if (mat == 1) {
                float spec = pow(max(dot(N, H), 0.0), 100.0) * 1.25;
                float sweep = smoothstep(0.25, 0.95, N.y * 0.65 + sin(v_localPos.y * 2.1) * 0.15);
                vec3 color = mix(u_tintBase, skyCol, clamp(fresnel * 0.62 + sweep * 0.28, 0.0, 0.72)) + vec3(spec);
                gl_FragColor = vec4(clamp(color, 0.0, 1.0), u_tintAlpha);
                return;
            }

            // 2: Carbon Fiber / Matte Aero Trim / GT Wing
            if (mat == 2) {
                float weave = 0.92 + 0.08 * sin(v_localPos.x * 48.0) * sin(v_localPos.y * 48.0);
                vec3 trim = vec3(0.09, 0.11, 0.15) * weave;
                float spec = pow(max(dot(N, H), 0.0), 28.0) * 0.24;
                gl_FragColor = vec4(clamp(trim * (0.68 + ndl * 0.55) + vec3(spec), 0.0, 1.0), 1.0);
                return;
            }

            // 3: Tire Rubber
            if (mat == 3) {
                vec3 rubber = vec3(0.07, 0.08, 0.10) * (0.6 + ndl * 0.45);
                gl_FragColor = vec4(rubber, 1.0);
                return;
            }

            // 4: Custom Metallic Wheel Rim
            if (mat == 4) {
                vec3 alloy = u_rimColor * (0.45 + 0.55 * v_aux);
                float spec = pow(max(dot(N, H), 0.0), 48.0) * 0.72;
                gl_FragColor = vec4(clamp(alloy * (0.55 + ndl * 0.62) + vec3(spec), 0.0, 1.0), 1.0);
                return;
            }

            // 5: LED Tail-Light Bar, Brake Flare & Turn/Hazard Signals
            if (mat == 5) {
                bool hazardBlink = (u_turnSignal > 1.5);
                bool leftBlink = (u_turnSignal < -0.5) && (v_aux < -0.5);
                bool rightBlink = (u_turnSignal > 0.5 && u_turnSignal < 1.5) && (v_aux > 0.5);
                if (leftBlink || rightBlink || (hazardBlink && abs(v_aux) > 0.5)) {
                    gl_FragColor = vec4(1.0, 0.70, 0.08, 1.0);
                    return;
                }
                float g = clamp(u_brakeGlow, 0.85, 1.65);
                gl_FragColor = vec4(clamp(vec3(1.0, 0.12 * g, 0.18 * g) * g, 0.0, 1.0), 1.0);
                return;
            }

            // 6: Front LED Headlights / High-Beam Flash
            if (mat == 6) {
                vec3 drl = vec3(0.84, 0.96, 1.0) * u_headlightBoost;
                gl_FragColor = vec4(clamp(drl, 0.0, 1.0), 1.0);
                return;
            }

            // 11: Flashing Cyber Pursuit Lightbar
            if (mat == 11) {
                float strobe = sin(u_time * 16.0);
                bool isLeft = v_aux < 0.0;
                float on = isLeft ? step(0.0, strobe) : step(0.0, -strobe);
                vec3 base = isLeft ? vec3(0.08, 0.84, 1.0) : vec3(1.0, 0.14, 0.24);
                gl_FragColor = vec4(clamp(base * (0.35 + on * 0.95), 0.0, 1.0), 1.0);
                return;
            }

            // 10: Accessory Solid Colors (1=red, 2=white, 3=pumpkin orange, 4=stem green, 5=glow gold, 6=royal gold)
            int a = int(v_aux + 0.5);
            if (a == 5) {
                float glow = 0.85 + 0.15 * sin(u_time * 6.0);
                gl_FragColor = vec4(1.0 * glow, 0.84 * glow, 0.20 * glow, 1.0);
                return;
            }
            vec3 acc = vec3(0.95, 0.96, 0.98);
            if (a == 1) acc = vec3(0.86, 0.10, 0.16);
            else if (a == 2) acc = vec3(0.96, 0.97, 1.0);
            else if (a == 3) acc = vec3(0.96, 0.44, 0.06);
            else if (a == 4) acc = vec3(0.16, 0.58, 0.22);
            else if (a == 6) acc = vec3(0.98, 0.80, 0.22);
            float spec = pow(max(dot(N, H), 0.0), 42.0) * (a == 6 ? 0.9 : 0.35);
            gl_FragColor = vec4(clamp(acc * (0.48 + ndl * 0.65 + ndl2) + vec3(spec), 0.0, 1.0), 1.0);
        }
    `;

    function compileShader(gl, type, src) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
            console.warn('VoltNavCarToy shader error:', gl.getShaderInfoLog(s));
            gl.deleteShader(s);
            return null;
        }
        return s;
    }

    function createCarToyController(canvas, getVehicleState, options = {}) {
        let gl = null;
        let program = null;
        let locs = null;
        let bufs = null;
        let rafId = null;
        let running = false;

        // Saved customization
        const config = {
            paintColor: options.paintColor || 'pearl-white',
            customHex: options.customHex || '#38bdf8',
            rimStyle: localStorage.getItem('mtvm_toy_rim') || 'silver',
            underglow: localStorage.getItem('mtvm_toy_underglow') || 'cyan',
            tint: localStorage.getItem('mtvm_toy_tint') || 'smoked',
            gtWing: localStorage.getItem('mtvm_toy_wing') === 'true',
            topper: localStorage.getItem('mtvm_toy_topper') || 'none',
            lightsMode: localStorage.getItem('mtvm_toy_lights') || 'auto', // 'auto' | 'highbeam' | 'hazards'
            driveSync: localStorage.getItem('mtvm_toy_drive_sync') !== 'false',
            autoSpin: false
        };

        // 360° Quaternion & Spinner Physics State
        let orientation = makeDefaultQuat();
        let targetResetQuat = null;
        let velYaw = 0;   // rad/s around screen Y
        let velPitch = 0; // rad/s around screen X
        let zoom = 1.0;   // 0.45 .. 2.80
        let targetZoom = 1.0;

        // Driving & Toy Fun Animation State
        let wheelSpin = 0;
        let wheelSteerDeg = 0; // + = steering right (-X), - = steering left (+X)
        let roadOffset = 0;
        let boostTimer = 0;
        let bounceTimer = 0;
        let flashTimer = 0;
        let lastTs = performance.now();

        function initWebGL() {
            if (gl) return true;
            gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true }) ||
                 canvas.getContext('experimental-webgl', { antialias: true, alpha: true, preserveDrawingBuffer: true });
            if (!gl) return false;

            const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
            const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
            if (!vs || !fs) return false;

            program = gl.createProgram();
            gl.attachShader(program, vs);
            gl.attachShader(program, fs);
            gl.linkProgram(program);
            gl.deleteShader(vs);
            gl.deleteShader(fs);
            if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;

            locs = {
                a_pos: gl.getAttribLocation(program, 'a_pos'),
                a_norm: gl.getAttribLocation(program, 'a_norm'),
                a_mat: gl.getAttribLocation(program, 'a_mat'),
                a_aux: gl.getAttribLocation(program, 'a_aux'),
                u_mvp: gl.getUniformLocation(program, 'u_mvp'),
                u_normMat: gl.getUniformLocation(program, 'u_normMat'),
                u_paintColor: gl.getUniformLocation(program, 'u_paintColor'),
                u_paintSpec: gl.getUniformLocation(program, 'u_paintSpec'),
                u_rimColor: gl.getUniformLocation(program, 'u_rimColor'),
                u_underglowColor: gl.getUniformLocation(program, 'u_underglowColor'),
                u_underglowIntensity: gl.getUniformLocation(program, 'u_underglowIntensity'),
                u_tintBase: gl.getUniformLocation(program, 'u_tintBase'),
                u_tintAlpha: gl.getUniformLocation(program, 'u_tintAlpha'),
                u_brakeGlow: gl.getUniformLocation(program, 'u_brakeGlow'),
                u_headlightBoost: gl.getUniformLocation(program, 'u_headlightBoost'),
                u_turnSignal: gl.getUniformLocation(program, 'u_turnSignal'),
                u_roadOffset: gl.getUniformLocation(program, 'u_roadOffset'),
                u_speedRatio: gl.getUniformLocation(program, 'u_speedRatio'),
                u_steerCurve: gl.getUniformLocation(program, 'u_steerCurve'),
                u_time: gl.getUniformLocation(program, 'u_time'),
                u_roadAlpha: gl.getUniformLocation(program, 'u_roadAlpha')
            };

            const geo = buildToyGeometrySet();
            bufs = {};
            Object.keys(geo).forEach((k) => {
                const b = gl.createBuffer();
                gl.bindBuffer(gl.ARRAY_BUFFER, b);
                gl.bufferData(gl.ARRAY_BUFFER, geo[k].data, gl.STATIC_DRAW);
                bufs[k] = { buf: b, count: geo[k].count };
            });
            gl.bindBuffer(gl.ARRAY_BUFFER, null);
            return true;
        }

        function resizeCanvas() {
            if (!gl) return;
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
            const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
            if (canvas.width !== w || canvas.height !== h) {
                canvas.width = w;
                canvas.height = h;
            }
            gl.viewport(0, 0, canvas.width, canvas.height);
        }

        function drawPart(partKey, projView, modelMat) {
            const p = bufs[partKey];
            if (!p || !p.count) return;
            const mvp = mat4Mul(projView, modelMat);
            gl.uniformMatrix4fv(locs.u_mvp, false, mvp);
            gl.uniformMatrix3fv(locs.u_normMat, false, mat3UpperLeft(modelMat));
            const stride = 8 * 4;
            gl.bindBuffer(gl.ARRAY_BUFFER, p.buf);
            gl.enableVertexAttribArray(locs.a_pos);
            gl.vertexAttribPointer(locs.a_pos, 3, gl.FLOAT, false, stride, 0);
            gl.enableVertexAttribArray(locs.a_norm);
            gl.vertexAttribPointer(locs.a_norm, 3, gl.FLOAT, false, stride, 12);
            gl.enableVertexAttribArray(locs.a_mat);
            gl.vertexAttribPointer(locs.a_mat, 1, gl.FLOAT, false, stride, 24);
            gl.enableVertexAttribArray(locs.a_aux);
            gl.vertexAttribPointer(locs.a_aux, 1, gl.FLOAT, false, stride, 28);
            gl.drawArrays(gl.TRIANGLES, 0, p.count);
        }

        function hsvToRgb(h) {
            const c = 1, x = 1 - Math.abs(((h * 6) % 2) - 1);
            const seg = Math.floor(h * 6) % 6;
            if (seg === 0) return [c, x, 0];
            if (seg === 1) return [x, c, 0];
            if (seg === 2) return [0, c, x];
            if (seg === 3) return [0, x, c];
            if (seg === 4) return [x, 0, c];
            return [c, 0, x];
        }

        function renderFrame(now) {
            if (!running) return;
            rafId = requestAnimationFrame(renderFrame);
            if (!gl || !program) return;

            const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) * 0.001));
            lastTs = now;
            resizeCanvas();

            // Smooth zoom easing
            zoom += (targetZoom - zoom) * Math.min(1, dt * 12);

            // Smooth reset slerp OR momentum spinner physics!
            if (targetResetQuat) {
                orientation = quatSlerp(orientation, targetResetQuat, Math.min(1, dt * 7.5));
                const dot = Math.abs(
                    orientation[0] * targetResetQuat[0] +
                    orientation[1] * targetResetQuat[1] +
                    orientation[2] * targetResetQuat[2] +
                    orientation[3] * targetResetQuat[3]
                );
                if (dot > 0.9995) {
                    orientation = targetResetQuat;
                    targetResetQuat = null;
                }
            } else {
                if (config.autoSpin) {
                    velYaw = Math.max(velYaw, 0.95);
                }
                if (Math.abs(velYaw) > 0.001 || Math.abs(velPitch) > 0.001) {
                    const qY = quatFromAxisAngle(0, 1, 0, velYaw * dt);
                    const qX = quatFromAxisAngle(1, 0, 0, velPitch * dt);
                    orientation = quatNormalize(quatMul(quatMul(qY, qX), orientation));
                    const damping = config.autoSpin ? 0.985 : Math.pow(0.16, dt);
                    velYaw *= damping;
                    velPitch *= damping;
                    if (!config.autoSpin && Math.abs(velYaw) < 0.015) velYaw = 0;
                    if (Math.abs(velPitch) < 0.015) velPitch = 0;
                }
            }

            // Live driving telemetry + optional Turbo Rev boost!
            const v = (typeof getVehicleState === 'function' ? getVehicleState() : null) || {};
            if (boostTimer > 0) boostTimer = Math.max(0, boostTimer - dt);
            if (bounceTimer > 0) bounceTimer = Math.max(0, bounceTimer - dt);
            if (flashTimer > 0) flashTimer = Math.max(0, flashTimer - dt);

            const liveSpeedMps = config.driveSync ? Math.max(0, Number(v.speedMps) || 0) : 0;
            const boostSpeedMps = boostTimer > 0 ? (34 * Math.sin((boostTimer / 2.2) * Math.PI)) : 0;
            const effectiveSpeedMps = Math.max(liveSpeedMps, boostSpeedMps);
            const speedRatio = Math.min(1.0, effectiveSpeedMps / 28.0);

            // Automatic front-wheel steering!
            // - While driving: steers automatically into the real turn direction (heading rate + upcoming turn)
            // - During Turbo Rev: playful S-curve weave so steering is visible even while parked
            // - While spinning toy when parked: subtle kinetic wheel turn into flick momentum
            let targetSteerDeg = 0;
            if (boostTimer > 0) {
                targetSteerDeg = Math.sin(((2.2 - boostTimer) / 2.2) * Math.PI * 2.5) * 24;
            } else if (config.driveSync && (liveSpeedMps > 0.25 || Math.abs(Number(v.steerDeg) || 0) > 0.5)) {
                targetSteerDeg = Math.max(-32, Math.min(32, Number(v.steerDeg) || 0));
            } else if (Math.abs(velYaw) > 0.25) {
                targetSteerDeg = Math.max(-26, Math.min(26, velYaw * 3.4));
            }
            wheelSteerDeg += (targetSteerDeg - wheelSteerDeg) * Math.min(1, dt * 10.5);

            // Spin all 4 wheels forward & scroll moving 3D highway proportionally to real driving speed!
            const dirSign = v.gear === 'R' && boostTimer <= 0 ? -1 : 1;
            wheelSpin = (wheelSpin + dirSign * effectiveSpeedMps * dt * 2.85) % (Math.PI * 2);
            roadOffset = (roadOffset + dirSign * effectiveSpeedMps * dt * 0.95) % 100.0;

            const hopZ = bounceTimer > 0 ? Math.sin((bounceTimer / 0.42) * Math.PI) * 0.36 : 0;
            const driveRollRad = config.driveSync
                ? ((Number(v.rollDeg) || 0) * Math.PI / 180)
                : (wheelSteerDeg * 0.0022);
            const drivePitchRad = (config.driveSync ? ((Number(v.accelPitchDeg) || 0) * Math.PI / 180) : 0) + (boostTimer > 0 ? -0.045 : 0);

            // Camera projection & view
            const aspect = canvas.width / Math.max(1, canvas.height);
            const camDist = 7.4 / zoom;
            const proj = mat4Perspective(38 * Math.PI / 180, aspect, 0.2, 60.0);
            const view = mat4Translate(0, -0.22, -camDist);
            const projView = mat4Mul(proj, view);

            // Base orbit rotation matrix (car centered vertically at z = 0.65m)
            const orbitMat = mat4FromQuat(orientation);
            const centerShift = mat4Translate(0, 0, -0.62);
            const baseWorld = mat4Mul(orbitMat, centerShift);

            // Fade road deck smoothly if user flips car upside-down to admire underglow/floorpan!
            const upViewZ = orbitMat[10]; // local +Z projected onto camera +Z
            const roadAlpha = Math.min(1.0, Math.max(0.0, (upViewZ + 0.35) * 1.4));

            // Dynamic car body suspension matrix (bounce + corner roll + accel/brake pitch)
            let carBodyMat = mat4Mul(baseWorld, mat4Translate(0, 0, hopZ));
            if (Math.abs(driveRollRad) > 0.0005) carBodyMat = mat4Mul(carBodyMat, mat4RotateY(driveRollRad));
            if (Math.abs(drivePitchRad) > 0.0005) carBodyMat = mat4Mul(carBodyMat, mat4RotateX(drivePitchRad));

            // Resolve Paint, Rim, Underglow, Tint & Lights
            const presets = window.VoltNav3DCar?.PAINT_PRESETS || {};
            const hexFn = window.VoltNav3DCar?.hexToRgb01;
            const customRgb = config.paintColor === 'custom' && hexFn ? hexFn(config.customHex) : null;
            const paint = customRgb
                ? { rgb: customRgb, spec: 1.2 }
                : (presets[config.paintColor] || { rgb: [0.94, 0.96, 0.99], spec: 1.0 });

            const rim = RIM_PRESETS[config.rimStyle] || RIM_PRESETS.silver;
            const ug = UNDERGLOW_PRESETS[config.underglow] || UNDERGLOW_PRESETS.cyan;
            const ugRgb = ug.rainbow ? hsvToRgb((now * 0.00018) % 1) : ug.rgb;
            const tint = TINT_PRESETS[config.tint] || TINT_PRESETS.smoked;

            const isBraking = config.driveSync && Boolean(v.isBraking);
            const brakeGlow = isBraking ? 1.62 : (config.lightsMode === 'highbeam' ? 1.35 : 0.98);
            const headlightBoost = (config.lightsMode === 'highbeam' || flashTimer > 0 || boostTimer > 0) ? 1.45 : 1.02;

            // Match rear turn signal side in right-handed toy coords (-X = right, +X = left)
            let turnSignalVal = 0.0;
            const blinkOn = Math.floor(now / 360) % 2 === 0;
            if (config.lightsMode === 'hazards') {
                if (blinkOn) turnSignalVal = 2.0;
            } else if (config.driveSync && (v.turnSignal === 'left' || v.turnSignal === 'right')) {
                if (blinkOn) turnSignalVal = v.turnSignal === 'right' ? -1.0 : 1.0;
            }

            // Clear & Render
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
            gl.useProgram(program);
            gl.disable(gl.CULL_FACE);
            gl.enable(gl.DEPTH_TEST);
            gl.depthFunc(gl.LEQUAL);
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

            gl.uniform3fv(locs.u_paintColor, new Float32Array(paint.rgb));
            gl.uniform1f(locs.u_paintSpec, paint.spec);
            gl.uniform3fv(locs.u_rimColor, new Float32Array(rim.rgb));
            gl.uniform3fv(locs.u_underglowColor, new Float32Array(ugRgb));
            gl.uniform1f(locs.u_underglowIntensity, ug.intensity);
            gl.uniform3fv(locs.u_tintBase, new Float32Array(tint.base));
            gl.uniform1f(locs.u_tintAlpha, tint.alpha);
            gl.uniform1f(locs.u_brakeGlow, brakeGlow);
            gl.uniform1f(locs.u_headlightBoost, headlightBoost);
            gl.uniform1f(locs.u_turnSignal, turnSignalVal);
            gl.uniform1f(locs.u_roadOffset, roadOffset);
            gl.uniform1f(locs.u_speedRatio, speedRatio);
            gl.uniform1f(locs.u_steerCurve, wheelSteerDeg / 30.0);
            gl.uniform1f(locs.u_time, now * 0.001);
            gl.uniform1f(locs.u_roadAlpha, roadAlpha);

            // Pass 1: Moving Highway Deck + Grounded Shadow + Underglow Pool
            gl.depthMask(false);
            if (roadAlpha > 0.02) {
                drawPart('road', projView, baseWorld);
                drawPart('shadow', projView, baseWorld);
            }

            // Pass 2: Solid 3D EV Car Body + Accessories
            gl.depthMask(true);
            drawPart('body', projView, carBodyMat);
            if (config.gtWing) drawPart('gtWing', projView, carBodyMat);
            if (config.topper === 'santa') drawPart('santa', projView, carBodyMat);
            else if (config.topper === 'pumpkin') drawPart('pumpkin', projView, carBodyMat);
            else if (config.topper === 'crown') drawPart('crown', projView, carBodyMat);
            else if (config.topper === 'lightbar') drawPart('lightbar', projView, carBodyMat);

            // Pass 3: Four Physically Spinning & Auto-Steering 3D Aero Wheels (Ackermann + Subtle Rear-Axle Steer!)
            const baseSteerRad = (wheelSteerDeg * Math.PI) / 180;
            // In right-handed car coords (-Y forward, +Z up): -X is car's RIGHT, +X is car's LEFT
            // Turning RIGHT (+steerDeg) pivots wheel fronts toward -X via mat4RotateZ(-rad)
            const frontRightRad = -baseSteerRad * (wheelSteerDeg > 0 ? 1.12 : 0.90);
            const frontLeftRad  = -baseSteerRad * (wheelSteerDeg < 0 ? 1.12 : 0.90);
            const rearCounterRad = baseSteerRad * 0.12 * (1 - speedRatio * 0.65);

            const wheelSpecs = [
                { x: -0.87, y: -1.42, z: 0.35, key: 'wheelL', steerRad: frontRightRad }, // Front-Right (-X)
                { x:  0.87, y: -1.42, z: 0.35, key: 'wheelR', steerRad: frontLeftRad  }, // Front-Left  (+X)
                { x: -0.89, y:  1.42, z: 0.35, key: 'wheelL', steerRad: rearCounterRad }, // Rear-Right
                { x:  0.89, y:  1.42, z: 0.35, key: 'wheelR', steerRad: rearCounterRad }  // Rear-Left
            ];
            const spinMat = mat4RotateX(wheelSpin);
            for (const w of wheelSpecs) {
                let wm = mat4Mul(carBodyMat, mat4Translate(w.x, w.y, w.z));
                if (Math.abs(w.steerRad) > 0.001) {
                    wm = mat4Mul(wm, mat4RotateZ(w.steerRad));
                }
                wm = mat4Mul(wm, spinMat);
                drawPart(w.key, projView, wm);
            }

            // Notify live speed & steering telemetry callback if provided
            if (typeof options.onFrameTelemetry === 'function') {
                options.onFrameTelemetry({
                    speedMps: effectiveSpeedMps,
                    steerDeg: wheelSteerDeg,
                    zoom,
                    gear: boostTimer > 0 ? 'S+' : (v.gear || 'P'),
                    isBoosting: boostTimer > 0
                });
            }
        }

        /* --------------------------------------------------------------------
         * Interactive 360° Orbit + Flick Spinner + 2-Finger Pinch-to-Zoom Input
         * -------------------------------------------------------------------- */
        let dragActive = false;
        let lastX = 0, lastY = 0, lastMoveTs = 0;
        let downX = 0, downY = 0, downTs = 0;
        let pinchStartDist = 0, pinchStartZoom = 1.0;

        function applyDragDelta(dx, dy, dtSec) {
            targetResetQuat = null;
            const sens = 0.0085;
            const dYaw = dx * sens;
            const dPitch = dy * sens;
            const qY = quatFromAxisAngle(0, 1, 0, dYaw);
            const qX = quatFromAxisAngle(1, 0, 0, dPitch);
            orientation = quatNormalize(quatMul(quatMul(qY, qX), orientation));
            const safeDt = Math.max(0.008, dtSec);
            velYaw = Math.max(-18, Math.min(18, dYaw / safeDt));
            velPitch = Math.max(-18, Math.min(18, dPitch / safeDt));
        }

        function triggerPlayfulHop() {
            bounceTimer = 0.42;
            flashTimer = 0.65;
            window.VoltNavSfx?.playHop();
            window.VoltNavSfx?.playHorn(true);
            if (typeof options.onTapCar === 'function') options.onTapCar();
        }

        // Mouse drag + wheel
        canvas.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            dragActive = true;
            lastX = downX = e.clientX;
            lastY = downY = e.clientY;
            lastMoveTs = downTs = performance.now();
            velYaw = 0;
            velPitch = 0;
        });

        window.addEventListener('mousemove', (e) => {
            if (!dragActive) return;
            const now = performance.now();
            applyDragDelta(e.clientX - lastX, e.clientY - lastY, (now - lastMoveTs) * 0.001);
            lastX = e.clientX;
            lastY = e.clientY;
            lastMoveTs = now;
        });

        window.addEventListener('mouseup', (e) => {
            if (!dragActive) return;
            dragActive = false;
            const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
            if (moved < 8 && (performance.now() - downTs) < 280) {
                triggerPlayfulHop();
            } else {
                const spinSpeed = Math.hypot(velYaw, velPitch);
                if (spinSpeed > 4.5) window.VoltNavSfx?.playSpinWhoosh(Math.min(1.4, spinSpeed / 9));
            }
        });

        canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const factor = e.deltaY < 0 ? 1.12 : 0.89;
            setZoom(targetZoom * factor);
        }, { passive: false });

        // Touch: 1-finger 360° all-axis spin + 2-finger pinch-in / pinch-out zoom!
        canvas.addEventListener('touchstart', (e) => {
            e.stopPropagation();
            if (e.touches.length === 1) {
                dragActive = true;
                pinchStartDist = 0;
                const t = e.touches[0];
                lastX = downX = t.clientX;
                lastY = downY = t.clientY;
                lastMoveTs = downTs = performance.now();
                velYaw = 0;
                velPitch = 0;
            } else if (e.touches.length === 2) {
                dragActive = false;
                pinchStartDist = Math.hypot(
                    e.touches[0].clientX - e.touches[1].clientX,
                    e.touches[0].clientY - e.touches[1].clientY
                );
                pinchStartZoom = targetZoom;
            }
        }, { passive: true });

        canvas.addEventListener('touchmove', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.touches.length === 1 && dragActive) {
                const t = e.touches[0];
                const now = performance.now();
                applyDragDelta(t.clientX - lastX, t.clientY - lastY, (now - lastMoveTs) * 0.001);
                lastX = t.clientX;
                lastY = t.clientY;
                lastMoveTs = now;
            } else if (e.touches.length === 2 && pinchStartDist > 10) {
                const dist = Math.hypot(
                    e.touches[0].clientX - e.touches[1].clientX,
                    e.touches[0].clientY - e.touches[1].clientY
                );
                setZoom(pinchStartZoom * (dist / pinchStartDist));
            }
        }, { passive: false });

        canvas.addEventListener('touchend', (e) => {
            e.stopPropagation();
            if (e.touches.length === 1) {
                const t = e.touches[0];
                dragActive = true;
                pinchStartDist = 0;
                lastX = t.clientX;
                lastY = t.clientY;
                lastMoveTs = performance.now();
            } else if (e.touches.length === 0) {
                if (dragActive) {
                    const moved = Math.hypot(lastX - downX, lastY - downY);
                    if (moved < 10 && (performance.now() - downTs) < 280) {
                        triggerPlayfulHop();
                    } else {
                        const spinSpeed = Math.hypot(velYaw, velPitch);
                        if (spinSpeed > 4.5) window.VoltNavSfx?.playSpinWhoosh(Math.min(1.4, spinSpeed / 9));
                    }
                }
                dragActive = false;
                pinchStartDist = 0;
            }
        }, { passive: true });

        function setZoom(val) {
            targetZoom = Math.min(2.8, Math.max(0.45, Number(val) || 1.0));
            return targetZoom;
        }

        return {
            start() {
                if (running) return;
                if (!initWebGL()) return;
                running = true;
                lastTs = performance.now();
                rafId = requestAnimationFrame(renderFrame);
            },
            stop() {
                running = false;
                if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
            },
            isRunning: () => running,
            getConfig: () => ({ ...config, zoom: targetZoom }),
            setPaint(colorId, customHex) {
                config.paintColor = colorId || 'pearl-white';
                if (customHex) config.customHex = customHex;
            },
            setRimStyle(style) {
                if (!RIM_PRESETS[style]) return;
                config.rimStyle = style;
                localStorage.setItem('mtvm_toy_rim', style);
            },
            setUnderglow(id) {
                if (!UNDERGLOW_PRESETS[id]) return;
                config.underglow = id;
                localStorage.setItem('mtvm_toy_underglow', id);
            },
            setTint(id) {
                if (!TINT_PRESETS[id]) return;
                config.tint = id;
                localStorage.setItem('mtvm_toy_tint', id);
            },
            setGtWing(enabled) {
                config.gtWing = Boolean(enabled);
                localStorage.setItem('mtvm_toy_wing', String(config.gtWing));
            },
            setTopper(id) {
                config.topper = id || 'none';
                localStorage.setItem('mtvm_toy_topper', config.topper);
            },
            setLightsMode(mode) {
                config.lightsMode = mode || 'auto';
                localStorage.setItem('mtvm_toy_lights', config.lightsMode);
            },
            setDriveSync(enabled) {
                config.driveSync = Boolean(enabled);
                localStorage.setItem('mtvm_toy_drive_sync', String(config.driveSync));
            },
            setAutoSpin(enabled) {
                config.autoSpin = Boolean(enabled);
            },
            setZoom,
            spinImpulse(yawBoost = 11.5, pitchBoost = 2.4) {
                targetResetQuat = null;
                velYaw = (Math.random() > 0.2 ? 1 : -1) * yawBoost;
                velPitch = (Math.random() - 0.5) * pitchBoost;
                bounceTimer = 0.28;
            },
            turboBoost() {
                boostTimer = 2.2;
                flashTimer = 0.55;
            },
            hop: triggerPlayfulHop,
            resetView() {
                velYaw = 0;
                velPitch = 0;
                config.autoSpin = false;
                targetResetQuat = makeDefaultQuat();
                targetZoom = 1.0;
            }
        };
    }

    /* ========================================================================
     * 3D Car Toy Interactive Snow-Cone Shovel Heightfield Engine (v2.4.0)
     * - 96-column layered snow heightfield rendered over the 3D EV Car Toy
     * - Strict TOP-ONLY scooping: carving only engages on the top snow crust
     * - Layer-by-layer snow-cone shaving: each swipe pass shaves at most one
     *   clean snow layer (~8.5% depth) with rounded parabolic scoop bowls
     * - Continuous falling snow + drift repose actively refills scooped holes!
     * ======================================================================== */
    function createSnowShovelController(snowCanvas, stageEl, options = {}) {
        const ctx = snowCanvas.getContext('2d');
        if (!ctx) return null;

        const NUM_COLS = 96;
        const LAYER_THICKNESS = 0.085; // ~11-12 crisp snow layers top to bottom
        const MAX_SNOW_HEIGHT = 0.92;
        const STARTER_BASE_HEIGHT = 0.56;

        const heights = new Float32Array(NUM_COLS);
        const strokeFloor = new Float32Array(NUM_COLS);
        const driftShape = new Float32Array(NUM_COLS);

        // Precompute subtle organic rolling snowdrift silhouette across columns
        for (let i = 0; i < NUM_COLS; i++) {
            const u = i / (NUM_COLS - 1);
            const dome = Math.sin(u * Math.PI) * 0.095;
            const wave = Math.sin(u * Math.PI * 3.1 + 0.6) * 0.028 + Math.cos(u * Math.PI * 5.2) * 0.014;
            driftShape[i] = dome + wave;
        }

        let cssW = 320;
        let cssH = 260;
        let dpr = 1;
        let running = false;
        let rafId = null;
        let lastTs = performance.now();

        let snowActive = false;
        let shovelMode = false;
        let isDrivingNow = false;
        let targetSnowBaseline = 0;
        let seasonSnowTarget = 0;
        let lastReportedPct = -1;
        let lastReportedDriving = null;

        const getDriveTelemetry = typeof options.getDriveTelemetry === 'function'
            ? options.getDriveTelemetry
            : () => ({ isDriving: false, speedMps: 0 });

        function checkDrivingNow() {
            const tele = getDriveTelemetry() || {};
            const speedMps = Number(tele.speedMps || 0);
            return Boolean(tele.isDriving) && speedMps >= 1.2;
        }

        // Falling snowflakes & flung scooped snow-cone chunks
        const flakes = [];
        const chunks = [];
        const sparkles = [];
        const FLAKE_COUNT = 78;

        // Pointer & Shovel Blade Visual State
        let pointerId = null;
        let pointerDown = false;
        let pointerInside = false;
        let px = 0;
        let py = 0;
        let prevPx = 0;
        let prevPy = 0;
        let swipeVx = 0;
        let swipeVy = 0;
        let swipeDirSign = 0;
        let swipeDirTravel = 0;
        let shovelTiltRad = -0.35;
        let bladeSnowLoad = 0;
        let deepBlockedTimer = 0;
        let lastWarnMs = 0;

        function seedFlakes() {
            flakes.length = 0;
            for (let i = 0; i < FLAKE_COUNT; i++) {
                flakes.push(makeFlake(true));
            }
            sparkles.length = 0;
            for (let i = 0; i < 34; i++) {
                sparkles.push({
                    colFrac: Math.random(),
                    depthFrac: 0.04 + Math.random() * 0.78,
                    phase: Math.random() * Math.PI * 2,
                    speed: 1.8 + Math.random() * 2.8,
                    size: 1.0 + Math.random() * 1.4
                });
            }
        }

        function makeFlake(randomY = false) {
            return {
                x: Math.random() * Math.max(120, cssW),
                y: randomY ? Math.random() * Math.max(120, cssH) : (-6 - Math.random() * 28),
                r: 1.5 + Math.random() * 2.8,
                vy: 38 + Math.random() * 58,
                vx: (Math.random() - 0.5) * 18,
                swayPhase: Math.random() * Math.PI * 2,
                swayAmp: 10 + Math.random() * 18,
                alpha: 0.58 + Math.random() * 0.42
            };
        }

        function resizeCanvas() {
            const rect = snowCanvas.getBoundingClientRect();
            const w = Math.max(1, Math.round(rect.width || stageEl?.clientWidth || 320));
            const h = Math.max(1, Math.round(rect.height || stageEl?.clientHeight || 260));
            const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
            if (w !== cssW || h !== cssH || nextDpr !== dpr || snowCanvas.width !== Math.round(w * nextDpr)) {
                cssW = w;
                cssH = h;
                dpr = nextDpr;
                snowCanvas.width = Math.round(cssW * dpr);
                snowCanvas.height = Math.round(cssH * dpr);
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            }
        }

        function getAverageHeight() {
            let sum = 0;
            for (let i = 0; i < NUM_COLS; i++) sum += heights[i];
            return sum / NUM_COLS;
        }

        function getSnowPercent() {
            if (!snowActive) return 0;
            return Math.min(100, Math.max(0, Math.round((getAverageHeight() / MAX_SNOW_HEIGHT) * 100)));
        }

        function notifyStatus(force = false) {
            const pct = getSnowPercent();
            if (!force && pct === lastReportedPct && isDrivingNow === lastReportedDriving) return;
            lastReportedPct = pct;
            lastReportedDriving = isDrivingNow;
            if (typeof options.onSnowChange === 'function') {
                options.onSnowChange({
                    active: snowActive,
                    shovelMode,
                    isDriving: isDrivingNow,
                    percent: pct
                });
            }
        }

        function seedStarterSnowbank(baseLevel = STARTER_BASE_HEIGHT) {
            const base = Math.min(MAX_SNOW_HEIGHT - 0.08, Math.max(0.28, baseLevel));
            targetSnowBaseline = Math.max(targetSnowBaseline, base);
            for (let i = 0; i < NUM_COLS; i++) {
                const desired = Math.min(MAX_SNOW_HEIGHT, Math.max(0.18, base + driftShape[i]));
                if (heights[i] < desired) {
                    heights[i] = desired;
                }
            }
            snowActive = true;
            if (flakes.length === 0) seedFlakes();
            notifyStatus(true);
        }

        function snapshotStrokeFloor() {
            for (let i = 0; i < NUM_COLS; i++) {
                strokeFloor[i] = Math.max(0, heights[i] - LAYER_THICKNESS);
            }
        }

        function spawnScoopChunks(x, y, vx, vy, amount) {
            const count = Math.min(14, Math.max(3, Math.round(amount * 190)));
            const speedNorm = Math.min(1.8, Math.max(0.55, Math.hypot(vx, vy) / 280));
            for (let i = 0; i < count; i++) {
                if (chunks.length > 130) chunks.shift();
                const spread = (Math.random() - 0.5) * 150;
                const dirX = Math.max(-240, Math.min(240, vx * 0.42)) + spread;
                const upY = -(95 + Math.random() * 145) * speedNorm + Math.min(0, vy * 0.25);
                chunks.push({
                    x: x + (Math.random() - 0.5) * 26,
                    y: y + (Math.random() - 0.5) * 10,
                    vx: dirX,
                    vy: upY,
                    r: 2.0 + Math.random() * 4.4,
                    alpha: 0.95,
                    life: 0.48 + Math.random() * 0.42,
                    maxLife: 0.9,
                    icy: Math.random() < 0.35
                });
            }
        }

        function flingBladeSnow() {
            if (bladeSnowLoad <= 0.12) {
                bladeSnowLoad = 0;
                return;
            }
            spawnScoopChunks(px, py - 8, swipeVx * 0.9, -150, bladeSnowLoad * 0.08);
            bladeSnowLoad = 0;
        }

        // Strict TOP-ONLY, layer-by-layer snow-cone scooping at a single point (x, y)
        function applyScoopAt(x, y, vx, vy) {
            if (!snowActive || cssW <= 0 || cssH <= 0) return;

            const normX = Math.max(0, Math.min(1, x / cssW));
            const centerCol = Math.round(normX * (NUM_COLS - 1));
            const centerH = heights[centerCol];
            const centerSurfaceY = cssH * (1 - centerH);

            // Top-Only Rule: if the user pokes/drags DEEP below the top snow surface,
            // refuse to tunnel underneath and show a helpful "top-only" cue!
            const DEEP_BELOW_MARGIN_PX = 46;
            const ABOVE_SURFACE_MARGIN_PX = 38;

            const scoopRadiusPx = Math.max(30, Math.min(54, cssW * 0.11));
            const colWidthPx = cssW / (NUM_COLS - 1);
            const radiusCols = Math.max(3, Math.round(scoopRadiusPx / Math.max(1, colWidthPx)));
            const startCol = Math.max(0, centerCol - radiusCols);
            const endCol = Math.min(NUM_COLS - 1, centerCol + radiusCols);

            // Check if ANY column within the shovel blade is at its top surface
            let anyInTopBand = false;
            let anyDeepBlocked = false;
            for (let i = startCol; i <= endCol; i++) {
                if (heights[i] < 0.012) continue;
                const surfY = cssH * (1 - heights[i]);
                if (y >= surfY - ABOVE_SURFACE_MARGIN_PX && y <= surfY + DEEP_BELOW_MARGIN_PX) {
                    anyInTopBand = true;
                    break;
                } else if (y > surfY + DEEP_BELOW_MARGIN_PX) {
                    anyDeepBlocked = true;
                }
            }

            if (!anyInTopBand) {
                if (anyDeepBlocked && centerH >= 0.03 && y > centerSurfaceY + DEEP_BELOW_MARGIN_PX) {
                    deepBlockedTimer = 0.62;
                    const nowMs = performance.now();
                    if (nowMs - lastWarnMs > 1400) {
                        lastWarnMs = nowMs;
                        if (typeof options.onTopOnlyWarning === 'function') {
                            options.onTopOnlyWarning();
                        }
                    }
                }
                return;
            }

            // Carve a smooth rounded snow-cone bowl strictly on the TOP crust, capped to 1 layer per pass!
            let totalCarved = 0;
            const speedBoost = Math.min(1.35, Math.max(0.65, Math.hypot(vx, vy) / 220));
            const baseShave = LAYER_THICKNESS * 0.62 * speedBoost;

            for (let i = startCol; i <= endCol; i++) {
                const h = heights[i];
                if (h <= strokeFloor[i] + 0.0005 || h < 0.008) continue;

                const surfY = cssH * (1 - h);
                if (y < surfY - ABOVE_SURFACE_MARGIN_PX - 10 || y > surfY + DEEP_BELOW_MARGIN_PX + 10) {
                    continue;
                }

                const distNorm = Math.abs(i - centerCol) / (radiusCols + 0.35);
                if (distNorm >= 1) continue;
                // Parabolic snow-cone scoop bowl profile
                const bowl = (1 - distNorm * distNorm);

                // Combine pointer depth into the top crust + smooth shave so both gliding & dipping feel great
                const dipNorm = Math.max(0.018, (y - (surfY - 18)) / Math.max(100, cssH));
                const desiredCut = Math.max(baseShave * bowl, dipNorm * bowl * 0.85);
                const nextH = Math.max(strokeFloor[i], Math.max(0, h - desiredCut));
                const delta = h - nextH;
                if (delta > 0.0004) {
                    heights[i] = nextH;
                    totalCarved += delta;
                }
            }

            if (totalCarved > 0.0012) {
                deepBlockedTimer = 0;
                bladeSnowLoad = Math.min(1.0, bladeSnowLoad + totalCarved * 16);
                spawnScoopChunks(x, Math.min(y, centerSurfaceY + 8), vx, vy, totalCarved);
                window.VoltNavSfx?.playSnowScoop(Math.min(1.25, 0.72 + totalCarved * 8));
                notifyStatus(false);
            }
        }

        function getCanvasPoint(e) {
            const rect = snowCanvas.getBoundingClientRect();
            return {
                x: e.clientX - rect.left,
                y: e.clientY - rect.top
            };
        }

        snowCanvas.addEventListener('pointerdown', (e) => {
            if (!shovelMode) return;
            e.preventDefault();
            e.stopPropagation();
            pointerId = e.pointerId;
            pointerDown = true;
            pointerInside = true;
            try { snowCanvas.setPointerCapture(e.pointerId); } catch (_) {}

            const pt = getCanvasPoint(e);
            px = prevPx = pt.x;
            py = prevPy = pt.y;
            swipeVx = 0;
            swipeVy = 0;
            swipeDirSign = 0;
            swipeDirTravel = 0;

            // Snapshot one-layer ceiling for this scoop pass!
            snapshotStrokeFloor();
            applyScoopAt(px, py, 90, -20);
        });

        snowCanvas.addEventListener('pointermove', (e) => {
            if (!shovelMode) return;
            const pt = getCanvasPoint(e);
            pointerInside = true;

            if (!pointerDown || (pointerId !== null && e.pointerId !== pointerId)) {
                px = pt.x;
                py = pt.y;
                return;
            }

            e.preventDefault();
            e.stopPropagation();

            const dx = pt.x - prevPx;
            const dy = pt.y - prevPy;
            const dist = Math.hypot(dx, dy);

            // Detect deliberate back-and-forth swipe reversal so user can shave layer-by-layer smoothly!
            if (Math.abs(dx) > 2.5) {
                const dir = dx > 0 ? 1 : -1;
                if (swipeDirSign === 0) {
                    swipeDirSign = dir;
                    swipeDirTravel = Math.abs(dx);
                } else if (dir === swipeDirSign) {
                    swipeDirTravel += Math.abs(dx);
                } else if (swipeDirTravel > 36) {
                    swipeDirSign = dir;
                    swipeDirTravel = Math.abs(dx);
                    flingBladeSnow();
                    snapshotStrokeFloor();
                }
            }

            const approxDt = 0.016;
            swipeVx = swipeVx * 0.45 + (dx / approxDt) * 0.55;
            swipeVy = swipeVy * 0.45 + (dy / approxDt) * 0.55;

            // Interpolate along fast drags so scooped troughs are silky smooth
            const steps = Math.max(1, Math.min(10, Math.ceil(dist / 10)));
            for (let s = 1; s <= steps; s++) {
                const t = s / steps;
                applyScoopAt(prevPx + dx * t, prevPy + dy * t, swipeVx, swipeVy);
            }

            px = prevPx = pt.x;
            py = prevPy = pt.y;
        });

        function finishPointer(e) {
            if (pointerId !== null && e && e.pointerId !== undefined && e.pointerId !== pointerId) return;
            if (pointerDown) {
                flingBladeSnow();
            }
            pointerDown = false;
            pointerId = null;
            swipeDirSign = 0;
            swipeDirTravel = 0;
        }

        snowCanvas.addEventListener('pointerup', finishPointer);
        snowCanvas.addEventListener('pointercancel', finishPointer);
        snowCanvas.addEventListener('pointerleave', () => {
            if (!pointerDown) pointerInside = false;
        });

        function stepSimulation(dt, now) {
            const driving = checkDrivingNow();
            const driveChanged = driving !== isDrivingNow;
            isDrivingNow = driving;

            // If shovel mode is armed and the car starts driving, begin stacking fresh snow!
            if (driving && shovelMode && !snowActive) {
                snowActive = true;
                if (flakes.length === 0) seedFlakes();
            }

            if (!snowActive) {
                if (driveChanged) notifyStatus(true);
                return;
            }

            if (deepBlockedTimer > 0) {
                deepBlockedTimer = Math.max(0, deepBlockedTimer - dt);
            }
            if (!pointerDown && bladeSnowLoad > 0) {
                bladeSnowLoad = Math.max(0, bladeSnowLoad - dt * 2.5);
            }

            // Smooth shovel blade tilt toward swipe motion
            const targetTilt = pointerDown
                ? Math.max(-0.92, Math.min(0.92, swipeVx * 0.0014 - 0.18))
                : -0.32;
            shovelTiltRad += (targetTilt - shovelTiltRad) * Math.min(1, dt * 14);

            // STRICT DRIVING-ONLY STACKING:
            // Snow only falls, sticks, grows, and refills scooped holes while actively driving.
            // Immediately pauses whenever parked or not moving at all!
            if (driving) {
                const desiredTarget = Math.min(
                    MAX_SNOW_HEIGHT,
                    Math.max(targetSnowBaseline, seasonSnowTarget)
                );
                if (shovelMode && targetSnowBaseline < MAX_SNOW_HEIGHT - 0.05) {
                    targetSnowBaseline = Math.min(MAX_SNOW_HEIGHT - 0.05, targetSnowBaseline + dt * 0.0042);
                }

                // 1. Update falling snowflakes: flakes stick & stack only while driving
                for (let i = 0; i < flakes.length; i++) {
                    const f = flakes[i];
                    f.y += f.vy * dt;
                    f.x += (f.vx + Math.sin(now * 0.0016 + f.swayPhase) * f.swayAmp) * dt;

                    if (f.x < -10) f.x = cssW + 8;
                    else if (f.x > cssW + 10) f.x = -8;

                    const col = Math.max(0, Math.min(NUM_COLS - 1, Math.round((f.x / Math.max(1, cssW)) * (NUM_COLS - 1))));
                    const surfY = cssH * (1 - heights[col]);

                    if (f.y >= surfY) {
                        const leftRim = heights[Math.max(0, col - 5)];
                        const rightRim = heights[Math.min(NUM_COLS - 1, col + 5)];
                        const localRim = Math.max(leftRim, rightRim, desiredTarget + driftShape[col]);
                        const holeDeficit = Math.max(0, localRim - heights[col]);

                        const deposit = (0.0048 + holeDeficit * 0.036) * (f.r / 2.6);
                        heights[col] = Math.min(MAX_SNOW_HEIGHT, heights[col] + deposit * 0.56);
                        if (col > 0) heights[col - 1] = Math.min(MAX_SNOW_HEIGHT, heights[col - 1] + deposit * 0.22);
                        if (col < NUM_COLS - 1) heights[col + 1] = Math.min(MAX_SNOW_HEIGHT, heights[col + 1] + deposit * 0.22);

                        const fresh = makeFlake(false);
                        f.x = fresh.x;
                        f.y = fresh.y;
                        f.r = fresh.r;
                        f.vy = fresh.vy;
                        f.vx = fresh.vx;
                    }
                }

                // 2. Continuous snowfall refill + gentle natural snowdrift angle-of-repose
                const MAX_SLOPE = 0.026;
                for (let i = 0; i < NUM_COLS; i++) {
                    const colTarget = Math.min(MAX_SNOW_HEIGHT, Math.max(0.18, desiredTarget + driftShape[i]));
                    if (heights[i] < colTarget) {
                        const deficit = colTarget - heights[i];
                        heights[i] = Math.min(colTarget, heights[i] + (0.0055 + deficit * 0.055) * dt);
                    }
                }
                for (let i = 0; i < NUM_COLS - 1; i++) {
                    const diff = heights[i] - heights[i + 1];
                    if (Math.abs(diff) > MAX_SLOPE) {
                        const transfer = (diff - Math.sign(diff) * MAX_SLOPE) * Math.min(0.45, dt * 7.5);
                        heights[i] -= transfer * 0.5;
                        heights[i + 1] += transfer * 0.5;
                    }
                }
            }

            // 3. Always finish animating any already-flung snow-cone chunks
            for (let i = chunks.length - 1; i >= 0; i--) {
                const c = chunks[i];
                c.vy += 540 * dt;
                c.vx *= Math.pow(0.28, dt);
                c.x += c.vx * dt;
                c.y += c.vy * dt;
                c.life -= dt;
                c.alpha = Math.max(0, c.life / c.maxLife);
                if (c.life <= 0 || c.y > cssH + 24) {
                    chunks.splice(i, 1);
                }
            }

            notifyStatus(driveChanged);
        }

        function traceSnowTopPath(c) {
            const stepX = cssW / (NUM_COLS - 1);
            c.moveTo(0, cssH * (1 - heights[0]));
            for (let i = 0; i < NUM_COLS - 1; i++) {
                const x0 = i * stepX;
                const y0 = cssH * (1 - heights[i]);
                const x1 = (i + 1) * stepX;
                const y1 = cssH * (1 - heights[i + 1]);
                const mx = (x0 + x1) * 0.5;
                const my = (y0 + y1) * 0.5;
                c.quadraticCurveTo(x0, y0, mx, my);
            }
            c.lineTo(cssW, cssH * (1 - heights[NUM_COLS - 1]));
        }

        function drawShovelCursor(c) {
            if (!shovelMode || (!pointerInside && !pointerDown)) return;

            c.save();
            c.translate(px, py);

            // Top-only warning halo when user tries to poke deep underneath snow!
            if (deepBlockedTimer > 0) {
                const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.025);
                c.beginPath();
                c.arc(0, 0, 26 + pulse * 5, 0, Math.PI * 2);
                c.strokeStyle = `rgba(251, 191, 36, ${0.55 + pulse * 0.4})`;
                c.lineWidth = 2.6;
                c.stroke();

                // Crisp mini "TOP LAYER ONLY" pill above shovel
                c.fillStyle = 'rgba(120, 53, 15, 0.92)';
                c.strokeStyle = 'rgba(253, 224, 71, 0.85)';
                c.lineWidth = 1.2;
                const bw = 92, bh = 18;
                c.beginPath();
                if (typeof c.roundRect === 'function') {
                    c.roundRect(-bw / 2, -46, bw, bh, 9);
                } else {
                    c.rect(-bw / 2, -46, bw, bh);
                }
                c.fill();
                c.stroke();
                c.fillStyle = '#fef3c7';
                c.font = '800 9.5px system-ui, -apple-system, sans-serif';
                c.textAlign = 'center';
                c.textBaseline = 'middle';
                c.fillText('TOP LAYER ONLY', 0, -37);
            }

            c.rotate(shovelTiltRad + (deepBlockedTimer > 0 ? Math.sin(performance.now() * 0.06) * 0.14 : 0));

            // D-grip handle + shaft extending up-right from blade tip
            c.strokeStyle = '#f59e0b';
            c.lineWidth = 3.2;
            c.lineCap = 'round';
            c.lineJoin = 'round';
            c.beginPath();
            c.moveTo(6, -34);
            c.lineTo(14, -44);
            c.lineTo(24, -36);
            c.lineTo(16, -26);
            c.closePath();
            c.stroke();

            c.strokeStyle = '#e2e8f0';
            c.lineWidth = 4;
            c.beginPath();
            c.moveTo(11, -29);
            c.lineTo(1, -6);
            c.stroke();

            // Curved steel snow-shovel blade centered at contact edge (0, 0)
            const bladeGrad = c.createLinearGradient(-15, -10, 14, 14);
            bladeGrad.addColorStop(0, '#38bdf8');
            bladeGrad.addColorStop(0.55, '#0284c7');
            bladeGrad.addColorStop(1, '#0369a1');
            c.fillStyle = bladeGrad;
            c.strokeStyle = '#e0f2fe';
            c.lineWidth = 1.6;
            c.beginPath();
            c.moveTo(-14, -8);
            c.quadraticCurveTo(2, -11, 14, -3);
            c.lineTo(10, 12);
            c.quadraticCurveTo(-2, 16, -15, 9);
            c.closePath();
            c.fill();
            c.stroke();

            // Metallic scraping edge highlight
            c.strokeStyle = '#f8fafc';
            c.lineWidth = 2.1;
            c.beginPath();
            c.moveTo(-14, 8.5);
            c.quadraticCurveTo(-2, 14.5, 9.5, 11.2);
            c.stroke();

            // Rounded snow-cone scoop sitting right on the shovel blade when actively carving!
            if (bladeSnowLoad > 0.08) {
                const rad = 5.5 + bladeSnowLoad * 8.5;
                c.fillStyle = 'rgba(248, 252, 255, 0.96)';
                c.beginPath();
                c.arc(-2, 1, rad, Math.PI * 0.95, Math.PI * 2.08);
                c.closePath();
                c.fill();
                c.fillStyle = 'rgba(186, 230, 253, 0.72)';
                c.beginPath();
                c.arc(-2 + rad * 0.25, 2, rad * 0.45, 0, Math.PI * 2);
                c.fill();
            }

            c.restore();
        }

        function render(now) {
            ctx.clearRect(0, 0, cssW, cssH);
            if (!snowActive) return;

            // 1. Falling snowflakes only fall & stack while the car is actively driving
            if (isDrivingNow) {
                for (let i = 0; i < flakes.length; i++) {
                    const f = flakes[i];
                    ctx.fillStyle = `rgba(240, 249, 255, ${f.alpha.toFixed(2)})`;
                    ctx.beginPath();
                    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
                    ctx.fill();
                }
            }

            // 2. Layered Snowbank Heightfield
            let maxH = 0;
            for (let i = 0; i < NUM_COLS; i++) {
                if (heights[i] > maxH) maxH = heights[i];
            }

            if (maxH > 0.008) {
                const topPeakY = cssH * (1 - maxH);

                ctx.save();
                ctx.beginPath();
                traceSnowTopPath(ctx);
                ctx.lineTo(cssW, cssH);
                ctx.lineTo(0, cssH);
                ctx.closePath();

                // Rich multi-stop icy snow-cone fill
                const snowGrad = ctx.createLinearGradient(0, topPeakY, 0, cssH);
                snowGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.95)');
                snowGrad.addColorStop(0.24, 'rgba(232, 245, 255, 0.94)');
                snowGrad.addColorStop(0.62, 'rgba(196, 227, 250, 0.93)');
                snowGrad.addColorStop(1.0, 'rgba(147, 197, 238, 0.94)');
                ctx.fillStyle = snowGrad;
                ctx.fill();

                // Clip inside snowbank to paint subtle horizontal snow-cone strata layers & frost crystals
                ctx.clip();
                const layerPx = Math.max(14, LAYER_THICKNESS * cssH);
                for (let ly = cssH - layerPx; ly > topPeakY - layerPx; ly -= layerPx) {
                    ctx.beginPath();
                    ctx.moveTo(0, ly);
                    for (let x = 0; x <= cssW; x += 28) {
                        const waveY = ly + Math.sin(x * 0.025 + ly * 0.05) * 3.2;
                        ctx.lineTo(x, waveY);
                    }
                    ctx.strokeStyle = 'rgba(125, 185, 232, 0.28)';
                    ctx.lineWidth = 1.6;
                    ctx.stroke();

                    ctx.beginPath();
                    ctx.moveTo(0, ly - 1.8);
                    for (let x = 0; x <= cssW; x += 28) {
                        const waveY = ly - 1.8 + Math.sin(x * 0.025 + ly * 0.05) * 3.2;
                        ctx.lineTo(x, waveY);
                    }
                    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
                    ctx.lineWidth = 1.2;
                    ctx.stroke();
                }

                // Embedded crystalline snow sparkles
                for (let i = 0; i < sparkles.length; i++) {
                    const sp = sparkles[i];
                    const col = Math.min(NUM_COLS - 1, Math.floor(sp.colFrac * NUM_COLS));
                    const colH = heights[col];
                    if (colH < 0.04) continue;
                    const sx = sp.colFrac * cssW;
                    const sy = cssH * (1 - colH * (1 - sp.depthFrac * 0.72));
                    const twinkle = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(now * 0.002 * sp.speed + sp.phase), 2);
                    ctx.fillStyle = `rgba(255, 255, 255, ${(twinkle * 0.85).toFixed(2)})`;
                    ctx.beginPath();
                    ctx.arc(sx, sy, sp.size, 0, Math.PI * 2);
                    ctx.fill();
                }
                ctx.restore();

                // Crisp glowing top snow-crust contour (clearly highlights scooped snow-cone craters!)
                ctx.save();
                ctx.beginPath();
                traceSnowTopPath(ctx);
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.98)';
                ctx.lineWidth = 3.0;
                ctx.shadowColor = 'rgba(125, 211, 252, 0.78)';
                ctx.shadowBlur = 7;
                ctx.stroke();
                ctx.restore();
            }

            // 3. Flung scooped snow-cone chunks & powder spray
            for (let i = 0; i < chunks.length; i++) {
                const ch = chunks[i];
                ctx.fillStyle = ch.icy
                    ? `rgba(186, 230, 253, ${ch.alpha.toFixed(2)})`
                    : `rgba(255, 255, 255, ${ch.alpha.toFixed(2)})`;
                ctx.beginPath();
                ctx.arc(ch.x, ch.y, ch.r, 0, Math.PI * 2);
                ctx.fill();
            }

            // 4. Interactive Shovel Blade Cursor Overlay
            drawShovelCursor(ctx);
        }

        function tick(now) {
            if (!running) return;
            rafId = requestAnimationFrame(tick);
            const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) * 0.001));
            lastTs = now;
            resizeCanvas();
            stepSimulation(dt, now);
            render(now);
        }

        function setShovelMode(enabled) {
            const next = Boolean(enabled);
            shovelMode = next;
            isDrivingNow = checkDrivingNow();
            stageEl?.classList.toggle('shovel-active', shovelMode);
            if (shovelMode) {
                // Only seed/stack fresh snow when actively driving; if parked, keep existing earned snow frozen
                if (isDrivingNow && getAverageHeight() < 0.28) {
                    seedStarterSnowbank(Math.max(STARTER_BASE_HEIGHT, seasonSnowTarget));
                } else if (getAverageHeight() >= 0.03) {
                    snowActive = true;
                }
                if (!running) start();
            } else {
                pointerDown = false;
                pointerInside = false;
                bladeSnowLoad = 0;
                deepBlockedTimer = 0;
            }
            notifyStatus(true);
            return shovelMode;
        }

        function syncSeasonSnow(fillRatio, mode, isDriving = false) {
            const isSnowy = mode === 'snow' || mode === 'christmas';
            if (!isSnowy) {
                seasonSnowTarget = 0;
                return;
            }
            const clamped = Math.min(MAX_SNOW_HEIGHT, Math.max(0, Number(fillRatio) || 0));
            seasonSnowTarget = clamped;
            const driving = Boolean(isDriving) && checkDrivingNow();
            if (clamped >= 0.05) {
                const hadNoSnow = !snowActive && getAverageHeight() < 0.01;
                if (hadNoSnow) {
                    // Show already-earned driving snow on initial open without stacking further while parked
                    snowActive = true;
                    if (flakes.length === 0) seedFlakes();
                    targetSnowBaseline = clamped;
                    for (let i = 0; i < NUM_COLS; i++) {
                        heights[i] = Math.min(MAX_SNOW_HEIGHT, Math.max(0.05, clamped + driftShape[i] * 0.65));
                    }
                    notifyStatus(true);
                } else if (driving) {
                    // Actively driving: lift snow columns as global driving accumulation grows
                    if (!snowActive) {
                        snowActive = true;
                        if (flakes.length === 0) seedFlakes();
                    }
                    targetSnowBaseline = Math.max(targetSnowBaseline, clamped);
                    for (let i = 0; i < NUM_COLS; i++) {
                        const desired = Math.min(MAX_SNOW_HEIGHT, clamped + driftShape[i] * 0.65);
                        if (heights[i] < desired * 0.65 && !pointerDown) {
                            heights[i] += (desired - heights[i]) * 0.08;
                        }
                    }
                    notifyStatus(false);
                }
            }
        }

        function resetSnow() {
            heights.fill(0);
            chunks.length = 0;
            targetSnowBaseline = 0;
            snowActive = false;
            if (shovelMode && checkDrivingNow()) {
                seedStarterSnowbank(STARTER_BASE_HEIGHT);
            } else {
                notifyStatus(true);
            }
        }

        function start() {
            if (running) return;
            running = true;
            resizeCanvas();
            if (flakes.length === 0) seedFlakes();
            lastTs = performance.now();
            rafId = requestAnimationFrame(tick);
        }

        function stop() {
            running = false;
            pointerDown = false;
            pointerInside = false;
            if (rafId) {
                cancelAnimationFrame(rafId);
                rafId = null;
            }
        }

        return {
            start,
            stop,
            setShovelMode,
            toggleShovelMode: () => setShovelMode(!shovelMode),
            isShovelMode: () => shovelMode,
            isActive: () => snowActive,
            isDriving: () => isDrivingNow,
            syncSeasonSnow,
            getSnowPercent,
            resetSnow,
            seedSnow: seedStarterSnowbank
        };
    }

    window.VoltNavCarToy = {
        RIM_PRESETS,
        UNDERGLOW_PRESETS,
        TINT_PRESETS,
        create: createCarToyController,
        createSnowShovel: createSnowShovelController
    };
})();
