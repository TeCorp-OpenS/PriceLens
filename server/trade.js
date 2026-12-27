'use strict';

/**
 * Cliente do trade oficial (PoE 2) para o preco real de anuncios.
 *
 *   POST https://www.pathofexile.com/api/trade2/search/poe2/{liga}
 *   GET  https://www.pathofexile.com/api/trade2/fetch/{ids}?query={id}
 *
 * A GGG limita por IP (~5 requisicoes a cada 15s sem login). Por isso:
 *  - as requisicoes passam por uma fila unica com espacamento minimo (tradeMinIntervalMs);
 *  - em 429, respeita o header Retry-After e devolve erro RATE_LIMITED com retryAfter;
 *  - resultados ficam em cache por tradeCacheMinutes (item nao listavel fica 1h).
 * POESESSID opcional (config.json ou env) aumenta o limite.
 */

const { loadConfig } = require('./config');

const SEARCH_BASE = 'https://www.pathofexile.com/api/trade2/search/poe2/';
const FETCH_BASE = 'https://www.pathofexile.com/api/trade2/fetch/';
const UA = 'PriceLens/1.1 (overlay local de precos para Path of Exile 2; consulta pontual ao trade oficial)';

const cache = new Map(); // chave -> { expiresAt, data }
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

function median(nums) {
  if (!nums.length) return null;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * Preco no trade oficial para um item (busca por tipo exato, ordenado por preco).
 * snapshot = snapshot do poe.ninja (para converter moedas dos anuncios em Divine).
 */
async function getTradePrice(league, name, snapshot, { force = false, lineKey = '' } = {}) {
  const cfg = loadConfig();
  const status = cfg.tradeStatus || 'online';
  const maxListings = Math.max(1, Math.min(10, Number(cfg.tradeMaxListings) || 8));

  // Item unico: a busca usa nome + tipo base (e filtra corrompido quando a linha e corrompida).
  const snapItem = findSnapshotItem(snapshot, name);
  let uniqueLine = null;
  let body = { query: { status: { option: status }, type: name }, sort: { price: 'asc' } };
  let key = `${league}|${status}|${name}`;
  if (snapItem && snapItem.kind === 'unique' && Array.isArray(snapItem.lines) && snapItem.lines.length) {
    uniqueLine = snapItem.lines.find((l) => l.key === lineKey) || snapItem.lines[0];
    body = buildUniqueQuery(snapItem, uniqueLine, status);
    key = `${league}|${status}|unique|${uniqueLine.key}`;
  }
  const now = Date.now();
  const cached = cache.get(key);
  if (!force && cached && now < cached.expiresAt) {
    return { ...cached.data, cached: true };
  }

  let search;
  try {
    search = await schedule(() => tradeRequest(`${SEARCH_BASE}${encodeURIComponent(league)}`, {
      method: 'POST',
      body,
    }));
  } catch (e) {
    if (e.code === 'UNKNOWN_BASE_TYPE') {
      const data = {
        name, league, tradable: false, reason: 'unknown_base_type', total: 0,
        listings: [], lowest: null, median: null, searchId: null, tradeUrl: null,
        fetchedAt: new Date().toISOString(),
      };
      cache.set(key, { expiresAt: now + 60 * 60 * 1000, data });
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
  cache.set(key, { expiresAt: now + Math.max(1, Number(cfg.tradeCacheMinutes) || 10) * 60 * 1000, data });
  return { ...data, cached: false };
}

function clearCache() {
  cache.clear();
}

module.exports = { TradeError, getTradePrice, clearCache, _median: median, _buildUniqueQuery: buildUniqueQuery, _findSnapshotItem: findSnapshotItem };
