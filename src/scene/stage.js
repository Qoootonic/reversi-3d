import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { BLACK, WHITE } from '../core/rules.js';
import { loadTextures } from './assets.js';
import { createBoard } from './board.js';
import { Discs } from './discs.js';
import {
  DISC_H, FELT_Y, FRAME_TOP, OUTER, RAIL_HALF_L, RAIL_HALF_W, RAIL_Z, cellX, cellZ,
} from './dims.js';
import { createBackdrop, createDust, createEnvironment, createLights, createTable } from './room.js';
import { createGlass } from './glass.js';
import { createPost } from './post.js';

const smooth = (t) => t * t * (3 - 2 * t);
const outCubic = (t) => 1 - (1 - t) ** 3;
const inQuad = (t) => t * t;
const clamp01 = (t) => Math.min(1, Math.max(0, t));

const HOME = { polar: 0.72, azimuth: 0 };

/** 3D画面のすべて。対局の進行やルールは知らず、言われたとおりに見せるだけ */
export class Stage extends EventTarget {
  static async create(canvas) {
    const stage = new Stage(canvas);
    await stage.init();
    return stage;
  }

  constructor(canvas) {
    super();
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(27, 1, 1, 200);
    this.tweens = new Set();
    this.insets = { left: 0, right: 0, top: 0, bottom: 0 };
    this.light = 1;
    this.quality = { effects: true, scale: 1 };
    this.mode = 'title';
    this.time = 0;
    this.dirtyFrames = 4;
    this.adaptive = 1;
    this.frameAvg = 16;
    this.speed = 1;
  }

  async init() {
    const tex = await loadTextures(Math.min(8, this.renderer.capabilities.getMaxAnisotropy()));
    this.scene.environment = createEnvironment(this.renderer);
    this.backdrop = createBackdrop();
    this.board = createBoard(tex);
    this.discs = new Discs(tex);
    this.lights = createLights();
    this.dust = createDust();
    this.glass = createGlass();
    this.reflTarget = new THREE.WebGLRenderTarget(512, 512, {
      type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.reflCamera = new THREE.PerspectiveCamera();
    this.reflMatrix = new THREE.Matrix4();
    this.table = createTable(tex, { texture: this.reflTarget.texture, matrix: this.reflMatrix });

    // グラスにだけ映り込む頭上の照明
    const lamp = new THREE.Mesh(new THREE.CircleGeometry(2.2, 32), new THREE.MeshBasicMaterial({
      color: new THREE.Color(1, 0.8, 0.55).multiplyScalar(30), side: THREE.DoubleSide,
    }));
    lamp.position.set(-2, 15, -3);
    lamp.rotation.x = Math.PI / 2;
    lamp.layers.set(1);
    this.glass.cube.layers.enable(1);

    // 最後に打った石の印
    this.marker = new THREE.Mesh(
      new THREE.CylinderGeometry(0.062, 0.066, 0.008, 28),
      new THREE.MeshStandardMaterial({ color: 0xb8301c, roughness: 0.35, emissive: 0x7a1408, emissiveIntensity: 0.8 }),
    );
    this.marker.visible = false;

    this.scene.add(this.backdrop.group, this.table.mesh, this.board.group, this.discs.group,
      this.lights.group, this.dust.points, this.glass.group, this.glass.cube, lamp, this.marker);

    this.post = createPost(this.renderer, this.scene, this.camera);
    this.setupControls();
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  // ---- カメラと操作 ----

  setupControls() {
    const c = new OrbitControls(this.camera, this.canvas);
    c.enablePan = false;
    c.enableDamping = true;
    c.dampingFactor = 0.08;
    c.rotateSpeed = 0.55;
    c.minPolarAngle = 0.12;
    c.maxPolarAngle = 1.32;
    c.enabled = false;
    this.controls = c;

    let down = null;
    this.canvas.addEventListener('pointerdown', (e) => {
      down = down || !e.isPrimary ? null : { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
      if (!e.isPrimary) down = null;
    });
    const release = (e) => {
      const d = down;
      if (e.isPrimary) down = null;
      if (!d || d.id !== e.pointerId || e.type === 'pointercancel') return;
      const slop = e.pointerType === 'mouse' ? 6 : 12;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > slop || performance.now() - d.t > 700) return;
      this.dispatchEvent(new CustomEvent('tap', { detail: { square: this.pick(e.clientX, e.clientY) } }));
    };
    addEventListener('pointerup', release);
    addEventListener('pointercancel', release);
    this.canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.setHover(e.buttons ? -1 : this.pick(e.clientX, e.clientY));
    });
    this.canvas.addEventListener('pointerleave', () => this.setHover(-1));
  }

  pick(x, y) {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const p = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -(FELT_Y + 0.05)), new THREE.Vector3());
    if (!p) return -1;
    const cx = Math.floor(p.x + 4);
    const cz = Math.floor(p.z + 4);
    return cx >= 0 && cz >= 0 && cx < 8 && cz < 8 ? cz * 8 + cx : -1;
  }

  /** マスの画面上の位置（動作確認とヒントの札に使う） */
  screenOf(square) {
    this.camera.updateMatrixWorld();
    const v = new THREE.Vector3(cellX(square), FELT_Y, cellZ(square)).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.width, y: ((1 - v.y) / 2) * this.height };
  }

  direction(polar, azimuth) {
    return new THREE.Vector3(Math.sin(polar) * Math.sin(azimuth), Math.cos(polar), Math.sin(polar) * Math.cos(azimuth));
  }

  /** 盤とレールが、パネルを除いた範囲にちょうど収まるカメラの位置を求める */
  homeView() {
    const cam = this.camera;
    const { left, right, top, bottom } = this.insets;
    const w = this.width;
    const h = this.height;
    const pts = [];
    for (const sx of [-1, 1]) {
      pts.push([sx * OUTER, FRAME_TOP, OUTER], [sx * OUTER, FRAME_TOP, -OUTER], [sx * OUTER, 0, OUTER]);
      for (const z of [-1, 1]) {
        pts.push([sx * RAIL_HALF_L, 1.05, z * RAIL_Z], [sx * RAIL_HALF_L, 0, z * (RAIL_Z + RAIL_HALF_W)]);
      }
    }
    const probe = new THREE.PerspectiveCamera(cam.fov, w / h, 1, 200);
    const target = new THREE.Vector3(0, 0.3, 0);
    const dir = this.direction(HOME.polar, HOME.azimuth);
    const measure = (d) => {
      probe.position.copy(target).addScaledVector(dir, d);
      probe.lookAt(target);
      probe.updateMatrixWorld();
      const b = [Infinity, -Infinity, Infinity, -Infinity];
      for (const p of pts) {
        const v = new THREE.Vector3(...p).project(probe);
        b[0] = Math.min(b[0], v.x); b[1] = Math.max(b[1], v.x);
        b[2] = Math.min(b[2], v.y); b[3] = Math.max(b[3], v.y);
      }
      return b;
    };
    const maxW = (2 * (w - left - right)) / w;
    const maxH = (2 * (h - top - bottom)) / h;
    let lo = 8;
    let hi = 110;
    for (let i = 0; i < 26; i++) {
      const mid = (lo + hi) / 2;
      const b = measure(mid);
      if (b[1] - b[0] > maxW || b[3] - b[2] > maxH) lo = mid;
      else hi = mid;
    }
    const b = measure(hi);
    const cx = (left - right) / w;
    const cy = (bottom - top) / h;
    return {
      pos: target.clone().addScaledVector(dir, hi),
      target,
      off: [(((b[0] + b[1]) / 2 - cx) * w) / 2, -(((b[2] + b[3]) / 2 - cy) * h) / 2],
      dist: hi,
    };
  }

  titleView() {
    const portrait = this.width < this.height;
    const target = new THREE.Vector3(0, 0.3, 0);
    return {
      pos: target.clone().addScaledVector(this.direction(1.12, -0.62), portrait ? 34 : 19.5),
      target,
      off: portrait ? [0, -this.height * 0.10] : [-this.width * 0.225, -this.height * 0.03],
    };
  }

  endView() {
    const h = this.homeView();
    return { pos: h.target.clone().addScaledVector(this.direction(0.5, 0), h.dist * 0.82), target: h.target, off: h.off };
  }

  applyOffset(off) {
    this.offset = off;
    this.camera.setViewOffset(this.width, this.height, off[0], off[1], this.width, this.height);
    this.post.grade.uniforms.uCenter.value.set(0.5 - (off[0] / this.width) * 0.8, 0.5);
  }

  /** view: 'title' | 'home' | 'end' */
  async moveCamera(view, ms = 1400) {
    this.mode = view;
    this.cameraTween?.finish();
    // ドラッグの余韻が残っていると、移動のあとで視点がずれるので消しておく
    this.controls.enableDamping = false;
    this.controls.update();
    this.controls.enableDamping = true;
    this.controls.enabled = false;
    const to = this[`${view}View`]();
    const done = () => {
      this.camera.position.copy(to.pos);
      this.controls.target.copy(to.target);
      this.camera.lookAt(to.target);
      this.applyOffset(to.off);
      const free = view !== 'title';
      this.controls.enabled = free;
      if (free) {
        const d = this.homeView().dist;
        this.controls.minDistance = d * 0.42;
        this.controls.maxDistance = Math.min(d * 1.5, 80);
        this.controls.update();
      }
      this.dirtyFrames = 4;
    };
    if (!ms) return done();
    // まっすぐ動かすと盤に近づきすぎるので、球面上を回り込ませる
    const from = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target));
    const goal = new THREE.Spherical().setFromVector3(to.pos.clone().sub(to.target));
    let dTheta = goal.theta - from.theta;
    dTheta = Math.atan2(Math.sin(dTheta), Math.cos(dTheta));
    const t0 = this.controls.target.clone();
    const o0 = this.offset ?? to.off;
    const tween = this.tween(ms, (k) => {
      const s = new THREE.Spherical(from.radius + (goal.radius - from.radius) * k,
        from.phi + (goal.phi - from.phi) * k, from.theta + dTheta * k);
      this.controls.target.lerpVectors(t0, to.target, k);
      this.camera.position.setFromSpherical(s).add(this.controls.target);
      this.camera.lookAt(this.controls.target);
      this.applyOffset([o0[0] + (to.off[0] - o0[0]) * k, o0[1] + (to.off[1] - o0[1]) * k]);
      this.dirtyFrames = 4;
    }, smooth, true);
    this.cameraTween = tween;
    await tween.promise;
    if (this.cameraTween === tween) {
      this.cameraTween = null;
      done();
    }
  }

  setInsets(insets) {
    this.insets = insets;
    if (this.mode !== 'title' && !this.cameraTween) this.moveCamera(this.mode, 0);
  }

  // ---- 表示の設定 ----

  setQuality({ effects, high }) {
    this.quality = { effects, high };
    this.glass.group.visible = effects;
    this.table.uniforms.uGlassOn.value = effects ? 1 : 0;
    this.dust.points.visible = effects;
    this.table.uniforms.uReflOn.value = high ? 1 : 0;
    this.post.bloom.enabled = high;
    this.adaptive = 1;
    this.resize();
  }

  resize() {
    const w = innerWidth;
    const h = innerHeight;
    this.width = w;
    this.height = h;
    const high = this.quality.high !== false;
    const ratio = Math.min(devicePixelRatio || 1, high ? 2 : 1.25) * this.adaptive;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.post.composer.setPixelRatio(ratio);
    this.post.composer.setSize(w, h);
    this.post.bloom.setSize((w * ratio) / 2, (h * ratio) / 2);
    this.reflTarget.setSize(Math.ceil((w * ratio) / 2), Math.ceil((h * ratio) / 2));
    this.dust.uniforms.uScale.value = (h * ratio) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.moveCamera(this.mode, 0);
    this.dirtyFrames = 4;
  }

  // ---- 盤の表示 ----

  setPosition(game, near = this.discs.near) {
    this.finishAll();
    this.discs.layout(game.board, game.reserves, near);
    const last = game.moves.at(-1);
    this.setMarker(last ? last.square : -1);
    this.dirtyFrames = 4;
  }

  setMarker(square) {
    this.marker.visible = square >= 0;
    if (square >= 0) this.marker.position.set(cellX(square), FELT_Y + DISC_H * 2 + 0.002, cellZ(square));
    this.dirtyFrames = 4;
  }

  paint(channel, squares) {
    const set = new Set(squares);
    for (let s = 0; s < 64; s++) this.board.cellData[s * 4 + channel] = set.has(s) ? 1 : 0;
    this.board.cells.needsUpdate = true;
  }

  setLegal(squares) {
    this.legal = new Set(squares);
    this.paint(1, squares);
    if (this.hover >= 0) this.setHover(this.hover, true);
  }

  setHints(squares) { this.paint(2, squares); }

  setHover(square, force) {
    if (square === this.hover && !force) return;
    this.hover = square;
    const ok = square >= 0 && this.legal?.has(square);
    this.paint(3, ok ? [square] : []);
    this.canvas.style.cursor = ok ? 'pointer' : '';
  }

  // ---- 動き ----

  tween(ms, fn, ease = smooth, realtime = false) {
    const t = { age: 0, ms: Math.max(1, ms), realtime };
    t.promise = new Promise((resolve) => {
      t.step = (dt) => {
        t.age += dt * (realtime ? 1 : this.speed);
        const k = clamp01(t.age / t.ms);
        fn(ease(k), k);
        if (k >= 1) {
          this.tweens.delete(t);
          resolve();
        }
      };
      t.finish = () => { if (this.tweens.has(t)) t.step(1e9); };
    });
    this.tweens.add(t);
    return t;
  }

  wait(ms) { return this.tween(ms, () => {}).promise; }

  /** 進行中の動きをすべて最後まで進める。続けて始まる動きがあるので token で打ち切る */
  finishAll() {
    this.token = {};
    for (const t of [...this.tweens]) if (!t.realtime) t.finish();
  }

  sound(name, opts) { this.dispatchEvent(new CustomEvent('sound', { detail: { name, ...opts } })); }

  /** 1手の演出。レールから石が上がり、盤に置かれ、挟まれた石が順に裏返る */
  async playEvents(events) {
    const token = (this.token = {});
    const alive = () => this.token === token;
    const place = events.find((e) => e.type === 'place');
    const flips = events.filter((e) => e.type === 'flip');
    const D = this.discs;
    const rail = D.rails[place.from];
    const item = rail.pop();
    const start = item.pos.clone();
    const q0 = item.quat.clone();
    const end = D.boardPos(place.square);
    const q1 = D.flatQuat(item, place.color);
    const top = new THREE.Vector3(end.x, end.y + 1.15, end.z);
    this.marker.visible = false;
    const touch = () => { D.dirty = true; };

    this.sound('lift');
    await this.tween(620, (k, raw) => {
      const rise = outCubic(clamp01(raw / 0.45));
      item.pos.lerpVectors(start, top, k);
      item.pos.y = start.y + (top.y - start.y) * k + Math.sin(rise * Math.PI * 0.5) * 1.15 * (1 - k) + Math.sin(k * Math.PI) * 0.55;
      item.quat.slerpQuaternions(q0, q1, smooth(clamp01((raw - 0.12) / 0.7)));
      touch();
    }).promise;
    if (!alive()) return false;
    await this.tween(150, (k) => { item.pos.lerpVectors(top, end, k); touch(); }, inQuad).promise;
    if (!alive()) return false;
    item.color = place.color;
    item.square = place.square;
    D.bySquare[place.square] = item;
    this.sound('place', { pan: end.x / 9 });
    this.setMarker(place.square);
    // 置いた瞬間のごく小さな沈み込み
    this.tween(130, (k, raw) => {
      item.pos.y = end.y + Math.sin(raw * Math.PI) * 0.028;
      touch();
    });
    await this.wait(110);
    if (!alive()) return false;

    const gap = flips.length > 10 ? 62 : 88;
    await Promise.all(flips.map(async (f, i) => {
      await this.wait(i * gap);
      if (alive()) await this.flip(D.bySquare[f.square], f, touch);
    }));
    if (!alive()) return false;
    this.dirtyFrames = 4;
    return true;
  }

  async flip(item, f, touch) {
    const a = (f.direction * Math.PI) / 4 - Math.PI / 2;
    const axis = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)); // 進む向きに転がる軸
    const from = item.quat.clone();
    const base = this.discs.boardPos(f.square);
    const q = new THREE.Quaternion();
    item.color = f.color;
    await this.tween(430, (k, raw) => {
      item.pos.y = base.y + Math.sin(raw * Math.PI) * 0.92;
      item.quat.copy(q.setFromAxisAngle(axis, -Math.PI * smooth(clamp01(raw * 1.08)))).multiply(from);
      touch();
    }).promise;
    item.pos.copy(base);
    touch();
    this.sound('flip', { pan: base.x / 9, step: f.distance });
  }

  /** 終局の数え上げ。黒を手前から、白を奥から並べ直して数える */
  async countUp(game, onCount) {
    const token = (this.token = {});
    const alive = () => this.token === token;
    this.setMarker(-1);
    const D = this.discs;
    const groups = [BLACK, WHITE].map((color) => D.items.filter((d) => d.square >= 0 && d.color === color)
      .sort((a, b) => (color === D.near ? b.square - a.square : a.square - b.square)));
    const n = { [BLACK]: 0, [WHITE]: 0 };
    // 移動先に残っている石と重ならないよう、先に全体をそっと浮かせる
    const all = groups.flat();
    const y0 = all.map((d) => d.pos.y);
    await this.tween(520, (k) => { all.forEach((d, i) => { d.pos.y = y0[i] + 1.1 * k; }); D.dirty = true; }).promise;
    if (!alive()) return false;
    const step = 62;
    await Promise.all(groups.map((g, gi) => Promise.all(g.map(async (d, i) => {
      await this.wait(i * step);
      if (!alive()) return;
      const color = gi ? WHITE : BLACK;
      const s = this.countedSquare(color, i);
      const a = d.pos.clone();
      const b = D.boardPos(s);
      await this.tween(330, (k) => {
        d.pos.lerpVectors(a, b, k);
        d.pos.y = a.y + (b.y - a.y) * inQuad(k) + Math.sin(k * Math.PI) * 0.25;
        D.dirty = true;
      }).promise;
      if (!alive()) return;
      n[color]++;
      this.sound('count', { pan: b.x / 9, step: i });
      onCount(n[BLACK], n[WHITE]);
    }))));
    return alive();
  }

  /** 数え上げで i 個目の石を置くマス */
  countedSquare(color, i) {
    return color === this.discs.near ? 56 - (i >> 3) * 8 + (i & 7) : (i >> 3) * 8 + (7 - (i & 7));
  }

  /** 数え上げを飛ばしたとき、並べ終わった形をすぐに見せる */
  showCounted(game) {
    this.finishAll();
    const board = new Array(64).fill(0);
    const n = { [BLACK]: 0, [WHITE]: 0 };
    for (const c of game.board) if (c) board[this.countedSquare(c, n[c]++)] = c;
    this.discs.layout(board, game.reserves, this.discs.near);
    this.setMarker(-1);
  }

  /** 照明の明るさ（1 = 通常） */
  async setLight(value, ms = 1200) {
    const from = this.light;
    this.lightTween?.finish();
    const t = this.tween(ms, (k) => { this.light = from + (value - from) * k; }, smooth, true);
    this.lightTween = t;
    await t.promise;
  }

  // ---- 描画 ----

  renderReflection() {
    const c = this.reflCamera;
    const cam = this.camera;
    cam.updateMatrixWorld();
    // テーブル面（y=0）で上下を反転したカメラ
    const pos = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
    const look = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    c.position.set(pos.x, -pos.y, pos.z);
    c.up.set(up.x, -up.y, up.z);
    c.lookAt(pos.x + look.x, -pos.y - look.y, pos.z + look.z);
    // 鏡像は左右が逆になるので、画面の横ずらしも逆にする
    c.projectionMatrix.copy(cam.projectionMatrix);
    c.projectionMatrix.elements[8] *= -1;
    c.updateMatrixWorld();
    c.matrixWorldInverse.copy(c.matrixWorld).invert();
    this.reflMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    const hide = [this.table.mesh, this.glass.group, this.dust.points];
    const was = hide.map((o) => o.visible);
    hide.forEach((o) => { o.visible = false; });
    this.renderer.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)];
    this.renderer.setRenderTarget(this.reflTarget);
    this.renderer.clear();
    this.renderer.render(this.scene, c);
    this.renderer.setRenderTarget(null);
    this.renderer.clippingPlanes = [];
    hide.forEach((o, i) => { o.visible = was[i]; });
  }

  captureGlass() {
    this.glass.group.visible = false;
    const dust = this.dust.points.visible;
    this.dust.points.visible = false;
    this.glass.cube.update(this.renderer, this.scene);
    this.glass.group.visible = true;
    this.dust.points.visible = dust;
    this.glassCaptured = true;
  }

  start() {
    let prev = performance.now();
    let skip = false;
    const loop = (now) => {
      requestAnimationFrame(loop);
      const busy = this.tweens.size || this.dirtyFrames > 0;
      // 何も動いていないときは半分の頻度で描き、電池と発熱を抑える
      if (!busy && (skip = !skip)) return;
      const dt = Math.min(100, now - prev);
      this.adapt(now - prev, busy);
      prev = now;
      this.frame(dt);
    };
    requestAnimationFrame(loop);
  }

  /** 動きが重い端末では、解像度を少しずつ下げる */
  adapt(ms, busy) {
    if (!busy || ms > 400 || document.hidden) return;
    this.frameAvg += (ms - this.frameAvg) * 0.04;
    if (this.frameAvg > 30 && this.adaptive > 0.55 && !this.noAdapt) {
      this.adaptive = Math.max(0.55, this.adaptive * 0.85);
      this.frameAvg = 16;
      if (!this.cameraTween) this.resize();
    }
  }

  frame(dt) {
    this.time += dt / 1000;
    for (const t of [...this.tweens]) t.step(dt);
    const moved = this.discs.sync();
    if (moved) {
      this.discs.writeContact(this.board.cellData);
      this.board.cells.needsUpdate = true;
      this.dirtyFrames = Math.max(this.dirtyFrames, 2);
    }
    if (this.controls.enabled && this.controls.update()) this.dirtyFrames = Math.max(this.dirtyFrames, 2);
    if (this.mode === 'title' && !this.cameraTween) {
      const v = this.titleView();
      const s = new THREE.Spherical().setFromVector3(v.pos.clone().sub(v.target));
      s.theta += Math.sin(this.time * 0.10) * 0.16;
      s.phi += Math.sin(this.time * 0.073) * 0.03;
      this.camera.position.setFromSpherical(s).add(v.target);
      this.camera.lookAt(v.target);
      this.controls.target.copy(v.target);
      this.dirtyFrames = 2;
    }
    const L = this.light;
    this.lights.key.intensity = 6.4 * L;
    this.scene.environmentIntensity = 0.35 + 0.65 * L;
    this.post.grade.uniforms.uTime.value = this.time % 10;
    this.board.feltUniforms.uTime.value = this.time;
    this.backdrop.uniforms.uTime.value = this.time;
    this.table.uniforms.uTime.value = this.time;
    this.dust.uniforms.uTime.value = this.time;
    this.dust.uniforms.uLight.value = L;

    if (moved || this.dirtyFrames > 0) this.lights.key.shadow.needsUpdate = true;
    if (this.quality.effects !== false) {
      if (!this.glassCaptured) this.captureGlass();
      this.glass.update(this.time, this.camera, this.height * this.renderer.getPixelRatio());
    }
    if (this.quality.high !== false && this.dirtyFrames > 0) this.renderReflection();
    this.post.composer.render(dt / 1000);
    if (this.dirtyFrames > 0) this.dirtyFrames--;
  }
}
