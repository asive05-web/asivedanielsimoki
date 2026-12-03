// Lighting: a soft studio environment for metal reflections, a warm key from
// the upper left, a cool rim from behind right and a low amber glow that
// picks up the signal colour.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export function addLights(scene, renderer) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const envTarget = pmrem.fromScene(room, 0.04);
    scene.environment = envTarget.texture;
    room.dispose?.();
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0xdfe6ee, 0x08142b, 0.4);

    const key = new THREE.DirectionalLight(0xffe3b8, 2.4);
    key.position.set(-4, 6, 8);

    const rim = new THREE.DirectionalLight(0x9fd8ff, 1.4);
    rim.position.set(6, 2, -5);

    const glow = new THREE.PointLight(0xc0943b, 7, 14, 2);
    glow.position.set(2.6, -1.2, 3.2);

    scene.add(hemi, key, rim, glow);

    return {
        lights: { hemi, key, rim, glow },
        dispose() { envTarget.dispose(); },
    };
}
