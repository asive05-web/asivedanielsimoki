// Oscilloscope portrait: the About photo drawn as ~80 live signal traces.
// Each trace rises with the light and shape of the face (from a cut-out of the
// photo) and is coloured gold by it. On arrival the traces draw left to right
// with a bright beam at their tip. A signal always runs through them. The
// cursor parts the lines and shows the real photo inside a gold lens; a click
// or tap sends a pulse through every line. Canvas 2D: no WebGL needed.
// The <img> underneath stays as the accessible image and the fallback.

function loadImage(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = src;
    });
}

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

// Steel blue in the shadows, through gold, to cream in the highlights.
const STOPS = [
    [0.0, [70, 96, 146]],
    [0.3, [128, 110, 88]],
    [0.55, [200, 156, 66]],
    [0.78, [236, 202, 128]],
    [1.0, [252, 244, 222]],
];
function gold(l) {
    for (let i = 1; i < STOPS.length; i++) {
        if (l <= STOPS[i][0]) {
            const [p0, c0] = STOPS[i - 1], [p1, c1] = STOPS[i];
            const t = (l - p0) / (p1 - p0);
            return [lerp(c0[0], c1[0], t), lerp(c0[1], c1[1], t), lerp(c0[2], c1[2], t)];
        }
    }
    return STOPS[STOPS.length - 1][1];
}

export async function mountPortrait(frame, { reducedMotion = false } = {}) {
    const imgEl = frame.querySelector('img');
    const [cut, photo] = await Promise.all([
        loadImage(frame.dataset.portrait),
        loadImage(imgEl.currentSrc || imgEl.src),
    ]);
    const mobile = window.matchMedia('(max-width: 699px), (pointer: coarse)').matches;
    const ROWS = mobile ? 62 : 82;
    const STEPS = mobile ? 120 : 170;

    // ---- luminance + coverage grid from the cut-out (drives the line heights) ----
    const GW = 120, GH = 150;
    const g = document.createElement('canvas');
    g.width = GW; g.height = GH;
    const gctx = g.getContext('2d', { willReadFrequently: true });
    gctx.drawImage(cut, 0, 0, GW, GH);
    const gpx = gctx.getImageData(0, 0, GW, GH).data;
    const field = new Float32Array(GW * GH);
    for (let i = 0; i < GW * GH; i++) {
        const a = gpx[i * 4 + 3] / 255;
        const l = (0.299 * gpx[i * 4] + 0.587 * gpx[i * 4 + 1] + 0.114 * gpx[i * 4 + 2]) / 255;
        // The body always lifts a little; brighter areas (skin, shirt) lift more.
        field[i] = a * (0.35 + 0.65 * l);
    }
    const sample = (u, v) => {
        const x = Math.min(GW - 1, Math.max(0, (u * GW) | 0));
        const y = Math.min(GH - 1, Math.max(0, (v * GH) | 0));
        return field[y * GW + x];
    };

    // ---- canvases ----
    const canvas = document.createElement('canvas');
    canvas.className = 'photo-signal-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    frame.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    const layer = document.createElement('canvas'); // body traces, coloured by the tint
    const lctx = layer.getContext('2d');
    const tint = document.createElement('canvas'); // gold-graded cut-out at display size
    const tctx = tint.getContext('2d', { willReadFrequently: true });

    let W = 1, H = 1, dpr = 1, spacing = 1;

    const state = {
        t: 0,
        intro: reducedMotion ? 1 : 0,
        started: reducedMotion,
        mx: -1e4, my: -1e4,
        tx: -1e4, ty: -1e4,
        lens: 0, lensTarget: 0,
        holdUntil: 0,
        pulseAt: -100, px: 0, py: 0,
    };

    function buildTint() {
        tint.width = W; tint.height = H;
        tctx.clearRect(0, 0, W, H);
        tctx.drawImage(cut, 0, 0, W, H);
        const im = tctx.getImageData(0, 0, W, H);
        const d = im.data;
        for (let i = 0; i < d.length; i += 4) {
            const l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
            const [r, gg, b] = gold(Math.pow(l, 0.85));
            d[i] = r; d[i + 1] = gg; d[i + 2] = b;
        }
        tctx.putImageData(im, 0, 0);
    }

    function resize() {
        const w = frame.clientWidth, h = frame.clientHeight;
        if (!w || !h) return;
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        W = Math.round(w * dpr); H = Math.round(h * dpr);
        canvas.width = layer.width = W;
        canvas.height = layer.height = H;
        spacing = H / (ROWS + 1);
        buildTint();
        draw(state.t, true);
    }

    // Vertical offset of a trace point: relief from the face, the running signal,
    // the cursor parting the lines, and the click pulse.
    function offset(x, y0, u, v, t, row) {
        const lift = sample(u, v);
        let dy = -lift * spacing * 2.3;
        if (!reducedMotion) {
            dy += Math.sin(u * 14 + t * 2.4 + row * 0.35) * spacing * 0.12 * (0.4 + lift * 2);
            if (state.lens > 0.01) {
                const dx = x - state.mx, dyc = y0 - state.my;
                const R = spacing * 7.5;
                const k = Math.exp(-(dx * dx + dyc * dyc) / (R * R));
                dy += Math.sign(dyc || 1) * k * spacing * 3.2 * state.lens;
            }
            const age = t - state.pulseAt;
            if (age > 0 && age < 2.5) {
                const dist = Math.hypot(x - state.px, y0 - state.py);
                const front = age * W * 0.9;
                const band = Math.exp(-Math.pow((dist - front) / (spacing * 3), 2));
                dy += Math.sin((dist - front) / (spacing * 1.2)) * band * spacing * 1.8 * (1 - age / 2.5);
            }
        }
        return dy;
    }

    function draw(t, force) {
        if (!force && !state.started) return;
        ctx.clearRect(0, 0, W, H);
        lctx.clearRect(0, 0, W, H);

        const lw = Math.max(1, 1.15 * dpr);
        const bg = new Path2D();
        const body = new Path2D();
        const beams = [];

        for (let r = 0; r < ROWS; r++) {
            const v = (r + 1) / (ROWS + 1);
            const y0 = v * H;
            // Intro: each row traces left to right, rows staggered top to bottom.
            const reveal = clamp01(state.intro * 1.8 - (r / ROWS) * 0.8);
            if (reveal <= 0) continue;
            const last = Math.max(1, Math.round(STEPS * reveal));
            let x = 0, y = y0 + offset(0, y0, 0, v, t, r);
            bg.moveTo(x, y); body.moveTo(x, y);
            for (let s = 1; s <= last; s++) {
                const u = s / STEPS;
                x = u * W;
                y = y0 + offset(x, y0, u, v, t, r);
                bg.lineTo(x, y); body.lineTo(x, y);
            }
            if (reveal < 1) beams.push([x, y]);
        }

        // Faint traces across the whole panel.
        ctx.lineWidth = lw * 0.8;
        ctx.strokeStyle = 'rgba(122, 150, 200, 0.16)';
        ctx.stroke(bg);

        // Body traces, coloured by the gold-graded photo (only where the person is).
        lctx.globalCompositeOperation = 'source-over';
        lctx.lineWidth = lw * 1.3;
        lctx.strokeStyle = '#fff';
        lctx.lineJoin = 'round';
        lctx.stroke(body);
        lctx.globalCompositeOperation = 'source-in';
        lctx.drawImage(tint, 0, 0);
        ctx.save();
        ctx.shadowColor = 'rgba(212, 170, 85, 0.45)';
        ctx.shadowBlur = 6 * dpr;
        ctx.drawImage(layer, 0, 0);
        ctx.restore();

        // Beam heads while tracing in.
        if (beams.length) {
            ctx.save();
            ctx.fillStyle = '#FFF3D0';
            ctx.shadowColor = 'rgba(243, 208, 107, 0.95)';
            ctx.shadowBlur = 10 * dpr;
            for (const [bx, by] of beams) {
                ctx.beginPath();
                ctx.arc(bx, by, 1.6 * dpr, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.restore();
        }

        // Lens: the real photo inside a gold ring.
        if (state.lens > 0.01) {
            const R = Math.min(W, H) * 0.2 * (0.6 + 0.4 * state.lens);
            ctx.save();
            ctx.globalAlpha = state.lens;
            ctx.beginPath();
            ctx.arc(state.mx, state.my, R, 0, Math.PI * 2);
            ctx.clip();
            ctx.drawImage(photo, 0, 0, W, H); // same 4:5 framing as the cut-out
            ctx.restore();
            ctx.save();
            ctx.globalAlpha = state.lens;
            ctx.strokeStyle = '#D4AA55';
            ctx.lineWidth = 1.5 * dpr;
            ctx.shadowColor = 'rgba(212, 170, 85, 0.8)';
            ctx.shadowBlur = 12 * dpr;
            ctx.beginPath();
            ctx.arc(state.mx, state.my, R, 0, Math.PI * 2);
            ctx.stroke();
            ctx.shadowBlur = 0;
            for (let i = 0; i < 4; i++) {
                const a = (i * Math.PI) / 2;
                ctx.beginPath();
                ctx.moveTo(state.mx + Math.cos(a) * (R + 3 * dpr), state.my + Math.sin(a) * (R + 3 * dpr));
                ctx.lineTo(state.mx + Math.cos(a) * (R + 9 * dpr), state.my + Math.sin(a) * (R + 9 * dpr));
                ctx.stroke();
            }
            ctx.restore();
        }
    }

    // ---- pointer ----
    function toLocal(e) {
        const r = canvas.getBoundingClientRect();
        return [(e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr];
    }
    function onMove(e) {
        if (e.pointerType !== 'mouse') return;
        [state.tx, state.ty] = toLocal(e);
        if (state.mx < -1e3) { state.mx = state.tx; state.my = state.ty; }
        state.lensTarget = 1;
        wake();
    }
    function onLeave(e) {
        if (e.pointerType === 'mouse') state.lensTarget = 0;
    }
    function onDown(e) {
        const [x, y] = toLocal(e);
        state.pulseAt = state.t;
        state.px = x; state.py = y;
        if (e.pointerType !== 'mouse') {
            // Touch: open the lens where they tapped, for a few seconds.
            state.tx = state.mx = x;
            state.ty = state.my = y;
            state.lensTarget = 1;
            state.holdUntil = state.t + 2.6;
        }
        frame.classList.add('was-touched');
        wake();
    }
    if (!reducedMotion) {
        frame.addEventListener('pointermove', onMove);
        frame.addEventListener('pointerleave', onLeave);
        frame.addEventListener('pointerdown', onDown);
    }

    // ---- loop: only while on screen and the tab is visible ----
    let running = false, onScreen = false, raf = 0, last = 0, introStart = 0;

    function tick(now) {
        const dt = Math.min((now - last) / 1000, 1 / 20);
        last = now;
        state.t += dt;
        if (state.started && state.intro < 1) state.intro = Math.min(1, (now - introStart) / 2800);
        if (state.holdUntil && state.t > state.holdUntil) { state.lensTarget = 0; state.holdUntil = 0; }
        const k = 1 - Math.exp(-dt * 9);
        state.mx += (state.tx - state.mx) * k;
        state.my += (state.ty - state.my) * k;
        state.lens += (state.lensTarget - state.lens) * (1 - Math.exp(-dt * 7));
        draw(state.t);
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
        if (onScreen && entry.intersectionRatio > 0.3 && !state.started) {
            state.started = true;
            introStart = performance.now();
        }
        sync();
    }, { threshold: [0, 0.3, 0.6] });
    io.observe(frame);
    const ro = new ResizeObserver(resize);
    ro.observe(frame);
    document.addEventListener('visibilitychange', sync);

    resize();
    frame.classList.add('is-signal');

    function dispose() {
        running = false;
        cancelAnimationFrame(raf);
        io.disconnect();
        ro.disconnect();
        document.removeEventListener('visibilitychange', sync);
        canvas.remove();
        frame.classList.remove('is-signal');
    }
    window.addEventListener('pagehide', (e) => { if (!e.persisted) dispose(); }, { once: true });
    return { dispose };
}
