// Entry point. Content behaviour runs immediately; the WebGL scene is loaded
// lazily, only when WebGL is available. Text and navigation never depend on it.
import { initNav } from './nav.js';

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function webglAvailable() {
    try {
        const c = document.createElement('canvas');
        const gl = c.getContext('webgl2') || c.getContext('webgl');
        if (!gl) return false;
        gl.getExtension('WEBGL_lose_context')?.loseContext(); // release the probe context
        return true;
    } catch {
        return false;
    }
}

const idle = (fn) => ('requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 300));
const sceneMount = document.querySelector('[data-scene-mount]');

function initScene() {
    if (!sceneMount) return;
    // The WebGL probe itself starts the GPU, so it runs only after first paint.
    idle(() => {
        if (!webglAvailable()) return; // the SVG rack stays as the fallback
        sceneMount.dataset.sceneState = 'loading';
        Promise.all([import('./scene/scene.js'), import('./scene/interaction.js')])
            .then(async ([sceneModule, interaction]) => {
                const api = await sceneModule.mountScene(sceneMount, { reducedMotion });
                sceneMount.sceneApi = api; // read by the scroll timeline
                const controls = document.querySelector('[data-scene-controls]');
                if (controls) interaction.initInteraction(api, controls);
            })
            .catch(() => { sceneMount.dataset.sceneState = 'fallback'; });
    });
}

// The About photo becomes a dissolving point portrait when WebGL works.
// Loaded only as the photo nears the screen; the plain photo stays otherwise.
function initPortrait() {
    const frame = document.querySelector('[data-portrait]');
    if (!frame || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver((entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        if (!webglAvailable()) return; // the plain photo stays
        import('./scene/portrait.js')
            .then((m) => m.mountPortrait(frame, { reducedMotion }))
            .catch(() => { /* the photo stays */ });
    }, { rootMargin: '600px 0px' });
    io.observe(frame);
}

// GSAP timelines and micro-interactions only when motion is welcome.
function initMotion() {
    if (reducedMotion) return;
    idle(() => {
        Promise.all([import('./motion/scroll.js'), import('./motion/micro.js')])
            .then(([scroll, micro]) => {
                scroll.initScroll({ sceneMount });
                micro.initMicro();
            })
            .catch(() => { /* content is already fully visible without motion */ });
    });
}

function initCopyEmail() {
    const btn = document.querySelector('[data-copy]');
    const label = btn?.querySelector('[data-copy-label]');
    const status = document.querySelector('[data-copy-status]');
    if (!btn || !navigator.clipboard) return; // stays hidden; the mailto link still works

    btn.hidden = false;
    let timer;
    btn.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(btn.dataset.copy);
            btn.classList.add('is-copied');
            label.textContent = 'Copied';
            status.textContent = 'Email address copied to clipboard';
        } catch {
            label.textContent = 'Copy failed';
            status.textContent = 'Could not copy. Select the email address instead.';
        }
        clearTimeout(timer);
        timer = setTimeout(() => {
            btn.classList.remove('is-copied');
            label.textContent = 'Copy email';
            status.textContent = '';
        }, 2400);
    });
}

// "10 months" style duration for current roles, counted inclusively like the other entries.
function initDurations() {
    document.querySelectorAll('[data-since]').forEach((el) => {
        const [y, m] = el.dataset.since.split('-').map(Number);
        const now = new Date();
        const months = (now.getFullYear() - y) * 12 + (now.getMonth() + 1 - m) + 1;
        if (months > 0) el.textContent = `${months} ${months === 1 ? 'month' : 'months'}`;
    });
}

// Capabilities patch bay: a switch lights the jacks used in that place and dims the rest.
function initPatchBay() {
    const bar = document.querySelector('[data-patch-bar]');
    if (!bar) return;
    const switches = [...bar.querySelectorAll('[data-patch]')];
    const jacks = [...document.querySelectorAll('.jack')];
    const groups = [...document.querySelectorAll('.cap-group')];
    const readout = bar.querySelector('[data-patch-readout]');

    function patch(key) {
        let lit = 0;
        jacks.forEach((jack) => {
            const on = key === 'all' || jack.dataset.where.split(' ').includes(key);
            jack.classList.toggle('is-on', on);
            jack.classList.toggle('is-off', !on);
            if (on) lit++;
        });
        groups.forEach((g) => g.querySelector('.cap-heading .led')?.classList.toggle('led-on', !!g.querySelector('.jack.is-on')));
        switches.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.patch === key)));
        const name = switches.find((b) => b.dataset.patch === key)?.textContent.trim();
        readout.textContent = key === 'all' ? `${lit} of ${jacks.length} patched` : `${lit} patched \u00b7 ${name}`;
    }

    switches.forEach((b) => b.addEventListener('click', () => patch(b.dataset.patch)));
    bar.hidden = false;
    patch('all');
}

function initYear() {
    const el = document.querySelector('[data-year]');
    if (el) el.textContent = String(new Date().getFullYear());
}

initNav();
initCopyEmail();
initDurations();
initPatchBay();
initYear();
initScene();
initPortrait();
initMotion();
