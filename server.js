const express = require('express');
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');

const { ADMIN_PASSWORD, PORT = 3000 } = process.env;
if (!ADMIN_PASSWORD) throw new Error('Set ADMIN_PASSWORD in .env');

const FILE = path.join(__dirname, 'data.json');
let db = { records: [], settings: { lang: 'ar', autoSwitch: false, seconds: 60 } };
if (fs.existsSync(FILE)) db = JSON.parse(fs.readFileSync(FILE, 'utf8'));

// Write to a temp file first, so a crash can't leave half a data file
function save() {
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(db, null, 2));
  fs.renameSync(FILE + '.tmp', FILE);
}

// Never trust the browser: every record is cleaned and checked here
function clean(r = {}) {
  const text = v => String(v ?? '').trim();
  const rec = {
    name: text(r.name), team: text(r.team), project: text(r.project),
    type: text(r.type), collection: Number(r.collection), target: Number(r.target),
  };
  const ok = rec.name && rec.project && rec.collection >= 0 && rec.target > 0 &&
    Number.isFinite(rec.collection + rec.target);
  return ok ? rec : null;
}

function auth(req, res, next) {
  const [, token = ''] = (req.headers.authorization || '').split(' ');
  const decoded = Buffer.from(token, 'base64').toString();
  if (decoded === 'admin:' + ADMIN_PASSWORD) return next();
  res.set('WWW-Authenticate', 'Basic realm="admin"').status(401).send('Login required');
}

const app = express();
app.use(express.json({ limit: '5mb' }));
const page = name => (req, res) => res.sendFile(path.join(__dirname, 'public', name));

app.get('/dashboard', page('dashboard.html'));
app.get('/admin', auth, page('admin.html'));
app.get('/api/data', (req, res) => res.json(db));          // read only

app.post('/api/records', auth, (req, res) => {             // create
  const rec = clean(req.body);
  if (!rec) return res.sendStatus(400);
  db.records.push({ id: randomUUID(), ...rec });
  save(); res.sendStatus(201);
});
app.put('/api/records/:id', auth, (req, res) => {          // update
  const i = db.records.findIndex(r => r.id === req.params.id);
  const rec = clean(req.body);
  if (i < 0) return res.sendStatus(404);
  if (!rec) return res.sendStatus(400);
  db.records[i] = { id: req.params.id, ...rec };
  save(); res.sendStatus(204);
});
app.delete('/api/records/:id', auth, (req, res) => {       // delete
  db.records = db.records.filter(r => r.id !== req.params.id);
  save(); res.sendStatus(204);
});
app.post('/api/import', auth, (req, res) => {
  const rows = Array.isArray(req.body.rows) ? req.body.rows.map(clean) : [];
  if (!rows.length || rows.includes(null))
    return res.status(400).json({ row: rows.indexOf(null) + 2 }); // Excel row number
  const added = rows.map(r => ({ id: randomUUID(), ...r }));
  db.records = req.body.append ? db.records.concat(added) : added;
  save(); res.sendStatus(204);
});
app.put('/api/settings', auth, (req, res) => {
  const { lang, autoSwitch, seconds } = req.body;
  db.settings = {
    lang: lang === 'en' ? 'en' : 'ar',
    autoSwitch: Boolean(autoSwitch),
    seconds: Math.max(10, Number(seconds) || 60),
  };
  save(); res.sendStatus(204);
});

app.get('/admin.html', (req, res) => res.redirect('/admin'));
app.use(express.static(path.join(__dirname, 'public'), { index: false }));
app.listen(PORT, () => console.log(`http://localhost:${PORT}/dashboard and /admin`));
