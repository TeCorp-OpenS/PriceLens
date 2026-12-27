'use strict';

/**
 * Cliente da API publica de economia do poe.ninja (PoE 2).
 *
 * Endpoints usados (documentados em https://poe.ninja/docs/api):
 *   GET https://poe.ninja/poe2/api/economy/leagues
 *   GET https://poe.ninja/poe2/api/economy/exchange/current/overview?league={liga}&type={tipo}
 *
 * O overview de PoE 2 vem do Currency Exchange da GGG (atualiza ~1x por hora):
 *   - core.primary = "divine" (todos os valores em Divine)
 *   - core.rates   = { exalted: 377.3, chaos: 25.09 }  -> 1 Divine = 377.3 Exalted
 *   - lines[]      = { id, primaryValue, volumePrimaryValue, sparkline: { totalChange, data[] } }
 *   - items[]      = metadados { id, name, category, ... }
 */

const history = require('./history');

const BASE = 'https://poe.ninja/poe2/api/economy';
const UA = 'PriceLens/1.0 (overlay local de precos para Path of Exile 2; usa a API publica de economia do poe.ninja)';

const TYPES = [
  'Currency', 'Fragments', 'Abyss', 'UncutGems', 'LineageSupportGems',
  'Essences', 'SoulCores', 'Idols', 'Runes', 'Ritual', 'Expedition',
  'Delirium', 'Breach', 'Verisium', 'Forgemarks',
];

const SNAPSHOT_TTL_MS = 5 * 60 * 1000;
const LEAGUES_TTL_MS = 10 * 60 * 1000;

const snapshotCache = new Map(); // liga -> { data, expiresAt }
const leaguesCache = { data: null, expiresAt: 0 };

function normalizeKey(value) {
  return String(value == null ? '' : value)
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`poe.ninja ${res.status} em ${url.replace(BASE, '')}: ${text.slice(0, 160)}`);
    err.status = res.status;
    throw err;
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`poe.ninja devolveu resposta invalida em ${url.replace(BASE, '')}`);
  }
}

async function mapPool(list, limit, fn) {
  const results = new Array(list.length);
  let next = 0;
  const workers = new Array(Math.min(limit, list.length)).fill(0).map(async () => {
    while (next < list.length) {
      const i = next++;
      results[i] = await fn(list[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

async function getLeagues(force = false) {
  const now = Date.now();
  if (!force && leaguesCache.data && now < leaguesCache.expiresAt) return leaguesCache.data;
  const raw = await fetchJson(`${BASE}/leagues`);
  if (!Array.isArray(raw)) throw new Error('poe.ninja: lista de ligas em formato inesperado');
  const leagues = raw
    .filter((l) => l && typeof l.id === 'string')
    .map((l) => ({ id: l.id, name: l.name || l.id }));
  leaguesCache.data = leagues;
  leaguesCache.expiresAt = now + LEAGUES_TTL_MS;
  return leagues;
}

function buildSnapshot(league, responses) {
  const itemsByName = new Map();
  const currencyValues = { divine: 1 };
  let rates = { exalted: null, chaos: null };
  let ratesSet = false;
  const failedTypes = [];
  let okTypes = 0;

  for (const { type, json, error } of responses) {
    if (error || !json) {
      failedTypes.push({ type, error: error || 'sem dados' });
      continue;
    }
    okTypes++;
    const core = json.core || {};
    if (!ratesSet && core.rates) {
      if (typeof core.rates.exalted === 'number') rates.exalted = core.rates.exalted;
      if (typeof core.rates.chaos === 'number') rates.chaos = core.rates.chaos;
      ratesSet = true;
    }

    const meta = new Map();
    for (const it of json.items || []) {
      if (it && it.id) meta.set(it.id, it);
    }

    for (const line of json.lines || []) {
      if (!line || typeof line.primaryValue !== 'number' || !isFinite(line.primaryValue)) continue;
      const info = meta.get(line.id) || {};
      const name = info.name || line.name;
      if (!name) continue;

      if (type === 'Currency') currencyValues[line.id] = line.primaryValue;

      const key = normalizeKey(name);
      if (itemsByName.has(key)) continue; // nome repetido em outra categoria: mantem o primeiro
      const sp = line.sparkline || {};
      itemsByName.set(key, {
        name,
        id: line.id,
        category: type,
        price: line.primaryValue, // em Divine
        volume: typeof line.volumePrimaryValue === 'number' ? line.volumePrimaryValue : 0,
        change7d: typeof sp.totalChange === 'number' ? sp.totalChange : null,
        sparkline: Array.isArray(sp.data) ? sp.data.filter((n) => typeof n === 'number' && isFinite(n)) : [],
        maxVolumeCurrency: line.maxVolumeCurrency || null,
      });
    }
  }

  // currencyValues[code] = valor de 1 unidade da moeda em Divine (usado para converter anuncios do trade).
  // core.rates[code] = quantas unidades da moeda valem 1 Divine (usado para exibir precos). Sao inversos!
  if (rates.exalted == null && typeof currencyValues.exalted === 'number' && currencyValues.exalted > 0) {
    rates.exalted = 1 / currencyValues.exalted;
  }
  if (rates.chaos == null && typeof currencyValues.chaos === 'number' && currencyValues.chaos > 0) {
    rates.chaos = 1 / currencyValues.chaos;
  }
  if (typeof currencyValues.exalted !== 'number' && rates.exalted > 0) currencyValues.exalted = 1 / rates.exalted;
  if (typeof currencyValues.chaos !== 'number' && rates.chaos > 0) currencyValues.chaos = 1 / rates.chaos;
  currencyValues.divine = 1;

  const now = Date.now();
  return {
    league,
    primary: 'divine',
    rates,
    currencyValues,
    items: [...itemsByName.values()],
    failedTypes,
    okTypes,
    fetchedAt: new Date(now).toISOString(),
    fetchedAtMs: now,
  };
}

/**
 * Snapshot completo de precos do PoE 2 para a liga (todas as categorias do exchange).
 * Usa cache em memoria de 5 min (dados do ninja atualizam ~1x/hora).
 */
async function getSnapshot(league, { force = false } = {}) {
  const now = Date.now();
  const cached = snapshotCache.get(league);
  if (!force && cached && now < cached.expiresAt) {
    return { ...cached.data, cached: true };
  }

  const responses = await mapPool(TYPES, 4, async (type) => {
    const url = `${BASE}/exchange/current/overview?league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`;
    try {
      return { type, json: await fetchJson(url) };
    } catch (e) {
      return { type, error: e.message };
    }
  });

  const okTypes = responses.filter((r) => r.json).length;
  if (okTypes === 0) {
    if (cached) {
      // falha de rede/API: devolve o ultimo snapshot valido marcado como stale
      snapshotCache.set(league, { data: cached.data, expiresAt: now + 30 * 1000 });
      return { ...cached.data, stale: true, cached: true };
    }
    const firstErr = (responses.find((r) => r.error) || {}).error || 'sem dados';
    const err = new Error(`Sem dados no poe.ninja para a liga "${league}" (${firstErr})`);
    err.status = 502;
    throw err;
  }

  const snapshot = buildSnapshot(league, responses);
  const ttl = snapshot.failedTypes.length ? 2 * 60 * 1000 : SNAPSHOT_TTL_MS;
  snapshotCache.set(league, { data: snapshot, expiresAt: now + ttl });

  try {
    history.recordSnapshot(league, snapshot);
  } catch (e) {
    console.warn('[history] falha ao registrar snapshot:', e.message);
  }

  return { ...snapshot, cached: false };
}

module.exports = { TYPES, getLeagues, getSnapshot, normalizeKey, _buildSnapshot: buildSnapshot };
