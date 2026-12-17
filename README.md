# 三麻研究室 / Miai Sanma Lab v0.1

対局後の検討・オフライン練習用の非公式PWA。オンライン対人対局中には使用しないでください。雀魂への接続・アカウントログイン・自動打牌はありません。

## 最初に使う（AIなし）
- ZIPを解凍して index.html をPCのブラウザで開くと、手入力・牌効率計算・JSONの入出力を利用できます。ファイルURLでの保存可否はブラウザによります。
- 「サンプル」で入力と出力を確認できます。牌効率の並びはシャンテン数の昇順、未見受け入れ枚数の降順です。和了率やMiaiの推論とは異なります。
- ポン、明カン、北抜き、暗カンの形の比較は可能ですが、役・フリテン・鳴きの可否・リーチ後の制約・押し引きの完全な判定ではありません。赤牌を含む鳴きの消費組合せは簡略化しています。加カンは手動履歴モードで入力します。
- すでに鳴かれた捨牌は河で末尾に * を付け、同じ牌を二重計上しないでください。副露・暗槓は1組として入力します。
- 局面モードの点数・巡目・リーチ状態は記録用です。点数・ドラ・安全度を統合したAI推論は下記の精密モードを使用してください。

## PWAとしてインストールする
1. このディレクトリの中身を HTTPS 対応の静的ホスティング（例：GitHub Pages）に配置します。index.html と manifest.webmanifest、sw.js、アイコン2枚は同じ階層です。公開サイトは作成済みではありません。
2. iPhoneのSafariで配置先のURLを開き、共有メニューから「ホーム画面に追加」を選択します（必要に応じて「Webアプリとして開く」をオン）。WindowsのEdge/Chromeではアプリのインストールを選びます。
3. 初回オンライン読み込み後、画面と牌効率計算はオフラインでも利用できます。モデルやSDKはこのPWAのService Workerで明示的にキャッシュしていません。

PCでのローカル確認: このディレクトリをターミナルで開き、`python -m http.server 8000` を実行して、ブラウザで http://localhost:8000/ を開きます。iPhoneからPCのHTTP LANアドレスにアクセスしても、安全なコンテキストでないためPWA・WebGPUが利用できない場合があります。iPhoneはHTTPSを推奨します。

## 公式MikiriによるAI推論を追加する（別途セットアップ）
公式コード: https://github.com/nanomena/mikiri
公式Viewer: https://github.com/nanomena/miai-riichi-viewer

本アプリは公開されている `Riichi3P.create()` と `client.feed(events)` に接続するコードを含みます。SDKのバイナリ・三麻学習済みモデルは含みません。ソースはMITですが、モデルの利用条件は別途確認してください。

### SDKをビルドする
Linux/WSLなどに Git、Node.js 22、TypeScript 5.7以上、Emscripten（emcc/em++をPATHに追加）、CMake等を用意し、公式の最新ビルド手順も確認します。

```sh
git clone https://github.com/nanomena/mikiri.git
cd mikiri/bindings/web
npm install --no-save typescript@~5.7.3
npm run build:js
npm run build:wasm
```

生成された `dist/`（JSモジュール全て、WASMの関連ファイル、mikiri.json 等）および `wgsl/` を、PWAの index.html と同じ階層にコピーします。モデルは公式配布元から三麻用 `riichi_3p` / `riichi-3p-2612` の .mikiri を取得し、権利とハッシュを確認してください。公式Viewerの配布パッケージを利用する場合は、モデルの利用条件を確認して取り出します。四麻モデルは使用できません。モデルをホスティングしたくない場合は、精密分析画面で端末のモデルファイルを選択してください。

配置例:
```
index.html
sw.js
manifest.webmanifest
icon-192.png
icon-512.png
dist/index.js
dist/worker.js
dist/mikiri.mjs
...dist内の全ファイル
wgsl/mikiri_v1.wgsl
models/sanma.mikiri  # URL指定で利用する場合のみ
```

ブラウザでMiai精密分析を開き、モデルURLまたはファイル、報酬設定A/B/C、自家座席、対局形式を指定し、MJAI例を挿入して分析します。SDKのファイルパスが異なる場合は画面で修正してください。WebGPUがない環境はautoでWASMへのフォールバックを試みます。端末メモリ、モデルサイズ、ブラウザの実装によっては推論できない場合があります。

## 履歴データの注意
Mikiriは現在の盤面だけでなく局開始からのMJAI行動履歴が必要です。自家の初期手牌、局開始点数、親・本場・供託・ドラ表示牌、ツモ、捨牌、副露、北抜き、リーチ等を正しい順序で入力します。自家視点の未知の他家手牌は ? を使用します。JSON配列またはJSONLを受け付けます。入力補助は全てのイベントを網羅していないため、利用するMikiriバージョンのMJAI仕様に合わせてJSONを修正してください。局面モードから履歴への自動変換は実装していません。サンプル履歴は局開始直後の例です。

AI結果の割合は方策確率であって勝率・期待値ではありません。raw出力も閲覧できます。実モデルの推論は制作環境にSDKとモデルがないため未検証。JS構文チェックおよび牌効率の基本単体テストのみ実施。iPhone実機、PWAのインストール、完全な雀魂ルール互換性は未検証です。
