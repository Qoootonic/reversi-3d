// 寸法は「1マス = 1」。実物に直すと 1 ≒ 4cm。
export const FELT_Y = 0.5;
export const FRAME_TOP = 0.64;
export const OPENING = 4.2; // 盤面の開口部の半分
export const OUTER = 5.12; // 枠の外側の半分
export const DISC_R = 0.425;
export const DISC_H = 0.103; // 石の厚みの半分
export const RAIL_Z = 6.06;
export const RAIL_HALF_W = 0.54;
export const RAIL_HALF_L = 3.4;
export const RAIL_SLOT = 0.2085; // 隙間なく立てて並べる
export const RAIL_FLOOR = 0.12; // 溝の底
export const RAIL_DISC_Y = RAIL_FLOOR + DISC_R;
export const GLASS_POS = [6.7, 0.07, -3.0];

export const cellX = (s) => (s & 7) - 3.5;
export const cellZ = (s) => (s >> 3) - 3.5;
/** 持ち主から見て左端から詰める（奥の相手のレールは、こちらから見ると右詰めになる） */
export const railX = (slot, near) => (-RAIL_HALF_L + 0.16 + (slot + 0.5) * RAIL_SLOT) * (near ? 1 : -1);
