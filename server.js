const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const ROOT = __dirname;
const DB_FILE = path.join(ROOT, 'data', 'osztv.sqlite');
const PORT = Number(process.env.PORT || 3000);
fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
const db = new DatabaseSync(DB_FILE);
db.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    year INTEGER,
    category TEXT NOT NULL DEFAULT 'Vegyes témakörök',
    question TEXT NOT NULL,
    options_json TEXT NOT NULL,
    answer_json TEXT NOT NULL,
    source TEXT,
    page INTEGER,
    question_number INTEGER,
    images_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS tests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    year INTEGER,
    question_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS test_questions (
    test_id INTEGER NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
    question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    PRIMARY KEY(test_id, question_id)
  );
`);

if (db.prepare('SELECT COUNT(*) AS count FROM questions').get().count === 0) {
  const source = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'questions.json'), 'utf8'));
  const insertQuestion = db.prepare(`INSERT INTO questions
    (year, category, question, options_json, answer_json, source, page, question_number, images_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const q of source) insertQuestion.run(q.year || null, q.category, q.question,
    JSON.stringify(q.options), JSON.stringify(q.answer), q.source, q.page, q.questionNumber,
    JSON.stringify(q.images || []));
  const years = db.prepare('SELECT DISTINCT year FROM questions WHERE year IS NOT NULL ORDER BY year').all();
  const createTest = db.prepare('INSERT INTO tests (title, year) VALUES (?, ?)');
  const link = db.prepare('INSERT INTO test_questions (test_id, question_id) SELECT ?, id FROM questions WHERE year = ?');
  for (const { year } of years) {
    const result = createTest.run(`${year}. évi feladatsor`, year);
    link.run(Number(result.lastInsertRowid), year);
  }
  const mixed = createTest.run('Vegyes gyakorlóteszt', null);
  db.prepare('INSERT INTO test_questions (test_id, question_id) SELECT ?, id FROM questions').run(Number(mixed.lastInsertRowid));
}

const sessions = new Map();
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.pdf': 'application/pdf' };

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 20_000_000) { reject(new Error('A feltöltött fájl túl nagy.')); req.destroy(); }
    });
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}); } catch { reject(new Error('Hibás JSON-adat.')); }
    });
    req.on('error', reject);
  });
}
function shuffle(input) {
  const result = [...input];
  for (let i = result.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
function cleanQuestion(q) {
  return {
    id: q.id,
    year: q.year,
    category: q.category,
    question: q.question,
    options: JSON.parse(q.options_json),
    answer: JSON.parse(q.answer_json),
    source: q.source,
    page: q.page,
    questionNumber: q.question_number,
    images: JSON.parse(q.images_json || '[]'),
  };
}
function present(q) {
  const options = shuffle(q.options);
  const map = {};
  const displayed = options.map((option, index) => {
    const key = String.fromCharCode(97 + index);
    map[key] = option.key;
    return { key, text: option.text };
  });
  return { question: { id: q.id, year: q.year, category: q.category, question: q.question,
    options: displayed, answerCount: q.answer.length, images: q.images || [] }, map };
}
function testList() {
  return db.prepare(`SELECT t.id, t.title, t.year, COUNT(tq.question_id) AS count
    FROM tests t LEFT JOIN test_questions tq ON tq.test_id=t.id
    GROUP BY t.id ORDER BY t.year IS NULL, t.year DESC, t.created_at DESC`).all();
}
function validateQuestion(q) {
  if (!q || typeof q.question !== 'string' || q.question.trim().length < 5) throw new Error('A kérdés szövege túl rövid.');
  if (!Array.isArray(q.options) || q.options.length < 2 || q.options.some(o => !o || typeof o.text !== 'string' || !o.text.trim())) throw new Error('Legalább két, kitöltött válaszlehetőség szükséges.');
  const keys = q.options.map(o => String(o.key || '').toLowerCase());
  if (new Set(keys).size !== keys.length || keys.some(k => !/^[a-f]$/.test(k))) throw new Error('A válaszlehetőségek betűjelei a–f közöttiek és egyediek legyenek.');
  const answers = Array.isArray(q.answer) ? q.answer : [q.answer];
  if (!answers.length || answers.some(a => !keys.includes(String(a).toLowerCase()))) throw new Error('A helyes válasz betűjele hiányzik vagy nem érvényes.');
  return { ...q, answer: answers.map(a => String(a).toLowerCase()), year: Number(q.year) || null,
    category: String(q.category || 'Vegyes témakörök').slice(0, 160), question: q.question.trim() };
}
function insertQuestion(q) {
  const valid = validateQuestion(q);
  const result = db.prepare(`INSERT INTO questions
    (year,category,question,options_json,answer_json,source,page,question_number,images_json)
    VALUES (?,?,?,?,?,?,?,?,?)`).run(valid.year, valid.category, valid.question, JSON.stringify(valid.options),
      JSON.stringify(valid.answer), valid.source || 'Saját kérdés', Number(valid.page) || null,
      Number(valid.questionNumber) || null, JSON.stringify(valid.images || []));
  const id = Number(result.lastInsertRowid);
  const yearTest = valid.year ? db.prepare('SELECT id FROM tests WHERE year=?').get(valid.year) : null;
  if (yearTest) db.prepare('INSERT OR IGNORE INTO test_questions (test_id,question_id) VALUES (?,?)').run(yearTest.id,id);
  const mixedTests = db.prepare('SELECT id FROM tests WHERE year IS NULL').all();
  for (const test of mixedTests) db.prepare('INSERT OR IGNORE INTO test_questions (test_id,question_id) VALUES (?,?)').run(test.id,id);
  return id;
}
function createTest(title, year, ids) {
  const test = db.prepare('INSERT INTO tests (title, year) VALUES (?, ?)').run(title.slice(0, 120), year || null);
  const testId = Number(test.lastInsertRowid);
  const add = db.prepare('INSERT OR IGNORE INTO test_questions (test_id, question_id) VALUES (?, ?)');
  for (const id of ids) add.run(testId, id);
  db.prepare('UPDATE tests SET question_count=(SELECT COUNT(*) FROM test_questions WHERE test_id=?) WHERE id=?').run(testId, testId);
  return testId;
}

async function handleApi(req, res, url) {
  const method = req.method;
  const p = url.pathname;
  if (method === 'GET' && p === '/api/summary') {
    const count = db.prepare('SELECT COUNT(*) count FROM questions').get().count;
    const years = db.prepare('SELECT COUNT(DISTINCT year) count FROM questions WHERE year IS NOT NULL').get().count;
    return json(res, 200, { questionCount: count, yearCount: years, tests: testList() });
  }
  if (method === 'GET' && p === '/api/tests') return json(res, 200, testList());
  if (method === 'POST' && p === '/api/sessions') {
    const body = await readBody(req);
    const testId = Number(body.testId);
    const test = db.prepare('SELECT * FROM tests WHERE id=?').get(testId);
    if (!test) return json(res, 404, { error: 'A teszt nem található.' });
    const limit = Math.max(1, Math.min(60, Number(body.count) || 12));
    const picked = db.prepare(`SELECT q.* FROM questions q JOIN test_questions tq ON tq.question_id=q.id
      WHERE tq.test_id=? ORDER BY RANDOM() LIMIT ?`).all(testId, limit).map(cleanQuestion);
    const id = crypto.randomUUID();
    const session = { id, title: test.title, items: shuffle(picked), current: 0, score: 0, answered: false, inFlight: false, displayMaps: [] };
    sessions.set(id, session);
    const first = present(session.items[0]);
    session.displayMaps[0] = first.map;
    return json(res, 201, { sessionId: id, title: test.title, total: session.items.length, index: 0,
      question: first.question, score: 0 });
  }
  const answerMatch = p.match(/^\/api\/sessions\/([^/]+)\/answer$/);
  if (method === 'POST' && answerMatch) {
    const session = sessions.get(answerMatch[1]);
    if (!session) return json(res, 404, { error: 'A gyakorlás lejárt vagy nem található.' });
    if (session.answered || session.inFlight) return json(res, 409, { error: 'Erre a kérdésre már válaszoltál.' });
    session.inFlight = true;
    let body;
    try { body = await readBody(req); }
    catch (error) { session.inFlight = false; throw error; }
    const answeredIndex = session.current;
    const q = session.items[answeredIndex];
    const selected = (Array.isArray(body.answer) ? body.answer : [body.answer]).map(x => session.displayMaps[answeredIndex][String(x).toLowerCase()]).filter(Boolean).sort();
    const correct = [...q.answer].sort();
    const isCorrect = selected.length === correct.length && selected.every((x, i) => x === correct[i]);
    if (isCorrect) session.score++;
    session.answered = true;
    session.current++;
    const complete = session.current >= session.items.length;
    const result = { correct: isCorrect, correctAnswer: Object.keys(session.displayMaps[answeredIndex]).filter(k => q.answer.includes(session.displayMaps[answeredIndex][k])),
      explanation: q.options.filter(o => q.answer.includes(o.key)).map(o => o.text).join(' '),
      score: session.score, index: session.current - 1, total: session.items.length, complete };
    if (complete) result.next = null;
    else {
      session.answered = false;
      const next = present(session.items[session.current]);
      session.displayMaps[session.current] = next.map;
      result.next = next.question;
    }
    session.inFlight = false;
    return json(res, 200, result);
  }
  const sourceMatch = p.match(/^\/api\/sources\/(\d{4})$/);
  if (method === 'GET' && sourceMatch) {
    const metadata = JSON.parse(fs.readFileSync(path.join(ROOT,'data','sources.json'),'utf8'));
    const item = metadata.find(s => s.year === Number(sourceMatch[1]));
    if (!item) return json(res,404,{error:'A dokumentum nem található.'});
    res.writeHead(200,{'Content-Type':'application/pdf','Content-Disposition':`inline; filename*=UTF-8''${encodeURIComponent(item.name)}`});
    return fs.createReadStream(path.join(ROOT,item.name)).pipe(res);
  }
  if (p.startsWith('/api/admin/')) {
    if (method === 'GET' && p === '/api/admin/questions') {
      const year = Number(url.searchParams.get('year')) || null;
      const search = (url.searchParams.get('q') || '').slice(0, 200);
      let rows;
      if (year && search) rows = db.prepare('SELECT * FROM questions WHERE year=? AND question LIKE ? ORDER BY year DESC, id DESC LIMIT 500').all(year, `%${search}%`);
      else if (year) rows = db.prepare('SELECT * FROM questions WHERE year=? ORDER BY id DESC LIMIT 500').all(year);
      else if (search) rows = db.prepare('SELECT * FROM questions WHERE question LIKE ? ORDER BY year DESC, id DESC LIMIT 500').all(`%${search}%`);
      else rows = db.prepare('SELECT * FROM questions ORDER BY year DESC, id DESC LIMIT 500').all();
      return json(res, 200, rows.map(cleanQuestion));
    }
    if (method === 'POST' && p === '/api/admin/questions') {
      const q = await readBody(req); const id = insertQuestion(q);
      return json(res, 201, { id });
    }
    const questionMatch = p.match(/^\/api\/admin\/questions\/(\d+)$/);
    if (questionMatch && method === 'PUT') {
      const q = validateQuestion(await readBody(req));
      const result = db.prepare(`UPDATE questions SET year=?,category=?,question=?,options_json=?,answer_json=?,source=?,page=?,question_number=?,images_json=? WHERE id=?`)
        .run(q.year,q.category,q.question,JSON.stringify(q.options),JSON.stringify(q.answer),q.source||'Saját kérdés',Number(q.page)||null,Number(q.questionNumber)||null,JSON.stringify(q.images||[]),Number(questionMatch[1]));
      if (!result.changes) return json(res, 404, { error: 'A kérdés nem található.' });
      return json(res, 200, { ok: true });
    }
    if (questionMatch && method === 'DELETE') {
      db.prepare('DELETE FROM questions WHERE id=?').run(Number(questionMatch[1]));
      return json(res, 200, { ok: true });
    }
    if (method === 'POST' && p === '/api/admin/tests') {
      const body = await readBody(req);
      const title = String(body.title || '').trim();
      if (title.length < 3) return json(res, 400, { error: 'Adj nevet a tesztnek.' });
      const year = Number(body.year) || null;
      const available = year ? db.prepare('SELECT id FROM questions WHERE year=? ORDER BY RANDOM()').all(year) : db.prepare('SELECT id FROM questions ORDER BY RANDOM()').all();
      const limit = Math.min(100, Math.max(1, Number(body.count) || available.length));
      const id = createTest(title, year, available.slice(0, limit).map(q => q.id));
      return json(res, 201, { id });
    }
    if (method === 'POST' && p === '/api/admin/import') {
      const body = await readBody(req);
      const items = Array.isArray(body) ? body : body.questions;
      if (!Array.isArray(items) || !items.length) return json(res, 400, { error: 'A fájlban nem találtam kérdéseket.' });
      const fileYear = Number(body.year) || null;
      const fileSource = String(body.title || 'Saját teszt').slice(0, 120);
      const validItems = items.map(q => validateQuestion({ ...q, year: Number(q.year) || fileYear, source: q.source || fileSource }));
      const ids = validItems.map(insertQuestion);
      const testId = createTest(fileSource, fileYear, ids);
      return json(res, 201, { id: testId, count: ids.length, title: fileSource });
    }
    if (method === 'GET' && p === '/api/admin/sources') return json(res, 200, JSON.parse(fs.readFileSync(path.join(ROOT,'data','sources.json'),'utf8')));
    if (method === 'GET' && p === '/api/admin/tests') return json(res, 200, testList());
    const testMatch = p.match(/^\/api\/admin\/tests\/(\d+)$/);
    if (method === 'DELETE' && testMatch) { db.prepare('DELETE FROM tests WHERE id=?').run(Number(testMatch[1])); return json(res, 200, { ok: true }); }
  }
  return json(res, 404, { error: 'Az útvonal nem található.' });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    let requested = decodeURIComponent(url.pathname);
    if (requested === '/') requested = '/index.html';
    const target = path.resolve(ROOT, 'public', `.${requested}`);
    if (!target.startsWith(path.resolve(ROOT, 'public') + path.sep) && target !== path.resolve(ROOT, 'public', 'index.html')) {
      return json(res, 403, { error: 'Nem érhető el.' });
    }
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) return json(res, 404, { error: 'A fájl nem található.' });
    res.writeHead(200, { 'Content-Type': mime[path.extname(target).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(target).pipe(res);
  } catch (error) {
    json(res, 400, { error: error.message || 'Ismeretlen hiba történt.' });
  }
});
server.listen(PORT, () => console.log(`OSZTV felkészítő: http://localhost:${PORT}`));

