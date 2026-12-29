/* global requestAnimationFrame */
// Executed in the render tab. The shared batch renderer alone supplies the
// scored PNG. Reframe wide items for review, keeping all four corners visible.
export async function review({ id, bench }) {
  const batch = globalThis.batch;
  const { stage } = batch;
  const { renderer, scene } = stage;
  const result = await batch.render(id);
  if (!result.front) return result;
  const item = stage.item;
  const T = globalThis.three;
  const view = (angle, pitch) => {
    item.sync();
    item.group.updateMatrixWorld(true);
    const bounds = new T.Box3().setFromObject(item.group, true);
    const centre = bounds.getCenter(new T.Vector3());
    const camera = new T.PerspectiveCamera(15, 1, 0.01, 80);
    const direction = new T.Vector3(Math.sin(angle) * Math.cos(pitch), Math.sin(pitch), Math.cos(angle) * Math.cos(pitch));
    camera.position.copy(centre).add(direction);
    camera.lookAt(centre);
    camera.updateMatrixWorld();
    const projected = new T.Box3();
    const inverse = camera.quaternion.clone().invert();
    const point = new T.Vector3();
    item.group.traverse(o => {
      if (!o.isMesh || o.isInstancedMesh || o.name === 'letters') return;
      const p = o.geometry.attributes.position;
      for (let i = 0; i < p.count; i++)projected.expandByPoint(point.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).sub(centre).applyQuaternion(inverse));
    });
    const size = projected.getSize(point);
    const range = Math.max(size.y, size.x / 1.6);
    const width = Math.max(0.43, size.x / range);
    camera.aspect = width;
    camera.position.copy(centre).addScaledVector(direction, 4.17 * range + projected.max.z);
    camera.updateProjectionMatrix();
    renderer.setSize(Math.round(360 * width), 360, false);
    const floor = scene.children.find(o => o.isMesh && o.material?.transparent && o !== item.group);
    const visible = floor?.visible;
    if (floor && pitch < 0) floor.visible = false;
    renderer.render(scene, camera);
    if (floor) floor.visible = visible;
    return renderer.domElement.toDataURL('image/webp', 0.92).split(',')[1];
  };
  const first = item.actions()[0];
  const clamshell = item.group.name === 'clamshell';
  result.open = view(first ? -0.64 : 2.49, clamshell ? .29 : 0.36);
  if (first) item.act(first.id, true);
  result.side = view(0.68, clamshell ? .46 : first?.label.includes("screen") ? -0.3 : 0.26);
  if (bench) {
    renderer.setSize(390, 780, false);
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    await frame();
    await frame();
    const before = stage.frames;
    await frame();
    await frame();
    result.atRest = stage.frames === before && !item.busy();
    const gl = renderer.getContext();
    const read = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    stage.draw();
    read();
    const start = performance.now();
    let submit = 0;
    const n = 8;
    for (let i = 0; i < n; i++) {
      const t = performance.now();
      item.group.rotation.y = 0.025 * i;
      item.sync();
      stage.draw();
      submit += performance.now() - t;
      read();
    }
    item.group.rotation.y = 0;
    result.frameMs = Math.round((performance.now() - start) * 100 / n) / 100;
    result.submitMs = Math.round(submit * 100 / n) / 100;
  }
  return result;
}
