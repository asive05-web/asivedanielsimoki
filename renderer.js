// One WebGL renderer for the whole page. Pixel ratio is capped (lower on
// phones) and can step down at runtime if frames get slow.
import * as THREE from 'three';

export function createRenderer(canvas, { mobile }) {
    const renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setClearColor(0x000000, 0);

    const maxDpr = mobile ? 1.5 : 2;
    let dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    renderer.setPixelRatio(dpr);

    return {
        renderer,
        setSize(width, height) {
            renderer.setSize(width, height, false);
        },
        // Called by the loop when the average frame time stays high.
        lowerPixelRatio() {
            if (dpr <= 1) return false;
            dpr = Math.max(1, dpr - 0.25);
            renderer.setPixelRatio(dpr);
            return true;
        },
    };
}
