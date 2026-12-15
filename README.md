# 喫茶 いそがし

スマホで遊べる喫茶店の注文ゲームです。お客さんの注文どおりにメニューを出して、帰った席は片付けます。
得点は全体ランキング（難易度別・上位10件）に登録され、いろんな人の記録が集まります。

- 難易度：ゆったり（4席・120秒）／ふつう（6席・90秒）／大忙し（8席・90秒）
- 残り30秒はチップ2倍のラッシュタイム
- 常連さん・せっかちさん・大食いさんなど客タイプあり
- 汚れた席はタップで片付け（提供した席は2回、怒って帰った席は1回）。片付けないと次のお客さんが座れません

## 構成

1つの Render Web サービスで、画面（`public/`）とランキングAPI（`server.js`）の両方を配信します。

| ファイル | 役割 |
|---|---|
| `server.js` | Express サーバー。画面配信＋ランキングAPI |
| `package.json` | 依存関係と起動コマンド |
| `public/index.html` | 画面の骨組み（OGPメタ入り） |
| `public/style.css` | 見た目（スマホ優先、上から見た店内） |
| `public/app.js` | ゲーム本体 |

ランキングの保存先は自動で切り替わります。

- 環境変数 `DATABASE_URL` がある → Postgres（Neonなど）に保存。テーブルは自動で作られます
- ない → `data/scores.json`（または `DATA_DIR` で指定した場所）に保存。**Renderでは再起動・再デプロイで消える**ので、公開時は必ず `DATABASE_URL` を設定してください

## 公開手順（GitHub → Neon → Render）

### 1. GitHubにリポジトリを作ってファイルを上げる

1. GitHubにログインし、右上の「+」→「New repository」
2. Repository name に `kissa-isogashi` と入力（Public / Private どちらでもOK）
3. 「Create repository」を押す
4. 空のリポジトリ画面で「uploading an existing file」をクリック
5. このフォルダの中身（`server.js`、`package.json`、`README.md`、`public` フォルダ）を全部ドラッグ＆ドロップ
   - `public` フォルダごと上げれば、中の3ファイルも一緒に上がります
   - `node_modules` や `data` フォルダは上げないでください（あっても動きますが不要です）
6. 「Commit changes」を押す

### 2. Neonでデータベースを作る

1. [Neon](https://neon.tech) にログインし、「New Project」でプロジェクトを作成（名前は `kissa-isogashi` など）
2. 作成後の画面（Dashboard）に表示される **Connection string**（`postgresql://...` で始まる文字列）をコピーする
   - 表示されていない場合は「Connect」ボタンから確認できます
   - この文字列はパスワードを含むので、SNSなどに貼らないでください

### 3. RenderでWebサービスを作る

1. [Render](https://render.com) にログインし、「New +」→「Web Service」
2. GitHub連携から `kissa-isogashi` リポジトリを選ぶ（出てこない場合は「Configure account」でGitHub連携を確認）
3. 設定は次のとおり
   - Name：`kissa-isogashi`（公開URLの一部になります）
   - Branch：`main`
   - Runtime：`Node`
   - Build Command：`npm install`
   - Start Command：`npm start`
   - Instance Type：Free でOK
4. 「Environment Variables」で次を追加する
   - Key：`DATABASE_URL`
   - Value：手順2でコピーした Neon の Connection string
5. 「Create Web Service」を押す
6. 数分待つとデプロイが終わり、`https://kissa-isogashi.onrender.com` のような公開URLが表示されます
7. そのURLをスマホで開いて遊べること、結果画面からランキング登録できることを確認したら、URLを共有しましょう

### 注意点

- **Render無料枠は、しばらくアクセスがないとスリープします。** 次に開いた人は起動まで30秒〜1分ほど待つことがあります（画面が白いまま少し待つ）。これは無料枠の仕様です
- `DATABASE_URL` を設定し忘れると、ランキングはJSONファイル保存になり、再起動や再デプロイで記録が消えます
- コードを直したら、GitHubに上げ直せば Render が自動で再デプロイします（Auto-Deploy がオンの場合）

## ローカルで動かす

```bash
npm install
npm start
# ブラウザで http://localhost:3000 を開く
```

`DATABASE_URL` なしでも動きます（ランキングは `data/scores.json` に保存）。
Postgresで試す場合は `DATABASE_URL=postgresql://... npm start` のように渡してください。

## ランキングAPI

- `GET /api/scores?difficulty=yuttari|futsuu|ooisogashi` … 上位10件（名前・スコア・売上・日付）
- `POST /api/scores` … `{ "name": "なまえ", "score": 1234, "sales": 5678, "difficulty": "futsuu" }` を送ると記録し、`{ "rank": 順位, "scores": [...] }` を返す
- 名前は1〜12文字に整形され、スコアは難易度ごとの上限で検証されます。同一IPからの連投は3秒に1回までに制限しています

### 正直な限界

スコアはブラウザ（クライアント）から申告される値です。サーバー側で上限チェックと連投制限はしていますが、
知識のある人がAPIに直接それらしいスコアを送ることは完全には防げません。
友達同士や読者さんと楽しむランキングとしては十分ですが、賞品を出すような厳密な大会には向きません。
