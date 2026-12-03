// Scene orchestrator: builds the rack scene inside the hero mount, runs the
// render loop only while it is on screen and the tab is visible, handles
// resize, context loss and clean-up. With reduced motion it renders settled
// frames on demand and never starts a loop.
//
// Public API (used by interaction.js and the scroll timelines):
//   setScroll(p)            0..1 progress of the hero scrolling away
//   setPointer(nx, ny)      pointer in -1..1 over the canvas, or null
//   pointerForce(clientX, clientY | null)  where the cursor pushes cables
//   pickModule(clientX, clientY) -> module id | null
//   nearestCablePoint(clientX, clientY, maxPx) -> { ci, i } | null
//   beginGrab / dragGrab / endGrab
//   select(moduleId | null)
import * as THREE from 'three';
import { createRenderer } from './renderer.js';
import { createCamera, frameCamera } from './camera.js';
import { addLights } from './lights.js';
import { buildRack, MODULES } from './rack.js';
import { createCables } from './cables.js';

const STEP = 1 / 60;
const LED_ON = 2.2;

export async function mountScene(mount, { reducedMotion = false } = {}) {
    // Labels are drawn to canvas, so wait for the mono face first (never block on failure).
    try { await document.fonts.load('500 60px "IBM Plex Mono"'); } catch { /* fallback font */ }

    const mobile = window.matchMedia('(max-width: 699px), (pointer: coarse)').matches;

    const canvas = document.createElement('canvas');
    canvas.className = 'scene-canvas';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'A 3D rack of five modules, Contentful, Vercel, website, Mailchimp and GA4, joined by patch cables.');
    mount.appendChild(canvas);

    const { renderer, setSize, lowerPixelRatio } = createRenderer(canvas, { mobile });
    const scene = new THREE.Scene();
    const camera = createCamera();
    const lighting = addLights(scene, renderer);
    const rack = buildRack(renderer);
    scene.add(rack.group);
    const cables = createCables(rack.jacks, rack.frontZ, {
        samples: mobile ? 48 : 72,
        radial: mobile ? 6 : 8,
        wind: reducedMotion ? 0 : 1,
    });
    scene.add(cables.group);
    cables.settle(260);
    cables.update(0, { showPulses: !reducedMotion, instant: true });

    // ---- view state: targets are set by scroll/pointer, current eases toward them ----
    const view = { yaw: 0, pitch: 0, zoom: 1, lift: 0 };
    const target = { yaw: 0, pitch: 0, zoom: 1, lift: 0 };
    const scroll = { p: 0 };
    const pointer = { x: 0, y: 0 };
    let glowBase = lighting.lights.glow.intensity;
    let selected = null;

    // Spotlight that swings onto the traced module.
    const spot = new THREE.PointLight(0xffd889, 0, 5, 1.6);
    spot.position.set(0.9, 0, rack.frontZ + 1.5); // right of the labels, so they stay readable
    scene.add(spot);
    for (const m of rack.modules) {
        m.baseColor = m.panelMat.color.clone();
        m.darkColor = m.panelMat.color.clone().multiplyScalar(0.35);
        m.dark = 0;
    }
    const selectedY = () => rack.modules.find((m) => m.id === selected)?.y ?? 0;

    function composeTarget() {
        const p = scroll.p;
        // Scrolling away: orbit round to the right, tilt down onto the cables, move in.
        target.yaw = -0.42 * p + pointer.x * 0.07;
        target.pitch = -0.12 * p - pointer.y * 0.05;
        target.zoom = (1 - 0.2 * p) * (selected ? 0.84 : 1);
        // Tracing a module: the camera glides toward it.
        target.lift = -0.6 * p + (selected ? selectedY() * 0.5 : 0);
    }

    // ---- loop state ----
    let width = 1, height = 1;
    let onScreen = true, lost = false, running = false;
    let raf = 0, last = 0, acc = 0, time = 0;
    let slowFrames = 0, frameCount = 0;
    let force = null;           // pointer push on cables
    let renderQueued = false;

    const render = () => renderer.render(scene, camera);

    function applyView(dt, instant) {
        const k = instant ? 1 : 1 - Math.exp(-dt * 5);
        for (const key of ['yaw', 'pitch', 'zoom', 'lift']) view[key] += (target[key] - view[key]) * k;
        frameCamera(camera, width / height, view);
        lighting.lights.glow.intensity = glowBase * (1 + 1.6 * scroll.p);
        // LEDs + panel tint ease toward their selection state.
        for (const m of rack.modules) {
            const isSel = selected === m.id;
            const linked = selected && isConnected(selected, m.id);
            const ledTarget = !selected ? LED_ON : isSel ? 10 : linked ? 4.5 : 0.12;
            const tintTarget = isSel ? 0.16 : linked ? 0.06 : 0;
            const darkTarget = selected && !isSel && !linked ? 1 : 0;
            m.ledMat.emissiveIntensity += (ledTarget - m.ledMat.emissiveIntensity) * k;
            m.panelMat.emissiveIntensity += (tintTarget - m.panelMat.emissiveIntensity) * k;
            m.dark += (darkTarget - m.dark) * k;
            m.panelMat.color.copy(m.baseColor).lerp(m.darkColor, m.dark);
        }
        spot.intensity += ((selected ? 15 : 0) - spot.intensity) * k;
        if (selected) spot.position.y += (selectedY() - spot.position.y) * (instant ? 1 : k);
    }

    // Requests a single frame when the loop is not running (reduced motion, off screen).
    function invalidate() {
        if (running || lost || renderQueued) return;
        renderQueued = true;
        requestAnimationFrame(() => {
            renderQueued = false;
            composeTarget();
            applyView(0, true);
            cables.update(0, { showPulses: !reducedMotion, instant: true });
            render();
        });
    }

    function resize() {
        const w = mount.clientWidth, h = mount.clientHeight;
        if (!w || !h) return;
        width = w; height = h;
        setSize(w, h);
        frameCamera(camera, w / h, view);
        invalidate();
    }

    function tick(now) {
        const frameMs = now - last;
        const dt = Math.min(frameMs / 1000, 1 / 20);
        last = now;
        acc += dt;
        while (acc >= STEP) {
            time += STEP;
            cables.step(STEP, time, force);
            acc -= STEP;
        }
        composeTarget();
        applyView(dt, false);
        cables.update(dt);
        render();

        // Adaptive quality: if most frames in a window are slow, step the pixel ratio down.
        frameCount++;
        if (frameMs > 24) slowFrames++;
        if (frameCount >= 90) {
            if (slowFrames > 45) lowerPixelRatio();
            frameCount = 0;
            slowFrames = 0;
        }
        raf = requestAnimationFrame(tick);
    }

    function sync() {
        const should = onScreen && !document.hidden && !lost && !reducedMotion;
        if (should && !running) {
            running = true;
            last = performance.now();
            raf = requestAnimationFrame(tick);
        } else if (!should && running) {
            running = false;
            cancelAnimationFrame(raf);
        }
    }

    // ---- picking helpers ----
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    const hit = new THREE.Vector3();
    const v = new THREE.Vector3();
    const panels = rack.modules.map((m) => m.panel);

    function toNdc(clientX, clientY) {
        const r = canvas.getBoundingClientRect();
        ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
        raycaster.setFromCamera(ndc, camera);
        return r;
    }

    function pointOnPlane(clientX, clientY, z) {
        toNdc(clientX, clientY);
        plane.constant = -z;
        return raycaster.ray.intersectPlane(plane, hit) ? hit : null;
    }

    function isConnected(a, b) {
        return CONNECTIONS.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
    }

    // ---- observers + events ----
    const ro = new ResizeObserver(resize);
    ro.observe(mount);
    const io = new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; sync(); }, { rootMargin: '80px' });
    io.observe(mount);
    document.addEventListener('visibilitychange', sync);

    function onLost(e) {
        e.preventDefault(); // lets the browser restore the context
        lost = true;
        sync();
        mount.dataset.sceneState = 'fallback';
    }
    function onRestored() {
        lost = false;
        mount.dataset.sceneState = 'ready';
        resize();
        sync();
    }
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);

    resize();
    applyView(0, true);
    // Compile shaders off the main thread where the browser supports it, so the
    // first frame does not freeze the page.
    try { await renderer.compileAsync(scene, camera); } catch { /* falls back to compiling on first render */ }
    render();
    mount.dataset.sceneState = 'ready';
    sync();

    function dispose() {
        running = false;
        cancelAnimationFrame(raf);
        ro.disconnect();
        io.disconnect();
        document.removeEventListener('visibilitychange', sync);
        canvas.removeEventListener('webglcontextlost', onLost);
        canvas.removeEventListener('webglcontextrestored', onRestored);
        const textures = new Set();
        scene.traverse((obj) => {
            obj.geometry?.dispose();
            const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
            mats.forEach((m) => { if (m.map) textures.add(m.map); m.dispose(); });
        });
        textures.forEach((t) => t.dispose());
        lighting.dispose();
        renderer.dispose();
        canvas.remove();
        delete mount.dataset.sceneState;
    }
    // Free GPU memory when the page is really unloaded (not when it goes into the back/forward cache).
    window.addEventListener('pagehide', (e) => { if (!e.persisted) dispose(); }, { once: true });

    return {
        canvas,
        reducedMotion,
        modules: MODULES,
        setScroll(p) {
            scroll.p = Math.min(1, Math.max(0, p));
            invalidate();
        },
        setPointer(nx, ny) {
            pointer.x = nx ?? 0;
            pointer.y = ny ?? 0;
        },
        // Cursor pushes nearby cable points away (within ~0.7 units), in the plane just in front of the panels.
        pointerForce(clientX, clientY) {
            if (clientX == null || reducedMotion) { force = null; return; }
            const p = pointOnPlane(clientX, clientY, rack.frontZ + 0.35);
            if (!p) { force = null; return; }
            const px = p.x, py = p.y, pz = p.z, R = 0.7, S = 60;
            const out = { x: 0, y: 0, z: 0 };
            force = (x, y, z) => {
                const dx = x - px, dy = y - py, dz = z - pz;
                const d = Math.hypot(dx, dy, dz);
                if (d > R || d < 1e-4) return null;
                const s = (1 - d / R) * S / d;
                out.x = dx * s; out.y = dy * s; out.z = Math.abs(dz) * s * 0.5;
                return out;
            };
        },
        pickModule(clientX, clientY) {
            toNdc(clientX, clientY);
            const hitObj = raycaster.intersectObjects(panels, false)[0];
            return hitObj ? hitObj.object.name.replace('module-', '') : null;
        },
        nearestCablePoint(clientX, clientY, maxPx = 22) {
            const r = canvas.getBoundingClientRect();
            let best = null, bestD = maxPx;
            cables.points().forEach((pos, ci) => {
                for (let i = 2; i < pos.length / 3 - 2; i++) {
                    v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).project(camera);
                    const sx = r.left + (v.x + 1) / 2 * r.width;
                    const sy = r.top + (1 - v.y) / 2 * r.height;
                    const d = Math.hypot(sx - clientX, sy - clientY);
                    if (d < bestD) { bestD = d; best = { ci, i }; }
                }
            });
            return best;
        },
        beginGrab({ ci, i }) { return cables.grabPoint(ci, i); },
        dragGrab(clientX, clientY) {
            const z = cables.grabbedDepth();
            if (z == null) return;
            const p = pointOnPlane(clientX, clientY, z);
            if (p) cables.dragTo(p);
        },
        endGrab() { cables.release(); },
        isGrabbing: () => cables.isGrabbing(),
        select(moduleId) {
            selected = moduleId || null;
            cables.setHighlight(selected);
            invalidate();
        },
        dispose,
    };
}

// Which modules each cable joins (mirrors cables.js routing).
const CONNECTIONS = [['cms', 'build'], ['build', 'site'], ['build', 'email'], ['site', 'analytics']];
