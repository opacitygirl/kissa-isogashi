'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// 難易度ごとのスコア上限（ありえない申告をはじくための目安）
const SCORE_CAPS = {
  yuttari: 15000,
  futsuu: 20000,
  ooisogashi: 30000,
};
const SALES_CAP = 200000;

// ---------- 保存先 ----------
// DATABASE_URL があれば Postgres（Neonなど）、なければJSONファイル。
let pool = null;
let storageMode = 'json';
// 貼り付け時に混ざりやすい前後の空白・改行・引用符を取り除く
const databaseUrl = String(process.env.DATABASE_URL || '')
  .trim()
  .replace(/^["']|["']$/g, '')
  .trim();
if (databaseUrl) {
  const { Pool } = require('pg');
  pool = new Pool({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 10000,
    // Neonなど多くのクラウドDBはSSL必須。ローカルDBで困る場合は PGSSLMODE=disable で切れる。
    ssl: process.env.PGSSLMODE === 'disable' ? false : { rejectUnauthorized: false },
  });
  storageMode = 'postgres-connecting';
}

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'scores.json');

async function initDb() {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS scores (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      score INTEGER NOT NULL,
      sales INTEGER NOT NULL DEFAULT 0,
      difficulty TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await pool.query(
    'CREATE INDEX IF NOT EXISTS scores_difficulty_score_idx ON scores (difficulty, score DESC)'
  );
}

function readJsonScores() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function writeJsonScores(scores) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(scores, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}

async function topScores(difficulty, limit = 10) {
  if (pool) {
    const { rows } = await pool.query(
      `SELECT name, score, sales, created_at AS "createdAt"
         FROM scores
        WHERE difficulty = $1
        ORDER BY score DESC, created_at ASC
        LIMIT $2`,
      [difficulty, limit]
    );
    return rows;
  }
  return readJsonScores()
    .filter((s) => s.difficulty === difficulty)
    .sort((a, b) => b.score - a.score || String(a.createdAt).localeCompare(String(b.createdAt)))
    .slice(0, limit)
    .map(({ name, score, sales, createdAt }) => ({ name, score, sales, createdAt }));
}

async function addScore(entry) {
  if (pool) {
    await pool.query(
      'INSERT INTO scores (name, score, sales, difficulty) VALUES ($1, $2, $3, $4)',
      [entry.name, entry.score, entry.sales, entry.difficulty]
    );
    const { rows } = await pool.query(
      'SELECT COUNT(*)::int AS better FROM scores WHERE difficulty = $1 AND score > $2',
      [entry.difficulty, entry.score]
    );
    return rows[0].better + 1;
  }
  const scores = readJsonScores();
  scores.push(entry);
  writeJsonScores(scores);
  return scores.filter((s) => s.difficulty === entry.difficulty && s.score > entry.score).length + 1;
}

// ---------- 入力の整形・検証 ----------
function cleanName(value) {
  const cleaned = String(value == null ? '' : value)
    .replace(/[<>&"'`\\]/g, '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 12);
  return cleaned || '名無しさん';
}

function cleanInt(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.floor(n);
}

// 同一IPの短時間連投を簡易制限（3秒に1回まで）
const lastPostByIp = new Map();
const POST_INTERVAL_MS = 3000;

app.disable('x-powered-by');
app.use(express.json({ limit: '10kb' }));
// 通常は public/ から配信。GitHubのWebアップロードでフォルダがバラけて
// index.html / style.css / app.js がルートに置かれた場合も、その3ファイルだけ配信する。
const publicDir = path.join(__dirname, 'public');
if (fs.existsSync(path.join(publicDir, 'index.html'))) {
  app.use(express.static(publicDir));
} else {
  for (const name of ['index.html', 'style.css', 'app.js']) {
    app.get('/' + name, (req, res) => res.sendFile(path.join(__dirname, name)));
  }
  app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
}

app.get('/healthz', (req, res) => {
  res.json({ ok: true, storage: storageMode });
});

app.get('/api/scores', async (req, res) => {
  const difficulty = String(req.query.difficulty || 'futsuu');
  if (!Object.prototype.hasOwnProperty.call(SCORE_CAPS, difficulty)) {
    return res.status(400).json({ error: 'difficulty が不正です' });
  }
  try {
    const scores = await topScores(difficulty, 10);
    res.json({ difficulty, scores });
  } catch (err) {
    console.error('GET /api/scores failed:', err);
    res.status(500).json({ error: 'ランキングを取得できませんでした' });
  }
});

app.post('/api/scores', async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const last = lastPostByIp.get(ip) || 0;
  if (now - last < POST_INTERVAL_MS) {
    return res.status(429).json({ error: '少し待ってからもう一度送ってください' });
  }

  const body = req.body || {};
  const difficulty = String(body.difficulty || '');
  if (!Object.prototype.hasOwnProperty.call(SCORE_CAPS, difficulty)) {
    return res.status(400).json({ error: 'difficulty が不正です' });
  }
  const score = cleanInt(body.score);
  const sales = cleanInt(body.sales == null ? 0 : body.sales);
  if (score === null || score < 0 || score > SCORE_CAPS[difficulty]) {
    return res.status(400).json({ error: 'score が不正です' });
  }
  if (sales === null || sales < 0 || sales > SALES_CAP) {
    return res.status(400).json({ error: 'sales が不正です' });
  }

  const entry = {
    name: cleanName(body.name),
    score,
    sales,
    difficulty,
    createdAt: new Date().toISOString(),
  };

  try {
    const rank = await addScore(entry);
    lastPostByIp.set(ip, now);
    const scores = await topScores(difficulty, 10);
    res.status(201).json({ rank, difficulty, scores });
  } catch (err) {
    console.error('POST /api/scores failed:', err);
    res.status(500).json({ error: '記録を保存できませんでした' });
  }
});

app.use('/api/', (req, res) => {
  res.status(404).json({ error: 'not found' });
});

// 先にポートを開く。DB接続が遅い・失敗しても、ゲーム自体は表示できるようにする。
// DB初期化に失敗した場合はJSON保存に切り替える（その場合、再起動で記録は消える）。
app.listen(PORT, () => {
  console.log(`喫茶 いそがし listening on port ${PORT} (storage: ${storageMode})`);
});

if (pool) {
  initDb()
    .then(() => {
      storageMode = 'postgres';
      console.log('DB初期化が完了しました (storage: postgres)');
    })
    .catch((err) => {
      console.error('DB初期化に失敗しました。JSON保存に切り替えます:', err && err.message ? err.message : err);
      pool = null;
      storageMode = 'json-fallback';
    });
}
