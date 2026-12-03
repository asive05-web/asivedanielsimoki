// Scroll choreography (GSAP + ScrollTrigger). Loaded only when the visitor
// has not asked for reduced motion. Every element is fully visible in the
// HTML/CSS; these timelines only add an entrance, so nothing can get stuck hidden.
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger.js';

gsap.registerPlugin(ScrollTrigger);

export function initScroll({ sceneMount }) {
    // ---- Page-level signal: thin progress line under the header ----
    const progress = document.querySelector('[data-scroll-progress]');
    if (progress) {
        gsap.fromTo(progress, { scaleX: 0 }, {
            scaleX: 1, ease: 'none',
            scrollTrigger: { start: 0, end: 'max', scrub: 0.3 },
        });
    }

    // ---- Hero: as it scrolls away the camera orbits round and moves in (text is never faded) ----
    ScrollTrigger.create({
        trigger: '.hero',
        start: 'top top',
        end: 'bottom top',
        scrub: true,
        onUpdate: (self) => sceneMount?.sceneApi?.setScroll(self.progress),
    });

    // ---- Section entrances ----
    const enter = (targets, vars = {}) => gsap.utils.toArray(targets).forEach((el) => {
        gsap.from(el, {
            y: 28, opacity: 0, duration: 0.8, ease: 'power3.out', ...vars,
            scrollTrigger: { trigger: el, start: 'top 88%', once: true },
        });
    });
    enter('.section-head');
    enter('.about-photo');
    enter('.about-copy > *', { stagger: 0.08 });
    enter('.principles li', { y: 20 });
    enter('.cap-group', { y: 24 });
    enter('.more-work');
    enter('.contact-panel');

    // ---- Selected work: the screen "slides out of the rack", then the details ----
    gsap.utils.toArray('.work-item').forEach((item, i) => {
        const tl = gsap.timeline({ scrollTrigger: { trigger: item, start: 'top 82%', once: true } });
        tl.from(item, { y: 40, opacity: 0, duration: 0.7, ease: 'power3.out' })
          .from(item.querySelector('.work-screen img'), {
              clipPath: 'inset(0 0 100% 0)', yPercent: -6, duration: 0.9, ease: 'power3.inOut',
          }, '-=0.35')
          .from(item.querySelectorAll('.work-body > *'), {
              x: i % 2 ? -16 : 16, opacity: 0, duration: 0.5, stagger: 0.05, ease: 'power2.out',
          }, '-=0.6');
    });

    // ---- Experience: the rail fills and each node lights as you pass it ----
    const timeline = document.querySelector('.timeline');
    const fill = document.querySelector('.timeline-rail-fill');
    if (timeline && fill) {
        timeline.classList.add('is-animated');
        gsap.fromTo(fill, { scaleY: 0 }, {
            scaleY: 1, ease: 'none',
            scrollTrigger: { trigger: timeline, start: 'top 70%', end: 'bottom 70%', scrub: 0.4 },
        });
        gsap.utils.toArray('.timeline-item').forEach((item) => {
            ScrollTrigger.create({
                trigger: item, start: 'top 70%',
                onEnter: () => item.classList.add('is-reached'),
                onLeaveBack: () => item.classList.remove('is-reached'),
            });
            gsap.from(item, {
                x: 24, opacity: 0, duration: 0.7, ease: 'power3.out',
                scrollTrigger: { trigger: item, start: 'top 88%', once: true },
            });
        });
    }

    // ---- Capabilities: each group's LED switches on as it arrives ----
    gsap.utils.toArray('.cap-group').forEach((group) => {
        ScrollTrigger.create({
            trigger: group, start: 'top 80%', once: true,
            onEnter: () => group.classList.add('is-live'),
        });
    });
    document.documentElement.classList.add('motion-ready');

    // Images and fonts change heights after load; re-measure once they settle.
    window.addEventListener('load', () => ScrollTrigger.refresh(), { once: true });
}
