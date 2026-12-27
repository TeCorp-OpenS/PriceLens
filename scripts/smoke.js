'use strict';

/**
 * Teste de fumaca com rede: sobe o servidor local e exercita as rotas reais
 * (poe.ninja + trade oficial). Consome rate-limit do trade: rode com moderacao.
 *
 *   node scripts/smoke.js
 */

const { startServer } = require('../server/index.js');

function assert(cond, msg) {
  if (!cond) throw new Error('FALHOU: ' + msg);
}

async function getJson(url) {
  const res = await fetch(url);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignora */ }
  return { status: res.status, json, text };
}

(async () => {
  const { server, url } = await startServer({ port: 0 });
  console.log('servidor de teste em', url);
  try {
    const health = await getJson(url + '/api/health');
    assert(health.status === 200 && health.json.ok, 'health');
    assert(health.json.dataset.count === 324, 'health.dataset.count === 324');
    assert(typeof health.json.printHotkey === 'string' && health.json.printHotkey.length > 0, 'health.printHotkey');
    console.log('health ok:', JSON.stringify(health.json));

    const leagues = await getJson(url + '/api/leagues');
    assert(leagues.status === 200 && leagues.json.leagues.length > 0, 'leagues');
    const league = leagues.json.defaultLeague;
    console.log('liga padrao:', league, '| ligas:', leagues.json.leagues.map((l) => l.id).join(', '));

    const ds = await getJson(url + '/api/dataset');
    assert(ds.status === 200 && ds.json.combos.length === 324, 'dataset');
    assert(ds.json.items.length > 200, 'dataset.items');
    console.log('dataset ok: combos =', ds.json.combos.length, '| itens na tabela =', ds.json.items.length);

    const prices = await getJson(url + '/api/prices?league=' + encodeURIComponent(league));
    assert(prices.status === 200, 'prices status ' + prices.status + ' ' + prices.text.slice(0, 200));
    assert(prices.json.items.length > 100, 'prices.items');
    assert(typeof prices.json.rates.exalted === 'number' && prices.json.rates.exalted > 0, 'rates.exalted');
    const names = new Set(prices.json.items.map((i) => i.name));
    for (const n of ['Ancient Rune of Blades', 'Ancient Rune of Dueling', "Artificer's Orb", 'Ward Rune', 'Mind Rune', 'Rune of Vital Flame', 'Divine Orb']) {
      assert(names.has(n), 'item do print ausente no ninja: ' + n);
    }
    console.log('prices ok:', prices.json.items.length, 'itens | 1 div =', prices.json.rates.exalted, 'ex =', prices.json.rates.chaos, 'chaos | falhas:', JSON.stringify(prices.json.failedTypes));

    // cruza dataset x ninja
    const byName = new Map(prices.json.items.map((i) => [i.name.toLowerCase(), i]));
    let matched = 0;
    for (const it of ds.json.items) if (byName.has(it.name.toLowerCase())) matched++;
    console.log('cobertura: ' + matched + ' de ' + ds.json.items.length + ' itens do dataset tem preco no ninja');

    // trade oficial (1 item, consome 2 requisicoes)
    const trade = await getJson(url + '/api/trade?league=' + encodeURIComponent(league) + '&name=' + encodeURIComponent('Ancient Rune of Blades'));
    if (trade.status === 200 && trade.json.tradable) {
      assert(trade.json.total > 0, 'trade.total');
      assert(trade.json.listings.length > 0, 'trade.listings');
      assert(trade.json.lowest && trade.json.lowest.div > 0, 'trade.lowest');
      assert(trade.json.tradeUrl && trade.json.tradeUrl.startsWith('https://www.pathofexile.com/trade2/search/poe2/'), 'tradeUrl');
      console.log('trade ok: total =', trade.json.total, '| menor =', JSON.stringify(trade.json.lowest), '| mediana(top ' + trade.json.listings.length + ') =', trade.json.median);
      console.log('  exemplo:', JSON.stringify(trade.json.listings[0]));
    } else if (trade.status === 429) {
      console.log('trade: RATE_LIMITED (esperado se o IP acabou de consultar) retryAfter =', trade.json && trade.json.retryAfter);
    } else {
      console.log('trade resposta inesperada:', trade.status, trade.text.slice(0, 300));
    }

    // trade de item nao negociavel (input rune) -> cache negativo
    const bad = await getJson(url + '/api/trade?league=' + encodeURIComponent(league) + '&name=' + encodeURIComponent('Volcanic Rune'));
    console.log('trade Volcanic Rune:', bad.status, bad.json && (bad.json.reason || bad.json.code || bad.json.error));

    // historico
    const hist = await getJson(url + '/api/history?league=' + encodeURIComponent(league) + '&name=' + encodeURIComponent('Ancient Rune of Blades'));
    assert(hist.status === 200 && Array.isArray(hist.json.points), 'history');
    console.log('history ok: pontos =', hist.json.points.length, '| resumo:', JSON.stringify(hist.json.summary));

    // estaticos
    for (const p of ['/', '/app.js', '/styles.css', '/shared/item-text.js', '/shared/reward-text.js']) {
      const r = await fetch(url + p);
      assert(r.status === 200, 'estatico ' + p);
    }
    console.log('estaticos ok');
    console.log('\nSMOKE TEST: TUDO OK');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
})().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
