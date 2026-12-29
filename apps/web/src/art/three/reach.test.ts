import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Reach } from './reach';

const VIEW = { left: -0.97, right: 0.97, bottom: -0.6, top: 0.8 };

describe('reach', () => {
  it.each([0, 0.7, 1.57, 2.6, 4])('stands just far enough off for all of it to be in view, turned %s', (yaw) => {
    const many = new THREE.InstancedMesh(new THREE.SphereGeometry(0.3), undefined, 2);
    many.setMatrixAt(0, new THREE.Matrix4().makeTranslation(3, 1, 0));
    many.setMatrixAt(1, new THREE.Matrix4().makeTranslation(-2, 0, 1));
    const long = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 6));
    long.rotation.z = Math.PI / 2;
    const group = new THREE.Group().add(many, long);
    group.updateMatrixWorld(true);
    const camera = new THREE.PerspectiveCamera(22, 0.6);
    camera.setViewOffset(390, 660, 12, 18, 390, 660);
    const at = new THREE.Vector3(0.2, 0.5, 0);
    const away = new THREE.Vector3(Math.sin(yaw), 0.2, Math.cos(yaw)).normalize();
    const stand = (d: number) => {
      camera.position.copy(away).multiplyScalar(d).add(at);
      camera.lookAt(at);
      camera.updateMatrixWorld();
    };
    stand(10);
    const d = new Reach().need(group, at, camera.matrixWorld, camera.projectionMatrix, VIEW);
    const worst = (off: number) => {
      stand(off);
      let most = -Infinity;
      const p = new THREE.Vector3();
      const m = new THREE.Matrix4();
      const see = (mesh: THREE.Mesh, m: THREE.Matrix4) => {
        const a = mesh.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < a.count; i++) {
          p.fromBufferAttribute(a, i).applyMatrix4(m).project(camera);
          most = Math.max(most, p.x - VIEW.right, VIEW.left - p.x, p.y - VIEW.top, VIEW.bottom - p.y);
        }
      };
      see(long, long.matrixWorld);
      for (const c of [0, 1]) {
        many.getMatrixAt(c, m);
        see(many, m);
      }
      return most;
    };
    expect(worst(d)).toBeLessThan(0.02);
    expect(worst(d * 0.95)).toBeGreaterThan(0);
  });

  it.each([0, 0.9, 2.4])('knows what a photo camera draws larger, turned %s', (yaw) => {
    const far = 9;
    const box = new THREE.Mesh(new THREE.BoxGeometry(4, 1, 3));
    const pin = new THREE.Vector3(0.3, 0.2, 0);
    box.userData.lens = (_view: THREE.Matrix4, to: THREE.Vector3) => { to.copy(pin); return far; };
    const group = new THREE.Group().add(box);
    group.updateMatrixWorld(true);
    const camera = new THREE.PerspectiveCamera(22, 0.6);
    const away = new THREE.Vector3(Math.sin(yaw), 0.2, Math.cos(yaw)).normalize();
    const stand = (d: number) => {
      camera.position.copy(away).multiplyScalar(d);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
    };
    stand(10);
    const d = new Reach().need(group, new THREE.Vector3(), camera.matrixWorld, camera.projectionMatrix, VIEW);
    // Drawn as crafted.ts draws it: about the pin, larger the nearer it is.
    const worst = (off: number) => {
      stand(off);
      const a = box.geometry.attributes.position as THREE.BufferAttribute;
      const mid = pin.clone().applyMatrix4(camera.matrixWorldInverse);
      const p = new THREE.Vector3();
      let most = -Infinity;
      for (let i = 0; i < a.count; i++) {
        p.fromBufferAttribute(a, i).applyMatrix4(camera.matrixWorldInverse).sub(mid);
        const m = 1 / (1 - p.z / far);
        p.set(mid.x + p.x * m, mid.y + p.y * m, mid.z).applyMatrix4(camera.projectionMatrix);
        most = Math.max(most, p.x - VIEW.right, VIEW.left - p.x, p.y - VIEW.top, VIEW.bottom - p.y);
      }
      return most;
    };
    expect(worst(d)).toBeLessThan(0.001);
    expect(worst(d * 0.95)).toBeGreaterThan(0);
  });
});
