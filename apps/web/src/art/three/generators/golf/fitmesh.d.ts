import type * as THREE from 'three';
import type { FitPart, FitShape } from '../../../../../scripts/three-fit/schema-golf';
export function place<T extends THREE.BufferGeometry>(g: T, p: Partial<FitPart>): T;
export function shape(p: FitPart, coarse?: boolean): THREE.BufferGeometry;
export function turned(fit: FitShape): THREE.Matrix4;
export function viewer(cam: { pitch: number; roll: number; focal: number; scale: number; x: number; y: number; aspect: number; lift?: number }, bounds: THREE.Box3): {
  center: THREE.Vector3; h: number; eye: THREE.Vector3; project(v: THREE.Vector3, out?: THREE.Vector3): THREE.Vector3;
};
