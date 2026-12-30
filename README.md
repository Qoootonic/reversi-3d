# リバーシ3D

暗いバーのテーブルに置いた盤で遊ぶ、3Dのリバーシです。ブラウザと Windows アプリの両方で、同じコードが動きます。

- **ブラウザで遊ぶ**：https://reversi-3d.qoootonic.workers.dev
- **Windows版**：[Reversi3D-Setup.exe](https://github.com/Qoootonic/reversi-3d/releases/latest/download/Reversi3D-Setup.exe)

- **CPU対戦**（入門・初級・中級・上級・達人）と、人間対人間（1台を2人で交互に使う）の対局。「対戦相手」で「人間（2人で交互）」を選ぶ
- 待った、ヒント、形勢、投了、棋譜の閲覧と途中からの再開、保存・読込（6か所）、自動保存
- 終局後に、石の数え上げと形勢のグラフ（逆転した手も表示）
- パソコンはクリック、スマートフォンはタップ（横向き推奨）

- **ネット対戦**：部屋コードか招待リンクで、離れた相手と対局

## ネット対戦

1. タイトルの「ネット対戦」で自分の色（黒・白・ランダム）を選び、「部屋を作る」を押します。
2. 出てきた招待リンクを相手に送るか、5文字の部屋コードを伝えます。
3. 相手が入ると対局が始まります。終局後は「もう一度対戦」を選べます。

- 通信が切れても自動でつなぎ直します。画面を閉じたときは「前の部屋に戻る」で続きから打てます。
- ヒントと形勢は対局中は使えません。待ったは相手が認めたときだけです。
- 1部屋は2人までです。相手が来ない部屋は2時間、使われなくなった部屋は24時間で自動的に消えます。
- 集めるのは任意のニックネームだけで、部屋と一緒に消えます。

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
npm run online     # ネット対戦も含めて手元で起動（http://localhost:8787）
npm run electron   # Windows版と同じ画面を手元で起動
```

### ファイルの構成

| 場所 | 内容 |
|---|---|
| `src/core/rules.js` | ルールの処理。画面や通信に依存せず、サーバーでもそのまま使える |
| `src/game.js` | 対局の進行役 |
| `src/online/` | ネット対戦の画面側（部屋の窓、通信） |
| `server/` | ネット対戦のサーバー。`room.js` が部屋の処理、`worker.js` が Cloudflare の入口 |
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

### Web版とネット対戦の公開

Cloudflare Workers（画面の配信と入口）と Durable Objects（1部屋に1つ、SQLite版）で動きます。設定は `wrangler.jsonc` にあります。
手の判定は `src/core/rules.js` を使ってサーバーで行い、画面から届いた手はそのまま信用しません。
秘密の鍵やトークンは使いません。リポジトリにも置かないでください。
`main` に push すると、Cloudflare が自動でビルドして公開します。
Windows版がつなぐ先は `src/online/room-client.js` の `DESKTOP_SERVER` です。公開URLを変えたら、ここも直して新しい版を出してください。

### Windows版の公開

`main` または `claude/**` に push すると、GitHub Actions がテストをして `Reversi3D-Setup.exe` を作り、起動するところまで確認します。
`package.json` の `version` に対応するリリースがまだなければ、GitHub のリリースに公開します。**新しい exe を公開するときは `version` を上げてください。**

#### 自動更新

v0.3.0 以降の Windows版は、起動の数秒後（その後は6時間ごと）に GitHub のリリースを確かめ、新しい版があれば裏でダウンロードします。
**アプリを閉じると自動で新しい版に入れ替わります。** すぐに更新したいときは、タイトル画面の右下に出るボタンを押すと再起動して更新します。通信できないときは何も出さず、そのまま遊べます。

- 仕組みは `electron/updater.cjs`（electron-updater）。リリースには exe と一緒に `latest.yml` と `.blockmap` が必要で、自動ビルドが一緒に置きます。
- 自動ビルドでは `tools/test-update.ps1` が、古い版を入れて新しい版に入れ替わるまでを確かめます。

インストーラーには署名をしていないため、初回に Windows の警告が出ることがあります（「詳細情報」→「実行」で進めます）。

## 素材の出典とライセンス

| 素材 | 出典 |
|---|---|
| BGM | 自作の曲。`tools/make-audio.py` で作曲・演奏。音色に FluidR3 GM（Frank Wen、MITライセンス）を使用 |
| 効果音 | 自作（計算で合成） |
| 木目・フェルト・象牙・背景の画像 | 自作（計算で生成） |
| 書体 | [Cinzel](https://fonts.google.com/specimen/Cinzel)、[Cormorant Garamond](https://fonts.google.com/specimen/Cormorant+Garamond)（SIL Open Font License 1.1） |
| 3D描画 | [three.js](https://threejs.org/)（MITライセンス） |
