// Micro-interactions for fine pointers (mouse/trackpad) only, and never with
// reduced motion: magnetic primary buttons and a perspective tilt on project
// screenshots. Both use transforms only, so layout never shifts.

export function initMicro() {
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
    if (!fine.matches) return;

    // Magnetic buttons: drift a few pixels toward the cursor, spring back on leave.
    document.querySelectorAll('.hero-actions .btn, .contact-actions .btn, .nav-cv').forEach((btn) => {
        btn.classList.add('is-magnetic');
        btn.addEventListener('pointermove', (e) => {
            const r = btn.getBoundingClientRect();
            const x = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
            const y = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
            btn.style.translate = `${(x * 6).toFixed(1)}px ${(y * 5).toFixed(1)}px`;
        });
        btn.addEventListener('pointerleave', () => { btn.style.translate = ''; });
    });

    // Project screens tilt toward the cursor, like a panel pulled out of the rack.
    document.querySelectorAll('.work-screen').forEach((screen) => {
        const img = screen.querySelector('img');
        if (!img) return;
        screen.addEventListener('pointermove', (e) => {
            const r = screen.getBoundingClientRect();
            const x = (e.clientX - r.left) / r.width - 0.5;
            const y = (e.clientY - r.top) / r.height - 0.5;
            img.style.transform = `perspective(1200px) rotateY(${(x * 7).toFixed(2)}deg) rotateX(${(-y * 6).toFixed(2)}deg) translateY(-4px)`;
        });
        screen.addEventListener('pointerleave', () => { img.style.transform = ''; });
    });
}
