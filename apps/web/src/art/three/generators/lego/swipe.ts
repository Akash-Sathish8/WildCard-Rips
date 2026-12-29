import { Vector2 } from 'three';

export class Swipe {
  phase: 'closed'|'held'|'returning'|'leaving'|'building'|'opened' = 'closed';
  readonly offset = new Vector2();
  private target = new Vector2();
  private velocity = new Vector2();
  private delta = new Vector2();
  private time = 0;
  private reduced = false;
  progress = 0;

  constructor(opened: boolean) {
    if (opened) this.finish();
  }

  private finish() {
    this.phase = 'opened';
    this.progress = 1;
  }

  begin(reduced: boolean) {
    if (this.phase !== 'closed' && this.phase !== 'returning') return false;
    this.phase = 'held';
    this.reduced = reduced;
    this.target.copy(this.offset);
    return true;
  }

  move(x: number, y: number) {
    if (this.phase === 'held') this.target.set(x, Math.max(0,y)).clampLength(0,1.15);
  }

  release(ready: boolean) {
    if (this.phase !== 'held') return;
    const commit = ready && this.target.length() >= .29;
    if (this.reduced) {
      if (commit) this.finish();
      else this.phase='closed';
    } else if (commit) {
      this.phase='leaving';
      this.target.setLength(3);
    } else {
      this.phase='returning';
      this.target.set(0,0);
    }
  }

  step(dt: number) {
    if (this.phase==='building') {
      this.time += dt;
      this.progress = Math.min(1,this.time);
      if (this.time>=1) this.finish();
    } else if (!this.reduced && this.phase !== 'opened' && this.phase !== 'closed') {
      const frequency = this.phase==='leaving'?16:27;
      this.delta.subVectors(this.target,this.offset);
      this.velocity.addScaledVector(this.delta,frequency*frequency*dt).multiplyScalar(Math.exp(-1.74*frequency*dt));
      this.offset.addScaledVector(this.velocity,dt);
      if (this.phase==='leaving' && this.offset.length()>2.1) {
        this.phase='building';
      } else if (this.phase==='returning' && this.offset.length()+this.velocity.length()<.001) {
        this.offset.set(0,0);
        this.velocity.set(0,0);
        this.phase='closed';
      }
    }
  }

  busy() {
    return this.phase!=='opened' && this.phase!=='closed' && this.phase!=='held';
  }
}
