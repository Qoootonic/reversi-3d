# オセロ 3D

暗いバーのテーブルに置いた盤で遊ぶ、3Dのオセロです。ブラウザと Windows アプリの両方で、同じコードが動きます。

- **CPU対戦**（入門・初級・中級・上級・達人）と、人間対人間（1台を2人で交互に使う）の対局。「対戦相手」で「人間（2人で交互）」を選ぶ
- 待った、ヒント、形勢、投了、棋譜の閲覧と途中からの再開、保存・読込（6か所）、自動保存
- 終局後に、石の数え上げと形勢のグラフ（逆転した手も表示）
- パソコンはクリック、スマートフォンはタップ（横向き推奨）

現在は第1段階（ゲーム本体）です。ネット対戦は第2段階で追加します。

## 遊び方

| 操作 | パソコン | スマートフォン |
|---|---|---|
| 石を打つ | 光っているマスをクリック | 光っているマスをタップ |
| 視点を回す | ドラッグ | 1本指でドラッグ |
| 拡大・縮小 | ホイール | 2本指でつまむ |
| 視点を戻す | 右下の丸いボタン | 同じ |
| 全画面（Windows版） | F11 | — |

メニューの「再開」は、棋譜をさかのぼって見ているときに、その局面から打ち直すボタンです。投了のあとに対局へ戻るときにも使えます。

### ルール

- 黒が先手。打てる場所がなければ自動でパスになり、両者とも打てなくなったら終局です。
- 持ち石は30個ずつ。持ち石がなくなった側に打てる場所があるときは、相手の石を1個もらって打ちます。

## 開発

Node.js 22 以上が必要です。

```sh
npm install
npm run dev        # 開発用サーバー
npm test           # ルールとCPUのテスト
npm run build      # Web版を dist/ に出力
npm run electron   # Windows版と同じ画面を手元で起動
```

### ファイルの構成

| 場所 | 内容 |
|---|---|
| `src/core/rules.js` | ルールの処理。画面や通信に依存せず、サーバーでもそのまま使える |
| `src/game.js` | 対局の進行役 |
| `src/scene/` | 3Dの描画（部屋・盤・石・グラス・カメラ・演出） |
| `src/ui/` | メニュー、窓、グラフ |
| `src/ai/` | CPU。`levels.js` に5段階の設定がある |
| `src/audio/` | BGMと効果音の再生 |
| `engine/` | CPUの探索エンジン（AssemblyScript）と学習済みの重み |
| `electron/` | Windows版の起動処理 |
| `tools/` | 画像・音・CPUの重みを作るスクリプト |
| `tests/` | テスト |

### 素材の作り直し

- 木目・フェルト・象牙の画像：`python3 tools/make-textures.py`
- BGM・効果音：`python3 tools/make-audio.py`
- CPUの重み：`node tools/train.mjs <回数> <秒>` のあとに `npm run build:engine`

### Windows版の公開

`main` または `claude/**` に push すると、GitHub Actions がテストをして `Othello3D-Setup.exe` を作り、起動するところまで確認します。
`package.json` の `version` に対応するリリースがまだなければ、GitHub のリリースに公開します。**新しい exe を公開するときは `version` を上げてください。**

インストーラーには署名をしていないため、初回に Windows の警告が出ることがあります（「詳細情報」→「実行」で進めます）。

## 素材の出典とライセンス

| 素材 | 出典 |
|---|---|
| BGM | 自作の曲。`tools/make-audio.py` で作曲・演奏。音色に FluidR3 GM（Frank Wen、MITライセンス）を使用 |
| 効果音 | 自作（計算で合成） |
| 木目・フェルト・象牙・背景の画像 | 自作（計算で生成） |
| 書体 | [Cinzel](https://fonts.google.com/specimen/Cinzel)、[Cormorant Garamond](https://fonts.google.com/specimen/Cormorant+Garamond)（SIL Open Font License 1.1） |
| 3D描画 | [three.js](https://threejs.org/)（MITライセンス） |

「オセロ」「Othello」は株式会社メガハウスの登録商標です。このリポジトリは個人が作ったもので、同社とは関係ありません。
