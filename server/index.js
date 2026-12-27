'use strict';

const express = require('express');
const path = require('path');
const {
  ROOT, DEFAULTS, EDITABLE_KEYS, loadConfig, saveUserConfig, pickEditable, userConfigPath,
} = require('./config');
const { loadDataset, buildIndex } = require('./dataset');
const ninja = require('./ninja');
const history = require('./history');
const trade = require('./trade');

let VERSION = '';
try { VERSION = String(require('../package.json').version || ''); } catch { /* ignora */ }

const CURRENCIES = ['divine', 'exalted', 'chaos'];
const TRADE_STATUSES = ['online', 'any', 'securable'];
const MOD_CANON = {
  control: 'Control', ctrl: 'Control', alt: 'Alt', shift: 'Shift', super: 'Super', meta: 'Super',
  command: 'Command', cmd: 'Command', commandorcontrol: 'CommandOrControl',
};
const MOD_ORDER = ['Control', 'CommandOrControl', 'Command', 'Alt', 'Shift', 'Super'];
const KEY_NAMES = {
  space: 'Space', tab: 'Tab', enter: 'Enter', escape: 'Escape', backspace: 'Backspace', delete: 'Delete',
  insert: 'Insert', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown', up: 'Up', down: 'Down',
  left: 'Left', right: 'Right', plus: 'Plus', comma: 'Comma', period: 'Period', slash: 'Slash',
  semicolon: 'Semicolon', quote: 'Quote', backslash: 'Backslash', minus: 'Minus', equal: 'Equal',
  backquote: 'Backquote', bracketleft: 'BracketLeft', bracketright: 'BracketRight',
};

/** Aceita atalhos no formato Electron (ex.: Control+Alt+S, Control+Shift+F9) e devolve a forma canonica. */
function normalizeAccelerator(value) {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!raw || raw.length > 64) return null;
  const parts = raw.split('+').map((p) => p.trim());
  if (!parts.length || parts.some((p) => !p)) return null;
  const keyRaw = parts[parts.length - 1];
  const mods = [];
  for (const p of parts.slice(0, -1)) {
    const m = MOD_CANON[p.toLowerCase()];
    if (!m || mods.includes(m)) return null;
    mods.push(m);
  }
  let key;
  if (/^[a-z0-9]$/i.test(keyRaw)) key = keyRaw.toUpperCase();
  else if (/^f(?:[1-9]|1[0-9]|2[0-4])$/i.test(keyRaw)) key = keyRaw.toUpperCase();
  else if (KEY_NAMES[keyRaw.toLowerCase()]) key = KEY_NAMES[keyRaw.toLowerCase()];
  else return null;
  const isFnKey = /^F(?:[1-9]|1[0-9]|2[0-4])$/.test(key);
  const hasPrimaryMod = mods.some((m) => ['Control', 'Alt', 'Command', 'CommandOrControl', 'Super'].includes(m));
  if (!hasPrimaryMod && !isFnKey) return null;
  mods.sort((a, b) => MOD_ORDER.indexOf(a) - MOD_ORDER.indexOf(b));
  return [...mods, key].join('+');
}

function settingsPayload() {
  const cfg = loadConfig();
  return {
    settings: pickEditable(cfg),
    defaults: pickEditable({ ...DEFAULTS }),
    editableKeys: EDITABLE_KEYS,
    userConfigPath: userConfigPath(),
    version: VERSION,
  };
}

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  // Front-end (arquivos estaticos, sem cache agressivo para facilitar atualizacoes)
  app.use(express.static(path.join(ROOT, 'public'), {
    extensions: ['html'],
    setHeaders(res) { res.setHeader('Cache-Control', 'no-cache'); },
  }));
  app.use('/shared', express.static(path.join(ROOT, 'shared'), {
    setHeaders(res) { res.setHeader('Cache-Control', 'no-cache'); },
  }));

  app.get('/api/health', (req, res) => {
    let dataset = null;
    try {
      const d = loadDataset();
      dataset = { count: d.count, fetchedAt: d.fetchedAt };
    } catch (e) {
      return res.status(500).json({ ok: false, error: e.message });
    }
    const cfg = loadConfig();
    res.json({
      ok: true,
      app: 'PriceLens',
      version: VERSION,
      dataset,
      hotkey: cfg.hotkey,
      toggleHotkey: cfg.toggleHotkey,
      printHotkey: cfg.printHotkey,
      defaultLeague: cfg.defaultLeague,
      pollMinutes: cfg.pollMinutes,
      currency: cfg.currency,
      tradeMinIntervalMs: cfg.tradeMinIntervalMs,
      tradeMaxListings: cfg.tradeMaxListings,
      tradeStatus: cfg.tradeStatus,
      autoCheckUpdates: cfg.autoCheckUpdates !== false,
    });
  });

  // Configuracoes editaveis pelo usuario (tela de configuracoes)
  app.get('/api/settings', (req, res) => {
    res.json(settingsPayload());
  });

  app.put('/api/settings', (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const current = loadConfig();
    const next = {};
    const errors = [];

    for (const key of ['hotkey', 'toggleHotkey', 'printHotkey']) {
      if (body[key] === undefined) continue;
      const accel = normalizeAccelerator(body[key]);
      if (!accel) { errors.push({ field: key, message: 'Atalho invalido. Use pelo menos Ctrl/Alt + tecla (ex.: Control+Alt+S) ou uma tecla F1-F12.' }); continue; }
      next[key] = accel;
    }
    const mergedHotkeys = {
      hotkey: next.hotkey ?? current.hotkey,
      toggleHotkey: next.toggleHotkey ?? current.toggleHotkey,
      printHotkey: next.printHotkey ?? current.printHotkey,
    };
    const seenAccel = new Map();
    for (const key of ['hotkey', 'toggleHotkey', 'printHotkey']) {
      const a = String(mergedHotkeys[key] || '').toLowerCase();
      if (seenAccel.has(a)) errors.push({ field: key, message: 'Este atalho ja esta sendo usado por outro atalho do PriceLens.' });
      else seenAccel.set(a, key);
    }

    if (body.defaultLeague !== undefined) {
      if (typeof body.defaultLeague !== 'string' || body.defaultLeague.length > 120) errors.push({ field: 'defaultLeague', message: 'Liga invalida.' });
      else next.defaultLeague = body.defaultLeague.trim();
    }
    if (body.currency !== undefined) {
      if (!CURRENCIES.includes(body.currency)) errors.push({ field: 'currency', message: 'Moeda invalida.' });
      else next.currency = body.currency;
    }
    if (body.tradeMaxListings !== undefined) {
      const n = Number(body.tradeMaxListings);
      if (!Number.isInteger(n) || n < 1 || n > 10) errors.push({ field: 'tradeMaxListings', message: 'Anuncios do trade deve ser um numero inteiro de 1 a 10.' });
      else next.tradeMaxListings = n;
    }
    if (body.tradeStatus !== undefined) {
      if (!TRADE_STATUSES.includes(body.tradeStatus)) errors.push({ field: 'tradeStatus', message: 'Status do trade invalido.' });
      else next.tradeStatus = body.tradeStatus;
    }
    if (body.autoCheckUpdates !== undefined) {
      if (typeof body.autoCheckUpdates !== 'boolean') errors.push({ field: 'autoCheckUpdates', message: 'Valor invalido para verificar atualizacoes.' });
      else next.autoCheckUpdates = body.autoCheckUpdates;
    }

    if (errors.length) {
      return res.status(400).json({ error: errors[0].message, code: 'BAD_REQUEST', errors });
    }
    try {
      saveUserConfig(next);
      trade.clearCache(); // maxListings/status/cache podem ter mudado
      res.json({ ok: true, ...settingsPayload() });
    } catch (e) {
      res.status(500).json({ error: 'Nao consegui salvar as configuracoes: ' + e.message, code: 'SAVE_FAILED' });
    }
  });

  // Ligas do PoE 2 + liga padrao (config.defaultLeague ou a primeira = liga ativa)
  app.get('/api/leagues', async (req, res, next) => {
    try {
      const cfg = loadConfig();
      const leagues = await ninja.getLeagues();
      const ids = leagues.map((l) => l.id);
      const def = ids.includes(cfg.defaultLeague) ? cfg.defaultLeague : (ids[0] || '');
      res.json({ leagues, defaultLeague: def });
    } catch (e) { next(e); }
  });

  // Dataset completo de combinacoes do Runeshape (324 combos)
  app.get('/api/dataset', (req, res, next) => {
    try {
      const d = loadDataset();
      const idx = buildIndex(d);
      res.json({
        source: d.source, sourceUrl: d.sourceUrl, game: d.game, fetchedAt: d.fetchedAt,
        count: d.count, itemRewardCount: d.itemRewardCount, runeCount: d.runeCount,
        runes: d.runes, combos: d.combos,
        items: idx.items.map((it) => ({ name: it.name, kind: it.kind, produces: it.produces.map((c) => c.id), consumes: it.consumes.map((c) => c.id) })),
      });
    } catch (e) { next(e); }
  });

  // Snapshot de precos do poe.ninja (todas as categorias) para a liga
  app.get('/api/prices', async (req, res, next) => {
    try {
      const league = String(req.query.league || '').trim();
      if (!league) return res.status(400).json({ error: 'league obrigatorio', code: 'BAD_REQUEST' });
      const snap = await ninja.getSnapshot(league, { force: req.query.refresh === '1' });
      res.json({
        league: snap.league,
        primary: snap.primary,
        rates: snap.rates,
        fetchedAt: snap.fetchedAt,
        stale: !!snap.stale,
        failedTypes: snap.failedTypes || [],
        items: snap.items,
        groups: ninja.GROUPS,
        history: history.getSummary(league),
      });
    } catch (e) { next(e); }
  });

  // Historico local de precos de um item (em Divine)
  app.get('/api/history', (req, res) => {
    const league = String(req.query.league || '').trim();
    const name = String(req.query.name || '').trim();
    if (!league || !name) return res.status(400).json({ error: 'league e name obrigatorios', code: 'BAD_REQUEST' });
    const h = history.getHistory(league, name);
    res.json({ league, name, points: h.points, rates: h.rates, summary: history.getSummary(league) });
  });

  // Preco no trade oficial (sob demanda; cache + fila com rate-limit).
  // kind=skill|support + level=N: gema do Runeshape (busca por tipo, com filtro de nivel para skill).
  app.get('/api/trade', async (req, res, next) => {
    try {
      const league = String(req.query.league || '').trim();
      const name = String(req.query.name || '').trim();
      if (!league || !name) return res.status(400).json({ error: 'league e name obrigatorios', code: 'BAD_REQUEST' });
      const kind = String(req.query.kind || '').trim().toLowerCase();
      if (kind && kind !== 'skill' && kind !== 'support') {
        return res.status(400).json({ error: 'kind invalido (use skill ou support)', code: 'BAD_REQUEST' });
      }
      let level = null;
      if (req.query.level !== undefined && req.query.level !== '') {
        level = Number(req.query.level);
        if (!Number.isInteger(level) || level < 1 || level > 100) {
          return res.status(400).json({ error: 'level invalido', code: 'BAD_REQUEST' });
        }
      }
      const snap = await ninja.getSnapshot(league);
      const data = await trade.getTradePrice(league, name, snap, { force: req.query.refresh === '1', lineKey: String(req.query.line || ''), kind, level });
      res.json(data);
    } catch (e) { next(e); }
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'rota nao encontrada', code: 'NOT_FOUND' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = Number(err.status) || (err.code === 'RATE_LIMITED' ? 429 : 502);
    if (status >= 500 && status !== 502) console.warn('[api] erro:', err.message);
    const body = { error: err.message || 'erro interno', code: err.code || 'ERROR' };
    if (err.retryAfter != null) body.retryAfter = err.retryAfter;
    res.status(status).json(body);
  });

  return app;
}

function listenOn(app, port, host) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host);
    server.once('listening', () => resolve(server));
    server.once('error', reject);
  });
}

/**
 * Sobe o servidor local. Se a porta configurada estiver ocupada, tenta as proximas.
 * Retorna { app, server, port, url }.
 */
async function startServer({ port } = {}) {
  const cfg = loadConfig();
  const app = createApp();
  const basePort = Number(port ?? cfg.port) || 3217;
  let lastErr = null;
  for (let p = basePort; p < basePort + 25; p++) {
    try {
      const server = await listenOn(app, p, cfg.host);
      const actualPort = server.address().port;
      return { app, server, port: actualPort, url: `http://${cfg.host}:${actualPort}` };
    } catch (e) {
      if (e.code !== 'EADDRINUSE') throw e;
      lastErr = e;
    }
  }
  throw lastErr || new Error('nenhuma porta livre encontrada');
}

module.exports = { createApp, startServer };

if (require.main === module) {
  startServer().then(({ url }) => {
    console.log(`PriceLens (modo web) rodando em ${url}`);
    console.log('Dica: no modo web nao ha hotkey global nem bandeja; use o botao "Colar" ou a busca. Para o overlay no jogo: npm start');
  }).catch((e) => {
    console.error('Falha ao iniciar:', e.message);
    process.exit(1);
  });
}
