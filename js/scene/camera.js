// Camera: a three-quarter view of the rack, framed so the whole rack and the
// cable loops fit any aspect ratio. `view` adds an orbit (yaw/pitch, radians)
// and a dolly (zoom < 1 moves closer), driven by scroll and the pointer.
import * as THREE from 'three';

const TARGET = new THREE.Vector3(0.2, 0, 0);
const BASE_DIR = new THREE.Vector3(0.34, 0.1, 1).normalize();
const HALF_HEIGHT = 3.4; // rack is ~6.1 tall, plus margin
const HALF_WIDTH = 2.85; // rails at +/-2.4, plus cable loops

const dir = new THREE.Vector3();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');

export function createCamera() {
    return new THREE.PerspectiveCamera(30, 1, 0.1, 100);
}

export function frameCamera(camera, aspect, view = { yaw: 0, pitch: 0, zoom: 1, lift: 0 }) {
    camera.aspect = aspect;
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const byHeight = HALF_HEIGHT / tanHalf;
    const byWidth = HALF_WIDTH / (tanHalf * aspect);
    const distance = (Math.max(byHeight, byWidth) + 0.6) * view.zoom;

    euler.set(view.pitch, view.yaw, 0);
    dir.copy(BASE_DIR).applyEuler(euler);
    camera.position.copy(TARGET).addScaledVector(dir, distance);
    camera.position.y += view.lift || 0;
    camera.lookAt(TARGET.x, TARGET.y + (view.lift || 0) * 0.6, TARGET.z);
    camera.updateProjectionMatrix();
}
