// Pointer + keyboard interaction for the rack.
//  - Mouse/pen: cables move away from the cursor; drag a cable to swing it;
//    click a module to trace its signal. The camera follows the cursor slightly.
//  - Touch: tap a module to trace its signal. Nothing captures vertical
//    scrolling (the canvas uses touch-action: pan-y).
//  - Keyboard / any input: the module buttons under the rack do the same as
//    clicking a module, and a live caption explains that step.

const CAPTIONS = {
    cms: 'Contentful: the content team publishes a new story.',
    build: 'Vercel: the new story triggers a rebuild and deploy of the site.',
    site: 'Website: the updated site goes live, built with HTML, CSS and JavaScript.',
    email: 'Mailchimp: the new story is sent to subscribers.',
    analytics: 'GA4 and SEO: traffic and search performance are measured.',
};

const ORDER = ['cms', 'build', 'site', 'email', 'analytics'];
const NAMES = { cms: 'Contentful', build: 'Vercel', site: 'Website', email: 'Mailchimp', analytics: 'GA4 & SEO' };
const LINKS = [['cms', 'build'], ['build', 'site'], ['build', 'email'], ['site', 'analytics']];
const linked = (a, b) => LINKS.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
const PLAY_STEP_MS = 2600;

export function initInteraction(api, controls) {
    const { canvas } = api;
    const buttons = [...controls.querySelectorAll('[data-module]')];
    const caption = controls.querySelector('[data-scene-caption]');
    const step = controls.querySelector('[data-scene-step]');
    const stepCount = controls.querySelector('[data-step-count]');
    const stepName = controls.querySelector('[data-step-name]');
    const stepBar = controls.querySelector('[data-step-bar]');
    const play = controls.querySelector('[data-scene-play]');
    const playLabel = controls.querySelector('[data-play-label]');
    let selected = null;
    let playTimer = 0;

    function render(id) {
        selected = id;
        api.select(selected);
        buttons.forEach((b) => {
            const m = b.dataset.module;
            b.setAttribute('aria-pressed', String(m === selected));
            b.classList.toggle('is-linked', !!selected && linked(selected, m));
        });
        caption.textContent = selected ? CAPTIONS[selected] : '';
        controls.classList.toggle('has-selection', !!selected);
        step.hidden = !selected;
        if (selected) {
            const n = ORDER.indexOf(selected) + 1;
            stepCount.textContent = `Step ${n} of ${ORDER.length}`;
            stepName.textContent = NAMES[selected];
            stepBar.style.width = `${(n / ORDER.length) * 100}%`;
            // Restart the flash on every change, so each pick visibly lands.
            step.classList.remove('flash');
            void step.offsetWidth;
            step.classList.add('flash');
        }
    }

    function stopPlay() {
        clearTimeout(playTimer);
        playTimer = 0;
        play.setAttribute('aria-pressed', 'false');
        playLabel.textContent = 'Play the flow';
    }
    function playFrom(i) {
        if (i >= ORDER.length) { stopPlay(); render(null); return; }
        render(ORDER[i]);
        playTimer = setTimeout(() => playFrom(i + 1), PLAY_STEP_MS);
    }

    function select(id) {
        stopPlay();
        render(id && id !== selected ? id : null);
    }

    buttons.forEach((b) => b.addEventListener('click', () => select(b.dataset.module)));
    play.addEventListener('click', () => {
        if (playTimer) { stopPlay(); render(null); return; }
        play.setAttribute('aria-pressed', 'true');
        playLabel.textContent = 'Stop';
        playFrom(0);
    });
    controls.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (selected || playTimer)) select(null); });

    // ---- pointer ----
    let dragging = false;
    let downAt = null;

    function local(e) {
        const r = canvas.getBoundingClientRect();
        return { nx: ((e.clientX - r.left) / r.width) * 2 - 1, ny: ((e.clientY - r.top) / r.height) * 2 - 1 };
    }

    canvas.addEventListener('pointermove', (e) => {
        if (e.pointerType === 'touch') return;
        const { nx, ny } = local(e);
        api.setPointer(nx, ny);
        if (dragging) {
            api.dragGrab(e.clientX, e.clientY);
            return;
        }
        api.pointerForce(e.clientX, e.clientY);
        // Cursor feedback: grab over a cable, pointer over a module.
        if (!api.reducedMotion && api.nearestCablePoint(e.clientX, e.clientY)) canvas.style.cursor = 'grab';
        else canvas.style.cursor = api.pickModule(e.clientX, e.clientY) ? 'pointer' : '';
    });

    canvas.addEventListener('pointerleave', () => {
        if (dragging) return;
        api.setPointer(null, null);
        api.pointerForce(null);
        canvas.style.cursor = '';
    });

    canvas.addEventListener('pointerdown', (e) => {
        downAt = { x: e.clientX, y: e.clientY, t: performance.now() };
        if (e.pointerType === 'touch' || api.reducedMotion || e.button !== 0) return;
        const near = api.nearestCablePoint(e.clientX, e.clientY);
        if (near && api.beginGrab(near)) {
            dragging = true;
            api.pointerForce(null);
            canvas.setPointerCapture(e.pointerId);
            canvas.style.cursor = 'grabbing';
            e.preventDefault();
        }
    });

    function endDrag(e) {
        if (!dragging) return;
        dragging = false;
        api.endGrab();
        if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
        canvas.style.cursor = 'grab';
    }
    canvas.addEventListener('pointerup', (e) => {
        const wasDragging = dragging;
        endDrag(e);
        // A click/tap (little movement, short press) on a module traces its signal.
        if (!wasDragging && downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 8 && performance.now() - downAt.t < 500) {
            const id = api.pickModule(e.clientX, e.clientY);
            if (id) select(id);
        }
        downAt = null;
    });
    canvas.addEventListener('pointercancel', (e) => { endDrag(e); downAt = null; });

    controls.hidden = false;
}
