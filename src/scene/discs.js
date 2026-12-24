import * as THREE from 'three';
import { BLACK, WHITE } from '../core/rules.js';
import { softenHighlights } from './assets.js';
import {
  DISC_H, DISC_R, FELT_Y, RAIL_DISC_Y, RAIL_Z, cellX, cellZ, railX,
} from './dims.js';

const REST_Y = FELT_Y + DISC_H;

/**
 * 半分（片面の色）だけの石。平らな面とまっすぐな側面を持つ円盤で、角だけ小さく丸める。
 * 面はごくわずかに膨らませ、照明の映り込みがなめらかに流れるようにする。
 */
function halfGeometry(up) {
  const b = 0.03; // 角の丸み
  const crown = 0.012; // 面の膨らみ
  const flat = DISC_R - b;
  const pts = [];
  for (let i = 0; i <= 10; i++) {
    const r = (flat * i) / 10;
    pts.push(new THREE.Vector2(i ? r : 0.00001, DISC_H - crown * (r / flat) ** 2));
  }
  const top = DISC_H - crown - b;
  for (let i = 1; i <= 8; i++) {
    const a = (i / 8) * Math.PI * 0.5;
    pts.push(new THREE.Vector2(flat + b * Math.sin(a), top + b * Math.cos(a)));
  }
  pts.push(new THREE.Vector2(DISC_R, 0));
  const g = new THREE.LatheGeometry(pts.reverse(), 72);
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) + 0.5, p.getZ(i) + 0.5);
  if (!up) g.rotateX(Math.PI);
  return g;
}

/**
 * 64個の石。盤にもレールにも同じ石を使い回し、
 * 1個ずつ位置・向きを持たせて毎フレームまとめて描く。
 */
export class Discs {
  constructor(tex) {
    this.group = new THREE.Group();
    const black = softenHighlights(new THREE.MeshPhysicalMaterial({
      color: 0x040404, roughness: 0.4, specularIntensity: 0.3, clearcoat: 1, clearcoatRoughness: 0.07, envMapIntensity: 1.15,
    }), 0.5);
    const white = new THREE.MeshPhysicalMaterial({
      map: tex.ivory, color: 0xe9dcc6, roughness: 0.42, clearcoat: 0.75, clearcoatRoughness: 0.14,
      sheen: 0.25, sheenColor: new THREE.Color(0xffd9a8), envMapIntensity: 0.8,
    });
    this.meshes = [
      new THREE.InstancedMesh(halfGeometry(true), black, 64),
      new THREE.InstancedMesh(halfGeometry(false), white, 64),
    ];
    for (const m of this.meshes) {
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(m);
    }
    this.items = Array.from({ length: 64 }, (_, i) => ({
      id: i,
      pos: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      yaw: (i * 2.399963) % (Math.PI * 2),
      color: BLACK,
      square: -1,
    }));
    this.bySquare = new Array(64).fill(null);
    this.rails = { [BLACK]: [], [WHITE]: [] };
    this.near = BLACK;
    this.dirty = true;
  }

  railPose(color, slot) {
    const near = color === this.near;
    return {
      pos: new THREE.Vector3(railX(slot, near), RAIL_DISC_Y, near ? RAIL_Z : -RAIL_Z),
      quat: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2),
    };
  }

  boardPos(square) {
    return new THREE.Vector3(cellX(square), REST_Y, cellZ(square));
  }

  flatQuat(item, color) {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), item.yaw);
    if (color === WHITE) q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI));
    return q;
  }

  /** 演出なしで、局面どおりに並べ直す（新規・読込・待った・棋譜の閲覧） */
  layout(board, reserves, near) {
    this.near = near;
    const free = this.items.slice();
    this.bySquare.fill(null);
    for (let s = 0; s < 64; s++) {
      if (!board[s]) continue;
      const d = free.shift();
      d.color = board[s];
      d.square = s;
      d.pos.copy(this.boardPos(s));
      d.quat.copy(this.flatQuat(d, d.color));
      this.bySquare[s] = d;
    }
    for (const color of [BLACK, WHITE]) {
      this.rails[color] = [];
      for (let i = 0; i < reserves[color]; i++) {
        const d = free.shift();
        const p = this.railPose(color, i);
        d.color = color;
        d.square = -1;
        d.pos.copy(p.pos);
        d.quat.copy(p.quat);
        this.rails[color].push(d);
      }
    }
    for (const d of free) d.pos.set(0, -50, 0);
    this.dirty = true;
  }

  sync() {
    if (!this.dirty) return false;
    const m = new THREE.Matrix4();
    const one = new THREE.Vector3(1, 1, 1);
    for (const d of this.items) {
      m.compose(d.pos, d.quat, one);
      this.meshes[0].setMatrixAt(d.id, m);
      this.meshes[1].setMatrixAt(d.id, m);
    }
    this.meshes[0].instanceMatrix.needsUpdate = true;
    this.meshes[1].instanceMatrix.needsUpdate = true;
    this.dirty = false;
    return true;
  }

  /** 石の高さから、盤に落ちる接地影の濃さを決める */
  writeContact(cellData) {
    for (let s = 0; s < 64; s++) cellData[s * 4] = 0;
    for (const d of this.items) {
      const x = Math.floor(d.pos.x + 4);
      const z = Math.floor(d.pos.z + 4);
      if (x < 0 || z < 0 || x > 7 || z > 7 || d.pos.y < 0) continue;
      const k = Math.exp(-Math.max(0, d.pos.y - REST_Y) * 5);
      const i = (z * 8 + x) * 4;
      cellData[i] = Math.max(cellData[i], k);
    }
  }
}
