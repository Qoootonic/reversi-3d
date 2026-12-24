// engine.wasm と学習済みの重みを、1つの JS ファイルにまとめる（通信なしで読み込めるように）
import fs from 'node:fs';
import zlib from 'node:zlib';

const read = (f) => fs.readFileSync(new URL(`../engine/${f}`, import.meta.url));
const pack = (b) => zlib.deflateRawSync(b, { level: 9 }).toString('base64');
const out = `// 自動生成：npm run build:engine（元は engine/）\nexport const wasm = '${pack(read('engine.wasm'))}';\nexport const weights = '${pack(read('weights.bin'))}';\n`;
fs.writeFileSync(new URL('../src/ai/engine-data.js', import.meta.url), out);
console.log(`engine-data.js ${(out.length / 1024).toFixed(0)} KB`);
