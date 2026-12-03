// Patch cables as Verlet ropes. Each cable is a chain of points under gravity,
// pinned at both jacks (two points per end so it leaves the jack straight),
// kept off the panel face, and drawn as a tube rebuilt in place each frame
// (no per-frame allocation). A pulse travels along each cable to show data
// moving between systems. One point at a time can be grabbed and dragged.
import * as THREE from 'three';

// Same routing as the SVG fallback: Contentful -> Vercel -> Site / Mailchimp, Site -> GA4.
// `lean` is a constant sideways push so the loops fan out instead of stacking.
const CABLES = [
    { from: 'cms:2',   to: 'build:0',     color: 0xc0943b, pulse: 0xf3dca8, lean:  2.2, slack: 1.0 },
    { from: 'build:1', to: 'site:0',      color: 0xede6d6, pulse: 0xffffff, lean: -2.4, slack: 0.9 },
    { from: 'build:2', to: 'email:2',     color: 0xe5484d, pulse: 0xffb3b5, lean:  3.0, slack: 1.2 },
    { from: 'site:2',  to: 'analytics:0', color: 0x2ec4b6, pulse: 0xb8fff6, lean: -1.6, slack: 1.0 },
];

export const POINTS = 26;   // simulation points per cable
const RADIUS = 0.068;       // cable thickness
const PLUG = 0.24;          // plug length out of the jack
const GRAVITY = -5.4;
const DAMPING = 0.985;
const ITERATIONS = 14;
const PULSE_SPEED = 0.16;   // cable lengths per second

export function createCables(jacks, frontZ, { samples = 72, radial = 8, wind = 1 } = {}) {
    const group = new THREE.Group();
    group.name = 'cables';

    const plugGeo = new THREE.CylinderGeometry(0.1, 0.1, PLUG, 16).rotateX(Math.PI / 2);
    const collarGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.05, 16).rotateX(Math.PI / 2);
    const collarMat = new THREE.MeshStandardMaterial({ color: 0xa8b3c6, metalness: 1, roughness: 0.25 });
    const pulseGeo = new THREE.SphereGeometry(0.085, 12, 8);

    // Static index buffer shared by every tube (outward-facing winding).
    const index = [];
    for (let s = 0; s < samples - 1; s++) {
        for (let r = 0; r < radial; r++) {
            const a = s * radial + r;
            const b = s * radial + ((r + 1) % radial);
            const c = (s + 1) * radial + r;
            const d = (s + 1) * radial + ((r + 1) % radial);
            index.push(a, b, c, b, d, c);
        }
    }

    const cables = CABLES.map((def, ci) => {
        const jackA = jacks.get(def.from);
        const jackB = jacks.get(def.to);
        const outA = jackA.clone(); outA.z += PLUG;
        const outB = jackB.clone(); outB.z += PLUG;
        const length = outA.distanceTo(outB) * 1.35 + def.slack;
        const seg = length / (POINTS - 1);

        // Start as a forward-bowed line; settle() lets gravity take over.
        const pos = new Float32Array(POINTS * 3);
        for (let i = 0; i < POINTS; i++) {
            const t = i / (POINTS - 1);
            pos[i * 3]     = outA.x + (outB.x - outA.x) * t;
            pos[i * 3 + 1] = outA.y + (outB.y - outA.y) * t;
            pos[i * 3 + 2] = outA.z + (outB.z - outA.z) * t + Math.sin(Math.PI * t) * 0.6;
        }
        const prev = pos.slice();

        const geo = new THREE.BufferGeometry();
        const position = new THREE.BufferAttribute(new Float32Array(samples * radial * 3), 3);
        const normal = new THREE.BufferAttribute(new Float32Array(samples * radial * 3), 3);
        position.setUsage(THREE.DynamicDrawUsage);
        normal.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('position', position);
        geo.setAttribute('normal', normal);
        geo.setIndex(index);
        const mat = new THREE.MeshStandardMaterial({
            color: def.color, emissive: def.color, emissiveIntensity: 0, roughness: 0.42, metalness: 0.05,
        });
        const tube = new THREE.Mesh(geo, mat);
        tube.frustumCulled = false;
        group.add(tube);

        const plugMat = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.35, metalness: 0.1 });
        for (const jack of [jackA, jackB]) {
            const plug = new THREE.Mesh(plugGeo, plugMat);
            plug.position.set(jack.x, jack.y, jack.z + PLUG / 2);
            const collar = new THREE.Mesh(collarGeo, collarMat);
            collar.position.set(jack.x, jack.y, jack.z + 0.025);
            group.add(plug, collar);
        }

        const pulseMat = new THREE.MeshBasicMaterial({ color: def.pulse, toneMapped: false });
        const pulse = new THREE.Mesh(pulseGeo, pulseMat);
        // Two extra pulses that only run while this cable is traced, so the signal reads as a stream.
        const extras = [new THREE.Mesh(pulseGeo, pulseMat), new THREE.Mesh(pulseGeo, pulseMat)];
        extras.forEach((m) => { m.visible = false; });
        group.add(pulse, ...extras);
        const base = new THREE.Color(def.color);
        const dark = new THREE.Color(0x0c1830).lerp(base, 0.18);

        return {
            ends: [def.from.split(':')[0], def.to.split(':')[0]],
            pos, prev, seg, outA, outB, tube, mat, plugMat, position, normal, pulse, extras, base, dark,
            curve: new Float32Array(samples * 3),
            lean: def.lean,
            windPhase: ci * 1.7,
            pulseT: ci * 0.27,
            speed: 1, speedTarget: 1,
            glow: 0, glowTarget: 0,
            dim: 0, dimTarget: 0,
            traced: false,
        };
    });

    // ---------------- Grabbing ----------------
    let grab = null; // { c, i, target: Vector3 }

    const isPinned = (c, i) => i <= 1 || i >= POINTS - 2 || (grab && grab.c === c && grab.i === i);

    function pinEnds(c) {
        const p = c.pos;
        p[0] = c.outA.x; p[1] = c.outA.y; p[2] = c.outA.z;
        p[3] = c.outA.x; p[4] = c.outA.y; p[5] = c.outA.z + c.seg;
        const L = (POINTS - 1) * 3, K = (POINTS - 2) * 3;
        p[L] = c.outB.x; p[L + 1] = c.outB.y; p[L + 2] = c.outB.z;
        p[K] = c.outB.x; p[K + 1] = c.outB.y; p[K + 2] = c.outB.z + c.seg;
        if (grab && grab.c === c) {
            const k = grab.i * 3;
            p[k] = grab.target.x; p[k + 1] = grab.target.y; p[k + 2] = grab.target.z;
        }
    }

    // Keep the dragged point within reach of both plugs, so the rope never over-stretches.
    const tmp = new THREE.Vector3();
    function clampReach(c, i, v) {
        for (let pass = 0; pass < 2; pass++) {
            for (const [anchor, n] of [[c.outA, i], [c.outB, POINTS - 1 - i]]) {
                const max = n * c.seg * 0.98;
                tmp.subVectors(v, anchor);
                if (tmp.length() > max) v.copy(anchor).addScaledVector(tmp.normalize(), max);
            }
        }
        v.z = Math.max(v.z, frontZ + RADIUS + 0.02);
    }

    function grabPoint(ci, i) {
        const c = cables[ci];
        if (!c || i <= 1 || i >= POINTS - 2) return false;
        const k = i * 3;
        grab = { c, i, target: new THREE.Vector3(c.pos[k], c.pos[k + 1], c.pos[k + 2]) };
        return true;
    }
    function dragTo(v) {
        if (!grab) return;
        grab.target.copy(v);
        clampReach(grab.c, grab.i, grab.target);
    }
    function release() { grab = null; }
    function grabbedDepth() {
        if (!grab) return null;
        return grab.target.z;
    }

    // ---------------- Simulation ----------------
    // `force(x, y, z)` returns an extra acceleration per point (pointer push), or null.
    const zero = { x: 0, y: 0, z: 0 };
    function step(dt, time, force) {
        const dt2 = dt * dt;
        const minZ = frontZ + RADIUS + 0.02;
        for (const c of cables) {
            const p = c.pos, q = c.prev;
            const wx = (Math.sin(time * 0.8 + c.windPhase) * 0.5 + Math.sin(time * 2.1 + c.windPhase * 1.3) * 0.2) * wind;
            for (let i = 2; i < POINTS - 2; i++) {
                if (isPinned(c, i)) continue;
                const k = i * 3;
                const f = force ? force(p[k], p[k + 1], p[k + 2]) || zero : zero;
                const vx = (p[k] - q[k]) * DAMPING;
                const vy = (p[k + 1] - q[k + 1]) * DAMPING;
                const vz = (p[k + 2] - q[k + 2]) * DAMPING;
                q[k] = p[k]; q[k + 1] = p[k + 1]; q[k + 2] = p[k + 2];
                p[k]     += vx + (wx + c.lean + f.x) * dt2;
                p[k + 1] += vy + (GRAVITY + f.y) * dt2;
                p[k + 2] += vz + f.z * dt2;
            }
            if (grab && grab.c === c) {
                // Remember where the grabbed point was, so it keeps its speed when let go.
                const k = grab.i * 3;
                q[k] = p[k]; q[k + 1] = p[k + 1]; q[k + 2] = p[k + 2];
            }
            for (let it = 0; it < ITERATIONS; it++) {
                pinEnds(c);
                for (let i = 0; i < POINTS - 1; i++) {
                    const wa = isPinned(c, i) ? 0 : 1, wb = isPinned(c, i + 1) ? 0 : 1;
                    if (!wa && !wb) continue;
                    const a = i * 3, b = a + 3;
                    const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
                    const len = Math.hypot(dx, dy, dz) || 1e-6;
                    const corr = (len - c.seg) / len / (wa + wb);
                    p[a] += dx * corr * wa; p[a + 1] += dy * corr * wa; p[a + 2] += dz * corr * wa;
                    p[b] -= dx * corr * wb; p[b + 1] -= dy * corr * wb; p[b + 2] -= dz * corr * wb;
                }
                for (let i = 2; i < POINTS - 2; i++) {
                    const k = i * 3 + 2;
                    if (p[k] < minZ) p[k] = minZ;
                }
            }
        }
    }

    function settle(steps = 240) {
        for (let s = 0; s < steps; s++) step(1 / 60, s / 60);
        for (const c of cables) c.prev.set(c.pos);
    }

    // ---------------- Highlight ("trace the signal") ----------------
    // Traced cables surge bright and carry a stream of pulses; the rest fade back.
    function setHighlight(moduleId) {
        for (const c of cables) {
            const on = !!moduleId && c.ends.includes(moduleId);
            c.traced = on;
            c.glowTarget = on ? 1.5 : 0;
            c.speedTarget = !moduleId ? 1 : on ? 3.6 : 0.2;
            c.dimTarget = moduleId && !on ? 1 : 0;
            if (on) c.glow = 3.4; // surge, then settle
        }
    }

    // ---------------- Drawing ----------------
    const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), up = new THREE.Vector3();
    function rebuild(c) {
        const p = c.pos, out = c.curve;
        for (let s = 0; s < samples; s++) {
            const u = (s / (samples - 1)) * (POINTS - 1);
            const i = Math.min(POINTS - 2, Math.floor(u));
            const t = u - i, t2 = t * t, t3 = t2 * t;
            const i0 = Math.max(0, i - 1) * 3, i1 = i * 3, i2 = (i + 1) * 3, i3 = Math.min(POINTS - 1, i + 2) * 3;
            for (let d = 0; d < 3; d++) {
                const p0 = p[i0 + d], p1 = p[i1 + d], p2 = p[i2 + d], p3 = p[i3 + d];
                out[s * 3 + d] = 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
            }
        }
        const pa = c.position.array, na = c.normal.array;
        for (let s = 0; s < samples; s++) {
            const a = Math.max(0, s - 1) * 3, b = Math.min(samples - 1, s + 1) * 3;
            T.set(out[b] - out[a], out[b + 1] - out[a + 1], out[b + 2] - out[a + 2]).normalize();
            if (s === 0) {
                up.set(0, 1, 0);
                if (Math.abs(T.y) > 0.9) up.set(1, 0, 0);
                N.copy(up);
            }
            N.addScaledVector(T, -N.dot(T)).normalize(); // parallel transport
            B.crossVectors(T, N);
            const cx = out[s * 3], cy = out[s * 3 + 1], cz = out[s * 3 + 2];
            for (let r = 0; r < radial; r++) {
                const ang = (r / radial) * Math.PI * 2;
                const cos = Math.cos(ang), sin = Math.sin(ang);
                const nx = cos * N.x + sin * B.x, ny = cos * N.y + sin * B.y, nz = cos * N.z + sin * B.z;
                const v = (s * radial + r) * 3;
                na[v] = nx; na[v + 1] = ny; na[v + 2] = nz;
                pa[v] = cx + nx * RADIUS; pa[v + 1] = cy + ny * RADIUS; pa[v + 2] = cz + nz * RADIUS;
            }
        }
        c.position.needsUpdate = true;
        c.normal.needsUpdate = true;
    }

    // dt = 0 with instant = true is used by the static (reduced-motion) render.
    function placeOnCurve(c, mesh, t) {
        const u = t * (samples - 1);
        const i = Math.min(samples - 2, Math.floor(u)), f = u - i;
        const o = c.curve;
        mesh.position.set(
            o[i * 3] + (o[i * 3 + 3] - o[i * 3]) * f,
            o[i * 3 + 1] + (o[i * 3 + 4] - o[i * 3 + 1]) * f,
            o[i * 3 + 2] + (o[i * 3 + 5] - o[i * 3 + 2]) * f,
        );
    }

    function update(dt, { showPulses = true, instant = false } = {}) {
        const ease = instant ? 1 : 1 - Math.exp(-dt * 6);
        const slow = instant ? 1 : 1 - Math.exp(-dt * 2.2); // the surge decays more slowly
        for (const c of cables) {
            c.speed += (c.speedTarget - c.speed) * ease;
            c.glow += (c.glowTarget - c.glow) * (c.glow > c.glowTarget ? slow : ease);
            c.dim += (c.dimTarget - c.dim) * ease;
            c.mat.emissiveIntensity = c.glow;
            c.mat.color.copy(c.base).lerp(c.dark, c.dim);
            c.plugMat.color.copy(c.mat.color);
            rebuild(c);
            const show = showPulses && c.dim < 0.6;
            c.pulse.visible = show;
            c.extras.forEach((m) => { m.visible = show && c.traced; });
            const scale = 1 + Math.min(1, c.glow / 1.5) * 0.8;
            c.pulse.scale.setScalar(scale);
            c.extras.forEach((m) => m.scale.setScalar(scale));
            if (!showPulses) continue;
            c.pulseT = (c.pulseT + dt * PULSE_SPEED * c.speed) % 1;
            placeOnCurve(c, c.pulse, c.pulseT);
            if (c.traced) c.extras.forEach((m, k) => placeOnCurve(c, m, (c.pulseT + (k + 1) / 3) % 1));
        }
    }

    return {
        group, step, settle, update, setHighlight,
        grabPoint, dragTo, release, grabbedDepth,
        // For screen-space picking: each cable's live simulation points.
        points: () => cables.map((c) => c.pos),
        isGrabbing: () => !!grab,
    };
}
