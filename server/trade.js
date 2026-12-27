'use strict';

/**
 * Cliente do trade oficial (PoE 2) para o preco real de anuncios.
 *
 *   POST https://www.pathofexile.com/api/trade2/search/poe2/{liga}
 *   GET  https://www.pathofexile.com/api/trade2/fetch/{ids}?query={id}
 *
 * A GGG limita por IP (~5 requisicoes a cada 15s sem login). Por isso:
 *  - as requisicoes passam por uma fila unica com espacamento minimo (tradeMinIntervalMs);
 *  - requisicoes iguais em andamento sao compartilhadas (nao duplica busca);
 *  - em 429, respeita o header Retry-After e devolve erro RATE_LIMITED com retryAfter;
 *  - resultados ficam em cache por tradeCacheMinutes (item nao listavel fica 1h).
 * POESESSID opcional (config.json ou env) aumenta o limite.
 *
 * Gemas do Runeshape (skills/supports, que nao existem no poe.ninja) buscam por tipo
 * (type = nome) com filtro de nivel (gem_level) quando o print informa o nivel. Como o
 * preco de gema muda devagar, o resultado fica em cache no disco (gem-prices.json) por 24h:
 * a mesma gema nao gera novas requisicoes nesse periodo. Sem anuncio no nivel lido, a busca
 * e refeita sem o filtro de nivel (levelFallback).
 */

const fs = require('fs');
const path = require('path');
const { loadConfig, dataPath } = require('./config');

const SEARCH_BASE = 'https://www.pathofexile.com/api/trade2/search/poe2/';
const FETCH_BASE = 'https://www.pathofexile.com/api/trade2/fetch/';
const UA = 'PriceLens/1.2 (overlay local de precos para Path of Exile 2; consulta pontual ao trade oficial)';

const GEM_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const GEM_CACHE_FILE = 'gem-prices.json';

const cache = new Map(); // chave -> { expiresAt, data }
const inflight = new Map(); // chave -> Promise (mesma consulta em andamento)
let queue = Promise.resolve();
let nextSlotAt = 0;

class TradeError extends Error {
  constructor(message, code, status, retryAfter) {
    super(message);
    this.name = 'TradeError';
    this.code = code;
    this.status = status;
    if (retryAfter != null) this.retryAfter = retryAfter;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function schedule(task) {
  const cfg = loadConfig();
  const run = queue.then(async () => {
    const wait = nextSlotAt - Date.now();
    if (wait > 0) await sleep(wait);
    nextSlotAt = Date.now() + Math.max(0, Number(cfg.tradeMinIntervalMs) || 0);
    return task();
  });
  queue = run.then(() => undefined, () => undefined);
  return run;
}

async function tradeRequest(url, { method = 'GET', body } = {}) {
  const cfg = loadConfig();
  const headers = { 'User-Agent': UA, Accept: 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';
  if (cfg.poesessid) headers.Cookie = `POESESSID=${cfg.poesessid}`;

  let res;
  try {
    res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch (e) {
    throw new TradeError(`Falha de rede ao falar com o trade oficial: ${e.message}`, 'NETWORK', 502);
  }

  if (res.status === 429) {
    const retryAfter = Number(res.headers.get('retry-after')) || 60;
    nextSlotAt = Math.max(nextSlotAt, Date.now() + retryAfter * 1000);
    throw new TradeError(
      `Limite de requisicoes da GGG atingido. Tente de novo em ${retryAfter}s.`,
      'RATE_LIMITED', 429, retryAfter
    );
  }

  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* resposta nao-JSON */ }

  if (!res.ok) {
    const apiMsg = json && json.error && json.error.message;
    if (res.status === 400 && /unknown item base type/i.test(apiMsg || '')) {
      throw new TradeError('Item nao listavel no trade oficial (nao e um base type negociavel).', 'UNKNOWN_BASE_TYPE', 400);
    }
    throw new TradeError(`Trade API ${res.status}: ${apiMsg || text.slice(0, 200)}`, 'HTTP_ERROR', 502);
  }
  if (!json || typeof json !== 'object') {
    throw new TradeError('Trade API devolveu resposta inesperada.', 'BAD_RESPONSE', 502);
  }
  return json;
}

function normalizeKey(value) {
  return String(value == null ? '' : value)
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Acha o item do snapshot pelo nome (exchange ou unico). */
function findSnapshotItem(snapshot, name) {
  const wanted = normalizeKey(name);
  if (!wanted || !snapshot || !Array.isArray(snapshot.items)) return null;
  return snapshot.items.find((it) => it && normalizeKey(it.name) === wanted) || null;
}

/**
 * Corpo da busca no trade2 para um item unico: o trade busca por `name` (nome do unico) +
 * `type` (tipo base); para linha corrompida, filtra corrupted=true.
 */
function buildUniqueQuery(item, line, status) {
  const query = {
    status: { option: status },
    name: item.name,
    type: (line && line.baseType) || item.baseType || '',
  };
  if (line && line.corrupted) {
    query.filters = { misc_filters: { filters: { corrupted: { option: 'true' } } } };
  }
  return { query, sort: { price: 'asc' } };
}

/**
 * Corpo da busca no trade2 para uma gema (skill/support do Runeshape).
 * O trade busca gemas por `type` = nome da gema. Para skill com nivel (print "Skill Level 20: X"),
 * filtra gem_level exato; supports nao tem nivel (a busca vai sem filtro).
 */
function buildGemQuery(name, kind, level, status) {
  const query = { status: { option: status }, type: name };
  if (kind === 'skill' && Number.isInteger(level) && level > 0) {
    query.filters = { misc_filters: { filters: { gem_level: { min: level, max: level } } } };
  }
  return { query, sort: { price: 'asc' } };
}

function median(nums) {
  if (!nums.length) return null;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// ---- cache em disco das gemas (24h, sobrevive ao fechar o app) ----

function gemCacheRead() {
  try {
    const raw = JSON.parse(fs.readFileSync(dataPath(GEM_CACHE_FILE), 'utf8'));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
}

function gemCacheGet(key) {
  const entry = gemCacheRead()[key];
  if (!entry || !entry.data || !(Date.now() < entry.expiresAt)) return null;
  return entry.data;
}

function gemCacheSet(key, data) {
  // Falha ao gravar (disco cheio, permissao) nao pode derrubar a consulta: o preco vale para
  // esta resposta e so nao fica guardado para as proximas.
  try {
    const all = gemCacheRead();
    const now = Date.now();
    for (const k of Object.keys(all)) {
      if (!all[k] || !(now < all[k].expiresAt)) delete all[k];
    }
    all[key] = { expiresAt: now + GEM_CACHE_TTL_MS, data };
    const file = dataPath(GEM_CACHE_FILE);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(all));
    fs.renameSync(tmp, file);
  } catch (e) {
    console.warn('[trade] nao consegui gravar o cache de gemas:', e.message);
  }
}

/**
 * Preco no trade oficial para um item (busca por tipo exato, ordenado por preco).
 * snapshot = snapshot do poe.ninja (para converter moedas dos anuncios em Divine).
 * opts: { force, lineKey, kind: 'skill'|'support', level }
 *  - unico do snapshot: nome + tipo base (+ corrupted);
 *  - gema (skill/support do Runeshape ou item fora do snapshot): tipo = nome, com filtro de nivel
 *    para skill, e cache em disco de 24h.
 */
async function getTradePrice(league, name, snapshot, { force = false, lineKey = '', kind = '', level = null } = {}) {
  const cfg = loadConfig();
  const status = cfg.tradeStatus || 'online';
  const maxListings = Math.max(1, Math.min(10, Number(cfg.tradeMaxListings) || 8));
  const gemKind = (kind === 'skill' || kind === 'support') ? kind : '';
  const lvNum = Number(level);
  const gemLevel = (gemKind === 'skill' && Number.isInteger(lvNum) && lvNum > 0) ? lvNum : null;

  const snapItem = findSnapshotItem(snapshot, name);
  const isUnique = !!(snapItem && snapItem.kind === 'unique' && Array.isArray(snapItem.lines) && snapItem.lines.length);
  // Fora do snapshot (skills/supports do Runeshape etc.) ou com kind de gema: busca por tipo + cache de 24h.
  const isGem = !snapItem || !!gemKind;
  let body;
  let key;
  if (isUnique) {
    const line = snapItem.lines.find((l) => l.key === lineKey) || snapItem.lines[0];
    body = buildUniqueQuery(snapItem, line, status);
    key = `${league}|${status}|unique|${line.key}`;
  } else if (isGem) {
    body = buildGemQuery(name, gemKind, gemLevel, status);
    key = `gem|${league}|${status}|${maxListings}|${gemKind}|${gemLevel || ''}|${normalizeKey(name)}`;
  } else {
    body = { query: { status: { option: status }, type: name }, sort: { price: 'asc' } };
    key = `${league}|${status}|${name}`;
  }
  const now = Date.now();
  if (!force) {
    if (isGem) {
      const disk = gemCacheGet(key);
      if (disk) return { ...disk, cached: true };
    } else {
      const cached = cache.get(key);
      if (cached && now < cached.expiresAt) return { ...cached.data, cached: true };
    }
  }
  // Mesma consulta ja na fila (ex.: print + card aberto junto, ou Atualizar clicado duas vezes):
  // espera a mesma promessa em vez de gastar outra requisicao (vale tambem para force).
  const flightKey = isGem ? 'gem|' + key : key;
  if (inflight.has(flightKey)) return inflight.get(flightKey);

  const run = (async () => {
    const doSearch = (b) => schedule(() => tradeRequest(`${SEARCH_BASE}${encodeURIComponent(league)}`, { method: 'POST', body: b }));
    let search;
    let levelFallback = false;
    try {
      search = await doSearch(body);
      if (gemKind === 'skill' && gemLevel && (search.total || 0) === 0) {
        // Nenhum anuncio no nivel lido: busca de novo sem o filtro de nivel.
        search = await doSearch(buildGemQuery(name, '', null, status));
        levelFallback = true;
      }
    } catch (e) {
      if (e.code === 'UNKNOWN_BASE_TYPE') {
        const data = {
          name, league, tradable: false, reason: 'unknown_base_type', total: 0,
          listings: [], lowest: null, median: null, searchId: null, tradeUrl: null,
          fetchedAt: new Date().toISOString(),
        };
        if (isGem) gemCacheSet(key, data);
        else cache.set(key, { expiresAt: now + 60 * 60 * 1000, data });
        return { ...data, cached: false };
      }
      throw e;
    }

    const total = typeof search.total === 'number' ? search.total : 0;
    const searchId = search.id || null;
    const ids = (search.result || []).slice(0, maxListings);
    let results = [];
    if (ids.length && searchId) {
      const fetched = await schedule(() => tradeRequest(`${FETCH_BASE}${ids.join(',')}?query=${encodeURIComponent(searchId)}`));
      results = Array.isArray(fetched.result) ? fetched.result : [];
    }

    const cv = (snapshot && snapshot.currencyValues) || { divine: 1 };
    const toDiv = (amount, currency) => {
      const rate = cv[currency];
      return (typeof rate === 'number' && isFinite(rate) && typeof amount === 'number') ? amount * rate : null;
    };

    const listings = [];
    let unconverted = 0;
    for (const r of results) {
      const price = r && r.listing && r.listing.price;
      if (!price) continue;
      const div = toDiv(price.amount, price.currency);
      if (div == null) { unconverted++; continue; }
      listings.push({
        amount: price.amount,
        currency: price.currency,
        div,
        seller: (r.listing.account && r.listing.account.name) || '?',
        indexed: r.listing.indexed || null,
      });
    }
    listings.sort((a, b) => a.div - b.div);

    const data = {
      name, league,
      tradable: true,
      total,
      listings,
      unconverted,
      lowest: listings.length ? { div: listings[0].div, amount: listings[0].amount, currency: listings[0].currency } : null,
      median: median(listings.map((l) => l.div)),
      searchId,
      tradeUrl: searchId ? `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(league)}/${searchId}` : null,
      fetchedAt: new Date().toISOString(),
    };
    if (isGem) {
      data.kind = gemKind || null;
      data.level = gemLevel;
      data.levelFallback = levelFallback;
      gemCacheSet(key, data);
    } else {
      cache.set(key, { expiresAt: now + Math.max(1, Number(cfg.tradeCacheMinutes) || 10) * 60 * 1000, data });
    }
    return { ...data, cached: false };
  })();

  inflight.set(flightKey, run);
  try {
    return await run;
  } finally {
    if (inflight.get(flightKey) === run) inflight.delete(flightKey);
  }
}

/** Limpa o cache em memoria (o cache em disco das gemas fica; ele expira em 24h ou no botao Atualizar). */
function clearCache() {
  cache.clear();
}

module.exports = {
  TradeError, getTradePrice, clearCache,
  GEM_CACHE_TTL_MS,
  _median: median, _buildUniqueQuery: buildUniqueQuery, _buildGemQuery: buildGemQuery, _findSnapshotItem: findSnapshotItem,
};
