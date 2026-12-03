// Dissolving portrait: the original About photo, rebuilt from tens of
// thousands of points of light. When it scrolls into view the points stream
// in from the side like a signal on a cable and draw the photo top to bottom.
// Once settled it is the real photo. The cursor dissolves the points near it
// (they drift apart, lift toward the viewer and glow), the portrait turns
// slightly in 3D with the pointer, and a click or tap sends a ripple through it.
// The <img> underneath stays as the accessible image and the fallback.
import * as THREE from 'three';

const PLANE_W = 4;
const PLANE_H = 5;
const CAM_Z = 9.6;

const vertex = /* glsl */ `
uniform float uProgress;
uniform float uTime;
uniform vec2  uMouse;
uniform float uMouseOn;
uniform vec3  uRipple;     // xy = origin, z = start time
uniform float uSize;
uniform float uPixelRatio;
attribute vec3 aColor;
attribute float aSeed;
attribute float aRow;      // 0 at the top of the photo, 1 at the bottom
varying vec3 vColor;
varying float vAlpha;

void main() {
    // Scan order: rows arrive top to bottom. At uProgress = 1 every point has arrived.
    float t = clamp(uProgress * 1.9 - aRow * 0.7 - aSeed * 0.2, 0.0, 1.0);
    float e = 1.0 - pow(1.0 - t, 3.0);

    // The signal enters from the lower right, curves, and settles in place.
    vec3 home = position;
    vec3 start = vec3(3.6 + aSeed * 2.2, -3.2 + aSeed * 1.2, 1.2 + aSeed * 1.5);
    vec3 bend  = vec3(home.x + 2.0, home.y - 0.4, home.z + 1.8);
    vec3 p = mix(mix(start, bend, e), mix(bend, home, e), e);

    // Idle shimmer
    p.z += sin(uTime * 1.4 + aSeed * 40.0) * 0.012;

    // Cursor: points near it dissolve - they drift apart in their own
    // directions, lift toward the viewer and glow - then settle back.
    vec2 d = p.xy - uMouse;
    float r = length(d);
    float f = smoothstep(0.85, 0.0, r) * uMouseOn * e;
    float a = aSeed * 6.2831 + uTime * 0.6;
    p.xy += d * f * 0.3 + vec2(cos(a), sin(a)) * f * 0.18;
    p.z  += f * (0.35 + aSeed * 0.5);

    // Click ripple: a ring that travels outward and fades.
    float age = uTime - uRipple.z;
    float rr = length(home.xy - uRipple.xy);
    float wave = age > 0.0 ? exp(-pow((rr - age * 3.4) * 2.6, 2.0)) * exp(-age * 1.1) : 0.0;
    p.z += wave * 0.45;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    // Dissolving points shrink a little so the gaps show the dark panel.
    gl_PointSize = uSize * uPixelRatio * (1.0 + wave * 0.35 - f * 0.35) * (${CAM_Z.toFixed(1)} / -mv.z);

    vec3 gold = vec3(0.83, 0.67, 0.33);
    vColor = mix(gold * 1.2, aColor, e) + wave * vec3(0.18, 0.13, 0.04) + f * vec3(0.22, 0.16, 0.05);
    vAlpha = smoothstep(0.0, 0.15, t);
}`;

const fragment = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
    if (length(gl_PointCoord - 0.5) > 0.5) discard;
    // Solid discs: when settled they overlap into the clean photo.
    gl_FragColor = vec4(vColor, vAlpha);
}`;

function loadImage(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = src;
    });
}

// Samples the whole photo (background included) into point positions and colours.
function buildGeometry(img, cols) {
    const rows = Math.round((cols * PLANE_H) / PLANE_W);
    const c = document.createElement('canvas');
    c.width = cols;
    c.height = rows;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, cols, rows);
    const px = ctx.getImageData(0, 0, cols, rows).data;

    const count = cols * rows;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    const row = new Float32Array(count);
    let n = 0;
    for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
            const i = (y * cols + x) * 4;
            const r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255;
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            const nx = (x + 0.5) / cols - 0.5;
            const ny = 0.5 - (y + 0.5) / rows;
            // A little jitter breaks up the grid, so the dots never form stripes on screen.
            const jx = (Math.random() - 0.5) * 0.35 / cols;
            const jy = (Math.random() - 0.5) * 0.35 / rows;
            // Gentle relief: a soft dome around the head and shoulders.
            const dome = Math.max(0, 1 - (nx * nx) / 0.16 - ((ny - 0.18) * (ny - 0.18)) / 0.45);
            pos[n * 3] = (nx + jx) * PLANE_W;
            pos[n * 3 + 1] = (ny + jy) * PLANE_H;
            pos[n * 3 + 2] = dome * 0.2 + (lum - 0.5) * 0.06;
            col[n * 3] = r; col[n * 3 + 1] = g; col[n * 3 + 2] = b; // the photo's own colours
            seed[n] = Math.random();
            row[n] = y / rows;
            n++;
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('aRow', new THREE.BufferAttribute(row, 1));
    return { geo, cols };
}

export async function mountPortrait(frame, { reducedMotion = false } = {}) {
    const imgEl = frame.querySelector('img');
    const img = await loadImage(imgEl.currentSrc || imgEl.src);
    const mobile = window.matchMedia('(max-width: 699px), (pointer: coarse)').matches;

    const canvas = document.createElement('canvas');
    canvas.className = 'photo-signal-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    frame.appendChild(canvas);

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'low-power' });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // colours are already sRGB from the photo
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, PLANE_W / PLANE_H, 0.1, 50);
    camera.position.set(0, 0, CAM_Z);

    const { geo, cols } = buildGeometry(img, mobile ? 140 : 200);
    const uniforms = {
        uProgress: { value: reducedMotion ? 1 : 0 },
        uTime: { value: 0 },
        uMouse: { value: new THREE.Vector2(99, 99) },
        uMouseOn: { value: 0 },
        uRipple: { value: new THREE.Vector3(0, 0, -100) },
        uSize: { value: 1 },
        uPixelRatio: { value: 1 },
    };
    const material = new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms, transparent: true, depthWrite: false });
    const points = new THREE.Points(geo, material);
    points.frustumCulled = false;
    const group = new THREE.Group();
    group.add(points);
    scene.add(group);

    let running = false;
    const render = () => renderer.render(scene, camera);

    function resize() {
        const w = frame.clientWidth, h = frame.clientHeight;
        if (!w || !h) return;
        const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.75 : 2);
        renderer.setPixelRatio(dpr);
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        uniforms.uPixelRatio.value = dpr;
        // Dot diameter above the sample spacing so the settled photo reads as solid.
        uniforms.uSize.value = (w / cols) * 1.6;
        if (!running) render();
    }

    // ---- pointer ----
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    const hit = new THREE.Vector3();
    const target = new THREE.Vector2(99, 99);
    const tilt = { x: 0, y: 0, tx: 0, ty: 0 };
    let mouseOn = 0;
    let hovering = false;
    let holdUntil = 0;

    function toPlane(e) {
        const r = canvas.getBoundingClientRect();
        ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        ray.setFromCamera(ndc, camera);
        if (!ray.ray.intersectPlane(plane, hit)) return null;
        group.worldToLocal(hit);
        return { x: hit.x, y: hit.y, nx: ndc.x, ny: ndc.y };
    }
    function onMove(e) {
        if (e.pointerType !== 'mouse') return;
        const p = toPlane(e);
        if (!p) return;
        target.set(p.x, p.y);
        if (uniforms.uMouse.value.x > 50) uniforms.uMouse.value.copy(target);
        hovering = true;
        tilt.tx = p.nx * 0.28;
        tilt.ty = -p.ny * 0.2;
        wake();
    }
    function onLeave(e) {
        if (e.pointerType !== 'mouse') return;
        hovering = false;
        tilt.tx = 0;
        tilt.ty = 0;
    }
    function onDown(e) {
        const p = toPlane(e);
        if (!p) return;
        uniforms.uRipple.value.set(p.x, p.y, uniforms.uTime.value);
        if (e.pointerType !== 'mouse') {
            // Touch: dissolve around the tap for a moment.
            target.set(p.x, p.y);
            uniforms.uMouse.value.copy(target);
            hovering = true;
            holdUntil = uniforms.uTime.value + 1.6;
        }
        frame.classList.add('was-touched');
        wake();
    }
    if (!reducedMotion) {
        frame.addEventListener('pointermove', onMove);
        frame.addEventListener('pointerleave', onLeave);
        frame.addEventListener('pointerdown', onDown);
    }

    // ---- loop: runs only while on screen and the tab is visible ----
    let onScreen = false, raf = 0, last = 0, started = false, introStart = 0;

    function tick(now) {
        const dt = Math.min((now - last) / 1000, 1 / 20);
        last = now;
        uniforms.uTime.value += dt;
        if (started && uniforms.uProgress.value < 1) {
            uniforms.uProgress.value = Math.min(1, (now - introStart) / 2600);
        }
        if (holdUntil && uniforms.uTime.value > holdUntil) { hovering = false; holdUntil = 0; }
        mouseOn += ((hovering ? 1 : 0) - mouseOn) * (1 - Math.exp(-dt * 6));
        uniforms.uMouseOn.value = mouseOn;
        uniforms.uMouse.value.lerp(target, 1 - Math.exp(-dt * 10));
        tilt.x += (tilt.tx - tilt.x) * (1 - Math.exp(-dt * 4));
        tilt.y += (tilt.ty - tilt.y) * (1 - Math.exp(-dt * 4));
        group.rotation.y = tilt.x + Math.sin(uniforms.uTime.value * 0.35) * 0.03;
        group.rotation.x = tilt.y;
        render();
        raf = requestAnimationFrame(tick);
    }
    function sync() {
        const should = onScreen && !document.hidden && !reducedMotion;
        if (should && !running) {
            running = true;
            last = performance.now();
            raf = requestAnimationFrame(tick);
        } else if (!should && running) {
            running = false;
            cancelAnimationFrame(raf);
        }
    }
    function wake() { if (!running) sync(); }

    const io = new IntersectionObserver(([entry]) => {
        onScreen = entry.isIntersecting;
        // Start drawing once a good part of the photo is visible, so the visitor sees it arrive.
        if (onScreen && entry.intersectionRatio > 0.3 && !started) {
            started = true;
            introStart = performance.now();
        }
        sync();
    }, { threshold: [0, 0.3, 0.6] });
    io.observe(frame);
    const ro = new ResizeObserver(resize);
    ro.observe(frame);
    document.addEventListener('visibilitychange', sync);

    resize();
    render();
    frame.classList.add('is-signal');

    function dispose() {
        running = false;
        cancelAnimationFrame(raf);
        io.disconnect();
        ro.disconnect();
        document.removeEventListener('visibilitychange', sync);
        geo.dispose();
        material.dispose();
        renderer.dispose();
        canvas.remove();
        frame.classList.remove('is-signal');
    }
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); dispose(); }, { once: true });
    window.addEventListener('pagehide', (e) => { if (!e.persisted) dispose(); }, { once: true });
    return { dispose };
}
