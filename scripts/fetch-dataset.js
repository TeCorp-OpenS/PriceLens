'use strict';

/**
 * Gera data/runeshape-combos.json a partir da pagina Runeshape_Combinations do poe2db.
 *
 * Uso:
 *   npm run dataset
 *   node scripts/fetch-dataset.js --file caminho/para/pagina.html   (offline, usa HTML salvo)
 *
 * O parser depende da estrutura HTML atual do poe2db:
 *  - cada combinacao fica num bloco com class="d-flex border-top rounded"
 *  - as 324 primeiras ocorrencias sao a tabela "Runeshape Combinations /324"
 *  - a linha de cima traz recompensa + multiplicador ("x2") + faixa de nivel ("Lv15-16")
 *  - os insumos sao os <a href="..._Rune"><img ...></a> (icones) que vem depois
 */

const fs = require('fs');
const path = require('path');

const SOURCE_URL = 'https://poe2db.tw/us/Runeshape_Combinations';
const EXPECTED_COUNT = 324;
const OUT_FILE = path.resolve(__dirname, '..', 'data', 'runeshape-combos.json');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) PriceLens/1.0 (dataset builder)';

function stripTags(html) {
  return String(html)
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hrefToName(href) {
  try {
    return decodeURIComponent(href).replace(/_/g, ' ').trim();
  } catch {
    return String(href).replace(/_/g, ' ').trim();
  }
}

function parseCombos(html) {
  const marker = 'class="d-flex border-top rounded"';
  const idxs = [];
  let i = -1;
  while ((i = html.indexOf(marker, i + 1)) !== -1) idxs.push(i);
  if (idxs.length < EXPECTED_COUNT) {
    throw new Error(`Pagina inesperada: ${idxs.length} blocos encontrados (esperava >= ${EXPECTED_COUNT}). O layout do poe2db mudou?`);
  }

  const combos = [];
  for (let k = 0; k < EXPECTED_COUNT; k++) {
    const block = html.slice(idxs[k], idxs[k + 1] ?? idxs[k] + 6000);

    const lvlM = block.match(/<span class="default small">([^<]*)<\/span>/);
    if (!lvlM) throw new Error(`Bloco ${k + 1} sem faixa de nivel (layout mudou?)`);
    const level = stripTags(lvlM[1]);
    const top = block.slice(0, lvlM.index);

    // Recompensa: pode ser <a ...>Nome</a> (com ou sem <img> dentro), ou um <span>Nome</span> simples
    // (ex.: "Very Rare Unique item", "Unique Ring").
    const aM = top.match(/<a\b([^>]*)>([\s\S]*?)<\/a>/);
    let reward = '';
    let rewardHref = '';
    let after = '';
    if (aM) {
      rewardHref = (aM[1].match(/href="([^"]+)"/) || [])[1] || '';
      reward = stripTags(aM[2]);
      after = stripTags(top.slice(top.indexOf('</a>', aM.index) + 4));
    } else {
      // top: ...<div class="d-flex justify-content-between"><div><span>REWARD</span>
      const spanM = top.match(/<div class="d-flex justify-content-between"><div>([\s\S]*)$/);
      reward = stripTags(spanM ? spanM[1] : '');
    }
    reward = reward.replace(/\s+/g, ' ').trim();
    if (!reward) throw new Error(`Bloco ${k + 1} sem recompensa reconhecida`);

    const qtyM = after.match(/^x\s*(\d+)/i);
    const rewardQty = qtyM ? Number(qtyM[1]) : 1;

    // Insumos: links de icone (somente <img>, sem texto) com href terminando em _Rune.
    // O bloco tambem tem o icone da moeda de preco (href="Economy_*") e as vezes um <a> da recompensa.
    const rest = block.slice(lvlM.index + lvlM[0].length);
    const inputs = [];
    let lastIconEnd = -1;
    for (const m of rest.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)) {
      const inner = m[2];
      if (/<img/.test(inner) && stripTags(inner) === '') {
        const href = (m[1].match(/href="([^"]+)"/) || [])[1] || '';
        if (/_Rune$/.test(href)) {
          inputs.push(hrefToName(href));
          lastIconEnd = m.index + m[0].length;
        }
      }
    }
    if (inputs.length === 0) throw new Error(`Bloco ${k + 1} (${reward}) sem runas de entrada`);

    const tail = lastIconEnd >= 0 ? stripTags(rest.slice(lastIconEnd)) : '';
    const act = ((tail.match(/Act\s*\d+/) || [''])[0]).replace(/\s+/g, '');

    let rewardKind = 'item';
    if (!rewardHref) {
      if (/unique/i.test(reward)) rewardKind = 'random-unique';
      else if (/random/i.test(reward)) rewardKind = 'random-currency';
      else rewardKind = 'other';
    }

    combos.push({
      id: k + 1,
      reward,
      rewardHref,
      rewardQty,
      rewardKind,
      inputs,
      level,
      act,
    });
  }
  return combos;
}

function buildDataset(combos, { sourceUrl = SOURCE_URL, fetchedAt = new Date().toISOString() } = {}) {
  const runes = [...new Set(combos.flatMap((c) => c.inputs))].sort((a, b) => a.localeCompare(b, 'en'));
  const itemRewards = [...new Set(combos.filter((c) => c.rewardKind === 'item').map((c) => c.reward))];
  return {
    source: 'poe2db.tw',
    sourceUrl,
    game: 'poe2',
    fetchedAt,
    count: combos.length,
    itemRewardCount: itemRewards.length,
    runeCount: runes.length,
    runes,
    combos,
  };
}

function validate(dataset) {
  const problems = [];
  if (dataset.combos.length !== EXPECTED_COUNT) problems.push(`esperava ${EXPECTED_COUNT} combos, veio ${dataset.combos.length}`);
  const mustHave = [
    ['Rune of Vital Flame', 4],
    ['Ancient Rune of Blades', 4],
    ['Ancient Rune of Extraction', 4],
    ["Artificer's Orb", 2],
    ['Ward Rune', 2],
    ['Mind Rune', 2],
  ];
  for (const [reward, minInputs] of mustHave) {
    const hits = dataset.combos.filter((c) => c.reward === reward);
    if (!hits.length) problems.push(`recompensa ausente: ${reward}`);
    else if (!hits.some((c) => c.inputs.length >= minInputs)) problems.push(`inputs suspeitos para ${reward}`);
  }
  if (problems.length) throw new Error('Dataset invalido:\n - ' + problems.join('\n - '));
}

async function main() {
  const args = process.argv.slice(2);
  const fileIdx = args.indexOf('--file');
  let html;
  let sourceUrl = SOURCE_URL;
  let fetchedAt = new Date().toISOString();

  if (fileIdx >= 0 && args[fileIdx + 1]) {
    html = fs.readFileSync(path.resolve(args[fileIdx + 1]), 'utf8');
    sourceUrl = 'file://' + path.resolve(args[fileIdx + 1]);
  } else {
    const res = await fetch(SOURCE_URL, { headers: { 'User-Agent': UA, Accept: 'text/html' } });
    if (!res.ok) throw new Error(`poe2db respondeu ${res.status}`);
    html = await res.text();
  }

  const combos = parseCombos(html);
  const dataset = buildDataset(combos, { sourceUrl, fetchedAt });
  validate(dataset);

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(dataset, null, 1));

  const byKind = {};
  for (const c of combos) byKind[c.rewardKind] = (byKind[c.rewardKind] || 0) + 1;
  console.log(`OK: ${dataset.count} combinacoes salvas em ${OUT_FILE}`);
  console.log(`   recompensas-item unicas: ${dataset.itemRewardCount} | runas de entrada unicas: ${dataset.runeCount}`);
  console.log(`   tipos de recompensa: ${JSON.stringify(byKind)}`);
}

module.exports = { parseCombos, buildDataset, validate, EXPECTED_COUNT, OUT_FILE, SOURCE_URL };

if (require.main === module) {
  main().catch((e) => {
    console.error('Falha ao gerar dataset:', e.message);
    process.exit(1);
  });
}
