'use strict';

/**
 * Cliente da API publica de economia do poe.ninja (PoE 2).
 *
 * Endpoints usados (documentados em https://poe.ninja/docs/api):
 *   GET https://poe.ninja/poe2/api/economy/leagues
 *   GET https://poe.ninja/poe2/api/economy/exchange/current/overview?league={liga}&type={tipo}
 *   GET https://poe.ninja/poe2/api/economy/stash/current/item/overview?league={liga}&type={tipo}
 *
 * O overview de exchange vem do Currency Exchange da GGG (atualiza ~1x por hora):
 *   - core.primary = "divine" (todos os valores em Divine)
 *   - core.rates   = { exalted: 377.3, chaos: 25.09 }  -> 1 Divine = 377.3 Exalted
 *   - lines[]      = { id, primaryValue, volumePrimaryValue, sparkline: { totalChange, data[] } }
 *   - items[]      = metadados { id, name, category, ... }
 *
 * O overview de itens (stash/current/item) cobre os itens unicos do PoE 2:
 *   - lines[] = { id, itemId, detailsId, name, baseType, variant, corrupted, category,
 *                 primaryValue (em Divine), listingCount, levelRequired, icon,
 *                 sparkLine: { totalChange, data[] } }
 *   - O mesmo nome pode ter mais de uma linha (variante ou corrompido). O snapshot junta
 *     todas as linhas do mesmo nome em um item unico com `lines[]`.
 */

const history = require('./history');

const BASE = 'https://poe.ninja/poe2/api/economy';
const UA = 'PriceLens/1.2 (overlay local de precos para Path of Exile 2; usa a API publica de economia do poe.ninja)';

const EXCHANGE_TYPES = [
  { type: 'Currency', label: 'Currency' },
  { type: 'Fragments', label: 'Fragments' },
  { type: 'Abyss', label: 'Abyssal Bones' },
  { type: 'UncutGems', label: 'Uncut Gems' },
  { type: 'LineageSupportGems', label: 'Lineage Gems' },
  { type: 'Essences', label: 'Essences' },
  { type: 'SoulCores', label: 'Soul Cores' },
  { type: 'Idols', label: 'Idols' },
  { type: 'Runes', label: 'Runes' },
  { type: 'Ritual', label: 'Omens' },
  { type: 'Expedition', label: 'Expedition' },
  { type: 'Delirium', label: 'Liquid Emotions' },
  { type: 'Breach', label: 'Catalysts' },
  { type: 'Verisium', label: 'Verisium' },
  { type: 'Forgemarks', label: 'Forgemarks & Bloodmarks' },
];

const ITEM_TYPES = [
  { type: 'UniqueWeapons', label: 'Unique Weapons', group: 'equipment' },
  { type: 'UniqueArmours', label: 'Unique Armours', group: 'equipment' },
  { type: 'UniqueAccessories', label: 'Unique Accessories', group: 'equipment' },
  { type: 'UniqueFlasks', label: 'Unique Flasks', group: 'equipment' },
  { type: 'UniqueCharms', label: 'Unique Charms', group: 'equipment' },
  { type: 'UniqueJewels', label: 'Unique Jewels', group: 'equipment' },
  { type: 'UniqueSanctumRelics', label: 'Unique Relics', group: 'equipment' },
  { type: 'UniqueTablets', label: 'Unique Tablets', group: 'atlas' },
  { type: 'PrecursorTablets', label: 'Precursor Tablets', group: 'atlas' },
];

// Lista usada no front-end para montar o menu lateral (General / Equipment / Atlas).
const GROUPS = [
  {
    id: 'general',
    label: 'General',
    categories: EXCHANGE_TYPES.map((t) => ({ id: t.type, label: t.label, kind: 'exchange' })),
  },
  {
    id: 'equipment',
    label: 'Equipment',
    categories: ITEM_TYPES.filter((t) => t.group === 'equipment').map((t) => ({ id: t.type, label: t.label, kind: 'unique' })),
  },
  {
    id: 'atlas',
    label: 'Atlas',
    categories: ITEM_TYPES.filter((t) => t.group === 'atlas').map((t) => ({ id: t.type, label: t.label, kind: 'unique' })),
  },
];

const TYPES = EXCHANGE_TYPES.map((t) => t.type); // compatibilidade
const ITEM_TYPE_GROUP = new Map(ITEM_TYPES.map((t) => [t.type, t.group]));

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

function sparkOf(sp) {
  const src = sp || {};
  const data = Array.isArray(src.data) ? src.data.filter((n) => typeof n === 'number' && isFinite(n)) : [];
  return {
    change7d: typeof src.totalChange === 'number' ? src.totalChange : null,
    sparkline: data,
  };
}

/**
 * Monta o snapshot a partir das respostas das duas familias de endpoint:
 *   - exchange (`kind: 'exchange'`): moedas, runas, fragmentos etc. (15 categorias)
 *   - stash (`kind: 'stash'`): itens unicos (9 categorias), uma ou mais linhas por nome
 */
function buildSnapshot(league, responses) {
  const itemsByName = new Map();
  const currencyValues = { divine: 1 };
  const rates = { exalted: null, chaos: null };
  let ratesSet = false;
  const failedTypes = [];
  let okTypes = 0;

  function applyRates(core) {
    if (ratesSet || !core || !core.rates) return;
    if (typeof core.rates.exalted === 'number') rates.exalted = core.rates.exalted;
    if (typeof core.rates.chaos === 'number') rates.chaos = core.rates.chaos;
    ratesSet = true;
  }

  // 1) Exchange: um item por linha, nome unico
  for (const { type, kind, json, error } of responses) {
    if (kind !== 'exchange') continue;
    if (error || !json) {
      failedTypes.push({ type, error: error || 'sem dados' });
      continue;
    }
    okTypes++;
    applyRates(json.core || {});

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
      const sp = sparkOf(line.sparkline);
      itemsByName.set(key, {
        key,
        name,
        id: line.id,
        kind: 'exchange',
        source: 'exchange',
        group: 'general',
        type,
        category: type,
        price: line.primaryValue, // em Divine
        volume: typeof line.volumePrimaryValue === 'number' ? line.volumePrimaryValue : 0,
        change7d: sp.change7d,
        sparkline: sp.sparkline,
        maxVolumeCurrency: line.maxVolumeCurrency || null,
      });
    }
  }

  // 2) Stash (itens unicos): agrupa as linhas de mesmo nome (variante / corrompido)
  const uniquesByName = new Map();
  for (const { type, kind, json, error } of responses) {
    if (kind !== 'stash') continue;
    if (error || !json) {
      failedTypes.push({ type, error: error || 'sem dados' });
      continue;
    }
    okTypes++;
    applyRates(json.core || {});

    for (const line of json.lines || []) {
      if (!line || typeof line.primaryValue !== 'number' || !isFinite(line.primaryValue)) continue;
      const name = line.name;
      if (!name) continue;
      const key = normalizeKey(name);
      if (itemsByName.has(key)) continue; // ja existe no exchange

      let entry = uniquesByName.get(key);
      if (!entry) {
        entry = {
          key,
          name,
          id: line.itemId || null,
          kind: 'unique',
          source: 'stash',
          group: ITEM_TYPE_GROUP.get(type) || 'equipment',
          type,
          category: type,
          baseType: line.baseType || '',
          icon: line.icon || '',
          levelRequired: typeof line.levelRequired === 'number' ? line.levelRequired : null,
          lines: [],
          linesByKey: new Set(),
        };
        uniquesByName.set(key, entry);
      }
      const sp = sparkOf(line.sparkLine || line.sparkline);
      // Chave estavel da linha (variante / tipo base): detailsId e unico por linha no poe.ninja.
      let lineKey = `${key}|${line.detailsId || line.itemId || line.id || entry.lines.length}`;
      let n = 2;
      while (entry.linesByKey.has(lineKey)) lineKey = `${key}|${line.detailsId || line.itemId || line.id || entry.lines.length}#${n++}`;
      entry.linesByKey.add(lineKey);
      entry.lines.push({
        key: lineKey,
        id: line.id != null ? line.id : null,
        variant: line.variant || '',
        corrupted: !!line.corrupted,
        baseType: line.baseType || entry.baseType || '',
        category: line.category || '',
        price: line.primaryValue, // em Divine
        listingCount: typeof line.listingCount === 'number' ? line.listingCount : 0,
        change7d: sp.change7d,
        sparkline: sp.sparkline,
        levelRequired: typeof line.levelRequired === 'number' ? line.levelRequired : null,
        itemId: line.itemId || '',
        detailsId: line.detailsId || '',
      });
    }
  }

  for (const entry of uniquesByName.values()) {
    delete entry.linesByKey;
    entry.lines.sort((a, b) => a.price - b.price || (a.corrupted ? 1 : 0) - (b.corrupted ? 1 : 0));
    const head = entry.lines[0];
    entry.price = head.price;
    entry.listingCount = head.listingCount;
    entry.change7d = head.change7d;
    entry.sparkline = head.sparkline;
    entry.baseType = entry.baseType || head.baseType;

    // Rotulo legivel da linha no seletor do card (ex.: "Runemastered Heavy Belt", "Rare", "Corrupted").
    const bases = new Set(entry.lines.map((l) => l.baseType).filter(Boolean));
    const multiBase = bases.size > 1;
    for (const ln of entry.lines) {
      const parts = [];
      if (ln.variant) parts.push(ln.variant);
      if (multiBase && ln.baseType) parts.push(ln.baseType);
      if (ln.corrupted) parts.push('Corrupted');
      ln.label = parts.join(' · ') || ln.baseType || ln.itemId || ln.detailsId || 'Variante';
    }
    // Se dois rotulos ficarem iguais (ex.: mesmo tipo base sem variante), diferencia pelo tipo base/pedaco do detailsId.
    const count = new Map();
    for (const ln of entry.lines) count.set(ln.label, (count.get(ln.label) || 0) + 1);
    const used = new Map();
    for (const ln of entry.lines) {
      if (count.get(ln.label) > 1) {
        const i = (used.get(ln.label) || 0) + 1;
        used.set(ln.label, i);
        const extra = ln.detailsId ? ' (' + ln.detailsId.replace(/-/g, ' ') + ')' : ' #' + i;
        ln.label += i === 1 ? extra : ' #' + i;
      }
    }
    itemsByName.set(entry.key, entry);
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
 * Snapshot completo de precos do PoE 2 para a liga (exchange + itens unicos).
 * Usa cache em memoria de 5 min (dados do ninja atualizam ~1x/hora).
 */
async function getSnapshot(league, { force = false } = {}) {
  const now = Date.now();
  const cached = snapshotCache.get(league);
  if (!force && cached && now < cached.expiresAt) {
    return { ...cached.data, cached: true };
  }

  const jobs = [
    ...EXCHANGE_TYPES.map((t) => ({ type: t.type, kind: 'exchange', url: `${BASE}/exchange/current/overview?league=${encodeURIComponent(league)}&type=${encodeURIComponent(t.type)}` })),
    ...ITEM_TYPES.map((t) => ({ type: t.type, kind: 'stash', url: `${BASE}/stash/current/item/overview?league=${encodeURIComponent(league)}&type=${encodeURIComponent(t.type)}` })),
  ];

  const responses = await mapPool(jobs, 4, async (job) => {
    try {
      return { type: job.type, kind: job.kind, json: await fetchJson(job.url) };
    } catch (e) {
      return { type: job.type, kind: job.kind, error: e.message };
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

module.exports = {
  TYPES, EXCHANGE_TYPES, ITEM_TYPES, GROUPS,
  getLeagues, getSnapshot, normalizeKey,
  _buildSnapshot: buildSnapshot,
};
