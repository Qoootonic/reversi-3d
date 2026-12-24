/** 2つの重みを同じ読みの深さで対戦させる。使い方: node tools/match.mjs A.bin B.bin [組数] [深さ] （"-" は手書き評価） */
import { START_O, START_P, bits, choose, loadEngine, pop, step } from './train-lib.mjs';

const [, , fa, fb, pairs = 60, depth = 5] = process.argv;
const A = await loadEngine(fa === '-' ? null : fa);
const B = await loadEngine(fb === '-' ? null : fb);
A.e.resetClock(1e12);
B.e.resetClock(1e12);
let sum = 0; let win = 0; let draw = 0; let n = 0; let sq = 0;
for (let g = 0; g < Number(pairs); g++) {
  let P0 = START_P; let O0 = START_O;
  for (let i = 0; i < 8; i++) { const m = bits(A.e.legal(P0, O0)); [P0, O0] = step(A.e, P0, O0, m[Math.floor(Math.random() * m.length)]); }
  for (const first of [A, B]) {
    let P = P0; let O = O0; let cur = first; let passed = false;
    for (;;) {
      const m = bits(cur.e.legal(P, O));
      if (!m.length) { if (passed) break; passed = true; } else {
        passed = false;
        [P, O] = step(cur.e, P, O, choose(cur.e, P, O, m, Number(depth), 12)[0]);
      }
      if (!m.length) [P, O] = [O, P];
      cur = cur === A ? B : A;
    }
    const d = (pop(P) - pop(O)) * (cur === A ? 1 : -1);
    sum += d; sq += d * d; n++; if (d > 0) win++; else if (!d) draw++;
  }
}
console.log(`A の勝ち ${win} 分け ${draw} 負け ${n - win - draw}  平均石差 ${(sum / n).toFixed(1)}  ばらつき ${Math.sqrt(sq / n).toFixed(1)}`);
