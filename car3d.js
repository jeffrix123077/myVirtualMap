/* ============================================================================
 * VoltNav 3D — True 3D Procedural Chase-Cam EV Sedan (Native WebGL Layer)
 * Zero external CDN dependencies • 60fps offline on Android WebView & Car Browser
 * Renders a sculpted fastback EV sedan with PBR clearcoat, panoramic glass roof,
 * spinning aero wheels, glowing LED brake/turn lights, headlights & cast shadow.
 * ============================================================================ */
(() => {
    'use strict';

    const PAINT_PRESETS = {
        'pearl-white':     { name: 'Pearl White',     rgb: [0.94, 0.96, 0.99], spec: 1.0,  metal: 0.25 },
        'midnight-silver': { name: 'Midnight Silver', rgb: [0.36, 0.40, 0.47], spec: 1.15, metal: 0.65 },
        'quicksilver':     { name: 'Quicksilver',     rgb: [0.72, 0.76, 0.82], spec: 1.25, metal: 0.75 },
        'deep-blue':       { name: 'Deep Blue',       rgb: [0.10, 0.24, 0.56], spec: 1.1,  metal: 0.55 },
        'ultra-red':       { name: 'Ultra Red',       rgb: [0.78, 0.10, 0.16], spec: 1.2,  metal: 0.50 },
        'stealth-black':   { name: 'Stealth Black',   rgb: [0.09, 0.10, 0.13], spec: 1.25, metal: 0.45 },
        'cyber-cyan':      { name: 'Cyber Cyan',      rgb: [0.12, 0.76, 0.96], spec: 1.18, metal: 0.55 },
        'emerald-volt':    { name: 'Emerald Volt',    rgb: [0.06, 0.68, 0.46], spec: 1.15, metal: 0.50 }
    };

    function hexToRgb01(hex) {
        if (typeof hex !== 'string') return null;
        const clean = hex.trim().replace(/^#/, '');
        if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
        return [
            parseInt(clean.slice(0, 2), 16) / 255,
            parseInt(clean.slice(2, 4), 16) / 255,
            parseInt(clean.slice(4, 6), 16) / 255
        ];
    }

    /* ------------------------------------------------------------------------
     * Lightweight 4x4 Column-Major Matrix Helpers
     * ------------------------------------------------------------------------ */
    function mat4Multiply(a, b) {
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

    function mat4Scale(sx, sy, sz) {
        return new Float32Array([
            sx, 0, 0, 0,
            0, sy, 0, 0,
            0, 0, sz, 0,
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

    function mat4RotateY(rad) {
        const c = Math.cos(rad), s = Math.sin(rad);
        return new Float32Array([
            c, 0, -s, 0,
            0, 1, 0, 0,
            s, 0, c, 0,
            0, 0, 0, 1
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

    /* ------------------------------------------------------------------------
     * Procedural Mesh Builder
     * Vertex Layout (8 floats per vertex):
     *   [px, py, pz,  nx, ny, nz,  matId, aux]
     * matId:
     *   0 = Metallic clearcoat car body paint
     *   1 = Panoramic tinted glass (windshield / roof / rear hatch / side glass)
     *   2 = Matte aero carbon trim / diffuser / underbody
     *   3 = Tire rubber
     *   4 = Metallic aero wheel rim (aux = angle/spoke sheen)
     *   5 = Emissive LED tail-light bar / brake lights (aux: 0=center/rear, -1=left signal, +1=right signal)
     *   6 = Emissive LED front headlights / DRL
     *   7 = Grounded contact & directional cast shadow (alpha in aux)
     *   8 = Volumetric forward headlight cone on road (alpha in aux)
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
            addQuad(p001, p101, p111, p011, matId, aux, [0,0,1], [0,0,1], [0,0,1], [0,0,1]);   // top
            addQuad(p010, p110, p100, p000, matId, aux, [0,0,-1], [0,0,-1], [0,0,-1], [0,0,-1]); // bottom
            addQuad(p010, p011, p111, p110, matId, aux, [0,1,0], [0,1,0], [0,1,0], [0,1,0]);   // rear (+Y)
            addQuad(p100, p101, p001, p000, matId, aux, [0,-1,0], [0,-1,0], [0,-1,0], [0,-1,0]); // front (-Y)
            addQuad(p100, p110, p111, p101, matId, aux, [1,0,0], [1,0,0], [1,0,0], [1,0,0]);   // right (+X)
            addQuad(p010, p000, p001, p011, matId, aux, [-1,0,0], [-1,0,0], [-1,0,0], [-1,0,0]); // left (-X)
        }

        // Smooth lofted surface from array of profile rings (each ring has same vertex count)
        function addLoft(rings, matFn) {
            const numRings = rings.length;
            const ringLen = rings[0].length;

            // Compute smooth averaged vertex normals per ring vertex
            const normals = Array.from({ length: numRings }, () =>
                Array.from({ length: ringLen }, () => [0, 0, 0])
            );

            for (let i = 0; i < numRings - 1; i++) {
                for (let j = 0; j < ringLen - 1; j++) {
                    const a = rings[i][j];
                    const b = rings[i][j + 1];
                    const c = rings[i + 1][j + 1];
                    const d = rings[i + 1][j];
                    const n1 = crossNorm(a, b, c);
                    const n2 = crossNorm(a, c, d);
                    const n = [n1[0] + n2[0], n1[1] + n2[1], n1[2] + n2[2]];
                    const pts = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]];
                    for (const [ri, rj] of pts) {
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
                    const info = matFn(i, j, a, b, c, d);
                    addQuad(a, b, c, d, info.matId, info.aux || 0, nA, nB, nC, nD);
                }
            }
        }

        // 3D Wheel (axis along X)
        function addWheel(cx, cy, cz, radius, width, isRight) {
            const segs = 20;
            const halfW = width * 0.5;
            const innerX = isRight ? cx - halfW : cx + halfW;
            const outerX = isRight ? cx + halfW : cx - halfW;
            const sign = isRight ? 1 : -1;
            const rimR = radius * 0.64;

            for (let i = 0; i < segs; i++) {
                const a0 = (i / segs) * Math.PI * 2;
                const a1 = ((i + 1) / segs) * Math.PI * 2;
                const c0 = Math.cos(a0), s0 = Math.sin(a0);
                const c1 = Math.cos(a1), s1 = Math.sin(a1);

                // Tread cylinder
                const tA = [innerX, cy + c0 * radius, cz + s0 * radius];
                const tB = [outerX, cy + c0 * radius, cz + s0 * radius];
                const tC = [outerX, cy + c1 * radius, cz + s1 * radius];
                const tD = [innerX, cy + c1 * radius, cz + s1 * radius];
                addQuad(tA, tB, tC, tD, 3, 0,
                    [0, c0, s0], [0, c0, s0], [0, c1, s1], [0, c1, s1]);

                // Outer tire sidewall ring
                const oA = [outerX, cy + c0 * rimR, cz + s0 * rimR];
                const oB = [outerX, cy + c0 * radius, cz + s0 * radius];
                const oC = [outerX, cy + c1 * radius, cz + s1 * radius];
                const oD = [outerX, cy + c1 * rimR, cz + s1 * rimR];
                addQuad(oA, oB, oC, oD, 3, 0,
                    [sign, 0, 0], [sign, 0, 0], [sign, 0, 0], [sign, 0, 0]);

                // Metallic aero rim face (5-spoke alternating sheen via aux)
                const spokePattern = (i % 4 < 2) ? 1.0 : 0.35;
                const hub = [outerX + sign * 0.015, cy, cz];
                const r0 = [outerX, cy + c0 * rimR, cz + s0 * rimR];
                const r1 = [outerX, cy + c1 * rimR, cz + s1 * rimR];
                addTri(hub, r0, r1, 4, spokePattern, [sign, 0, 0], [sign, 0, 0], [sign, 0, 0]);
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

        return {
            addTri,
            addQuad,
            addBox,
            addLoft,
            addWheel,
            addSoftEllipse,
            toFloat32Array: () => new Float32Array(verts),
            vertexCount: () => verts.length / 8
        };
    }

    /* ------------------------------------------------------------------------
     * Build Sleek Aerodynamic EV Fastback Sedan Geometry (Meters)
     * Coordinate system:
     *   X = Right (-0.96 .. +0.96)
     *   Y = Front (-2.36) to Rear (+2.36)
     *   Z = Ground (0.0) to Roof (1.44)
     * ------------------------------------------------------------------------ */
    function buildEvSedanGeometry() {
        const shadowBuilder = createMeshBuilder();
        const solidBuilder = createMeshBuilder();

        // 1. GROUNDED CONTACT SHADOW + DIRECTIONAL CAST SHADOW (Unreal-style crisp shadow!)
        // Directional cast shadow shifted rear-left (matches Golden Gate Bridge reference look!)
        shadowBuilder.addSoftEllipse(-0.55, 0.35, 0.012, 1.48, 2.75, 7, 0.42, 0.0, 28);
        // Tight rich ambient-occlusion underbody contact shadow directly beneath car
        shadowBuilder.addSoftEllipse(0.0, 0.05, 0.018, 1.12, 2.48, 7, 0.72, 0.0, 28);
        shadowBuilder.addSoftEllipse(0.0, 0.05, 0.022, 0.90, 2.08, 7, 0.82, 0.25, 24);

        // Volumetric forward LED headlight cones on ground (visible in Night 3D mode)
        for (const side of [-1, 1]) {
            const x0 = side * 0.62;
            const y0 = -2.28;
            const a = [x0 - 0.14, y0, 0.028];
            const b = [x0 + 0.14, y0, 0.028];
            const c = [x0 + side * 0.85 + 0.78, y0 - 7.8, 0.028];
            const d = [x0 + side * 0.85 - 0.78, y0 - 7.8, 0.028];
            shadowBuilder.addTri(a, b, c, 8, 0.34, [0,0,1], [0,0,1], [0,0,1]);
            shadowBuilder.addTri(a, c, d, 8, 0.34, [0,0,1], [0,0,1], [0,0,1]);
        }

        // Cyber-Neon Autopilot Lane-Keep Side Laser Rails & Underbody Halo (matId = 9)
        shadowBuilder.addSoftEllipse(0.0, 0.10, 0.024, 1.55, 3.05, 9, 0.24, 0.0, 28);
        for (const side of [-1, 1]) {
            const lx = side * 1.44;
            // Outer soft electric-cyan bloom strip
            shadowBuilder.addQuad(
                [lx - 0.26,  3.2, 0.032],
                [lx + 0.26,  3.2, 0.032],
                [lx + 0.30, -10.8, 0.032],
                [lx - 0.30, -10.8, 0.032],
                9, 0.36, [0,0,1], [0,0,1], [0,0,1], [0,0,1]
            );
            // Crisp glowing electric-blue core laser rail
            shadowBuilder.addQuad(
                [lx - 0.075,  3.1, 0.040],
                [lx + 0.075,  3.1, 0.040],
                [lx + 0.085, -10.5, 0.040],
                [lx - 0.085, -10.5, 0.040],
                9, 0.96, [0,0,1], [0,0,1], [0,0,1], [0,0,1]
            );
        }

        // 2. SCULPTED LOWER & UPPER EV BODY SHELL (Lofted 17 stations from front nose to rear)
        // Each station: { y, wBot, wMid, wShoulder, wRoof, zBot, zMid, zShoulder, zRoof }
        const stations = [
            // Front splitter & nose
            { y: -2.36, wBot: 0.62, wMid: 0.66, wSh: 0.56, wRf: 0.42, zBot: 0.19, zMid: 0.36, zSh: 0.50, zRf: 0.54 },
            { y: -2.22, wBot: 0.80, wMid: 0.86, wSh: 0.76, wRf: 0.58, zBot: 0.17, zMid: 0.44, zSh: 0.63, zRf: 0.67 },
            // Front fenders & sculpted hood
            { y: -1.90, wBot: 0.88, wMid: 0.94, wSh: 0.86, wRf: 0.64, zBot: 0.17, zMid: 0.50, zSh: 0.73, zRf: 0.77 },
            { y: -1.48, wBot: 0.91, wMid: 0.96, wSh: 0.88, wRf: 0.66, zBot: 0.17, zMid: 0.53, zSh: 0.80, zRf: 0.83 },
            // Base of windshield (cowl)
            { y: -1.06, wBot: 0.91, wMid: 0.95, wSh: 0.87, wRf: 0.70, zBot: 0.17, zMid: 0.55, zSh: 0.88, zRf: 0.91 },
            // Raked windshield rising into A-pillar
            { y: -0.68, wBot: 0.91, wMid: 0.95, wSh: 0.86, wRf: 0.66, zBot: 0.17, zMid: 0.56, zSh: 0.91, zRf: 1.18 },
            // Top of windshield / panoramic roof arch peak
            { y: -0.26, wBot: 0.91, wMid: 0.95, wSh: 0.86, wRf: 0.62, zBot: 0.17, zMid: 0.56, zSh: 0.93, zRf: 1.40 },
            { y:  0.18, wBot: 0.91, wMid: 0.96, wSh: 0.87, wRf: 0.61, zBot: 0.17, zMid: 0.57, zSh: 0.95, zRf: 1.44 },
            { y:  0.64, wBot: 0.91, wMid: 0.97, wSh: 0.88, wRf: 0.60, zBot: 0.18, zMid: 0.58, zSh: 0.97, zRf: 1.40 },
            // Swooping fastback glass roofline + muscular rear haunches!
            { y:  1.12, wBot: 0.92, wMid: 0.99, wSh: 0.90, wRf: 0.62, zBot: 0.19, zMid: 0.60, zSh: 1.00, zRf: 1.28 },
            { y:  1.54, wBot: 0.91, wMid: 0.98, wSh: 0.89, wRf: 0.65, zBot: 0.21, zMid: 0.62, zSh: 1.01, zRf: 1.13 },
            // Trunk deck & integrated aero ducktail spoiler!
            { y:  1.92, wBot: 0.87, wMid: 0.93, wSh: 0.85, wRf: 0.68, zBot: 0.23, zMid: 0.63, zSh: 0.99, zRf: 1.04 },
            { y:  2.22, wBot: 0.80, wMid: 0.87, wSh: 0.79, wRf: 0.64, zBot: 0.26, zMid: 0.61, zSh: 0.96, zRf: 1.01 },
            // Crisp sculpted rear fascia
            { y:  2.36, wBot: 0.70, wMid: 0.77, wSh: 0.72, wRf: 0.58, zBot: 0.28, zMid: 0.55, zSh: 0.88, zRf: 0.92 }
        ];

        // Build cross-section ring (13 points from left lower sill -> over roof -> right lower sill)
        const rings = stations.map((s) => [
            [-s.wBot * 0.86, s.y, s.zBot],        // 0: left underbody edge
            [-s.wBot,        s.y, s.zBot + 0.08], // 1: left lower rocker
            [-s.wMid,        s.y, s.zMid],        // 2: left widest door/fender bulge
            [-s.wSh,         s.y, s.zSh],         // 3: left beltline shoulder
            [-s.wRf * 1.05,  s.y, (s.zSh + s.zRf) * 0.54], // 4: left greenhouse mid
            [-s.wRf,         s.y, s.zRf - 0.02],  // 5: left roof rail
            [ 0.0,           s.y, s.zRf + 0.025], // 6: center crown
            [ s.wRf,         s.y, s.zRf - 0.02],  // 7: right roof rail
            [ s.wRf * 1.05,  s.y, (s.zSh + s.zRf) * 0.54], // 8: right greenhouse mid
            [ s.wSh,         s.y, s.zSh],         // 9: right beltline shoulder
            [ s.wMid,        s.y, s.zMid],        // 10: right widest door/fender bulge
            [ s.wBot,        s.y, s.zBot + 0.08], // 11: right lower rocker
            [ s.wBot * 0.86, s.y, s.zBot]         // 12: right underbody edge
        ]);

        // Assign realistic materials across the lofted shell:
        //  - Side windows (j=3,4 and j=7,8 across cabin stations i=4..10)
        //  - Panoramic glass windshield + roof + rear fastback glass (j=5,6 across stations i=4..10)
        //  - Lower dark aero rocker skirts (j=0 and j=11)
        solidBuilder.addLoft(rings, (i, j) => {
            // Lower black aero skirts
            if (j === 0 || j === 11) return { matId: 2, aux: 0 };
            // Panoramic Windshield + Glass Roof + Fastback Rear Window
            if (i >= 4 && i <= 10 && (j === 5 || j === 6)) {
                return { matId: 1, aux: 0 };
            }
            // Flush Side Greenhouse Windows
            if (i >= 5 && i <= 9 && (j === 3 || j === 4 || j === 7 || j === 8)) {
                return { matId: 1, aux: 0 };
            }
            return { matId: 0, aux: 0 };
        });

        // Cap front nose & rear fascia cleanly so there are zero open holes
        function capRing(ring, yNormal, matId) {
            const cy = ring[0][1];
            const cz = (ring[0][2] + ring[6][2]) * 0.5;
            const center = [0, cy, cz];
            const n = [0, yNormal, 0];
            for (let j = 0; j < ring.length - 1; j++) {
                if (yNormal > 0) {
                    solidBuilder.addTri(center, ring[j + 1], ring[j], matId, 0, n, n, n);
                } else {
                    solidBuilder.addTri(center, ring[j], ring[j + 1], matId, 0, n, n, n);
                }
            }
        }
        capRing(rings[0], -1, 0);
        capRing(rings[rings.length - 1], 1, 0);

        // 3. REAR DIFFUSER, LICENSE RECESS & SUBTLE SPOILER ACCENT (Signature Rear Chase View!)
        solidBuilder.addBox(0, 2.34, 0.36, 1.38, 0.14, 0.22, 2, 0); // Rear matte diffuser
        solidBuilder.addBox(0, 2.37, 0.59, 0.44, 0.04, 0.14, 2, 0); // Rear plate shadow recess
        solidBuilder.addBox(0, 2.24, 1.03, 1.24, 0.11, 0.035, 2, 0); // Subtle carbon trunk lip spoiler
        solidBuilder.addBox(0, -2.35, 0.24, 1.22, 0.12, 0.10, 2, 0); // Front aero lower grille/splitter

        // 4. SCULPTED SIDE MIRRORS
        for (const side of [-1, 1]) {
            solidBuilder.addBox(side * 0.96, -0.62, 0.91, 0.16, 0.09, 0.05, 2, 0); // stalk
            solidBuilder.addBox(side * 1.04, -0.60, 0.95, 0.18, 0.14, 0.10, 0, 0); // body-colored cap
        }

        // 5. FOUR 3D AERO WHEELS
        const wheelPositions = [
            { x: -0.87, y: -1.42, z: 0.34, right: false },
            { x:  0.87, y: -1.42, z: 0.34, right: true  },
            { x: -0.89, y:  1.42, z: 0.35, right: false },
            { x:  0.89, y:  1.42, z: 0.35, right: true  }
        ];
        for (const w of wheelPositions) {
            solidBuilder.addWheel(w.x, w.y, w.z, w.z, 0.27, w.right);
        }

        // 6. SIGNATURE GLOWING LED TAIL-LIGHT BAR + C-LAMPS + HIGH-MOUNT BRAKE BAR
        // Full-width subtle EV rear light blade + bright left/right brake clusters
        solidBuilder.addBox(0.0,   2.365, 0.80, 1.38, 0.045, 0.048, 5, 0.0);  // Center LED bar
        solidBuilder.addBox(-0.62, 2.355, 0.81, 0.34, 0.08,  0.10,  5, -1.0); // Left tail/turn lamp
        solidBuilder.addBox( 0.62, 2.355, 0.81, 0.34, 0.08,  0.10,  5,  1.0); // Right tail/turn lamp
        // Wrap-around rear quarter fender LED accents
        solidBuilder.addBox(-0.79, 2.24,  0.82, 0.07, 0.24,  0.075, 5, -1.0);
        solidBuilder.addBox( 0.79, 2.24,  0.82, 0.07, 0.24,  0.075, 5,  1.0);
        // High-mount third brake light at top of rear fastback glass
        solidBuilder.addBox(0.0,   1.36,  1.21, 0.42, 0.06,  0.032, 5, 0.0);

        // 7. SLEEK FRONT LED HEADLIGHTS & DRL BLADES
        solidBuilder.addBox(-0.60, -2.27, 0.57, 0.34, 0.14, 0.075, 6, 0);
        solidBuilder.addBox( 0.60, -2.27, 0.57, 0.34, 0.14, 0.075, 6, 0);

        return {
            shadowData: shadowBuilder.toFloat32Array(),
            shadowCount: shadowBuilder.vertexCount(),
            solidData: solidBuilder.toFloat32Array(),
            solidCount: solidBuilder.vertexCount()
        };
    }

    /* ------------------------------------------------------------------------
     * WebGL Shaders — PBR-Inspired Clearcoat, Panoramic Glass & Dynamic LEDs
     * ------------------------------------------------------------------------ */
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
        uniform float u_isNight;
        uniform float u_brakeGlow;
        uniform float u_turnSignal; // -1.0 left blink, 0.0 off, +1.0 right blink
        uniform float u_wheelSpin;
        uniform vec3 u_sunDir;
        uniform vec3 u_camDir;

        void main() {
            int mat = int(v_mat + 0.5);

            // 7: Grounded Contact & Directional Cast Shadow
            if (mat == 7) {
                float alpha = clamp(v_aux * mix(0.88, 0.68, u_isNight), 0.0, 0.85);
                gl_FragColor = vec4(0.01, 0.02, 0.05, alpha);
                return;
            }

            // 8: Forward Headlight Volumetric Ground Cones
            if (mat == 8) {
                float fadeDist = clamp(1.0 - ((-v_localPos.y - 2.2) / 8.0), 0.0, 1.0);
                float nightBoost = mix(0.16, 1.0, u_isNight);
                float alpha = v_aux * fadeDist * fadeDist * nightBoost;
                gl_FragColor = vec4(0.76, 0.92, 1.0, alpha);
                return;
            }

            // 9: Cyber-Neon Autopilot Lane-Keep Side Laser Rails & Underglow
            if (mat == 9) {
                float fwdFade = clamp(1.0 - max(0.0, (-v_localPos.y - 1.5)) / 10.2, 0.0, 1.0);
                float rearFade = clamp(1.0 - max(0.0, (v_localPos.y - 1.8)) / 1.8, 0.0, 1.0);
                float envFade = fwdFade * rearFade;
                float nightBoost = mix(0.45, 1.0, u_isNight);
                vec3 railCol = mix(vec3(0.06, 0.68, 1.0), vec3(0.72, 0.96, 1.0), smoothstep(0.55, 0.96, v_aux));
                float alpha = clamp(v_aux * envFade * nightBoost, 0.0, 0.94);
                gl_FragColor = vec4(railCol, alpha);
                return;
            }

            vec3 N = normalize(v_norm);
            vec3 L = normalize(u_sunDir);
            vec3 V = normalize(u_camDir);
            vec3 H = normalize(L + V);

            float ndl = max(dot(N, L), 0.0);
            float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
            float fresnel = pow(1.0 - ndv, 3.0);

            // Sky-to-ground hemisphere ambient bounce
            vec3 skyCol = mix(vec3(0.68, 0.84, 1.0), vec3(0.16, 0.30, 0.55), u_isNight);
            vec3 groundCol = mix(vec3(0.24, 0.27, 0.33), vec3(0.07, 0.10, 0.17), u_isNight);
            float hemiT = clamp(N.z * 0.5 + 0.5, 0.0, 1.0);
            vec3 ambient = mix(groundCol, skyCol, hemiT);

            // 0: Metallic Clearcoat EV Body Paint
            if (mat == 0) {
                float specBroad = pow(max(dot(N, H), 0.0), 28.0) * 0.45;
                float specSharp = pow(max(dot(N, H), 0.0), 110.0) * 0.95 * u_paintSpec;
                // Subtle horizon sky reflection band along upper body curves
                float envBand = smoothstep(0.15, 0.85, N.z) * 0.22;
                vec3 diffuse = u_paintColor * (ambient * mix(0.72, 0.64, u_isNight) + vec3(1.0, 0.98, 0.95) * ndl * mix(0.68, 0.48, u_isNight));
                vec3 rim = skyCol * fresnel * mix(0.32, 0.48, u_isNight);
                vec3 color = diffuse + rim + vec3(specBroad + specSharp) + skyCol * envBand * 0.45;
                // Subtle darkening near bottom sill for realistic grounded weight
                float ao = smoothstep(0.14, 0.55, v_localPos.z);
                color *= mix(0.66, 1.0, ao);
                gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
                return;
            }

            // 1: Gloss Panoramic Tinted Glass Canopy
            if (mat == 1) {
                vec3 glassBase = mix(vec3(0.05, 0.09, 0.16), vec3(0.02, 0.04, 0.09), u_isNight);
                vec3 skyRefl = mix(vec3(0.55, 0.78, 0.98), vec3(0.20, 0.44, 0.78), u_isNight);
                float spec = pow(max(dot(N, H), 0.0), 96.0) * 1.15;
                // Crisp diagonal sky reflection sheen across panoramic roof
                float sweep = smoothstep(0.35, 0.95, N.z * 0.75 + sin(v_localPos.y * 1.8) * 0.15);
                vec3 color = mix(glassBase, skyRefl, clamp(fresnel * 0.65 + sweep * 0.28, 0.0, 0.72)) + vec3(spec);
                gl_FragColor = vec4(clamp(color, 0.0, 1.0), 0.96);
                return;
            }

            // 2: Matte Aero Carbon Trim / Diffuser
            if (mat == 2) {
                vec3 trim = vec3(0.08, 0.10, 0.13);
                float spec = pow(max(dot(N, H), 0.0), 18.0) * 0.15;
                vec3 color = trim * (0.65 + ndl * 0.55) + vec3(spec);
                gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
                return;
            }

            // 3: Tire Rubber
            if (mat == 3) {
                vec3 rubber = vec3(0.06, 0.07, 0.09);
                vec3 color = rubber * (0.55 + ndl * 0.45);
                gl_FragColor = vec4(color, 1.0);
                return;
            }

            // 4: Spinning Metallic Aero Wheel Rim
            if (mat == 4) {
                float spinWave = 0.72 + 0.28 * sin(u_wheelSpin + v_aux * 6.2831);
                vec3 alloy = vec3(0.62, 0.68, 0.76) * v_aux * spinWave;
                float spec = pow(max(dot(N, H), 0.0), 42.0) * 0.6;
                vec3 color = alloy * (0.55 + ndl * 0.6) + vec3(spec);
                gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
                return;
            }

            // 5: Glowing LED Tail-Light Bar, Brake Flare & Amber Turn Signals
            if (mat == 5) {
                bool isLeftBlink = (u_turnSignal < -0.5) && (v_aux < -0.5);
                bool isRightBlink = (u_turnSignal > 0.5) && (v_aux > 0.5);
                if (isLeftBlink || isRightBlink) {
                    gl_FragColor = vec4(1.0, 0.68, 0.08, 1.0);
                    return;
                }
                float glow = clamp(u_brakeGlow, 0.75, 1.55);
                vec3 tailCol = vec3(1.0, 0.12 * glow, 0.18 * glow) * glow;
                gl_FragColor = vec4(clamp(tailCol, 0.0, 1.0), 1.0);
                return;
            }

            // 6: Bright LED Front Headlights / DRL
            vec3 drl = mix(vec3(0.92, 0.97, 1.0), vec3(0.78, 0.94, 1.0), u_isNight);
            gl_FragColor = vec4(drl, 1.0);
        }
    `;

    function compileShader(gl, type, src) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, src);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            console.warn('VoltNav3DCar shader error:', gl.getShaderInfoLog(shader));
            gl.deleteShader(shader);
            return null;
        }
        return shader;
    }

    /* ------------------------------------------------------------------------
     * Public Factory: createVoltNav3DCarLayer(getVehicleState)
     * ------------------------------------------------------------------------ */
    function createVoltNav3DCarLayer(getVehicleState) {
        let program = null;
        let shadowBuf = null;
        let solidBuf = null;
        let shadowCount = 0;
        let solidCount = 0;
        let locs = null;
        let mapRef = null;
        let wheelSpin = 0;
        let lastFrameTs = performance.now();
        let ready = false;

        return {
            id: 'voltnav-3d-ev-car',
            type: 'custom',
            renderingMode: '3d',

            isReady() {
                return ready;
            },

            onAdd(map, gl) {
                mapRef = map;
                const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
                const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
                if (!vs || !fs) return;

                program = gl.createProgram();
                gl.attachShader(program, vs);
                gl.attachShader(program, fs);
                gl.linkProgram(program);
                gl.deleteShader(vs);
                gl.deleteShader(fs);

                if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
                    console.warn('VoltNav3DCar link error:', gl.getProgramInfoLog(program));
                    gl.deleteProgram(program);
                    program = null;
                    return;
                }

                locs = {
                    a_pos: gl.getAttribLocation(program, 'a_pos'),
                    a_norm: gl.getAttribLocation(program, 'a_norm'),
                    a_mat: gl.getAttribLocation(program, 'a_mat'),
                    a_aux: gl.getAttribLocation(program, 'a_aux'),
                    u_mvp: gl.getUniformLocation(program, 'u_mvp'),
                    u_normMat: gl.getUniformLocation(program, 'u_normMat'),
                    u_paintColor: gl.getUniformLocation(program, 'u_paintColor'),
                    u_paintSpec: gl.getUniformLocation(program, 'u_paintSpec'),
                    u_isNight: gl.getUniformLocation(program, 'u_isNight'),
                    u_brakeGlow: gl.getUniformLocation(program, 'u_brakeGlow'),
                    u_turnSignal: gl.getUniformLocation(program, 'u_turnSignal'),
                    u_wheelSpin: gl.getUniformLocation(program, 'u_wheelSpin'),
                    u_sunDir: gl.getUniformLocation(program, 'u_sunDir'),
                    u_camDir: gl.getUniformLocation(program, 'u_camDir')
                };

                const geo = buildEvSedanGeometry();
                shadowCount = geo.shadowCount;
                solidCount = geo.solidCount;

                shadowBuf = gl.createBuffer();
                gl.bindBuffer(gl.ARRAY_BUFFER, shadowBuf);
                gl.bufferData(gl.ARRAY_BUFFER, geo.shadowData, gl.STATIC_DRAW);

                solidBuf = gl.createBuffer();
                gl.bindBuffer(gl.ARRAY_BUFFER, solidBuf);
                gl.bufferData(gl.ARRAY_BUFFER, geo.solidData, gl.STATIC_DRAW);

                gl.bindBuffer(gl.ARRAY_BUFFER, null);
                ready = true;
            },

            onRemove(_map, gl) {
                ready = false;
                if (shadowBuf) { gl.deleteBuffer(shadowBuf); shadowBuf = null; }
                if (solidBuf) { gl.deleteBuffer(solidBuf); solidBuf = null; }
                if (program) { gl.deleteProgram(program); program = null; }
            },

            render(gl, matrixOrArgs) {
                if (!ready || !program || !mapRef) return;
                const v = getVehicleState();
                if (!v || !Number.isFinite(v.lat) || !Number.isFinite(v.lng)) return;

                const viewProj = (matrixOrArgs && matrixOrArgs.defaultProjectionData && matrixOrArgs.defaultProjectionData.mainMatrix)
                    ? matrixOrArgs.defaultProjectionData.mainMatrix
                    : matrixOrArgs;
                if (!viewProj) return;

                const now = performance.now();
                const dt = Math.min(0.1, Math.max(0.001, (now - lastFrameTs) * 0.001));
                lastFrameTs = now;

                // Spin wheels proportionally to real speed
                wheelSpin = (wheelSpin + (v.speedMps || 0) * dt * 2.8) % (Math.PI * 2);

                const merc = maplibregl.MercatorCoordinate.fromLngLat([v.lng, v.lat], 0);
                const meterScale = merc.meterInMercatorCoordinateUnits();

                // Zoom-aware visual hero scale multiplied by user pinch/slider scale (0.5x - 2.5x)
                const zoom = mapRef.getZoom();
                const zoomComp = Math.pow(2, Math.max(0, 17.55 - zoom) * 0.56);
                const userScale = Math.min(3.0, Math.max(0.45, Number(v.carScaleMultiplier) || 1.0));
                const carScale = meterScale * Math.min(18.0, Math.max(0.55, 1.38 * zoomComp * userScale));

                const headingRad = ((v.heading || 0) * Math.PI) / 180;
                const rollRad = ((v.rollDeg || 0) * Math.PI) / 180;
                const pitchRad = ((v.accelPitchDeg || 0) * Math.PI) / 180;

                // Build Model Matrix: Translate -> RotateZ(heading) -> Roll(Y) -> Pitch(X) -> Scale
                let model = mat4Translate(merc.x, merc.y, merc.z);
                model = mat4Multiply(model, mat4RotateZ(headingRad));
                if (Math.abs(rollRad) > 0.0005) model = mat4Multiply(model, mat4RotateY(rollRad));
                if (Math.abs(pitchRad) > 0.0005) model = mat4Multiply(model, mat4RotateX(pitchRad));
                model = mat4Multiply(model, mat4Scale(carScale, carScale, carScale));

                const mvp = mat4Multiply(viewProj, model);

                // World-space lighting in car-heading-aligned frame so sun hits nicely from upper-right
                const sunLocal = [0.58, -0.35, 0.74];
                // Camera direction looking from behind-and-above in local car space (chase cam)
                const mapBearingRad = (mapRef.getBearing() * Math.PI) / 180;
                const relBear = mapBearingRad - headingRad;
                const mapPitchRad = Math.max(0.15, (mapRef.getPitch() * Math.PI) / 180);
                const camDir = [
                    -Math.sin(relBear) * Math.sin(mapPitchRad),
                    Math.cos(relBear) * Math.sin(mapPitchRad),
                    Math.cos(mapPitchRad)
                ];

                const customRgb = v.carColor === 'custom' ? hexToRgb01(v.customHex) : null;
                const paint = customRgb
                    ? { name: 'Custom Paint', rgb: customRgb, spec: 1.15, metal: 0.48 }
                    : (PAINT_PRESETS[v.carColor] || PAINT_PRESETS['pearl-white']);
                const isNight = v.isNight ? 1.0 : 0.0;
                const brakeGlow = v.isBraking ? 1.50 : (v.speedMps < 0.8 ? 1.25 : 0.92);

                // Blink turn signal at ~1.6 Hz when approaching left/right maneuver
                let turnSignalVal = 0.0;
                if (v.turnSignal === 'left' || v.turnSignal === 'right') {
                    const blinkOn = Math.floor(now / 360) % 2 === 0;
                    if (blinkOn) turnSignalVal = v.turnSignal === 'left' ? -1.0 : 1.0;
                    mapRef.triggerRepaint();
                }

                // Save critical WebGL / WebGL2 VAO state so MapLibre's tile VAOs are never mutated
                const prevVao = (typeof gl.bindVertexArray === 'function' && gl.VERTEX_ARRAY_BINDING)
                    ? gl.getParameter(gl.VERTEX_ARRAY_BINDING)
                    : null;
                if (typeof gl.bindVertexArray === 'function') gl.bindVertexArray(null);
                const prevDepthTest = gl.isEnabled(gl.DEPTH_TEST);
                const prevBlend = gl.isEnabled(gl.BLEND);
                const prevCull = gl.isEnabled(gl.CULL_FACE);

                gl.useProgram(program);
                gl.disable(gl.CULL_FACE);
                gl.enable(gl.DEPTH_TEST);
                gl.depthFunc(gl.LEQUAL);
                gl.enable(gl.BLEND);
                gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

                gl.uniformMatrix4fv(locs.u_mvp, false, mvp);
                gl.uniformMatrix3fv(locs.u_normMat, false, new Float32Array([1,0,0, 0,1,0, 0,0,1]));
                gl.uniform3fv(locs.u_paintColor, new Float32Array(paint.rgb));
                gl.uniform1f(locs.u_paintSpec, paint.spec);
                gl.uniform1f(locs.u_isNight, isNight);
                gl.uniform1f(locs.u_brakeGlow, brakeGlow);
                gl.uniform1f(locs.u_turnSignal, turnSignalVal);
                gl.uniform1f(locs.u_wheelSpin, wheelSpin);
                gl.uniform3fv(locs.u_sunDir, new Float32Array(sunLocal));
                gl.uniform3fv(locs.u_camDir, new Float32Array(camDir));

                const stride = 8 * 4;
                function bindAndDraw(buffer, count) {
                    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
                    gl.enableVertexAttribArray(locs.a_pos);
                    gl.vertexAttribPointer(locs.a_pos, 3, gl.FLOAT, false, stride, 0);
                    gl.enableVertexAttribArray(locs.a_norm);
                    gl.vertexAttribPointer(locs.a_norm, 3, gl.FLOAT, false, stride, 12);
                    gl.enableVertexAttribArray(locs.a_mat);
                    gl.vertexAttribPointer(locs.a_mat, 1, gl.FLOAT, false, stride, 24);
                    gl.enableVertexAttribArray(locs.a_aux);
                    gl.vertexAttribPointer(locs.a_aux, 1, gl.FLOAT, false, stride, 28);
                    gl.drawArrays(gl.TRIANGLES, 0, count);
                }

                // Pass 1: Grounded Shadow + Headlight Ground Cones (no depth write)
                gl.depthMask(false);
                bindAndDraw(shadowBuf, shadowCount);

                // Pass 2: Sculpted 3D EV Sedan (full depth testing + depth write)
                gl.depthMask(true);
                bindAndDraw(solidBuf, solidCount);

                // Restore WebGL / VAO state cleanly for MapLibre
                gl.bindBuffer(gl.ARRAY_BUFFER, null);
                if (typeof gl.bindVertexArray === 'function') gl.bindVertexArray(prevVao);
                if (!prevDepthTest) gl.disable(gl.DEPTH_TEST);
                if (!prevBlend) gl.disable(gl.BLEND);
                if (prevCull) gl.enable(gl.CULL_FACE);
            }
        };
    }

    window.VoltNav3DCar = {
        PAINT_PRESETS,
        hexToRgb01,
        createLayer: createVoltNav3DCarLayer
    };
})();
