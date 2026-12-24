/**
 * CPU の5段階。
 *   depth    読む手数          endgame  残り何マスから最後まで読み切るか
 *   noise    判断のぶれ（石数）  time     1手の持ち時間の上限（ミリ秒）
 */
export const LEVELS = [
  { id: 1, name: '入門', style: 'greedy', noise: 5 },
  { id: 2, name: '初級', depth: 1, endgame: 4, noise: 7, time: 500 },
  { id: 3, name: '中級', depth: 3, endgame: 8, noise: 2.4, time: 1000 },
  { id: 4, name: '上級', depth: 7, endgame: 14, noise: 0.4, time: 2000 },
  { id: 5, name: '達人', depth: 24, endgame: 22, noise: 0, time: 3200 },
];
