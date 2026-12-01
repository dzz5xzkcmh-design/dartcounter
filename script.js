'use strict';
{
/* =========================================================
   Konstanten & Hilfsfunktionen
   ========================================================= */

// Reihenfolge der Felder im Uhrzeigersinn, oben beginnend
const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const COLORS = ['#ff5c47', '#4fb3ff', '#b48cff', '#f2c94c', '#5fd3a8', '#ff8fc7'];
const MODES = [['501', '501'], ['301', '301'], ['atc', 'Around the Clock'], ['hj', 'Hase & Jäger']];

const $ = s => document.querySelector(s);
const pc = i => COLORS[i % COLORS.length];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isX01 = m => m === '501' || m === '301';
const modeName = s => s.train ? trainName(s.train)
  : MODES.find(x => x[0] === s.mode)[1] + (isX01(s.mode) ? (s.DO ? ' · Double-Out' : ' · Single-Out') : '');
const trainName = t => t.kind === 'cot' ? 'Checkout-Training · ' + rangeName(t)
  : 'Doppel-Training · ' + (t.mode === 'all' ? 'alle Doppel' : lbl(2, t.seq[0]));
const startScore = mode => mode === '501' ? 501 : mode === '301' ? 301 : 0;

// Beschriftung eines Wurfs: m = Multiplikator (1–3), n = Zahl (0 = daneben, 25 = Bull)
const lbl = (m, n) => !n ? '–' : n === 25 ? (m === 2 ? 'Bull' : '25') : (m === 3 ? 'T' : m === 2 ? 'D' : '') + n;

// localStorage mit Absicherung
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* egal */ } }
};


/* =========================================================
   Checkout-Rechner (501/301)
   ========================================================= */

const THROWS = [];
for (let n = 1; n <= 20; n++) for (const m of [1, 2, 3]) THROWS.push({ m, n, v: m * n });
THROWS.push({ m: 1, n: 25, v: 25 }, { m: 2, n: 25, v: 50 });

// Je kleiner die Kosten, desto beliebter der Wurf
const setupCost = t => t.m === 3
  ? (t.n === 20 ? 0 : t.n === 19 ? .6 : t.n === 18 ? 1.2 : t.n >= 15 ? 1.6 : 3.6)   // kleine Triples: lieber Single
  : t.m === 1 ? (t.n === 25 ? 3.5 : t.n >= 16 ? 2.8 : 3) : (t.n === 25 ? 4.5 : 4.2);
const FINISH_PREF = { 20: 0, 16: 0, 8: .6, 10: .6, 12: .8, 18: 1, 4: 1.2, 6: 1.3, 14: 1.3, 2: 2.6, 1: 3, 25: 2.2 };   // D1/D2 ungern
const finishCost = (t, DO) => DO ? (FINISH_PREF[t.n] ?? 1.5) : (t.m === 1 ? 0 : t.m === 2 ? .5 : 1) + (t.n === 25 ? 1 : 0);

const ckCache = {};
function checkout(rem, darts, DO) {
  if (darts < 1 || rem < 1 || rem > (DO ? 170 : 180)) return null;
  const key = rem + '|' + darts + '|' + DO;
  if (key in ckCache) return ckCache[key];

  const finishers = THROWS.filter(t => !DO || t.m === 2);
  let best = null, bestCost = Infinity;

  // Erst mit 1 Dart suchen, dann 2, dann 3
  for (let d = 1; d <= darts && !best; d++) {
    const search = (left, path, cost) => {
      if (path.length === d - 1) {
        for (const f of finishers) {
          if (f.v === left) {
            const c = cost + finishCost(f, DO);
            if (c < bestCost) { bestCost = c; best = [...path, f]; }
          }
        }
        return;
      }
      for (const t of THROWS) if (t.v < left) search(left - t.v, [...path, t], cost + setupCost(t));
    };
    search(rem, [], 0);
  }
  // Stell-Darts sortieren: „große“ Triple zuerst (z. B. 121 = T20 · T15 · D8 statt T15 · T20 · D8)
  if (best && best.length > 2) best = [...best.slice(0, -1).sort((a, b) => setupCost(a) - setupCost(b)), best[best.length - 1]];
  return ckCache[key] = best;
}


// Wie viele Darts braucht man mindestens für diesen Rest? (Infinity = nicht checkbar)
function dartsNeeded(rest, DO = true) {
  for (let k = 1; k <= 3; k++) if (checkout(rest, k, DO)) return k;
  return Infinity;
}
const GOOD_LEAVES = [40, 32, 36, 16, 24, 20, 8, 12, 50];   // beliebte Reste vor dem Doppel

// Hinweis für den aktuellen Rest:
// – Finish mit den Darts dieser Aufnahme möglich → Checkout-Weg
// – sonst, wenn danach noch Darts kommen → worauf man sich stellen soll + Weg für die nächste Aufnahme
function finishHint(rem, left, DO, moreDarts) {
  const fmt = path => path.map(t => lbl(t.m, t.n)).join(' · ');
  const ck = left > 0 ? checkout(rem, left, DO) : null;
  if (ck) return { ck, hint: '<em>Checkout</em> ' + fmt(ck) };
  if (rem > (DO ? 170 : 180) + 60 * left || moreDarts <= 0) {
    return { ck: [], hint: moreDarts <= 0 && rem <= 170 ? '<em>Mit den restlichen Darts nicht mehr checkbar</em>' : '' };
  }
  // Besten Stell-Wurf suchen: danach möglichst wenige Darts zum Finish, gern ein beliebter Rest
  let best = null, bestScore = Infinity;
  for (const t of THROWS) {
    const rest = rem - t.v;
    if (rest < 2) continue;
    const need = dartsNeeded(rest, DO);
    if (need > Math.min(3, moreDarts)) continue;
    const g = GOOD_LEAVES.indexOf(rest);                       // je weiter vorne, desto beliebter
    const score = need * 10 + (g < 0 ? 4 : g * .3) + setupCost(t) * .5;
    if (score < bestScore) { bestScore = score; best = { t, rest }; }
  }
  if (!best) return { ck: [], hint: '' };
  const next = checkout(best.rest, 3, DO);
  return {
    ck: [best.t],
    hint: `<em>Stell dich:</em> ${lbl(best.t.m, best.t.n)} <em>→ Rest ${best.rest}</em>`
      + (next ? ` <em>· danach</em> ${fmt(next)}` : '')
  };
}


/* =========================================================
   Spiellogik
   ========================================================= */

let S = store.get('dart-state', null);   // aktueller Spielstand
// Spielstand aus einer älteren Version: Leg-Felder ergänzen
if (S && Array.isArray(S.p) && !S.legsToWin) {
  S.legsToWin = 1; S.leg = 1; S.format = 'ft'; S.legs = 1;
  S.p.forEach(q => { q.legs = q.legs | 0; });
}
if (S && Array.isArray(S.p)) S.p.forEach(q => { if (!q.hist) q.hist = []; });
let HIST = [];                            // für "Zurück"
const DEFAULT_CFG = {
  mode: '501', DO: true, hase: 0,
  opp: 'bot',               // 'bot' = gegen den Bot, 'human' = gegen Menschen
  humans: ['Tim', 'Spieler 2'],
  botAvg: 50,               // gewünschter 3-Dart-Average des Bots (25–100)
  format: 'ft',             // 'ft' = First to, 'bo' = Best of
  legs: 1,                  // First to N bzw. Best of N
  inputMode: 'single',      // 'single' = jeden Dart einzeln, 'sum' = nur die Summe der Aufnahme
  // Training
  tKind: 'cot',             // 'cot' = Checkout-Training, 'dbl' = Doppel-Training
  cotN: 10,                 // Anzahl Versuche
  cotDarts: 9,              // Darts pro Versuch
  cotRange: 'all',          // 'all', 'd1', 'd2', 'd3' (1-/2-/3-Dart-Finishes) oder 'custom'
  cotMin: 20, cotMax: 170,  // eigener Bereich
  dblMode: 'all',           // 'all' = alle Doppel der Reihe nach, 'one' = ein Doppel
  dblN: 16,                 // gewähltes Doppel
  dblDarts: 30              // Darts auf ein Doppel
};
let CFG = { ...DEFAULT_CFG, ...store.get('dart-cfg2', {}) };
if (!Array.isArray(CFG.humans)) CFG.humans = [...DEFAULT_CFG.humans];
CFG.botAvg = Math.min(100, Math.max(25, CFG.botAvg | 0 || 50));
if (CFG.format !== 'bo') CFG.format = 'ft';
CFG.legs = Math.max(1, CFG.legs | 0 || 1);

// Wie viele Legs braucht man zum Sieg?
const legsToWin = c => c.format === 'bo' ? Math.ceil(c.legs / 2) : c.legs;
const formatName = s => s.legsToWin > 1 ? (s.format === 'bo' ? 'Best of ' + s.legs : 'First to ' + s.legs) + ' · Leg ' + s.leg : '';

// Spielerliste aus der Auswahl bauen
function playersFromCfg(c) {
  const names = c.humans.map(n => String(n || '').trim().slice(0, 16));
  if (c.opp === 'bot') {
    return [{ name: names[0] || 'Du', bot: 0 }, { name: 'Bot', bot: c.botAvg }];
  }
  const list = names.map((n, i) => ({ name: n || 'Spieler ' + (i + 1), bot: 0 }));
  return c.mode === 'hj' ? list.slice(0, 2) : list;
}

// Around the Clock: nächstes Ziel (1–20, danach Bull)
const atcTarget = P => P.pos < 20 ? P.pos + 1 : 25;

// Hase & Jäger: Spieler 1 startet auf D20, Spieler 2 auf D3 (10 Felder weiter)
const hjTarget = (s, i) => {
  const P = s.p[i];
  if (i === s.hase && P.pos >= 20) return 25;      // Hase hat die Runde geschafft → Bull
  return ORDER[((i ? 10 : 0) + P.pos) % 20];
};

function newGame(cfg) {
  if (cfg.opp === 'train') return newTraining(cfg);
  const start = startScore(cfg.mode);
  const players = playersFromCfg(cfg);
  S = {
    mode: cfg.mode,
    DO: !!cfg.DO,
    hase: cfg.hase ? 1 : 0,
    p: players.map(x => ({
      name: String(x.name || '').trim().slice(0, 16) || 'Spieler',
      bot: x.bot | 0,   // 0 = Mensch, sonst Average des Bots
      rem: start, pos: 0, darts: 0, scored: 0, best: 0,
      legs: 0,      // gewonnene Legs
      ld: 0,        // Darts im aktuellen Leg
      hist: [],     // Aufnahmen im aktuellen Leg (Kreidetafel)
      form: x.bot ? botForm(x.bot) : 0   // Tagesform des Bots in diesem Leg
    })),
    format: cfg.format, legs: cfg.legs,
    legsToWin: legsToWin(cfg),
    leg: 1,       // aktuelles Leg
    cur: 0,       // wer ist dran
    turn: [],     // Würfe der aktuellen Aufnahme
    tr: start,    // Restpunkte zu Beginn der Aufnahme (für Bust)
    last: null,   // letzte Aufnahme
    win: -1,      // Index des Gewinners
    msg: null     // Einblender
  };
  HIST = [];
  lastHistLen = 0;
  commit();
}

const flash = t => { S.msg = { t, id: Math.random().toString(36).slice(2) }; };

function dart(m, n, pt) {   // pt = genauer Einschlagpunkt (nur beim Bot bekannt)
  if (!S || S.win >= 0) return;
  HIST.push(JSON.stringify(S));
  if (HIST.length > 300) HIST.shift();

  const i = S.cur, P = S.p[i];
  S.msg = null;
  const d = { m, n };
  // Einschlagpunkt für die Pfeil-Animation (auf 0,1 mm gerundet, damit der Spielstand klein bleibt)
  const aimed = S.mode === 'atc' ? { m: 1, n: atcTarget(P) } : S.mode === 'hj' ? { m: 2, n: hjTarget(S, i) }
    : S.train && S.train.kind === 'dbl' ? { m: 2, n: dblTarget() } : null;
  d.p = (pt || landingPoint(m, n, aimed)).map(v => Math.round(v * 10) / 10);
  S.turn.push(d);
  P.darts++;
  P.ld = (P.ld || 0) + 1;
  if (S.train) return trainDart(d, m, n);
  const value = n ? m * n : 0;

  if (isX01(S.mode)) {
    const rest = P.rem - value;
    const bust = rest < 0 || (S.DO && rest === 1) || (rest === 0 && S.DO && m !== 2);
    if (bust) { P.rem = S.tr; flash('Bust'); return endTurn(true); }
    P.rem = rest;
    if (rest === 0) {
      P.scored += S.tr; P.best = Math.max(P.best, S.tr);
      return legWon(i, S.tr + ' Checkout!', S.tr);
    }
  } else if (S.mode === 'atc') {
    const t = atcTarget(P);
    d.t = { m: 1, n: t, all: true };          // worauf geworfen wurde (für die Miss-Animation)
    d.ok = n === t;
    if (d.ok) {
      P.pos++;
      if (P.pos > 20) return legWon(i, P.name + ' gewinnt');
    }
  } else {
    d.t = { m: 2, n: hjTarget(S, i) };
    d.ok = m === 2 && n === d.t.n;
    if (d.ok) {
      P.pos++;
      const h = S.p[S.hase].pos, j = S.p[1 - S.hase].pos;
      if (i === S.hase && h > 20) return legWon(i, 'Hase entkommt!');
      if (i !== S.hase && j - 10 > h) return legWon(i, 'Jäger hat den Hasen!');
    }
  }

  if (S.turn.length >= 3) return endTurn(false);
  commit();
}

// Ein Leg ist gewonnen: Match vorbei – oder nächstes Leg starten
function legWon(i, text, sum = 0) {
  const P = S.p[i];
  P.legs++;
  pushVisit(P, sum, false);
  S.last = { pi: i, d: S.turn, sum, bust: false };
  if (P.legs >= S.legsToWin) {
    S.win = i;
    flash(S.legsToWin > 1 ? P.name + ' gewinnt das Match' : text);
    return commit();
  }
  // „Tim gewinnt“ → einfach „Leg für Tim“; sonst z. B. „121 Checkout!“ + „Leg für Tim“ darunter
  flash(text.includes(P.name) ? 'Leg für ' + P.name : text + '\nLeg für ' + P.name);
  // Nächstes Leg: alles zurücksetzen, Anwurf wechselt reihum
  S.leg++;
  const start = startScore(S.mode);
  S.p.forEach(q => { q.rem = start; q.pos = 0; q.ld = 0; q.hist = []; if (q.bot) q.form = botForm(q.bot); });
  S.turn = [];
  S.cur = (S.leg - 1) % S.p.length;
  S.tr = start;
  commit();
}

// Aufnahme für die Kreidetafel merken: bei 501/301 die Punkte, sonst Treffer/Fehlwürfe
function pushVisit(P, sum, bust) {
  if (!P.hist) P.hist = [];
  P.hist.push(isX01(S.mode) ? (bust ? 'B' : sum) : S.turn.map(d => d.ok ? 1 : 0).join(''));
}

function endTurn(bust, fixedSum) {
  const P = S.p[S.cur];
  const sum = bust ? 0 : fixedSum ?? S.turn.reduce((a, d) => a + (d.n ? d.m * d.n : 0), 0);
  if (isX01(S.mode)) {
    P.scored += sum;
    P.best = Math.max(P.best, sum);
    if (sum === 180) flash('180!');
    else if (sum >= 100) flash(String(sum));
  }
  pushVisit(P, sum, bust);
  S.last = { pi: S.cur, d: S.turn, sum, bust };
  S.turn = [];
  S.cur = (S.cur + 1) % S.p.length;
  S.tr = S.p[S.cur].rem;
  commit();
}

function undo() {
  if (!HIST.length) return;
  // Bot-Würfe mit zurücknehmen, bis wieder ein Mensch dran ist
  do { S = JSON.parse(HIST.pop()); } while (HIST.length && S.win < 0 && S.p[S.cur].bot);
  S.msg = null;
  commit();
}

function handle(a) {
  if (a.t === 'dart') {
    let m = a.m | 0, n = a.n | 0;
    if (n === 0) m = 1;
    if (n === 25 && m === 3) return;
    if (!S || S.p[S.cur].bot) return;
    dart(m, n);
  } else if (a.t === 'sum') {
    if (!S || S.p[S.cur].bot) return false;
    return sumVisit(a.v | 0);
  } else if (a.t === 'undo') undo();
}

/* ---------- Eingabe als Summe (z. B. 91 statt T20 · 19 · D16) ---------- */

// Diese Summen kann man mit 3 Darts nicht werfen
const IMPOSSIBLE = [163, 166, 169, 172, 173, 175, 176, 178, 179];

// Fragt nach einem Checkout, mit wie vielen Darts gecheckt wurde (für den richtigen Average)
function askDarts(min, max, done) {
  if (min >= max) return done(max);
  const box = $('#ckq');
  box.querySelectorAll('[data-d]').forEach(b => { b.disabled = +b.dataset.d < min || +b.dataset.d > max; });
  box.hidden = false;
  box.querySelector(`[data-d="${min}"]`).focus();
  box.onclick = e => {
    const b = e.target.closest('[data-d]');
    if (!b || b.disabled) return;
    box.hidden = true;
    done(+b.dataset.d);
  };
}
document.addEventListener('keydown', e => {
  const box = $('#ckq');
  if (box.hidden) return;
  const b = box.querySelector(`[data-d="${e.key}"]`);
  if (b && !b.disabled) { e.preventDefault(); b.click(); }
});

function sumVisit(v) {
  if (!S || S.win >= 0 || S.turn.length || v < 0 || v > 180 || IMPOSSIBLE.includes(v)) return false;
  if (S.train) return trainSum(v);
  const P = S.p[S.cur], rest = P.rem - v;
  const min = dartsNeeded(v, S.DO);
  if (rest === 0 && min === Infinity) return false;            // z. B. 169 lässt sich nicht auschecken

  const apply = darts => {
    HIST.push(JSON.stringify(S));
    S.msg = null;
    P.darts += darts;
    P.ld = (P.ld || 0) + darts;
    if (rest < 0 || (S.DO && rest === 1)) { flash('Bust'); return endTurn(true); }
    P.rem = rest;
    if (rest === 0) {
      P.scored += S.tr; P.best = Math.max(P.best, S.tr);
      return legWon(S.cur, v + ' Checkout!', v);
    }
    endTurn(false, v);
  };
  if (rest === 0) askDarts(min, 3, apply); else apply(3);
  return true;
}

function trainSum(v) {
  const T = S.train, P = S.p[0], rest = P.rem - v;
  const left = Math.min(3, T.dartsPer - T.used);
  if (rest === 0 && dartsNeeded(v) > left) return false;
  const save = () => { HIST.push(JSON.stringify(S)); S.msg = null; };
  if (rest === 0) {
    askDarts(dartsNeeded(v), left, n => { save(); T.used += n; P.darts += n; attemptDone(true); });
    return true;
  }
  save();
  T.used += left;
  P.darts += left;
  if (rest < 0 || rest === 1) { P.rem = S.tr; flash('Bust'); }
  else P.rem = rest;
  if (T.used >= T.dartsPer) attemptDone(false); else turnOver();
  return true;
}



/* =========================================================
   Training: Checkout-Training & Doppel-Training
   ========================================================= */

const DBL_ALL = [...Array.from({ length: 20 }, (_, k) => k + 1), 25];   // D1 … D20, Bull

// Alle Reste, die zum gewählten Bereich passen (nur checkbare Zahlen, also keine „Bogeys“ wie 169)
function checkoutPool(range, lo, hi) {
  const pool = [];
  for (let r = 2; r <= 170; r++) {
    const need = dartsNeeded(r);
    if (need === Infinity) continue;
    if (range === 'all' && r >= 20) pool.push(r);
    else if (range === 'd1' && need === 1) pool.push(r);
    else if (range === 'd2' && need === 2 && r >= 20) pool.push(r);
    else if (range === 'd3' && need === 3) pool.push(r);
    else if (range === 'custom' && r >= lo && r <= hi) pool.push(r);
  }
  return pool;
}
const RANGES = [['all', 'Alle · 20–170'], ['d1', '1-Dart · Doppel'], ['d2', '2-Dart-Finishes'], ['d3', '3-Dart-Finishes'], ['custom', 'Eigener Bereich']];
const rangeName = t => t.range === 'custom' ? `${t.lo}–${t.hi}` : RANGES.find(r => r[0] === t.range)[1];

function randomCheckout() {
  const pool = S.train.pool;
  let r;
  do r = pool[Math.floor(Math.random() * pool.length)];
  while (pool.length > 1 && r === S.train.start);   // nicht zweimal hintereinander dieselbe Zahl
  return r;
}

// Schlüssel, unter dem Bestwerte gespeichert werden – je Übung und Einstellung
const trainKey = t => t.kind === 'cot' ? `cot-${t.total}-${t.dartsPer}-${t.range === 'custom' ? t.lo + '-' + t.hi : t.range}`
  : t.mode === 'all' ? 'dbl-all' : `dbl-${t.seq[0]}-${t.total}`;
const trainStore = () => store.get('dart-train', {});

function newTraining(cfg) {
  const name = String(cfg.humans[0] || '').trim().slice(0, 16) || 'Du';
  const T = cfg.tKind === 'cot'
    ? { kind: 'cot', total: cfg.cotN, dartsPer: cfg.cotDarts, i: 0, used: 0, ok: 0, okDarts: 0, start: 0, log: [],
        range: cfg.cotRange, lo: cfg.cotMin, hi: cfg.cotMax, pool: checkoutPool(cfg.cotRange, cfg.cotMin, cfg.cotMax) }
    : { kind: 'dbl', mode: cfg.dblMode, seq: cfg.dblMode === 'all' ? DBL_ALL : [cfg.dblN],
        total: cfg.dblMode === 'all' ? DBL_ALL.length * 3 : cfg.dblDarts, idx: 0, used: 0, hits: 0, stat: {} };
  S = {
    mode: 'train', train: T, DO: true, hase: 0,
    p: [{ name, bot: 0, rem: 0, pos: 0, darts: 0, scored: 0, best: 0, legs: 0 }],
    format: 'ft', legs: 1, legsToWin: 1, leg: 1,
    cur: 0, turn: [], tr: 0, last: null, win: -1, msg: null, result: null
  };
  if (T.kind === 'cot') newAttempt();
  HIST = [];
  lastHistLen = 0;
  commit();
}

function newAttempt() {
  const T = S.train;
  T.start = randomCheckout();
  T.used = 0;
  S.p[0].rem = T.start;
  S.tr = T.start;
}

const dblTarget = () => S.train.seq[S.train.mode === 'all' ? S.train.idx : 0];

// Aufnahme vorbei (3 Darts), Spieler bleibt derselbe
function turnOver() {
  S.last = { pi: 0, d: S.turn, sum: 0, bust: false };
  S.turn = [];
  S.tr = S.p[0].rem;
  commit();
}

function trainDart(d, m, n) {
  const T = S.train, P = S.p[0];

  if (T.kind === 'cot') {
    T.used++;
    const rest = P.rem - (n ? m * n : 0);
    if (rest < 0 || rest === 1 || (rest === 0 && m !== 2)) {          // Bust: Aufnahme ist vorbei
      P.rem = S.tr;
      T.used += 3 - S.turn.length;
      flash('Bust');
      return T.used >= T.dartsPer ? attemptDone(false) : turnOver();
    }
    P.rem = rest;
    if (rest === 0) return attemptDone(true);
    if (T.used >= T.dartsPer) return attemptDone(false);
    return S.turn.length >= 3 ? turnOver() : commit();
  }

  // Doppel-Training
  const t = dblTarget();
  d.t = { m: 2, n: t };
  d.ok = m === 2 && n === t;
  const st = T.stat[t] || (T.stat[t] = [0, 0]);   // [Treffer, Darts] je Doppel
  st[1]++;
  if (d.ok) { st[0]++; T.hits++; }
  T.used++;
  if (T.used >= T.total) return finishTraining();
  if (S.turn.length >= 3) {
    if (T.mode === 'all') T.idx++;                 // nach 3 Darts zum nächsten Doppel
    return turnOver();
  }
  commit();
}

function attemptDone(ok) {
  const T = S.train;
  T.log.push({ start: T.start, ok, darts: Math.min(T.used, T.dartsPer) });
  if (ok) { T.ok++; T.okDarts += T.used; flash(T.start + ' gecheckt!'); }
  else flash('Nicht geschafft\nRest war ' + T.start);
  S.last = { pi: 0, d: S.turn, sum: 0, bust: false };
  S.turn = [];
  T.i++;
  if (T.i >= T.total) return finishTraining();
  newAttempt();
  commit();
}

// Training beendet: Ergebnis berechnen und Bestwert speichern
function finishTraining() {
  const T = S.train;
  const quote = T.kind === 'cot' ? T.ok / T.total : T.hits / T.used;
  const all = trainStore(), key = trainKey(T);
  const rec = all[key] || { best: null, history: [] };
  const isBest = rec.best === null || quote > rec.best;
  if (isBest) rec.best = quote;
  rec.history = [...rec.history, Math.round(quote * 1000) / 1000].slice(-10);
  all[key] = rec;
  store.set('dart-train', all);

  S.result = { quote, isBest, best: rec.best, history: rec.history };
  if (S.turn.length) { S.last = { pi: 0, d: S.turn, sum: 0, bust: false }; S.turn = []; }
  S.win = 0;
  flash(isBest ? 'Neuer Bestwert!' : 'Training beendet');
  commit();
}

const pct = q => Math.round(q * 100) + ' %';

// Anzeige während des Trainings
function trainView() {
  const T = S.train, P = S.p[0];
  const o = { big: '', hint: '', ck: [], targets: [], quick: null, path: null, done: [], next: null, info: '' };
  if (T.kind === 'cot') {
    o.big = P.rem;
    const left = Math.min(3 - S.turn.length, T.dartsPer - T.used);
    if (S.win < 0) {
      const h = finishHint(P.rem, left, true, T.dartsPer - T.used - left);
      o.ck = h.ck; o.hint = h.hint;
    }
    o.info = `Versuch <b>${Math.min(T.i + 1, T.total)}</b> von ${T.total} · noch <b>${T.dartsPer - T.used}</b> Darts · <b>${T.ok}</b> geschafft`;
    return o;
  }
  const t = dblTarget();
  o.big = lbl(2, t);
  o.hint = '<em>Ziel:</em> ' + (t === 25 ? 'Bull' : 'Doppel ' + t);
  o.targets = [{ m: 2, n: t, c: pc(0) }];
  o.quick = { m: 2, n: t };
  o.info = `<b>${T.hits}</b> Treffer aus ${T.used} Darts` + (T.used ? ` · <b>${pct(T.hits / T.used)}</b>` : '')
    + (T.mode === 'one' ? ` · noch <b>${T.total - T.used}</b> Darts` : '');
  if (T.mode === 'all') {
    o.done = T.seq.slice(0, T.idx).map(n => ({ m: 2, n }));
    o.path = T.seq.map((n, k) => ({
      lbl: lbl(2, n),
      st: k < T.idx ? (T.stat[n] && T.stat[n][0] ? 'got' : 'done') : k === T.idx ? 'cur' : k === T.idx + 1 ? 'next' : ''
    }));
  }
  return o;
}

// Ergebnis-Ansicht nach dem Training
function trainResultHTML() {
  const T = S.train, R = S.result;
  const main = T.kind === 'cot' ? `${T.ok} von ${T.total}` : pct(R.quote);
  const sub = T.kind === 'cot'
    ? `Checkout-Quote <b>${pct(R.quote)}</b>` + (T.ok ? ` · Ø ${(T.okDarts / T.ok).toFixed(1)} Darts pro Checkout` : '')
    : `${T.hits} Treffer aus ${T.used} Darts`;
  const hist = R.history.length > 1
    ? `<div class="hist">${R.history.map((q, k) => `<span title="${pct(q)}"><i style="height:${Math.max(4, q * 100)}%" class="${k === R.history.length - 1 ? 'now' : ''}"></i></span>`).join('')}</div>
       <div class="lab">Letzte ${R.history.length} Ergebnisse</div>` : '';
  // Doppel-Training „alle“: welche Doppel liefen gut?
  const per = T.kind === 'dbl' && T.mode === 'all'
    ? `<div class="lab">Treffer je Doppel</div><div class="path">${T.seq.map(n => {
        const st = T.stat[n] || [0, 0];
        return `<span class="${st[0] ? 'got' : 'done'}" title="${st[0]} von ${st[1]}">${lbl(2, n)} · ${st[0]}</span>`;
      }).join('')}</div>` : '';
  return `<div class="who">Training beendet</div>
    <div class="big win">${main}</div>
    <p class="note">${sub}</p>
    <p class="note">${R.isBest ? '<span class="tag best">Neuer Bestwert</span>' : `Bestwert: <b>${pct(R.best)}</b>`}</p>
    ${hist}${per}
    <div class="acts"><button class="pri" data-a="again">Nochmal</button><button data-a="toStart">Zum Start</button></div>`;
}

/* =========================================================
   Bot: zielt auf ein Feld und streut zufällig
   ========================================================= */

// Per Simulation kalibriert: gewünschter Spiel-Average (501, Double-Out) → Streuung in mm
// (berücksichtigt schon, dass das Auschecken den Schnitt drückt)
const AVG_TO_SPREAD = [[25, 30], [30, 25], [35, 22], [40, 19.7], [45, 17], [50, 15.4], [55, 13.9], [60, 12.8],
  [65, 11.5], [70, 10.6], [75, 9.6], [80, 8.9], [85, 7.9], [90, 7.2], [95, 6.5], [100, 5.9]];
// Streuung (mm) → Trefferquote pro Dart auf ein Doppel in %
const RATE_TO_SPREAD = [[2.6, 50], [3.9, 40], [5, 35], [6.4, 30], [8.5, 26], [10.8, 22], [15.1, 18], [19.5, 15],
  [25.4, 12], [30.6, 10], [34.2, 9], [38.3, 8], [43, 7], [49.7, 6]];

// Lineare Interpolation in einer Tabelle [[x, y], …]
function interp(table, x) {
  if (x <= table[0][0]) return table[0][1];
  for (let k = 1; k < table.length; k++) {
    const [x1, y1] = table[k - 1], [x2, y2] = table[k];
    if (x <= x2) return y1 + (y2 - y1) * (x - x1) / (x2 - x1);
  }
  return table[table.length - 1][1];
}

// Checkout-Quote (Treffer pro Dart aufs Doppel) steigt mit dem Average – grob wie bei echten Spielern
const doubleRate = avg => Math.min(45, Math.max(2.6, 4 + (avg - 25) * 0.48));

// ---- Tagesform: jedes Leg spielt der Bot etwas anders ----
// Meist nahe am eingestellten Average, höchstens ±15 daneben.
// Zuschlag per Simulation ermittelt, damit das typische Leg genau beim eingestellten Wert landet.
const FORM_OFFSET = [[25, -2], [30, 1], [35, 3], [65, 4], [70, 5], [75, 6], [80, 7.5], [85, 8], [90, 10], [95, 11], [100, 12]];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function botForm(avg) {
  const day = clamp(avg + gauss() * 6, avg - 15, avg + 15);
  return day + interp(FORM_OFFSET, avg);
}

// Streuung für den nächsten Wurf.
// Bei 501/301 gleicht der Bot im Leg aus: liegt sein bisheriger Leg-Average über der Tagesform,
// wirft er ungenauer – liegt er darunter, genauer. So bleibt das Leg im Bereich ±15.
function botSpread(P, onDouble) {
  const form = P.form || P.bot;
  let eff = form, effD = form;
  if (isX01(S.mode) && P.ld >= 6) {
    const running = (startScore(S.mode) - P.rem) / P.ld * 3;
    eff = clamp(form + 3 * (form - running), 20, 115);
    effD = clamp(form + 4 * (form - running), 15, 130);
  }
  if (onDouble) return interp(RATE_TO_SPREAD, Math.min(70, Math.max(2.6, 4 + (effD - 25) * 0.48)));
  return eff > 100 ? 5.9 * 100 / eff : interp(AVG_TO_SPREAD, eff);
}
const botLabel = avg => 'Bot · Ø ' + avg;

const gauss = () => {
  let u = 0, v = 0;
  while (!u) u = Math.random();
  while (!v) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

// Zielpunkt eines Feldes in mm (Mittelpunkt = 0,0)
function aimPoint(m, n) {
  if (n === 25) return [0, 0];
  const a = (-90 + ORDER.indexOf(n) * 18) * Math.PI / 180;
  const r = m === 3 ? 103 : m === 2 ? 166 : 135;
  return [r * Math.cos(a), r * Math.sin(a)];
}

// Zufälliger Punkt innerhalb eines Feldes – dort steckt der Pfeil bei manueller Eingabe
const rnd = (a, b) => a + Math.random() * (b - a);
function landingPoint(m, n, aimed) {
  const polar = (r, deg) => [r * Math.cos(deg * Math.PI / 180), r * Math.sin(deg * Math.PI / 180)];
  const angleOf = k => -90 + ORDER.indexOf(k) * 18;

  if (!n) {
    // Miss bei Around the Clock / Hase & Jäger: knapp neben dem Ziel einschlagen
    if (aimed && aimed.n !== 25) {
      const r = aimed.m === 2 ? rnd(150, 176) : rnd(40, 158);
      return polar(r, angleOf(aimed.n) + (Math.random() < .5 ? -1 : 1) * rnd(11, 22));
    }
    if (aimed) return polar(rnd(20, 40), rnd(0, 360));   // Bull verfehlt
    return polar(rnd(173, 182), rnd(0, 360));            // 501/301: neben die Scheibe
  }
  if (n === 25) return polar(m === 2 ? rnd(0, 5) : rnd(8.5, 14.5), rnd(0, 360));
  const r = m === 3 ? rnd(100.5, 105.5) : m === 2 ? rnd(163.5, 168.5)
    : (Math.random() < .5 ? rnd(25, 95) : rnd(112, 158));
  return polar(r, angleOf(n) + rnd(-6.5, 6.5));
}

// Welches Feld liegt an Punkt x,y? (echte Scheibenmaße in mm)
function fieldAt(x, y) {
  const r = Math.hypot(x, y);
  if (r <= 6.35) return [2, 25];
  if (r <= 15.9) return [1, 25];
  if (r > 170) return [1, 0];
  const i = ((Math.round((Math.atan2(y, x) * 180 / Math.PI + 90) / 18) % 20) + 20) % 20;
  return [r >= 162 ? 2 : (r >= 99 && r <= 107) ? 3 : 1, ORDER[i]];
}

function botAim() {
  const P = S.p[S.cur];
  if (S.mode === 'atc') return { m: 1, n: atcTarget(P) };
  if (S.mode === 'hj') return { m: 2, n: hjTarget(S, S.cur) };

  const ck = checkout(P.rem, 3 - S.turn.length, S.DO);
  if (ck) return ck[0];
  if (!S.DO || P.rem >= 100) return { m: 3, n: 20 };

  // Auf ein gutes Doppel stellen
  for (const g of [40, 32, 36, 24, 16, 20, 8, 12, 28, 38, 34, 30, 26, 22, 18, 14, 10, 6, 4, 2]) {
    const s = P.rem - g;
    if (s >= 1 && s <= 20) return { m: 1, n: s };
    if (s > 0 && s % 3 === 0 && s / 3 <= 20) return { m: 3, n: s / 3 };
  }
  return P.rem - 60 >= 2 ? { m: 3, n: 20 } : { m: 1, n: Math.max(1, Math.min(20, P.rem - 2)) };
}

let botTimer = null;
function scheduleBot() {
  clearTimeout(botTimer);
  if (!S || S.win >= 0 || !S.p[S.cur].bot) return;
  botTimer = setTimeout(() => {
    if (!S || S.win >= 0 || !S.p[S.cur].bot) return;
    const aim = botAim();
    const [x, y] = aimPoint(aim.m, aim.n);
    const sd = botSpread(S.p[S.cur], aim.m === 2 || aim.n === 25);
    const px = x + gauss() * sd, py = y + gauss() * sd;
    const [m, n] = fieldAt(px, py);
    dart(m, n, [px, py]);
  }, S.turn.length ? 950 : 1500);
}


/* =========================================================
   Dartscheibe (SVG)
   ========================================================= */

const SEG = {};  // Schlüssel → <path>-Element
const PATHS = {}; // Schlüssel → Pfad-Daten (für Umrandungen)
const TXT = {};   // Zahl → <text>-Element am Rand

// Welche Segmente gehören zu einem Wurf? all = alle Ringe einer Zahl
const segKeys = (m, n, all) => !n ? []
  : n === 25 ? (all ? ['B25', 'B50'] : m === 2 ? ['B50'] : ['B25'])
  : all ? ['S1-' + n, 'S2-' + n, 'T-' + n, 'D-' + n]
  : m === 1 ? ['S1-' + n, 'S2-' + n] : m === 2 ? ['D-' + n] : ['T-' + n];

function buildBoard() {
  const R = Math.PI / 180;
  const pt = (r, a) => `${(r * Math.cos(a * R)).toFixed(2)} ${(r * Math.sin(a * R)).toFixed(2)}`;
  const arc = (r1, r2, a1, a2) => `M${pt(r1, a1)}L${pt(r2, a1)}A${r2} ${r2} 0 0 1 ${pt(r2, a2)}L${pt(r1, a2)}A${r1} ${r1} 0 0 0 ${pt(r1, a1)}Z`;
  const circle = r => `M${r} 0A${r} ${r} 0 1 1 ${-r} 0A${r} ${r} 0 1 1 ${r} 0Z`;

  let h = '<defs><filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>';
  h += '<circle r="200" fill="#121316"/>';

  ORDER.forEach((n, i) => {
    const c = -90 + i * 18;
    const base = i % 2 ? '#2b2f35' : '#1c1f23';
    const ring = i % 2 ? '#2f5a48' : '#7a3434';
    const rings = [['S1', 15.9, 99, base], ['T', 99, 107, ring], ['S2', 107, 162, base], ['D', 162, 170, ring]];
    for (const [k, r1, r2, fill] of rings) {
      const d = arc(r1, r2, c - 9, c + 9);
      PATHS[k + '-' + n] = d;
      h += `<path class="seg" data-k="${k}-${n}" d="${d}" fill="${fill}"/>`;
    }
    h += `<text data-n="${n}" x="${(186 * Math.cos(c * R)).toFixed(1)}" y="${(186 * Math.sin(c * R)).toFixed(1)}">${n}</text>`;
  });

  PATHS.B25 = circle(15.9);
  PATHS.B50 = circle(6.35);
  h += `<path class="seg" data-k="B25" d="${PATHS.B25}" fill="#2f5a48"/>`;
  h += `<path class="seg" data-k="B50" d="${PATHS.B50}" fill="#7a3434"/>`;
  h += '<g id="ov"></g>';

  $('#board').innerHTML = h;
  document.querySelectorAll('#board .seg').forEach(e => { SEG[e.dataset.k] = e; });
  document.querySelectorAll('#board text').forEach(e => { TXT[e.dataset.n] = e; });
}

let lastHistLen = 0;
const TARGET_RED = '#ff4d4d';   // Umrandung des Zielfelds

// Ein steckender Pfeil, Spitze bei 0,0 (alle anderen Punkte rechts/unterhalb → Spitze = Drehpunkt)
const DART_SVG = `
  <path class="shadow" d="M3 2 L19 29"/>
  <path class="barrel" d="M0 0 L8 13"/>
  <path class="shaft" d="M8 13 L15 24"/>
  <path class="flight" d="M15 24 L26 21 L25 33 L12 32 Z"/>`;
function paintBoard(v, isNew) {
  const c = pc(S.cur);
  let o = '';
  const fill = (m, n, all, cls, color) => segKeys(m, n, all).forEach(k => {
    o += `<path class="${cls}" d="${PATHS[k]}" style="--c:${color}"/>`;
  });

  // 1. Schon erledigte Felder (Around the Clock / Hase & Jäger) ganz leicht eingefärbt
  if (S.win < 0) v.done.forEach(f => fill(f.m, f.n, f.all, 'done', c));

  // 2. Treffer: aktuelle Aufnahme deutlich, sonst die letzte Aufnahme schwach
  const now = S.turn.length > 0;
  const shown = now ? { d: S.turn, pi: S.cur } : S.last;
  if (shown) {
    shown.d.forEach((d, k) => {
      if (d.ok === false) return;               // Fehlwürfe nicht auf der Scheibe einfärben
      const pop = isNew && k === shown.d.length - 1 ? ' pop' : '';
      fill(d.m, d.n, false, 'hit' + (now || S.win >= 0 ? '' : ' old') + pop, pc(shown.pi));
    });
  }

  // Miss-Animation: Zielfeld blinkt rot, „Miss“ steigt auf
  const newest = shown && shown.d[shown.d.length - 1];
  let missTxt = '';
  if (isNew && newest && newest.ok === false && newest.t) {
    const t = newest.t;
    fill(t.m, t.n, t.all, 'missfx', '#ff5c5c');
    let x = 0, y = -34;
    if (t.n !== 25) {
      const a = (-90 + ORDER.indexOf(t.n) * 18) * Math.PI / 180, r = t.m === 2 ? 140 : 128;
      x = r * Math.cos(a); y = r * Math.sin(a);
    }
    missTxt = `<text class="misst" x="${x.toFixed(1)}" y="${y.toFixed(1)}">Miss</text>`;
  }

  // 3. Nur das Feld, das der aktuelle Spieler treffen muss, rot umrandet; Checkout-Weg gestrichelt weiß
  if (S.win < 0) {
    v.targets.filter(t => t.c === c).forEach(t => fill(t.m, t.n, t.all, 'tg', TARGET_RED));
    v.ck.forEach(t => fill(t.m, t.n, false, 'ck', '#fff'));
  }
  // 4. Pfeile: stecken an ihrer Einschlagstelle, der neueste fliegt herein
  let arrows = '';
  if (shown) {
    shown.d.forEach((d, k) => {
      if (!d.p) return;
      const fly = isNew && k === shown.d.length - 1 ? ' fly' : '';
      arrows += `<g transform="translate(${d.p[0]} ${d.p[1]})"><g class="dart${fly}" style="--c:${pc(shown.pi)}">${DART_SVG}</g></g>`;
    });
  }
  $('#ov').innerHTML = o + arrows + missTxt;

  // Zahlen am Rand: erledigt = blass, Ziel = in Spielerfarbe
  for (const n in TXT) {
    const t = TXT[n];
    t.classList.toggle('done', S.win < 0 && v.done.some(f => f.n === +n));
    t.classList.toggle('cur', S.win < 0 && v.targets.some(f => f.n === +n && f.c === c));
    t.style.fill = t.classList.contains('cur') ? TARGET_RED : '';
  }
}


/* =========================================================
   Anzeige
   ========================================================= */

// Was für den aktuellen Spieler angezeigt wird
function view() {
  if (S.train) return trainView();
  const i = S.cur, P = S.p[i];
  const o = { big: '', hint: '', ck: [], targets: [], quick: null, path: null, done: [], next: null };

  if (isX01(S.mode)) {
    o.big = P.rem;
    // Hinweis nur in Finish-Nähe – oder wenn in dieser Aufnahme schon geworfen wurde
    if (S.win < 0 && (P.rem <= (S.DO ? 170 : 180) || (S.turn.length > 0 && P.rem <= 290))) {
      const h = finishHint(P.rem, 3 - S.turn.length, S.DO, Infinity);
      o.ck = h.ck; o.hint = h.hint;
    }
    return o;
  }

  // Reihenfolge der Ziele für den aktuellen Spieler
  let seq, at;
  if (S.mode === 'atc') {
    seq = Array.from({ length: 20 }, (_, k) => ({ m: 1, n: k + 1, all: true }));
    seq.push({ m: 1, n: 25, all: true });
    at = P.pos;
    const t = atcTarget(P);
    o.big = t === 25 ? 'Bull' : t;
    o.hint = t === 25 ? '<em>Letztes Ziel:</em> 25 oder Bull' : '<em>Ziel:</em> jedes Feld der ' + t;
    o.targets = [{ n: t, all: true, c: pc(i) }];
    o.quick = { m: 1, n: t };
  } else {
    const start = i ? 10 : 0;
    seq = Array.from({ length: 20 }, (_, k) => ({ m: 2, n: ORDER[(start + k) % 20] }));
    if (i === S.hase) { seq.push({ m: 2, n: 25 }); at = P.pos; }
    else at = P.pos % 20;                       // Jäger läuft notfalls mehrere Runden
    const t = hjTarget(S, i);
    o.big = lbl(2, t);
    S.p.forEach((_, k) => o.targets.push({ m: 2, n: hjTarget(S, k), c: pc(k) }));
    const h = S.p[S.hase].pos, j = S.p[1 - S.hase].pos;
    o.hint = `<em>Hase:</em> noch ${Math.max(0, 21 - h)} bis zur Flucht · <em>Jäger:</em> ${Math.max(0, h + 11 - j)} zum Überholen`;
    o.quick = { m: 2, n: t };
  }

  o.done = seq.slice(0, at);
  o.next = seq[at + 1] || null;
  o.path = seq.map((f, k) => ({
    lbl: S.mode === 'atc' ? (f.n === 25 ? 'Bull' : f.n) : lbl(f.m, f.n),
    st: k < at ? 'done' : k === at ? 'cur' : k === at + 1 ? 'next' : ''
  }));
  return o;
}

let shownMsg = null;

// Kreidetafel: pro Spieler eine Spalte – oben der Rest, darunter die geworfenen Aufnahmen (neueste oben)
function scoreboardHTML() {
  const cols = S.p.map((q, k) => {
    let rest, meta;
    if (isX01(S.mode)) {
      rest = q.rem;
      meta = q.darts ? 'Ø ' + (q.scored / q.darts * 3).toFixed(1) : 'Ø –';
    } else if (S.mode === 'atc') {
      rest = q.pos > 20 ? '✓' : (atcTarget(q) === 25 ? 'Bull' : atcTarget(q));
      meta = Math.min(q.pos, 21) + ' von 21';
    } else {
      rest = lbl(2, hjTarget(S, k));
      meta = k === S.hase ? 'Hase' : 'Jäger';
    }
    if (q.bot) meta += ' · Bot Ø ' + q.bot;
    const visits = (q.hist || []).slice().reverse().slice(0, 8).map((h, j) => {
      const cls = j === 0 ? ' class="new"' : '';
      if (h === 'B') return `<li${cls}><span class="bust">Bust</span></li>`;
      if (typeof h === 'string') return `<li${cls}>${[...h].map(x => `<i class="${x === '1' ? 'y' : 'n'}"></i>`).join('')}</li>`;
      return `<li${cls}>${h}</li>`;
    }).join('');
    const legs = S.legsToWin > 1 ? `<span class="lg" title="Gewonnene Legs">${q.legs}</span>` : '';
    return `<div class="col${k === S.cur ? ' on' : ''}" style="--c:${pc(k)}">
      <div class="ch"><i></i><span class="nm">${esc(q.name)}</span>${legs}</div>
      <div class="rest">${esc(rest)}</div>
      <div class="meta">${esc(meta)}</div>
      <ol class="visits">${visits}</ol>
    </div>`;
  }).join('');
  return `<div class="sb${S.p.length > 4 ? ' many' : ''}" style="--n:${S.p.length}">${cols}</div>`;
}
// Leg-Stand wie „3:1“ (Gewinner zuerst)
const legScore = s => [s.p[s.win].legs, ...s.p.filter((_, k) => k !== s.win).map(q => q.legs)].join(':');
function render() {
  $('#quitBtn').hidden = !S || S.win >= 0;
  if (!S) return;
  const v = view(), P = S.p[S.cur], W = S.win >= 0 ? S.p[S.win] : null;
  $('#mode').textContent = modeName(S) + (formatName(S) ? ' · ' + formatName(S) : '');
  const isNew = HIST.length > lastHistLen;   // gerade wurde geworfen → Animation abspielen
  lastHistLen = HIST.length;
  paintBoard(v, isNew);

  const role = k => S.mode === 'hj' ? `<span class="tag">${k === S.hase ? 'Hase' : 'Jäger'}</span>` : '';
  const slots = [0, 1, 2].map(k => {
    const d = S.turn[k];
    if (!d) return '<span></span>';
    const anim = isNew && k === S.turn.length - 1;
    if (d.ok === false) return `<span class="f miss${anim ? ' shake' : ''}">✕</span>`;
    return `<span class="f${d.ok ? ' ok' : ''}" style="--c:${pc(S.cur)}">${lbl(d.m, d.n)}</span>`;
  }).join('');
  const last = S.last
    ? `Letzte Aufnahme · ${esc(S.p[S.last.pi].name)}: ${S.last.d.length ? S.last.d.map(d => d.ok === false ? '✕' : lbl(d.m, d.n)).join(' ') + (isX01(S.mode) ? (S.last.bust ? ' = Bust' : ' = ' + S.last.sum) : '') : (S.last.bust ? 'Bust' : S.last.sum)}`
    : '';

  $('#now').innerHTML = W && S.train ? trainResultHTML()
    : W
    ? `<div class="who"><i style="background:${pc(S.win)}"></i>Spiel vorbei</div>
       <div class="big win">${esc(W.name)} gewinnt${S.legsToWin > 1 ? ' ' + legScore(S) : ''}</div>
       <p class="note">Gleich geht’s zurück zum Start …</p>
       <div class="acts"><button class="pri" data-a="toStart">Weiter</button></div>`
    : S.train
    ? `<div class="who"><i style="background:${pc(S.cur)}"></i>${esc(P.name)}<span class="tag">Training</span></div>
       <div class="big">${esc(v.big)}</div>
       <div class="hint">${v.hint}</div>`
    : `${scoreboardHTML()}
       <div class="hint">${v.hint || `<em>${esc(P.name)} ist dran</em>`}</div>
       ${v.info ? `<div class="info">${v.info}</div>` : ''}
       ${v.path ? `<div class="path" style="--c:${pc(S.cur)}">${v.path.map(p => `<span class="${p.st}">${p.lbl}</span>`).join('')}</div>` : ''}
       <div class="slots">${slots}</div>
       <div class="last">${last}</div>`;

  if (S.train) {
    // Training: Bestwert statt Spielerliste, beim Checkout-Training die bisherigen Versuche
    const rec = trainStore()[trainKey(S.train)];
    const log = S.train.kind === 'cot' && S.train.log.length
      ? `<div class="path">${S.train.log.map(a => `<span class="${a.ok ? 'got' : 'done'}">${a.start}${a.ok ? ' · ' + a.darts : ''}</span>`).join('')}</div>` : '';
    $('#list').innerHTML = `<div class="pr"><i class="dot" style="background:var(--acc)"></i><span class="n">Bestwert</span><span class="m">${rec ? rec.history.length + '× gespielt' : 'noch keiner'}</span><b>${rec ? pct(rec.best) : '–'}</b></div>${log}`;
  } else $('#list').innerHTML = '';

  // Einblender abspielen
  if (S.msg && S.msg.id !== shownMsg) {
    shownMsg = S.msg.id;
    const f = $('#flash');
    // erste Zeile groß, weitere Zeilen klein darunter
    f.innerHTML = S.msg.t.split('\n').map((l, k) => k ? `<small>${esc(l)}</small>` : esc(l)).join('');
    f.classList.remove('go');
    void f.offsetWidth;
    f.classList.add('go');
  }

  $('#kp').hidden = !!W;            // nach dem Sieg keine Eingabe mehr
  const sumOK = isX01(S.mode) || (S.train && S.train.kind === 'cot');
  keypad.configure(sumOK ? null : v.quick, sumOK, S.turn.length === 0);
  keypad.lock(S.win < 0 && P.bot ? 'Bot wirft …' : '');
}

let winTimer = null;
const WIN_PAUSE = 3200;   // so lange bleibt der Sieg sichtbar (ms)

function commit() {
  store.set('dart-state', S);
  render();
  scheduleBot();
  clearTimeout(winTimer);
  if (S && S.win >= 0 && !S.train) winTimer = setTimeout(() => quitGame(true), WIN_PAUSE);  // Training bleibt stehen
}


/* =========================================================
   Tastenfeld
   ========================================================= */

// Anordnung wie ein Taschenrechner: hohe Zahlen oben, 0 = daneben, ⌫ = zurück
const KEY_ROWS = [
  [16, 17, 18, 19, 20, 25],
  [10, 11, 12, 13, 14, 15],
  [4, 5, 6, 7, 8, 9],
  [0, 1, 2, 3, null, 'undo']
];

function createKeypad(el, out) {
  let mult = 1;      // 1 = Single (Standard), 2 = Double, 3 = Triple
  let target = null; // gesetzt = Treffer/Miss-Modus (Around the Clock, Hase & Jäger, Doppel-Training)
  let sumMode = false, sumAllowed = false, canSwitch = true;
  let buf = '';      // Summen-Eingabe

  const key = k => k === null ? '<span></span>'
    : k === 'undo' ? '<button class="undo" data-u="1" aria-label="Letzten Wurf zurück">⌫</button>'
    : `<button data-n="${k}">${k}</button>`;

  el.innerHTML = `
    <div class="modesw" hidden>
      <button data-im="single">Einzeln</button><button data-im="sum">Summe</button>
    </div>
    <div class="full">
      <div class="mult"><button data-m="2">Double</button><button data-m="3">Triple</button></div>
      <div class="nums">${KEY_ROWS.flat().map(key).join('')}</div>
    </div>
    <div class="sumpad" hidden>
      <div class="sumval"><b>0</b><span>Punkte dieser Aufnahme</span></div>
      <div class="sgrid">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => `<button data-dg="${d}">${d}</button>`).join('')}
        <button data-del="1" class="undo" aria-label="Ziffer löschen">⌫</button>
        <button data-dg="0">0</button>
        <button data-ok="1" class="pri">OK</button>
      </div>
      <button class="undoS" data-u="1">↶ Letzte Aufnahme zurück</button>
    </div>
    <div class="simple" hidden>
      <button class="hitB" data-a="hit"><b>Treffer</b><span></span></button>
      <button class="missB" data-a="miss"><b>Miss</b><span>daneben</span></button>
      <button class="undoS" data-u="1">⌫ Zurück</button>
    </div>`;

  const bull = el.querySelector('[data-n="25"]');
  const update = () => {
    el.querySelectorAll('[data-m]').forEach(b => b.classList.toggle('on', +b.dataset.m === mult));
    bull.disabled = mult === 3;                 // Triple-Bull gibt es nicht
    bull.textContent = mult === 2 ? 'Bull' : '25';
    el.querySelector('.sumval b').textContent = buf || '0';
  };
  // Welcher Teil des Tastenfelds ist zu sehen?
  const layout = () => {
    const showSum = !target && sumAllowed && sumMode;
    el.querySelector('.modesw').hidden = !!target || !sumAllowed;
    el.querySelectorAll('[data-im]').forEach(b => {
      b.classList.toggle('on', (b.dataset.im === 'sum') === sumMode);
      b.disabled = !canSwitch;                 // mitten in der Aufnahme nicht umschalten
    });
    el.querySelector('.full').hidden = !!target || showSum;
    el.querySelector('.sumpad').hidden = !showSum;
    el.querySelector('.simple').hidden = !target;
  };
  const shake = () => {
    const v = el.querySelector('.sumval');
    v.classList.remove('bad'); void v.offsetWidth; v.classList.add('bad');
    setTimeout(() => v.classList.remove('bad'), 700);   // roter Rahmen nur kurz
  };

  // Nochmal drücken schaltet zurück auf Single
  const toggle = m => { mult = mult === m ? 1 : m; update(); };
  const hit = () => { if (target) out({ t: 'dart', m: target.m, n: target.n }); };
  const miss = () => out({ t: 'dart', m: 1, n: 0 });
  const digit = d => { const nb = (buf + d).replace(/^0+(?=\d)/, ''); if (+nb <= 180) buf = nb; else shake(); update(); };
  const submit = () => { if (out({ t: 'sum', v: +(buf || 0) }) === false) shake(); else { buf = ''; update(); } };

  el.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (e.detail) b.blur();   // nach Mausklick Fokus lösen, damit Enter nicht doppelt zählt
    const d = b.dataset;
    if (d.im) { sumMode = d.im === 'sum'; CFG.inputMode = d.im; store.set('dart-cfg2', CFG); buf = ''; update(); return layout(); }
    if (d.a === 'hit') return hit();
    if (d.a === 'miss') return miss();
    if (d.m) return toggle(+d.m);
    if (d.u) { buf = ''; update(); return out({ t: 'undo' }); }
    if (d.dg != null) return digit(d.dg);
    if (d.del) { buf = buf.slice(0, -1); return update(); }
    if (d.ok) return submit();
    if (d.n != null) { out({ t: 'dart', m: mult, n: +d.n }); mult = 1; update(); }
  });

  // Tastatur – Einzeln: d / t = Double / Triple, 0 = daneben
  //            Summe: Ziffern tippen, Enter = OK, Backspace = Ziffer löschen (leer: Aufnahme zurück)
  //            Treffer/Miss: Enter oder Leertaste = Treffer, 0 oder M = Miss
  //            immer: Backspace = zurück
  document.addEventListener('keydown', e => {
    if (e.target.closest('input, select') || !$('#setup').hidden || !$('#confirm').hidden || !$('#ckq').hidden) return;
    if (el.classList.contains('locked') || el.hidden) return;
    const k = e.key.toLowerCase();
    if (!target && sumAllowed && sumMode) {
      if (/^[0-9]$/.test(k)) digit(k);
      else if (k === 'enter') { e.preventDefault(); submit(); }
      else if (k === 'backspace') { if (buf) { buf = buf.slice(0, -1); update(); } else out({ t: 'undo' }); }
      return;
    }
    if (k === 'backspace') out({ t: 'undo' });
    else if (k === '0' || (target && k === 'm')) miss();
    else if (target && (k === 'enter' || k === ' ')) {
      if (e.target.closest('button')) return;   // sonst zählt ein fokussierter Knopf doppelt
      e.preventDefault(); hit();
    }
    else if (!target && k === 'd') toggle(2);
    else if (!target && k === 't') toggle(3);
  });

  update();
  return {
    // q: Ziel → Treffer/Miss-Modus; sum: Summen-Eingabe möglich; switchable: Umschalten gerade erlaubt
    configure(q, sum, switchable) {
      target = q;
      sumAllowed = sum;
      canSwitch = switchable;
      sumMode = CFG.inputMode === 'sum';
      if (q) el.querySelector('.hitB span').textContent = q.m === 1 && q.n === 25 ? '25 oder Bull' : lbl(q.m, q.n);
      layout();
    },
    lock(text) {
      el.classList.toggle('locked', !!text);
      el.dataset.lock = text || '';
    }
  };
}


/* =========================================================
   Neues Spiel (Setup)
   ========================================================= */

let setupStep = 'opp'; // 'opp' = Gegner wählen, 'cfg' = Einstellungen
let lastResult = null; // { name, mode } des zuletzt beendeten Spiels
const resultOf = s => ({
  name: s.p[s.win].name,
  score: s.legsToWin > 1 ? legScore(s) : '',
  mode: modeName(s) + (s.legsToWin > 1 ? ' · ' + (s.format === 'bo' ? 'Best of ' : 'First to ') + s.legs : '')
});

function renderSetup() {
  const c = CFG, hj = c.mode === 'hj', vsBot = c.opp === 'bot';
  const close = '';

  // ---- Schritt 1: gegen wen? ----
  if (setupStep === 'opp') {
    $('#setupBody').innerHTML = `${close}
      <div class="brand">Dart<span>Counter</span></div>
      ${lastResult ? `
      <div class="result">
        <div><span class="lab">Letztes Spiel · ${esc(lastResult.mode)}</span><b>${esc(lastResult.name)} gewinnt${lastResult.score ? ' ' + esc(lastResult.score) : ''}</b></div>
        <button class="pri" data-a="rematch">Revanche</button>
      </div>` : ''}
      <h2>Was möchtest du spielen?</h2>
      <div class="pick">
        <button data-opp="human"><b>Gegen Menschen</b><span>Zwei oder mehr Spieler am selben Board</span></button>
        <button data-opp="bot"><b>Gegen den Bot</b><span>Allein spielen mit einstellbarem Average</span></button>
        <button data-opp="train"><b>Training</b><span>Checkouts und Doppel üben – mit Bestwerten</span></button>
      </div>`;
    return;
  }

  // ---- Schritt 2a: Training ----
  if (c.opp === 'train') return renderTrainSetup();

  // ---- Schritt 2: Einstellungen ----
  // Bei Hase & Jäger gegen Menschen genau zwei Spieler
  if (!vsBot && hj) { while (c.humans.length < 2) c.humans.push('Spieler ' + (c.humans.length + 1)); c.humans.length = 2; }
  if (!vsBot && c.humans.length < 2) c.humans.push('Spieler 2');
  c.hase = c.hase ? 1 : 0;

  const chips = (items, active, attr) => `<div class="chips">${items.map(([k, t]) =>
    `<button ${attr}="${k}" class="${String(active) === String(k) ? 'on' : ''}">${esc(t)}</button>`).join('')}</div>`;

  const shown = vsBot ? 1 : c.humans.length;
  const nameRows = c.humans.slice(0, shown).map((n, i) => `
    <div class="prow">
      <i style="background:${pc(i)}"></i>
      <input class="nm" data-i="${i}" value="${esc(n)}" maxlength="16" placeholder="Name" aria-label="Name Spieler ${i + 1}">
      ${!vsBot && !hj && c.humans.length > 2 ? `<button class="rm" data-i="${i}" aria-label="Entfernen">×</button>` : ''}
    </div>`).join('');

  const botRow = vsBot ? `
    <div class="lab">Bot-Stärke</div>
    <div class="avg">
      <div class="avgVal"><b id="avgOut">Ø ${c.botAvg}</b><span id="avgCk">Checkout-Quote ca. ${Math.round(doubleRate(c.botAvg))} %</span></div>
      <input type="range" id="avgIn" min="25" max="100" step="1" value="${c.botAvg}" aria-label="Average des Bots">
      ${chips([[35, 'Anfänger · 35'], [50, 'Hobby · 50'], [70, 'Verein · 70'], [95, 'Profi · 95']], c.botAvg, 'data-avg')}
    </div>` : '';

  const players = playersFromCfg(c);
  const haseRow = hj ? `
    <div class="lab">Wer ist der Hase?</div>
    ${chips(players.map((p, i) => [i, (p.name || 'Spieler ' + (i + 1)) + (i === 0 ? ' · startet D20' : ' · startet D3')]), c.hase, 'data-hase')}` : '';

  $('#setupBody').innerHTML = `${close}
    <button class="back" data-a="back">← ${vsBot ? 'Gegen den Bot' : 'Gegen Menschen'}</button>
    <h2>Neues Spiel</h2>
    <div class="lab">Modus</div>
    ${chips(MODES, c.mode, 'data-mode')}
    ${isX01(c.mode) ? chips([['1', 'Double-Out'], ['0', 'Single-Out']], c.DO ? '1' : '0', 'data-do') : ''}
    ${c.mode === 'atc' ? '<p class="note">Der Reihe nach 1 bis 20 treffen (Single, Double oder Triple zählt), zum Schluss 25 oder Bull.</p>' : ''}
    ${hj ? '<p class="note">Jeder Treffer aufs Ziel-Doppel bringt dich ein Feld weiter im Uhrzeigersinn. Der Jäger gewinnt, sobald er am Hasen vorbei ist. Der Hase gewinnt, wenn er nach der vollen Runde das Bull trifft.</p>' : ''}
    <div class="lab">Legs</div>
    <div class="legs">
      ${chips([['ft', 'First to'], ['bo', 'Best of']], c.format, 'data-format')}
      <div class="stepper">
        <button data-step="-1" aria-label="Weniger Legs" ${c.legs <= 1 ? 'disabled' : ''}>−</button>
        <b>${c.legs}</b>
        <button data-step="1" aria-label="Mehr Legs" ${c.legs >= (c.format === 'bo' ? 21 : 11) ? 'disabled' : ''}>+</button>
      </div>
    </div>
    <p class="note">${c.legs === 1 && c.format === 'ft' ? 'Ein einzelnes Leg entscheidet.' : `Wer zuerst ${legsToWin(c)} ${legsToWin(c) === 1 ? 'Leg' : 'Legs'} gewinnt, holt das Match.`}</p>
    <div class="lab">${vsBot ? 'Dein Name' : 'Spieler'}</div>
    ${nameRows}
    ${!vsBot && !hj ? '<button class="add">+ Spieler</button>' : ''}
    ${botRow}
    ${haseRow}
    <button class="go pri">Spiel starten</button>`;
}

function renderTrainSetup() {
  const c = CFG, cot = c.tKind === 'cot';
  const chips = (items, active, attr) => `<div class="chips">${items.map(([k, t]) =>
    `<button ${attr}="${k}" class="${String(active) === String(k) ? 'on' : ''}">${esc(t)}</button>`).join('')}</div>`;
  // Bestwert für die gewählte Einstellung
  const t = cot ? { kind: 'cot', total: c.cotN, dartsPer: c.cotDarts, range: c.cotRange, lo: c.cotMin, hi: c.cotMax }
    : { kind: 'dbl', mode: c.dblMode, seq: c.dblMode === 'all' ? DBL_ALL : [c.dblN], total: c.dblDarts };
  const rec = trainStore()[trainKey(t)];

  $('#setupBody').innerHTML = `
    <button class="back" data-a="back">← Zurück</button>
    <h2>Training</h2>
    <div class="lab">Übung</div>
    ${chips([['cot', 'Checkout-Training'], ['dbl', 'Doppel-Training']], c.tKind, 'data-tk')}
    ${cot ? `
      <p class="note">Du bekommst einen zufälligen Rest aus dem gewählten Bereich und musst ihn per Double-Out auschecken.</p>
      <div class="lab">Bereich</div>
      ${chips(RANGES, c.cotRange, 'data-cotr')}
      ${c.cotRange === 'custom' ? `
        <div class="legs" style="margin-top:8px">
          <span class="unit">von</span>
          <div class="stepper"><button data-rng="min:-10" ${c.cotMin <= 20 ? 'disabled' : ''} aria-label="Untergrenze kleiner">−</button><b>${c.cotMin}</b><button data-rng="min:10" ${c.cotMin >= c.cotMax ? 'disabled' : ''} aria-label="Untergrenze größer">+</button></div>
          <span class="unit">bis</span>
          <div class="stepper"><button data-rng="max:-10" ${c.cotMax <= c.cotMin ? 'disabled' : ''} aria-label="Obergrenze kleiner">−</button><b>${c.cotMax}</b><button data-rng="max:10" ${c.cotMax >= 170 ? 'disabled' : ''} aria-label="Obergrenze größer">+</button></div>
        </div>` : ''}
      <p class="note">${checkoutPool(c.cotRange, c.cotMin, c.cotMax).length} mögliche Reste${c.cotRange === 'd2' ? ' – z. B. 61, 100, 110' : c.cotRange === 'd3' ? ' – z. B. 121, 141, 170' : ''}</p>
      <div class="lab">Versuche</div>
      ${chips([[5, '5'], [10, '10'], [20, '20']], c.cotN, 'data-cotn')}
      <div class="lab">Darts pro Versuch</div>
      ${chips([[3, '3 · eine Aufnahme'], [6, '6'], [9, '9 · drei Aufnahmen']], c.cotDarts, 'data-cotd')}
    ` : `
      <p class="note">Wirf auf das Doppel und tippe nur Treffer oder Miss. Gezählt wird deine Trefferquote.</p>
      <div class="lab">Ziel</div>
      ${chips([['all', 'Alle Doppel · je 3 Darts'], ['one', 'Ein Doppel']], c.dblMode, 'data-dblm')}
      ${c.dblMode === 'one' ? `
        <div class="lab">Welches Doppel?</div>
        <div class="chips dbls">${DBL_ALL.map(n => `<button data-dbln="${n}" class="${c.dblN === n ? 'on' : ''}">${n === 25 ? 'Bull' : 'D' + n}</button>`).join('')}</div>
        <div class="lab">Darts</div>
        ${chips([[15, '15'], [30, '30'], [60, '60']], c.dblDarts, 'data-dbld')}` : ''}
    `}
    <div class="lab">Dein Name</div>
    <div class="prow"><i style="background:${pc(0)}"></i><input class="nm" data-i="0" value="${esc(c.humans[0] || '')}" maxlength="16" placeholder="Name" aria-label="Name"></div>
    <div class="bestbox"><span>Bestwert für diese Einstellung</span><b>${rec ? pct(rec.best) : '–'}</b></div>
    <button class="go pri">Training starten</button>`;
}

function openSetup() {
  setupStep = 'opp';
  renderSetup();
  $('#setup').hidden = false;
}

$('#setup').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  const c = CFG, d = b.dataset;
  if (d.opp) { c.opp = d.opp; setupStep = 'cfg'; }
  else if (d.mode) c.mode = d.mode;
  else if (d.do) c.DO = d.do === '1';
  else if (d.avg) c.botAvg = +d.avg;
  else if (d.tk) c.tKind = d.tk;
  else if (d.cotn) c.cotN = +d.cotn;
  else if (d.cotd) c.cotDarts = +d.cotd;
  else if (d.cotr) c.cotRange = d.cotr;
  else if (d.rng) {
    const [which, delta] = d.rng.split(':');
    if (which === 'min') c.cotMin = Math.max(20, Math.min(c.cotMax, c.cotMin + +delta));
    else c.cotMax = Math.min(170, Math.max(c.cotMin, c.cotMax + +delta));
  }
  else if (d.dblm) c.dblMode = d.dblm;
  else if (d.dbln) c.dblN = +d.dbln;
  else if (d.dbld) c.dblDarts = +d.dbld;
  else if (d.format && d.format !== c.format) {
    // gleiche Siegbedingung behalten: First to 3 ↔ Best of 5
    c.legs = d.format === 'bo' ? legsToWin(c) * 2 - 1 : legsToWin(c);
    c.format = d.format;
  }
  else if (d.step) {
    const step = c.format === 'bo' ? 2 : 1;   // Best of nur ungerade (kein Unentschieden)
    c.legs = Math.min(c.format === 'bo' ? 21 : 11, Math.max(1, c.legs + step * +d.step));
  }
  else if (d.hase) c.hase = +d.hase;
  else if (d.a === 'back') setupStep = 'opp';
  else if (d.a === 'rematch') { lastResult = null; $('#setup').hidden = true; newGame(CFG); return; }
  else if (d.a === 'close') { $('#setup').hidden = true; return; }
  else if (b.classList.contains('add')) c.humans.push('Spieler ' + (c.humans.length + 1));
  else if (b.classList.contains('rm')) c.humans.splice(+d.i, 1);
  else if (b.classList.contains('go')) { store.set('dart-cfg2', c); $('#setup').hidden = true; newGame(c); return; }
  else return;
  renderSetup();
});

// Namen merken, ohne neu zu zeichnen (sonst springt der Cursor)
$('#setup').addEventListener('input', e => {
  const t = e.target;
  if (t.classList.contains('nm')) CFG.humans[+t.dataset.i] = t.value;
  if (t.id === 'avgIn') {
    CFG.botAvg = +t.value;
    $('#avgOut').textContent = 'Ø ' + CFG.botAvg;
    $('#avgCk').textContent = 'Checkout-Quote ca. ' + Math.round(doubleRate(CFG.botAvg)) + ' %';
    document.querySelectorAll('[data-avg]').forEach(b => b.classList.toggle('on', +b.dataset.avg === CFG.botAvg));
  }
});

$('#now').addEventListener('click', e => {
  const a = e.target.closest('[data-a]');
  if (!a) return;
  if (a.dataset.a === 'toStart') quitGame(!S.train);
  else if (a.dataset.a === 'again') newGame(CFG);
});

// ---- Spiel abbrechen → zurück zum Startbildschirm ----
// finished = true: Spiel wurde gewonnen → Ergebnis auf dem Startbildschirm zeigen
function quitGame(finished) {
  clearTimeout(botTimer);
  clearTimeout(winTimer);
  lastResult = finished === true && S && S.win >= 0 ? resultOf(S) : null;
  S = null;
  HIST = [];
  store.set('dart-state', null);
  $('#confirm').hidden = true;
  $('#mode').textContent = '';
  $('#now').innerHTML = '';
  $('#list').innerHTML = '';
  $('#ov').innerHTML = '';
  for (const n in TXT) { TXT[n].classList.remove('done', 'cur'); TXT[n].style.fill = ''; }
  $('#kp').hidden = false;
  render();
  openSetup();
}

$('#quitBtn').onclick = () => { $('#confirm').hidden = false; $('#stayBtn').focus(); };
$('#stayBtn').onclick = () => { $('#confirm').hidden = true; };
$('#quitYes').onclick = () => quitGame(false);
document.addEventListener('keydown', e => { if (e.key === 'Escape') $('#confirm').hidden = true; });


/* =========================================================
   Start
   ========================================================= */

buildBoard();
const keypad = createKeypad($('#kp'), handle);

// Falls früher einmal ein Offline-Speicher (Service Worker) aktiv war: wieder abmelden
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {});
}

if (S && Array.isArray(S.p) && S.win < 0) { render(); scheduleBot(); }
else { if (S && S.win >= 0 && !S.train) lastResult = resultOf(S); openSetup(); }
}