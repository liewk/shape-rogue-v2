const http = require('http');
const fs = require('fs');
const path = require('path');

// ——— Config ———
const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || 'shaperoguadmin2026';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');

// Ensure data directory exists
fs.mkdirSync(DATA_DIR, { recursive: true });

// ——— CSV File Paths ———
const SESSIONS_CSV = path.join(DATA_DIR, 'sessions.csv');
const WAVES_CSV = path.join(DATA_DIR, 'waves.csv');
const SELECTIONS_CSV = path.join(DATA_DIR, 'selections.csv');
const RATINGS_CSV = path.join(DATA_DIR, 'ratings.csv');
const LEADERBOARD_CSV = path.join(DATA_DIR, 'leaderboard.csv');

// ——— CSV Headers ———
const SESSION_HEADERS = [
  'session_id','ip','start_time','end_time','outcome',
  'waves_reached','final_points','final_kills',
  'clicks','attacks','attack_hits',
  'damage_dealt_basic','damage_dealt_skill',
  'damage_taken','hp_recovered','min_hp',
  'skill_uses_lightning','skill_uses_earthquake','skill_uses_meteorite','skill_uses_thunder',
];

const WAVE_HEADERS = [
  'session_id','wave_number','start_time','end_time',
  'hp_at_start','hp_at_end','damage_taken',
  'damage_dealt_basic','damage_dealt_skill',
  'attacks','attack_hits','kills','points_earned',
  'cleared','skill_chosen','fun_rating','wants_continue',
  'skill_uses_lightning','skill_uses_earthquake','skill_uses_meteorite','skill_uses_thunder',
];

const SELECTION_HEADERS = [
  'session_id','seq','type','name','context_wave','context_points','time',
];

const RATING_HEADERS = [
  'session_id','wave','rating','wants_continue',
];

const LEADERBOARD_HEADERS = [
  'session_id','ip','username','high_score','wave','kills','timestamp',
];

// Write header row if file doesn't exist
function ensureCSV(filePath, headers) {
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, headers.join(',') + '\n');
  }
}
ensureCSV(SESSIONS_CSV, SESSION_HEADERS);
ensureCSV(WAVES_CSV, WAVE_HEADERS);
ensureCSV(SELECTIONS_CSV, SELECTION_HEADERS);
ensureCSV(RATINGS_CSV, RATING_HEADERS);
ensureCSV(LEADERBOARD_CSV, LEADERBOARD_HEADERS);

// ——— CSV Helpers ———
function escapeCSV(val) {
  if (val == null) return '';
  const s = String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

function appendRow(filePath, values) {
  const line = values.map(escapeCSV).join(',') + '\n';
  fs.appendFileSync(filePath, line);
}

// ——— Save Telemetry ———
function saveTelemetry(t) {
  // Session row
  appendRow(SESSIONS_CSV, [
    t.sessionId, t.ip, t.startTime, t.endTime, t.outcome,
    t.wavesReached, t.finalPoints, t.finalKills,
    t.clicks, t.attacks, t.attackHits,
    t.damageDealt?.basic || 0, t.damageDealt?.skill || 0,
    t.damageTaken, t.hpRecovered, t.minHp,
    t.skillUses?.lightning || 0, t.skillUses?.earthquake || 0,
    t.skillUses?.meteorite || 0, t.skillUses?.thunder || 0,
  ]);

  // Per-wave rows
  if (t.waveData) {
    for (const w of t.waveData) {
      appendRow(WAVES_CSV, [
        t.sessionId, w.waveNumber, w.startTime, w.endTime,
        w.hpAtStart, w.hpAtEnd, w.damageTaken,
        w.damageDealtBasic, w.damageDealtSkill,
        w.attacks, w.attackHits, w.kills, w.pointsEarned,
        w.cleared ? 1 : 0, w.skillChosen, w.funRating, w.wantsContinue || '',
        w.skillUses?.lightning || 0, w.skillUses?.earthquake || 0,
        w.skillUses?.meteorite || 0, w.skillUses?.thunder || 0,
      ]);
    }
  }

  // Selections (ordered)
  if (t.selections) {
    for (let i = 0; i < t.selections.length; i++) {
      const s = t.selections[i];
      appendRow(SELECTIONS_CSV, [
        t.sessionId, i + 1, s.type, s.name,
        s.wave || '', s.points || '', s.time,
      ]);
    }
  }

  // Fun ratings + continue responses (merge by wave)
  if (t.funRatings) {
    const contMap = {};
    if (t.continueResponses) {
      for (const c of t.continueResponses) contMap[c.wave] = c.wantsContinue;
    }
    for (const r of t.funRatings) {
      appendRow(RATINGS_CSV, [t.sessionId, r.wave, r.rating, contMap[r.wave] || '']);
    }
  }
}

// ——— Build long-format joined CSV ———
function buildLongCSV() {
  const sessions = parseCSV(SESSIONS_CSV);
  const waves = parseCSV(WAVES_CSV);

  if (sessions.length === 0) return null;

  const longHeaders = [
    ...SESSION_HEADERS.map(h => 'session_' + h),
    ...WAVE_HEADERS.filter(h => h !== 'session_id').map(h => 'wave_' + h),
  ];

  const rows = [];
  for (const s of sessions) {
    const sessionWaves = waves.filter(w => w.session_id === s.session_id);
    if (sessionWaves.length === 0) {
      const row = SESSION_HEADERS.map(h => s[h] || '');
      row.push(...WAVE_HEADERS.filter(h => h !== 'session_id').map(() => ''));
      rows.push(row);
    } else {
      for (const w of sessionWaves) {
        const row = SESSION_HEADERS.map(h => s[h] || '');
        row.push(...WAVE_HEADERS.filter(h => h !== 'session_id').map(h => w[h] || ''));
        rows.push(row);
      }
    }
  }

  return longHeaders.join(',') + '\n' + rows.map(r => r.map(escapeCSV).join(',')).join('\n');
}

// ——— Parse a CSV file into array of objects ———
function parseCSV(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const content = fs.readFileSync(filePath, 'utf8').trim();
  const lines = content.split('\n');
  if (lines.length < 2) return [];
  const headers = lines[0].split(',');
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const vals = parseCSVLine(lines[i]);
    if (vals.length === 0) continue;
    const obj = {};
    headers.forEach((h, idx) => { obj[h] = vals[idx] || ''; });
    rows.push(obj);
  }
  return rows;
}

function parseCSVLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') { current += '"'; i++; }
      else if (ch === '"') { inQuotes = false; }
      else { current += ch; }
    } else {
      if (ch === '"') { inQuotes = true; }
      else if (ch === ',') { result.push(current); current = ''; }
      else { current += ch; }
    }
  }
  result.push(current);
  return result;
}

// ——— MIME types ———
const MIME = {
  '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon',
};

// ——— HTTP Server ———
const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  const url = new URL(req.url, `http://${req.headers.host}`);

  // ——— GET /api/check-ip ———
  if (req.method === 'GET' && url.pathname === '/api/check-ip') {
    const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
    const seenFile = path.join(DATA_DIR, 'seen_ips.txt');
    let seenIps = [];
    try { seenIps = fs.readFileSync(seenFile, 'utf8').split('\n').filter(Boolean); } catch {}
    const firstTime = !seenIps.includes(ip);
    if (firstTime) {
      fs.appendFileSync(seenFile, ip + '\n');
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ firstTime, ip }));
    return;
  }

  // ——— POST /api/telemetry ———
  if (req.method === 'POST' && url.pathname === '/api/telemetry') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        if (!data.ip || data.ip === 'unknown') {
          data.ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
        }
        saveTelemetry(data);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // ——— POST /api/score ———
  if (req.method === 'POST' && url.pathname === '/api/score') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
        appendRow(LEADERBOARD_CSV, [
          data.sessionId || '', ip, data.username || 'Anonymous',
          data.points || 0, data.wave || 0, data.kills || 0,
          new Date().toISOString(),
        ]);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // ——— GET /api/leaderboard ———
  if (req.method === 'GET' && url.pathname === '/api/leaderboard') {
    const rows = parseCSV(LEADERBOARD_CSV);
    const sorted = rows.sort((a, b) => Number(b.high_score) - Number(a.high_score)).slice(0, 10);
    const lb = sorted.map(r => ({
      username: r.username, points: Number(r.high_score),
      wave: Number(r.wave), kills: Number(r.kills),
    }));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(lb));
    return;
  }

  // ——— Admin CSV Downloads ———
  const adminFiles = {
    '/admin/sessions': { file: SESSIONS_CSV, name: 'sessions.csv' },
    '/admin/waves': { file: WAVES_CSV, name: 'waves.csv' },
    '/admin/selections': { file: SELECTIONS_CSV, name: 'selections.csv' },
    '/admin/ratings': { file: RATINGS_CSV, name: 'ratings.csv' },
    '/admin/leaderboard': { file: LEADERBOARD_CSV, name: 'leaderboard.csv' },
  };

  if (req.method === 'GET' && adminFiles[url.pathname]) {
    if (url.searchParams.get('key') !== ADMIN_KEY) {
      res.writeHead(403); res.end('Forbidden'); return;
    }
    const { file, name } = adminFiles[url.pathname];
    const data = fs.readFileSync(file, 'utf8');
    res.writeHead(200, {
      'Content-Type': 'text/csv',
      'Content-Disposition': `attachment; filename="${name}"`,
    });
    res.end(data);
    return;
  }

  // ——— GET /admin/csv — long-format joined CSV ———
  if (req.method === 'GET' && url.pathname === '/admin/csv') {
    if (url.searchParams.get('key') !== ADMIN_KEY) {
      res.writeHead(403); res.end('Forbidden'); return;
    }
    const csv = buildLongCSV();
    if (!csv) { res.writeHead(200, {'Content-Type':'text/plain'}); res.end('No data yet'); return; }
    res.writeHead(200, {
      'Content-Type': 'text/csv',
      'Content-Disposition': 'attachment; filename="telemetry_full.csv"',
    });
    res.end(csv);
    return;
  }

  // ——— Static file serving ———
  let filePath = url.pathname === '/' ? '/game.html' : url.pathname;
  filePath = path.join(__dirname, filePath);

  if (!filePath.startsWith(__dirname)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404); res.end('Not found'); return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

server.listen(PORT, () => {
  console.log(`Shape Rogue server running on http://localhost:${PORT}`);
  console.log(`Admin endpoints (append ?key=${ADMIN_KEY}):`);
  console.log(`  GET /admin/sessions    — sessions CSV`);
  console.log(`  GET /admin/waves       — per-wave CSV`);
  console.log(`  GET /admin/selections  — selections CSV`);
  console.log(`  GET /admin/ratings     — fun ratings CSV`);
  console.log(`  GET /admin/leaderboard — leaderboard CSV`);
  console.log(`  GET /admin/csv         — long-format joined CSV`);
});
