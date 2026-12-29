import * as THREE from 'three';

/** Disposes every mesh geometry and material under `root`. */
export function disposeObject(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry?.dispose();
    for (const m of [o.material].flat() as THREE.Material[]) {
      const bump = (m as THREE.ShaderMaterial).uniforms?.seen?.value?.userData?.bump as THREE.Texture | undefined;
      bump?.dispose();
      m?.dispose();
    }
    if (o instanceof THREE.InstancedMesh) o.dispose();
  });
}
