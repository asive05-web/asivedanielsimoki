// The rack: two rails, a back plate and five modules (CMS, Build, Site, Email,
// Analytics), each with screws, a status LED, three jacks and a printed label.
// All geometry is procedural. Units: 1 = 100px of the SVG fallback, so the 3D
// rack and the illustration share one layout.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const MODULES = [
    { id: 'cms',       index: '01 · CMS',       name: 'CONTENTFUL', led: 0xc0943b },
    { id: 'build',     index: '02 · BUILD',     name: 'VERCEL',     led: 0xc0943b },
    { id: 'site',      index: '03 · SITE',      name: 'WEBSITE',    led: 0x2ec4b6 },
    { id: 'email',     index: '04 · EMAIL',     name: 'MAILCHIMP',  led: 0xc0943b },
    { id: 'analytics', index: '05 · ANALYTICS', name: 'GA4 · SEO', led: 0x2ec4b6 },
];

const MOD_W = 4.0;
const MOD_H = 1.0;
const MOD_D = 0.36;
const PITCH = 1.12;
const TOP_Y = 2.38;                 // centre of the first module
const JACK_X = [0, 0.44, 0.88];
const JACK_DY = -0.14;              // jacks sit just below the module centre
export const FRONT_Z = MOD_D / 2;   // module front face

function labelTexture(mod, renderer) {
    const W = 760, H = 200;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#A9B4C7';
    ctx.font = '500 50px "IBM Plex Mono", ui-monospace, Menlo, monospace';
    ctx.fillText(mod.index.split('').join(' '), 4, 74);
    ctx.fillStyle = '#EEF1F6';
    ctx.font = '500 62px "IBM Plex Mono", ui-monospace, Menlo, monospace';
    ctx.fillText(mod.name, 4, 158);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return tex;
}

export function buildRack(renderer) {
    const group = new THREE.Group();
    group.name = 'rack';

    const mats = {
        panel: new THREE.MeshStandardMaterial({ color: 0x34507f, metalness: 0.8, roughness: 0.36 }),
        rail:  new THREE.MeshStandardMaterial({ color: 0x3e5683, metalness: 0.9,  roughness: 0.3 }),
        back:  new THREE.MeshStandardMaterial({ color: 0x0a1424, metalness: 0.4,  roughness: 0.8 }),
        jack:  new THREE.MeshStandardMaterial({ color: 0x08142b, metalness: 0.6,  roughness: 0.35 }),
        hole:  new THREE.MeshBasicMaterial({ color: 0x000000 }),
        screw: new THREE.MeshStandardMaterial({ color: 0x9aa6bc, metalness: 1,    roughness: 0.3 }),
    };

    // Rails and back plate
    const railGeo = new RoundedBoxGeometry(0.36, 6.08, 0.5, 3, 0.05);
    for (const x of [-2.26, 2.26]) {
        const rail = new THREE.Mesh(railGeo, mats.rail);
        rail.position.set(x, 0, -0.04);
        group.add(rail);
    }
    const back = new THREE.Mesh(new THREE.BoxGeometry(4.2, 6.0, 0.1), mats.back);
    back.position.set(0, 0, -0.26);
    group.add(back);

    // Shared module parts
    const panelGeo = new RoundedBoxGeometry(MOD_W, MOD_H, MOD_D, 3, 0.06);
    const jackGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.06, 24).rotateX(Math.PI / 2);
    const holeGeo = new THREE.CircleGeometry(0.05, 20);
    const ledGeo = new THREE.SphereGeometry(0.05, 16, 12);
    const labelGeo = new THREE.PlaneGeometry(1.9, 0.5);

    const screwGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.03, 12).rotateX(Math.PI / 2);
    const screws = new THREE.InstancedMesh(screwGeo, mats.screw, MODULES.length * 4);
    const m4 = new THREE.Matrix4();
    let screwIndex = 0;

    const jacks = new Map();   // "moduleId:n" -> world position on the jack face
    const modules = [];        // for later per-module lighting / highlight

    MODULES.forEach((mod, i) => {
        const y = TOP_Y - i * PITCH;
        // Own material per module so one can be highlighted on its own.
        const panelMat = mats.panel.clone();
        panelMat.emissive = new THREE.Color(0xc0943b);
        panelMat.emissiveIntensity = 0;
        const panel = new THREE.Mesh(panelGeo, panelMat);
        panel.position.set(0, y, 0);
        panel.name = `module-${mod.id}`;
        group.add(panel);

        for (const [sx, sy] of [[-1.86, 0.36], [1.86, 0.36], [-1.86, -0.36], [1.86, -0.36]]) {
            m4.makeTranslation(sx, y + sy, FRONT_Z + 0.015);
            screws.setMatrixAt(screwIndex++, m4);
        }

        const ledMat = new THREE.MeshStandardMaterial({
            color: mod.led, emissive: mod.led, emissiveIntensity: 2.2, roughness: 0.3,
        });
        const led = new THREE.Mesh(ledGeo, ledMat);
        led.position.set(1.64, y + 0.18, FRONT_Z + 0.02);
        group.add(led);

        JACK_X.forEach((x, n) => {
            const jack = new THREE.Mesh(jackGeo, mats.jack);
            jack.position.set(x, y + JACK_DY, FRONT_Z + 0.03);
            const hole = new THREE.Mesh(holeGeo, mats.hole);
            hole.position.set(x, y + JACK_DY, FRONT_Z + 0.061);
            group.add(jack, hole);
            jacks.set(`${mod.id}:${n}`, new THREE.Vector3(x, y + JACK_DY, FRONT_Z + 0.06));
        });

        const label = new THREE.Mesh(labelGeo, new THREE.MeshBasicMaterial({
            map: labelTexture(mod, renderer), transparent: true, toneMapped: false,
        }));
        label.position.set(-0.69, y + 0.08, FRONT_Z + 0.002);
        group.add(label);

        modules.push({ id: mod.id, panel, panelMat, led, ledMat, y });
    });

    screws.instanceMatrix.needsUpdate = true;
    group.add(screws);
    mats.panel.dispose(); // only its clones are used

    return { group, jacks, modules, frontZ: FRONT_Z };
}
