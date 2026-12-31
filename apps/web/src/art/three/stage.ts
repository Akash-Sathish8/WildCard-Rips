/**
 * OWNER: art. The place an interactive 3D item stands: studio light, floor and soft shadow, camera,
 * touch, and physics in fixed steps. An item (items/*.ts) only brings its shape, parts and joints.
 * 1 unit = 10 cm, gravity is real, and nothing is drawn while nothing moves.
 *
 * A drag on a moving part moves that part; anywhere else it turns the view, to any angle, and it
 * keeps turning. The item stands as if on a turntable: its parts feel every turn.
 */
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { HorizontalBlurShader } from 'three/examples/jsm/shaders/HorizontalBlurShader.js';
import { VerticalBlurShader } from 'three/examples/jsm/shaders/VerticalBlurShader.js';
import { disposeMaterials } from './materials';
import { disposeObject } from './dispose';
import { Reach, type Window } from './reach';

// The Playwright server uses CPU rendering. Canvas CSS size and hit testing stay in CSS pixels.
const software = import.meta.env.DEV && import.meta.env.VITE_SOFTWARE_3D === '1';

export const STEP = 1 / 120;
export const GRAVITY = 98.1;

/** What a part of the item feels: gravity, and the push of the turn. */
export class Feel {
  readonly g = new THREE.Vector3(0, -GRAVITY, 0);
  readonly w = new THREE.Vector3();
  readonly al = new THREE.Vector3();
  private readonly t = new THREE.Vector3();
  /** Acceleration felt at `p`. */
  at(p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    out.copy(this.g).sub(this.t.crossVectors(this.al, p));
    this.t.crossVectors(this.w, p);
    return out.add(this.t.cross(this.w));
  }
}

/** A part under the finger. `dx`, `dy`: pixels since the start. */
export interface Grab {
  move?(ray: THREE.Ray, dx: number, dy: number): void;
  end?(tap: boolean): void;
}

export interface Action {
  id: string;
  label: string;
  /** Works while held down (the spray). */
  hold?: boolean;
}

export interface Item {
  readonly name: string;
  readonly group: THREE.Group;
  /** What it has to fetch (a picture skin) is in and on it. Absent: it is ready as made. */
  readonly ready?: Promise<unknown>;
  /** Where it is first seen from, on its own: the angle its picture skin was taken at. Absent: straight on. */
  view?: { yaw: number; pitch: number };
  /** Size to frame, units. It stands on y = 0. */
  readonly frame: { width: number; height: number };
  /** How much closer (over 1) or further the camera stands now. */
  room?(): number;
  /** Sideways middle of what is shown, units. */
  middle?(): number;
  step(dt: number, feel: Feel): void;
  /** Moves the drawn parts to where the physics says they are. */
  sync(): void;
  busy(): boolean;
  /** The part this touch takes, or null: the view turns. */
  grab(hit: THREE.Intersection): Grab | null;
  /** Small parts: a finger that lands within 22 px still takes them. */
  readonly small?: THREE.Object3D[];
  /** A part still taken by a finger that lands just beside it: a finger's width above, half of one elsewhere. */
  readonly wide?: THREE.Object3D | null;
  /** A tap on the item that no part took. */
  tap?(): void;
  /** Moves a part a little, once, to show that it moves. */
  nudge(): void;
  /** Two or three words on what to try, or none once it was done. */
  hint(): string;
  actions(): Action[];
  act(id: string, down: boolean): void;
  state(): Record<string, unknown>;
  dispose?(): void;
}

export interface StageHost {
  world: CANNON.World;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  reduced: boolean;
  /** Shown as its photo shows it (a palette open), to take its still's place. */
  alone?: boolean;
  /** A set that comes in a box (LEGO) starts out of it, built; otherwise in its shut box, to be swiped away. */
  opened?: boolean;
  /** Something changed that the page shows. */
  changed(): void;
  /** The turn the view is going round to and will rest at (`present`): what stands beside the item stands there as seen from it. */
  restingAt?: number | null;
  /** Looks from at least this high, gently (into an open bag). */
  glance(pitch: number): void;
  /** Drag pixels to how far a part has moved along its `path` (world), so it stays under the finger. */
  follow(path: (t: number) => THREE.Vector3, now: number, min: number, max: number, depthThreshold?: number): (dx: number, dy: number) => number;
}

// Colours stay as they are made; only highlights roll off. (The Neutral curve crushes dark leather.)
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  'vec3 CustomToneMapping( vec3 color ) { vec3 over = max( color - 0.68, 0.0 ); return min( color, 0.68 ) + 0.32 * over / ( over + 0.32 ); }',
);

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const FOV = 22;
/** How far down and up the view goes; past it the turn stiffens and comes back. */
const LOW = -1.3;
const HIGH = 1.5;
const START = { yaw: -0.24, pitch: 0.12 };
/** How near the edge of the view an item comes. */
const EDGE = 0.97;
/** More than a part moving by itself changes the camera's distance in one picture. */
const JUMP = 0.04;
/** Half of the smallest comfortable touch target, pixels. */
const FINGER = 22;

/** Shown off after a rip (`present`), seconds: once round, the cap away in time to stand beside it as it faces front, then two quick sprays. */
const ROUND = 2.6;
const CAP_AT = 1.3;
const SPRAYS = [
  [0, 0.1],
  [0.24, 0.34],
] as const;
/** A cap that hasn't come to rest by then isn't waited for. */
const CAP_WAIT = 0.8;

/** A box in the canvas, as shares of its width and height, from its top left. */
export interface Place {
  x: number;
  y: number;
  w: number;
  h: number;
}

export class Stage implements StageHost {
  readonly world = new CANNON.World({ gravity: new CANNON.Vec3(0, -GRAVITY, 0), allowSleep: true });
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 80);
  readonly renderer: THREE.WebGLRenderer;
  item: Item | null = null;
  /** Pictures drawn so far (tests: none while at rest). */
  frames = 0;

  private raf = 0;
  private last = 0;
  private owed = 0;
  private readonly feel = new Feel();
  private readonly root = new THREE.Group();
  private readonly shadow = new ContactShadow();
  private readonly key = new THREE.DirectionalLight(0xfff6ea, 2.1);
  private readonly keyFrom = new THREE.Vector3();
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private readonly backdrop = backdrop();
  private readonly cutout: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> | null;

  readonly alone: boolean;
  restingAt: number | null = null;
  /** For the next `show` (StageHost). */
  opened: boolean;
  private readonly start: { yaw: number; pitch: number };
  private yaw = START.yaw;
  private pitch = START.pitch;
  /** Where the item stands in the canvas, seen from the front (`alone` only), and its outline there. */
  private spot: Place = { x: 0, y: 0, w: 1, h: 1 };
  private front = { left: -1, right: 1, bottom: -1, top: 1 };
  private yawV = 0;
  private pitchV = 0;
  private turning = false;
  private toPitch: number | null = null;
  /** Being shown off: how long, from which turn, and since when it sprays. */
  private shown: { t: number; from: number; uncapped: boolean; still: number | null; spraying: boolean } | null = null;
  /** The player has had it in hand: it is never shown off or stirred after that. */
  private touched = false;
  /** The turn as the parts feel it. */
  private readonly was = { yaw: START.yaw, pitch: START.pitch, yawV: 0, pitchV: 0 };

  private zoom = 1;
  private zoomTo = 1;
  private room = 1;
  private look = 0;
  /** Times further off than its size asks for, so that none of it leaves the view as it turns and opens; and what is still to be eased. */
  private back = 1;
  private slack = 0;
  private framed = false;
  /** Where it was looked at from in the last picture. */
  private from = Infinity;
  private reach = new Reach();
  private readonly inset = { top: 0, bottom: 0 };
  private width = 1;
  private height = 1;
  private slowFrames = 0;
  /** Its first picture isn't ready: nothing is drawn. */
  private warming = false;
  private ratio = software ? 0.25 : Math.min(2, window.devicePixelRatio || 1);

  private readonly pointers = new Map<number, { x: number; y: number }>();
  private drag: { id: number; x0: number; y0: number; x: number; y: number; t0: number; trail: { x: number; y: number; t: number }[]; grab: Grab | null; hit: boolean } | null = null;
  private pinch = 0;
  private readonly caster = new THREE.Raycaster();
  private readonly off = new AbortController();
  private readonly sizes: ResizeObserver;

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly reduced: boolean,
    private readonly onChange: () => void,
    onLost: () => void,
    /**
     * The item by itself on the page, with nothing behind it: straight from the front and exactly
     * in `spot`, as in its still (generators/stills.ts), so one takes the other's place unseen.
     */
    alone: { opened: boolean } | null = null,
  ) {
    this.alone = !!alone;
    this.opened = alone?.opened ?? false;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !software, alpha: !!alone, powerPreference: 'high-performance' }));
    this.start = alone ? { yaw: 0, pitch: 0 } : START;
    this.cutout = alone ? cutout() : null;
    r.toneMapping = THREE.CustomToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.transmissionResolutionScale = 0.65;
    // Layer 1: shapes a finger can press that are never drawn.
    this.caster.layers.enable(1);

    this.light();
    const { key, world } = this;
    key.castShadow = true;
    key.shadow.mapSize.setScalar(software ? 128 : 1024);
    key.shadow.radius = 5;
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.012;
    this.scene.add(this.backdrop, this.root, key, key.target, this.shadow.plane);
    if (alone) {
      // Glass still sees the studio through itself; what nothing stands in front of is cut away at the end.
      this.shadow.plane.visible = false;
      this.backdrop.onBeforeRender = (r) => {
        this.backdrop.material.uniforms.solid!.value = r.getRenderTarget() ? 1 : 0;
        this.backdrop.material.uniformsNeedUpdate = true;
      };
    }

    world.defaultContactMaterial.friction = 0.42;
    world.defaultContactMaterial.restitution = 0.22;
    (world.solver as CANNON.GSSolver).iterations = 14;
    const floor = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Plane() });
    floor.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
    world.addBody(floor);

    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void) => canvas.addEventListener(type, fn, { signal: this.off.signal, passive: false });
    on('pointerdown', (e) => this.down(e));
    on('pointermove', (e) => this.move(e));
    on('pointerup', (e) => this.up(e));
    on('pointercancel', (e) => this.up(e));
    on('lostpointercapture', (e) => this.up(e));
    on('contextmenu', (e) => e.preventDefault());
    // On a page that scrolls (pointerdown has already said what the finger is on): a finger on a part holds the page still, anywhere else up and down
    // is the page's (touch-action: pan-y) and sideways turns the item.
    if (alone) on('touchstart', (e) => e.cancelable && (this.pointers.size > 1 || this.drag?.grab) && e.preventDefault());
    on('wheel', (e) => {
      if (alone && !e.ctrlKey) return;
      e.preventDefault();
      this.zoomBy(Math.exp(-e.deltaY * 0.0022));
    });
    // Out of sight no picture comes to let go of the nozzle.
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) this.letNozzle();
      },
      { signal: this.off.signal },
    );
    canvas.addEventListener('webglcontextlost', () => onLost(), { signal: this.off.signal });
    this.sizes = new ResizeObserver(() => this.resize());
    this.sizes.observe(canvas);
  }

  // Set up ---------------------------------------------------------------------------------------

  /** A photo studio: big soft boxes around a dark room, for reflections and fill. */
  private light(): void {
    const room = new THREE.Scene();
    const box = (color: number, power: number, w: number, h: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      room.add(m);
    };
    room.add(new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16), new THREE.MeshBasicMaterial({ color: 0x3a3c42, side: THREE.BackSide })));
    box(0xffffff, 5.5, 9, 7, 0, 10, 2); // above
    // Behind the shoulders, so a round bottle shows them near its edges, softly.
    box(0xfff4e6, 6, 3.4, 11, -8.6, 2, -3.6);
    box(0xe6efff, 5, 2.4, 11, 8.8, 2, -3.2);
    box(0xfff4e6, 1.1, 6, 9, -8, 5, 7); // left front, faint
    box(0xffffff, 2.6, 11, 6, 1, 8, 11); // front fill
    box(0xffffff, 3, 2, 9, 8, 3, -9); // behind
    box(0xffffff, 3, 2, 9, -8, 3, -9);
    box(0x8a8c92, 0.9, 24, 24, 0, -7, 0); // floor bounce
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTarget = pmrem.fromScene(room, 0.07, 0.1, 100, software ? { size: 64 } : undefined);
    pmrem.dispose();
    room.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = 0.85;
  }

  show(make: (host: StageHost) => Item): void {
    this.clear();
    const item = (this.item = make(this));
    this.root.add(item.group);
    item.group.traverse((o) => {
      if (o instanceof THREE.Mesh && !(o.material as THREE.Material).transparent) o.castShadow = o.receiveShadow = !(o.material as THREE.MeshPhysicalMaterial).transmission;
    });
    const R = Math.hypot(item.frame.width, item.frame.height) / 2;
    this.keyFrom.set(-R * 1.6, R * 3.4, R * 2.6);
    Object.assign(this.key.shadow.camera, { left: -R * 1.8, right: R * 1.8, top: R * 1.8, bottom: -R * 1.8, near: 0.1, far: R * 9 });
    this.key.shadow.camera.updateProjectionMatrix();
    this.shadow.fit(R * 2.6);
    this.zoom = this.zoomTo = this.room = this.back = 1;
    this.slack = 0;
    this.from = Infinity;
    this.reach = new Reach();
    this.look = item.middle?.() ?? 0;
    this.warming = this.alone;
    const { yaw, pitch } = (this.alone && item.view) || this.start;
    this.face(yaw, pitch);
    this.framed = false;
    if (this.alone) this.front = this.outlineBox();
    this.framed = true;
    this.resize();
    this.onChange();
  }

  private clear(): void {
    const { item } = this;
    if (!item) return;
    item.dispose?.();
    disposeObject(this.root);
    this.root.clear();
    this.item = this.drag = this.shown = null;
    this.touched = false;
    this.restingAt = null;
    this.turning = false;
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.raf = -1;
    this.off.abort();
    this.sizes.disconnect();
    // Three r186 shares one lighting texture across renderers. Its dispose listeners hold
    // every renderer until the texture is freed. Read it before the materials go.
    let lut: THREE.Texture | undefined;
    this.root.traverse((o) => {
      if (lut || !(o instanceof THREE.Mesh)) return;
      for (const material of [o.material].flat()) {
        const { uniforms } = this.renderer.properties.get(material) as { uniforms?: { dfgLUT?: THREE.IUniform<THREE.Texture> } };
        lut ??= uniforms?.dfgLUT?.value;
      }
    });
    lut?.dispose();
    this.clear();
    this.shadow.dispose();
    this.backdrop.geometry.dispose();
    this.backdrop.material.dispose();
    this.key.dispose();
    this.envTarget?.dispose();
    disposeMaterials();
    this.cutout?.geometry.dispose();
    this.cutout?.material.dispose();
    this.renderer.dispose();
    // Phones keep only a few contexts: this one is given back now, not when it is collected.
    if (this.alone) this.renderer.forceContextLoss();
  }

  /** `alone`: draws its first picture, once its skin is in and the graphics chip has made what it needs (off the page's thread, where it can). */
  async warm(): Promise<void> {
    await this.item?.ready;
    if (this.raf < 0 || !this.item) return;
    await this.renderer.compileAsync(this.scene, this.camera);
    if (this.raf < 0 || !this.item) return;
    this.warming = false;
    this.item.sync();
    this.place();
    this.draw();
    this.wake();
  }

  /** Stands the item in this part of the canvas (`alone`). */
  standIn(spot: Place): void {
    this.spot = spot;
    this.resize();
  }

  /** The item's outline from the front, where its camera stands: slopes from the middle of the view. */
  private outlineBox(): { left: number; right: number; bottom: number; top: number } {
    const { item, camera } = this;
    item!.sync();
    this.place();
    item!.group.updateMatrixWorld(true);
    const one = new THREE.Matrix4();
    let [left, right, bottom, top] = [Infinity, -Infinity, Infinity, -Infinity];
    item!.group.traverseVisible((o) => {
      if (!(o instanceof THREE.Mesh) || !o.layers.isEnabled(0)) return;
      const at = o.geometry.attributes.position as THREE.BufferAttribute;
      const copies = o instanceof THREE.InstancedMesh ? o.count : 1;
      for (let c = 0; c < copies; c++) {
        const m = new THREE.Matrix4().multiplyMatrices(camera.matrixWorldInverse, o.matrixWorld);
        if (o instanceof THREE.InstancedMesh) {
          o.getMatrixAt(c, one);
          m.multiply(one);
        }
        const e = m.elements;
        const [e0, e1, e2, e4, e5, e6] = [e[0]!, e[1]!, e[2]!, e[4]!, e[5]!, e[6]!];
        const [e8, e9, e10, e12, e13, e14] = [e[8]!, e[9]!, e[10]!, e[12]!, e[13]!, e[14]!];
        for (let i = 0; i < at.count; i++) {
          const px = at.getX(i);
          const py = at.getY(i);
          const pz = at.getZ(i);
          const z = -(e2 * px + e6 * py + e10 * pz + e14);
          const x = (e0 * px + e4 * py + e8 * pz + e12) / z;
          const y = (e1 * px + e5 * py + e9 * pz + e13) / z;
          if (!Number.isFinite(x + y)) continue;
          if (x < left) left = x;
          if (x > right) right = x;
          if (y < bottom) bottom = y;
          if (y > top) top = y;
        }
      }
    });
    return { left, right, bottom, top };
  }

  /** Width over height of the item from the front. */
  get shape(): number {
    const { left, right, bottom, top } = this.front;
    return (right - left) / (top - bottom);
  }

  /** The lens that puts the front outline in `spot`. */
  private aim(): void {
    const { camera, front, spot, width: w, height: h } = this;
    const k = Math.max((front.right - front.left) / (spot.w * w), (front.top - front.bottom) / (spot.h * h));
    // The view's middle, in pixels from where the camera points.
    const x = (front.left + front.right) / 2 / k + (0.5 - spot.x - spot.w / 2) * w;
    const y = -(front.top + front.bottom) / 2 / k + (0.5 - spot.y - spot.h / 2) * h;
    camera.fov = (2 * Math.atan((k * h) / 2) * 180) / Math.PI;
    camera.setViewOffset(w, h, x, y, w, h);
  }

  /** Pixels at the top and bottom covered by the page's words and controls. */
  setInset(top: number, bottom: number): void {
    Object.assign(this.inset, { top, bottom });
    this.resize();
  }

  private resize(): void {
    // As it is on screen: the vault's camera scales what is in it.
    const seen = this.alone ? this.canvas.getBoundingClientRect() : null;
    const w = seen ? seen.width : this.canvas.clientWidth;
    const h = seen ? seen.height : this.canvas.clientHeight;
    if (!w || !h) return;
    this.width = w;
    this.height = h;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    if (this.alone) this.aim();
    else this.camera.setViewOffset(w, h, 0, (this.inset.bottom - this.inset.top) / 2, w, h);
    this.place();
    this.wake();
  }

  /** The part of the canvas the item keeps to: clear of the page's words, or of the edge, unless it stands there as it is first seen. */
  private view(): Window {
    const { spot, inset, width: w, height: h } = this;
    if (!this.alone) return { left: -EDGE, right: EDGE, bottom: -1 + (2 * inset.bottom) / h, top: 1 - (2 * inset.top) / h };
    // A canvas wider than the screen (the vault's) stands across its middle.
    const side = Math.min(EDGE, (EDGE * window.innerWidth) / w);
    return { left: Math.min(-side, spot.x * 2 - 1), right: Math.max(side, (spot.x + spot.w) * 2 - 1), bottom: Math.min(-EDGE, 1 - (spot.y + spot.h) * 2), top: Math.max(EDGE, 1 - spot.y * 2) };
  }

  /** Puts the camera where it sees the whole item, from the angle the player turned to. */
  private place(): void {
    const { width, height } = this.item?.frame ?? { width: 1, height: 1 };
    const half = Math.tan((FOV * Math.PI) / 360);
    const open = Math.max(0.3, (this.height - this.inset.top - this.inset.bottom) / this.height);
    // Alone, it stands off by its own size only: the same picture whatever the canvas.
    const far = this.alone ? Math.max(height * 0.58, width * 0.62) / half : Math.max((height * 0.58) / (half * open), (width * 0.62) / (half * this.camera.aspect));
    const at = new THREE.Vector3(this.look, height / 2, 0);
    const p = clamp(this.pitch, LOW - 0.12, HIGH + 0.05);
    // The view turns; the studio and its light stay with the viewer.
    const round = -this.yaw;
    const { camera, item } = this;
    const stand = (d: number) => {
      camera.position.set(Math.sin(round) * Math.cos(p), Math.sin(p), Math.cos(round) * Math.cos(p)).multiplyScalar(d).add(at);
      camera.lookAt(at);
      camera.updateMatrixWorld();
    };
    const usual = far / this.room + width * 0.3;
    camera.updateProjectionMatrix();
    stand(usual);
    // The view holds still while a part is in the fingers.
    if (item && this.framed && !this.drag?.grab) {
      item.group.updateMatrixWorld(true);
      const back = Math.max(1, this.reach.need(item.group, at, camera.matrixWorld, camera.projectionMatrix, this.view()) / usual);
      // Not from turning: a part let go, or one that jumped. The camera follows gently.
      if (this.from === this.yaw + p && Math.abs(back - this.back) > JUMP) this.slack += this.back - back;
      this.back = back;
      this.from = this.yaw + p;
    }
    stand((far / (this.zoom * this.room) + width * 0.3) * (this.back + this.slack));
    this.scene.environmentRotation.set(0, round, 0);
    this.key.position.copy(this.keyFrom).applyAxisAngle(new THREE.Vector3(0, 1, 0), round);
    this.backdrop.material.uniforms.pitch!.value = p;
    this.shadow.over(this.look);
    this.key.position.x += this.look;
    this.key.target.position.set(this.look, 0, 0);
    // Seen from below there is no floor.
    this.shadow.plane.material.opacity = 0.9 * clamp((Math.sin(p) + 0.03) / 0.08, 0, 1);
  }

  // The loop --------------------------------------------------------------------------------------

  wake(): void {
    if (this.raf !== 0 || this.warming) return;
    this.last = performance.now();
    this.owed = Math.max(this.owed, STEP);
    this.raf = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number) => {
    const { item } = this;
    this.raf = 0;
    if (!item) return;
    const ms = Math.max(0, now - this.last);
    this.last = now;
    this.owed = Math.min(this.owed + ms / 1000, 0.1);
    while (this.owed >= STEP) {
      this.owed -= STEP;
      this.step(item);
    }
    item.sync();

    const ease = 1 - Math.exp(-ms / 130);
    // The view holds still while a part is in the fingers, or the part would slip from under them.
    const held = !!this.drag?.grab;
    const room = held ? this.room : (item.room?.() ?? 1);
    const middle = held ? this.look : (item.middle?.() ?? 0);
    this.zoom += (this.zoomTo - this.zoom) * ease;
    this.room += (room - this.room) * ease * 0.6;
    this.look += (middle - this.look) * ease;
    if (!held) this.slack -= this.slack * ease;
    const settling = Math.abs(this.zoomTo - this.zoom) + Math.abs(room - this.room) + Math.abs(middle - this.look) + (held ? 0 : Math.abs(this.slack)) > 0.001;
    this.place();
    this.draw();

    // A phone that can't keep up draws fewer pixels.
    if (ms > 24 && ms < 900) this.slowFrames += ms > 60 ? 8 : 1;
    else if (this.slowFrames > 0) this.slowFrames -= 0.5;
    const least = ms > 60 ? 0.5 : 1;
    if (this.slowFrames > 40 && this.ratio > least) {
      this.ratio = Math.max(least, this.ratio - 0.35);
      this.slowFrames = 0;
      this.resize();
    }
    // A part that moved during the step has asked for the next picture already: a second would draw every one twice.
    if (this.raf !== 0) return;
    if (settling || this.busy()) this.raf = requestAnimationFrame(this.tick);
    else this.owed = 0;
  };

  busy(): boolean {
    const { was } = this;
    const speed = Math.max(Math.abs(this.yawV), Math.abs(this.pitchV), Math.abs(was.yawV), Math.abs(was.pitchV));
    return !!this.drag || !!this.shown || !!this.item?.busy() || this.toPitch !== null || speed > 0.02 || this.pitch < LOW - 0.002 || this.pitch > HIGH + 0.002;
  }

  draw(): void {
    this.frames++;
    if (!this.alone) this.shadow.render(this.renderer, this.scene, [this.backdrop]);
    this.renderer.render(this.scene, this.camera);
    if (!this.cutout) return;
    this.renderer.autoClear = false;
    this.renderer.render(this.cutout, this.camera);
    this.renderer.autoClear = true;
  }

  private step(item: Item): void {
    if (this.shown) this.showing(item, this.shown);
    else if (!this.turning) {
      this.yaw += this.yawV * STEP;
      this.pitch += this.pitchV * STEP;
      this.yawV *= Math.exp(-1.5 * STEP);
      this.pitchV *= Math.exp(-3 * STEP);
      this.yawV -= clamp(this.yawV, -0.3 * STEP, 0.3 * STEP);
      this.pitchV -= clamp(this.pitchV, -0.3 * STEP, 0.3 * STEP);
      // The soft stop.
      const past = this.pitch - clamp(this.pitch, LOW, HIGH);
      if (past) this.pitchV -= (120 * past + 20 * this.pitchV) * STEP;
      if (this.toPitch !== null) {
        const gap = this.toPitch - this.pitch;
        this.pitch += gap * (this.reduced ? 1 : 1 - Math.exp(-4.5 * STEP));
        if (Math.abs(gap) < 0.004) this.toPitch = null;
      }
    }

    // What the parts feel of the turn. Knocks are kept to what a part can take.
    const { feel, was } = this;
    const yawV = was.yawV + ((this.yaw - was.yaw) / STEP - was.yawV) * 0.3;
    const pitchV = was.pitchV + ((this.pitch - was.pitch) / STEP - was.pitchV) * 0.3;
    const yawA = clamp((yawV - was.yawV) / STEP, -260, 260);
    const pitchA = clamp((pitchV - was.pitchV) / STEP, -260, 260);
    Object.assign(was, { yaw: this.yaw, pitch: this.pitch, yawV, pitchV });
    if (!this.reduced) {
      // A hand never turns a thing about its exact middle: it is swept along a little as well.
      const right = new THREE.Vector3(Math.cos(this.yaw), 0, Math.sin(this.yaw));
      const near = new THREE.Vector3(-right.z, 0, right.x);
      feel.g.lerp(new THREE.Vector3(0, -GRAVITY, 0).addScaledVector(right, -yawA * 0.2).addScaledVector(near, -pitchA * 0.2), 0.35);
      feel.w.y = clamp(yawV, -12, 12);
      feel.al.y += (yawA * 0.7 - feel.al.y) * 0.35;
    }
    item.step(STEP, feel);
  }

  /**
   * Shows a bottle off, by itself: all the way round, its cap off and beside it by the time it faces
   * front again, then two quick sprays. The cap stays off. Any touch or key takes over.
   */
  present(): void {
    const { item } = this;
    if (!item || this.touched || this.shown) return;
    if (this.reduced) {
      if (this.can('cap')) item.act('cap', true);
      if (this.can('spray')) {
        item.act('spray', true);
        item.act('spray', false);
      }
    } else {
      this.restingAt = this.yaw;
      this.shown = { t: 0, from: this.yaw, uncapped: false, still: null, spraying: false };
    }
    this.wake();
  }
  private can(id: string): boolean {
    return !!this.item?.actions().some((a) => a.id === id);
  }
  private showing(item: Item, s: NonNullable<Stage['shown']>): void {
    s.t += STEP;
    // Sets off and arrives gently.
    const k = Math.min(1, s.t / ROUND);
    this.yaw = s.from + Math.PI * 2 * (k * k * k * (k * (k * 6 - 15) + 10));
    if (!s.uncapped && s.t >= CAP_AT) {
      s.uncapped = true;
      if (this.can('cap')) item.act('cap', true);
    }
    if (k < 1) return;
    s.still ??= !item.busy() || s.t > ROUND + CAP_WAIT ? s.t : null;
    if (s.still === null) return;
    const at = s.t - s.still;
    const down = SPRAYS.some(([from, to]) => at >= from && at < to);
    if (down !== s.spraying && this.can('spray')) item.act('spray', (s.spraying = down));
    // The last one runs out first.
    if (at > SPRAYS[SPRAYS.length - 1]![1] + 0.1) this.endShow();
  }
  /** The player's now. */
  private take(): void {
    this.touched = true;
    this.endShow();
  }
  /** Over, or someone took hold of it: it stays as it is. */
  private endShow(): void {
    const { shown } = this;
    if (!shown) return;
    if (shown.spraying) this.item?.act('spray', false);
    this.shown = null;
    this.restingAt = null;
    // The same way round, counted from where it began: nothing feels a turn.
    if (this.yaw >= shown.from + Math.PI * 2) {
      this.yaw -= Math.PI * 2;
      this.was.yaw -= Math.PI * 2;
    }
  }

  /** Stops where it is, mid-turn too, and draws nothing more: it is about to go. */
  rest(): void {
    this.endShow();
    this.drag?.grab?.end?.(false);
    this.drag = null;
    this.letNozzle();
    cancelAnimationFrame(this.raf);
    this.raf = -1;
  }

  /** Whoever holds it, the show or a finger. */
  private letNozzle(): void {
    if (this.can('spray')) this.item?.act('spray', false);
  }

  // What the player does ---------------------------------------------------------------------------

  /** Keyboard: a push. */
  push(turn: number, tilt: number): void {
    this.take();
    this.toPitch = null;
    if (this.reduced) {
      this.yaw += turn * 0.26;
      this.pitch = clamp(this.pitch + tilt * 0.2, LOW, HIGH);
    } else {
      this.yawV = clamp(this.yawV + turn * 1.5, -14, 14);
      this.pitchV = clamp(this.pitchV + tilt * 1.4, -8, 8);
    }
    this.wake();
  }

  zoomBy(k: number): void {
    this.take();
    this.zoomTo = clamp(this.zoomTo * k, 0.7, 2.6);
    this.wake();
  }

  act(id: string, down = true): void {
    if (down && this.raf < 0) return;
    if (down) this.take();
    this.item?.act(id, down);
    this.onChange();
    this.wake();
  }

  nudge(): void {
    if (this.reduced || this.touched || this.shown) return;
    this.item?.nudge();
    this.wake();
  }

  changed(): void {
    this.onChange();
  }

  glance(pitch: number): void {
    if (this.pitch < pitch) this.toPitch = pitch;
  }

  follow(path: (t: number) => THREE.Vector3, now: number, min: number, max: number, depthThreshold = 70): (dx: number, dy: number) => number {
    const N = 48;
    const spot = (t: number): [number, number] => {
      const p = path(t).project(this.camera);
      return [((p.x + 1) / 2) * this.width, ((1 - p.y) / 2) * this.height];
    };
    const line = Array.from({ length: N + 1 }, (_, i) => spot(min + ((max - min) * i) / N));
    const from = spot(now);
    const long = line.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - line[i - 1]![0], p[1] - line[i - 1]![1]) : 0), 0);
    // Along the way it goes counts most; drifting off to the side matters less.
    const chord = Math.hypot(line[N]![0] - line[0]![0], line[N]![1] - line[0]![1]) || 1;
    const ax = (line[N]![0] - line[0]![0]) / chord;
    const ay = (line[N]![1] - line[0]![1]) / chord;
    let at = ((now - min) / (max - min)) * N;
    return (dx, dy) => {
      // It moves straight at the viewer: a pull down brings it closer.
      if (long < depthThreshold) return clamp(now + ((max - min) * dy) / 130, min, max);
      let best = Infinity;
      let to = 0;
      for (let i = 0; i <= N; i++) {
        // The path can pass the finger twice: the nearer turn wins.
        const x = line[i]![0] - from[0] - dx;
        const y = line[i]![1] - from[1] - dy;
        const score = Math.hypot(x * ax + y * ay, (x * ay - y * ax) * 0.4) + Math.abs(i - at) * (long / N) * 0.08;
        if (score < best) [best, to] = [score, i];
      }
      at = to;
      return min + ((max - min) * at) / N;
    };
  }

  /** The first thing at a client point. */
  private pick(x: number, y: number): THREE.Intersection | null {
    const r = this.canvas.getBoundingClientRect();
    this.caster.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), this.camera);
    return this.caster.intersectObject(this.root, true)[0] ?? null;
  }

  /** The middle of the item's `wide` part, if the finger is on it or just beside it. */
  private beside(x: number, y: number): THREE.Intersection | null {
    const part = this.item?.wide;
    if (!part) return null;
    const box = new THREE.Box3().setFromObject(part);
    let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < 8; i++) {
      const [px, py] = this.client(new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
      [l, t, r, b] = [Math.min(l, px), Math.min(t, py), Math.max(r, px), Math.max(b, py)];
    }
    if (x < l - FINGER || x > r + FINGER || y < t - 2 * FINGER || y > b + FINGER) return null;
    return this.pick(...this.client(box.getCenter(new THREE.Vector3())));
  }

  /** What a finger touches: a small part close by, what is straight under it, or a wide part just beside it. */
  private under(x: number, y: number): THREE.Intersection | null {
    for (const part of this.item?.small ?? []) {
      const [px, py] = this.client(new THREE.Box3().setFromObject(part).getCenter(new THREE.Vector3()));
      if (Math.hypot(px - x, py - y) > FINGER) continue;
      const near = this.pick(px, py);
      let own = near?.object === part;
      near?.object.traverseAncestors((o) => (own ||= o === part));
      if (own) return near;
    }
    return this.pick(x, y) ?? this.beside(x, y);
  }

  private down(e: PointerEvent): void {
    const { item } = this;
    if (!item || this.raf < 0 || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (this.alone && Math.abs(this.canvas.getBoundingClientRect().width - this.width) > 1) this.resize();
    this.canvas.setPointerCapture(e.pointerId);
    this.take();
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) {
      this.drag?.grab?.end?.(false);
      this.drag = null;
      this.turning = false;
      this.pinch = this.spread();
      return;
    }
    if (this.pointers.size > 2) return;
    const hit = this.under(e.clientX, e.clientY);
    const grab = hit && item.grab(hit);
    this.drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t0: e.timeStamp, trail: [{ x: e.clientX, y: e.clientY, t: e.timeStamp }], grab, hit: !!hit };
    this.toPitch = null;
    this.yawV = this.pitchV = 0;
    this.turning = !grab;
    this.wake();
  }

  private move(e: PointerEvent): void {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.pinch) {
      const s = this.spread();
      if (s) this.zoomBy(s / this.pinch);
      this.pinch = s || this.pinch;
      return;
    }
    const { drag: d } = this;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    d.x = e.clientX;
    d.y = e.clientY;
    d.trail.push({ x: d.x, y: d.y, t: e.timeStamp });
    // One point older than the window stays, for a phone that missed a few frames.
    while (d.trail.length > 2 && e.timeStamp - d.trail[1]!.t > 90) d.trail.shift();
    if (d.grab) {
      this.pick(d.x, d.y);
      d.grab.move?.(this.caster.ray.clone(), d.x - d.x0, d.y - d.y0);
    } else {
      const k = this.perPixel();
      this.yaw += dx * k;
      // Past the end it stiffens.
      const past = Math.abs(this.pitch - clamp(this.pitch, LOW, HIGH));
      this.pitch = clamp(this.pitch + (dy * k * 0.85) / (1 + past * 30), LOW - 0.12, HIGH + 0.05);
    }
    this.wake();
  }

  /** Radians the view turns for a pixel of drag. */
  private perPixel(): number {
    return 5.2 / Math.min(this.width, 700) / Math.sqrt(this.zoomTo);
  }

  private up(e: PointerEvent): void {
    if (!this.pointers.delete(e.pointerId)) return;
    if (this.pinch) {
      if (this.pointers.size === 0) this.pinch = 0;
      return;
    }
    const { drag: d } = this;
    if (!d || d.id !== e.pointerId) return;
    this.drag = null;
    this.turning = false;
    const tap = e.type === 'pointerup' && Math.hypot(d.x - d.x0, d.y - d.y0) < 8 && e.timeStamp - d.t0 < 400;
    if (d.grab) d.grab.end?.(tap);
    else if (tap && d.hit) this.item?.tap?.();
    else if (e.type === 'pointerup' && !this.reduced) {
      const first = d.trail[0]!;
      const k = this.perPixel() / Math.max(0.008, (e.timeStamp - first.t) / 1000);
      this.yawV = clamp((d.x - first.x) * k, -14, 14);
      this.pitchV = clamp((d.y - first.y) * k * 0.85, -8, 8);
    }
    this.wake();
  }

  private spread(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private client(p: THREE.Vector3): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    p.project(this.camera);
    return [r.left + ((p.x + 1) / 2) * r.width, r.top + ((1 - p.y) / 2) * r.height];
  }

  // For the tests and the checking scripts ---------------------------------------------------------

  state(): Record<string, unknown> {
    const { item } = this;
    if (!item) return {};
    return { item: item.name, idle: this.raf === 0, frames: this.frames, yaw: this.yaw, pitch: this.pitch, zoom: this.zoomTo, hint: item.hint(), showing: !!this.shown, ...item.state() };
  }

  /** Where a named part is on screen, client pixels. */
  where(name: string): [number, number] | null {
    const o = this.root.getObjectByName(name);
    if (!o) return null;
    return this.client(o instanceof THREE.Mesh ? new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()) : o.getWorldPosition(new THREE.Vector3()));
  }

  /** Turns the view to an exact angle, still. */
  face(yaw: number, pitch = START.pitch): void {
    Object.assign(this, { yaw, pitch, yawV: 0, pitchV: 0, toPitch: null });
    Object.assign(this.was, { yaw, pitch, yawV: 0, pitchV: 0 });
    this.wake();
  }

  /** The front outline as a white-on-black picture, no perspective, `height` pixels tall. */
  outline(height: number): string {
    const { group } = this.item!;
    group.updateMatrixWorld(true);
    const box = new THREE.Box3();
    group.traverse((o) => {
      if (o instanceof THREE.Mesh && o.layers.isEnabled(0)) box.expandByObject(o);
    });
    const s = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3());
    const cam = new THREE.OrthographicCamera(-s.x / 2, s.x / 2, s.y / 2, -s.y / 2, 0.1, 50);
    cam.position.set(c.x, c.y, 20);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0);
    scene.overrideMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    scene.add(group);
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(Math.round((height * s.x) / s.y), height, false);
    this.renderer.render(scene, cam);
    const url = this.canvas.toDataURL();
    this.root.add(group);
    this.resize();
    return url;
  }
}

/** Behind everything: a dark studio wall with a pool of light, and the floor's edge lost in it. */
function backdrop(): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { pitch: { value: 0 }, solid: { value: 1 } },
      vertexShader: 'varying vec2 u; void main() { u = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec2 u; uniform float pitch, solid;
        void main() {
          vec2 w = u * vec2(0.9, 0.85) - vec2(0.0, 0.2);
          float wall = exp(-dot(w, w) * 1.5);
          float up = max(pitch, 0.0);
          float ground = exp(-pow((u.y + 0.42 - 0.35 * up) * (2.6 - 1.2 * up), 2.0) - u.x * u.x * 1.1) * smoothstep(-0.12, 0.05, pitch);
          vec3 c = mix(vec3(0.006, 0.0065, 0.008), vec3(0.27, 0.285, 0.32), wall) + vec3(0.13, 0.13, 0.135) * ground;
          c *= smoothstep(-1.0, -0.38, u.y) * 0.9 + 0.1;
          c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 180.0 * (0.1 + sqrt(c));
          gl_FragColor = vec4(c, solid);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  m.frustumCulled = false;
  m.renderOrder = -10;
  return m;
}

/** Over everything: keeps each pixel only as far as something stands in it, so the page shows round the item. */
function cutout(): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.DstAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }',
    }),
  );
  m.frustumCulled = false;
  return m;
}

/** A soft shadow where things meet the floor: their depth seen from below, blurred. */
class ContactShadow {
  readonly plane: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly a = new THREE.WebGLRenderTarget(software ? 64 : 256, software ? 64 : 256);
  private readonly b = new THREE.WebGLRenderTarget(software ? 64 : 256, software ? 64 : 256);
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly depth: THREE.MeshDepthMaterial;
  private readonly blurs: THREE.ShaderMaterial[];
  private readonly quad: THREE.Mesh;
  private readonly flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor() {
    this.plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.a.texture, transparent: true, depthWrite: false, opacity: 0.9 }));
    // Seen from below, so the picture is mirrored back.
    this.plane.rotation.x = -Math.PI / 2;
    this.plane.scale.y = -1;
    this.plane.material.side = THREE.DoubleSide;
    this.plane.renderOrder = -1;
    this.camera.rotation.x = Math.PI / 2;
    this.depth = new THREE.MeshDepthMaterial({ depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    this.depth.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace('gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );', 'gl_FragColor = vec4( vec3( 0.0 ), pow( 1.0 - fragCoordZ, 2.2 ) );');
    };
    this.blurs = [HorizontalBlurShader, VerticalBlurShader].map((s) => {
      const m = new THREE.ShaderMaterial(s);
      m.uniforms = THREE.UniformsUtils.clone(s.uniforms) as typeof m.uniforms;
      m.depthTest = false;
      return m;
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blurs[0]);
    this.quad.frustumCulled = false;
  }

  fit(size: number): void {
    this.plane.scale.set(size, -size, 1);
    this.camera.left = this.camera.bottom = -size / 2;
    this.camera.right = this.camera.top = size / 2;
    this.camera.far = size * 0.32;
    this.camera.updateProjectionMatrix();
  }

  over(x: number): void {
    this.plane.position.x = this.camera.position.x = x;
  }

  render(r: THREE.WebGLRenderer, scene: THREE.Scene, hide: THREE.Object3D[]): void {
    const off = [this.plane, ...hide];
    for (const o of off) o.visible = false;
    const points: THREE.Object3D[] = [];
    scene.traverseVisible((o) => {
      if (o instanceof THREE.Points) points.push(o);
    });
    for (const o of points) o.visible = false;
    const shadows = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    scene.overrideMaterial = this.depth;
    r.setClearColor(0, 0);
    r.setRenderTarget(this.a);
    r.clear();
    r.render(scene, this.camera);
    scene.overrideMaterial = null;
    for (const k of [2.6, 1.1]) {
      this.pass(r, 0, this.a, this.b, k);
      this.pass(r, 1, this.b, this.a, k);
    }
    r.setRenderTarget(null);
    r.shadowMap.autoUpdate = shadows;
    for (const o of [...off, ...points]) o.visible = true;
  }

  private pass(r: THREE.WebGLRenderer, i: number, from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget, k: number): void {
    const m = this.blurs[i]!;
    m.uniforms.tDiffuse!.value = from.texture;
    m.uniforms[i ? 'v' : 'h']!.value = k / 256;
    this.quad.material = m;
    r.setRenderTarget(to);
    r.render(this.quad, this.flat);
  }

  dispose(): void {
    this.a.dispose();
    this.b.dispose();
    this.plane.geometry.dispose();
    this.plane.material.dispose();
    this.quad.geometry.dispose();
    for (const m of [...this.blurs, this.depth]) m.dispose();
  }
}
