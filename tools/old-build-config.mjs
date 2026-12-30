/** 自動更新の確認用：番号だけ古く、更新元を手元のサーバーにしたビルド設定 release-old.json を作る */
import { readFileSync, writeFileSync } from 'node:fs';

const { build } = JSON.parse(readFileSync('package.json', 'utf8'));
writeFileSync('release-old.json', JSON.stringify({
  ...build,
  extraMetadata: { version: '0.0.1' },
  directories: { output: 'release-old' },
  publish: [{ provider: 'generic', url: `http://127.0.0.1:${process.argv[2]}` }],
}));
