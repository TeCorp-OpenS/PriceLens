'use strict';

/**
 * Historico local de precos (em Divine), coletado a cada atualizacao do poe.ninja.
 * Arquivo: data/history.json
 *   { version: 1, leagues: { [liga]: { lastRecordedAt, rates: [{t,p,v}], items: { [nome]: [{t,p,v}] } } } }
 *   t = epoch ms, p = preco em Divine, v = volume (em Divine)
 *
 * Compactacao: ultimos 7 dias completos; de 7 a 30 dias 1 ponto a cada 6h;
 * de 30 a 90 dias 1 ponto por dia; mais antigo que 90 dias e descartado.
 */

const fs = require('fs');
const path = require('path');
const { dataPath } = require('./config');

const FILE = dataPath('history.json');
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const MIN_INTERVAL = 30 * 60 * 1000;
const KEEP_DAYS = 90;

let store = null;
let writeTimer = null;

function load() {
  if (store) return store;
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (!raw || typeof raw !== 'object' || !raw.leagues) throw new Error('formato');
    store = raw;
  } catch {
    store = { version: 1, leagues: {} };
  }
  return store;
}

function scheduleSave() {
  if (writeTimer) return;
  writeTimer = setTimeout(() => {
    writeTimer = null;
    try {
      fs.mkdirSync(path.dirname(FILE), { recursive: true });
      const tmp = FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(store));
      fs.renameSync(tmp, FILE);
    } catch (e) {
      console.warn('[history] falha ao salvar:', e.message);
    }
  }, 1500);
  if (writeTimer.unref) writeTimer.unref();
}

function compact(points, now) {
  const out = [];
  const seen = new Set();
  for (const pt of points) {
    const age = now - pt.t;
    if (age > KEEP_DAYS * DAY) continue;
    if (age <= 7 * DAY) {
      out.push(pt);
      continue;
    }
    const bucketMs = age <= 30 * DAY ? 6 * HOUR : DAY;
    const bucket = Math.floor(pt.t / bucketMs);
    if (seen.has(bucket)) continue;
    seen.add(bucket);
    out.push(pt);
  }
  return out;
}

function appendPoint(points, t, p, v) {
  if (typeof p !== 'number' || !isFinite(p) || p < 0) return;
  const last = points[points.length - 1];
  if (last && t - last.t < MIN_INTERVAL && last.p === p) return;
  points.push({ t, p, v: typeof v === 'number' && isFinite(v) ? v : 0 });
  const compacted = compact(points, t);
  points.length = 0;
  for (const pt of compacted) points.push(pt);
}

/**
 * Registra um snapshot do poe.ninja. Ignora se ja houve registro ha menos de 30 min.
 */
function recordSnapshot(league, snapshot) {
  if (!league || !snapshot || !Array.isArray(snapshot.items)) return;
  const s = load();
  const now = Date.now();
  const l = s.leagues[league] || (s.leagues[league] = { lastRecordedAt: 0, rates: [], items: {} });
  if (l.lastRecordedAt && now - l.lastRecordedAt < MIN_INTERVAL) return;
  l.lastRecordedAt = now;

  if (snapshot.rates) {
    l.rates = l.rates || [];
    if (typeof snapshot.rates.exalted === 'number') {
      // p = 1 Divine em Exalted; v = 1 Divine em Chaos (aproveita o mesmo formato de ponto)
      appendPoint(l.rates, now, snapshot.rates.exalted, snapshot.rates.chaos || 0);
    }
  }

  l.items = l.items || {};
  for (const it of snapshot.items) {
    if (!it || !it.name) continue;
    if (it.kind === 'unique' && Array.isArray(it.lines)) {
      // Item unico: cada linha (variante / corrompido) tem o proprio historico, pela line.key.
      for (const ln of it.lines) {
        if (!ln || !ln.key) continue;
        const arr = l.items[ln.key] || (l.items[ln.key] = []);
        appendPoint(arr, now, ln.price, 0);
      }
      continue;
    }
    const arr = l.items[it.name] || (l.items[it.name] = []);
    appendPoint(arr, now, it.price, it.volume);
  }
  scheduleSave();
}

function getHistory(league, name) {
  const s = load();
  const l = s.leagues[league];
  if (!l) return { points: [], rates: [] };
  return { points: (l.items && l.items[name]) || [], rates: l.rates || [] };
}

function getSummary(league) {
  const s = load();
  const l = s.leagues[league];
  if (!l) return { items: 0, points: 0, lastRecordedAt: null };
  let points = 0;
  for (const arr of Object.values(l.items || {})) points += arr.length;
  return { items: Object.keys(l.items || {}).length, points, lastRecordedAt: l.lastRecordedAt || null };
}

module.exports = { FILE, recordSnapshot, getHistory, getSummary, _compact: compact };
