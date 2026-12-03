// Navigation: mobile menu panel + active-section highlighting.

export function initNav() {
    const toggle = document.querySelector('[data-menu-toggle]');
    const panel = document.querySelector('[data-nav-panel]');
    const desktop = window.matchMedia('(min-width: 960px)');

    if (toggle && panel) {
        const setOpen = (open) => {
            toggle.setAttribute('aria-expanded', String(open));
            panel.classList.toggle('is-open', open);
            document.body.classList.toggle('nav-locked', open);
        };
        const isOpen = () => toggle.getAttribute('aria-expanded') === 'true';

        toggle.addEventListener('click', () => {
            setOpen(!isOpen());
            if (isOpen()) panel.querySelector('a')?.focus();
        });

        // Close after choosing a link, on Escape, and when resizing up to desktop.
        panel.addEventListener('click', (e) => { if (e.target.closest('a') && isOpen()) setOpen(false); });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && isOpen()) { setOpen(false); toggle.focus(); }
        });
        desktop.addEventListener('change', (e) => { if (e.matches) setOpen(false); });

        // Keep keyboard focus inside the open panel (plus the toggle).
        document.addEventListener('focusin', (e) => {
            if (!isOpen() || desktop.matches) return;
            if (!panel.contains(e.target) && e.target !== toggle) panel.querySelector('a')?.focus();
        });
    }

    // Mark the nav link for the section currently in view.
    const links = [...document.querySelectorAll('[data-nav-link]')];
    const sections = links
        .map((a) => document.querySelector(a.getAttribute('href')))
        .filter(Boolean);
    if (!('IntersectionObserver' in window) || !sections.length) return;

    const visible = new Map();
    const io = new IntersectionObserver((entries) => {
        entries.forEach((en) => visible.set(en.target.id, en.isIntersecting));
        const current = sections.find((s) => visible.get(s.id));
        links.forEach((a) => {
            if (current && a.getAttribute('href') === `#${current.id}`) a.setAttribute('aria-current', 'true');
            else a.removeAttribute('aria-current');
        });
    }, { rootMargin: '-45% 0px -50% 0px' });
    sections.forEach((s) => io.observe(s));
}
