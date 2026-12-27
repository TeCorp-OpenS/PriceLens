'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ItemText = require('../shared/item-text.js');
const RewardText = require('../shared/reward-text.js');
const dataset = require('../server/dataset.js');
const history = require('../server/history.js');
const trade = require('../server/trade.js');
const { ROOT } = require('../server/config.js');

// ------------------------------------------------------------------ dataset

test('dataset: 324 combinacoes parseadas do poe2db', () => {
  const d = dataset.loadDataset();
  assert.equal(d.count, 324);
  assert.equal(d.combos.length, 324);
  assert.equal(d.runeCount, 34);
  assert.equal(d.itemRewardCount, 233);
  assert.equal(d.runes.length, 34);
  for (const c of d.combos) {
    assert.ok(c.reward && c.reward.length > 0, `combo ${c.id} sem recompensa`);
    assert.ok(Array.isArray(c.inputs) && c.inputs.length >= 2 && c.inputs.length <= 10, `combo ${c.id} com insumos estranhos`);
    assert.ok(c.rewardQty >= 1);
    assert.ok(/^Lv\d+/.test(c.level), `combo ${c.id} sem faixa de nivel`);
  }
});

test('dataset: receitas do print estao presentes e corretas', () => {
  const d = dataset.loadDataset();
  const one = (name, qty) => d.combos.filter((c) => c.reward === name && c.rewardQty === qty);

  const vital = one('Rune of Vital Flame', 1);
  assert.equal(vital.length, 1);
  assert.deepEqual(vital[0].inputs, ['Volcanic Rune', 'Lightning Rune', 'Earth Rune', 'Tempest Rune']);

  const blades = one('Ancient Rune of Blades', 1);
  assert.equal(blades.length, 1);
  assert.deepEqual(blades[0].inputs, ['Volcanic Rune', 'Cyclonic Rune', 'Stone Rune', 'Rage Rune']);
  assert.equal(blades[0].act, 'Act4');

  for (const name of ['Ancient Rune of Extraction', 'Ancient Rune of Dueling', 'Ancient Rune of Retaliation', 'Ancient Rune of Animosity', 'Ancient Rune of the Horde']) {
    const hits = one(name, 1);
    assert.equal(hits.length, 1, `${name} deveria ter 1 receita`);
    assert.equal(hits[0].inputs.length, 4, `${name} deveria ter 4 runas`);
  }

  // Artificer's Orb: 2x (Volcanic + Vision) e 1x (Arcane + Tempest) e 3x (Stone + Vision + Prismatic)
  const art = d.combos.filter((c) => c.reward === "Artificer's Orb");
  assert.equal(art.length, 3);
  const two = art.find((c) => c.rewardQty === 2);
  assert.deepEqual(two.inputs, ['Volcanic Rune', 'Vision Rune']);

  const ward = one('Ward Rune', 1);
  assert.deepEqual(ward[0].inputs, ['Volcanic Rune', 'Fire Rune']);
  const mind = one('Mind Rune', 1);
  assert.deepEqual(mind[0].inputs, ['Volcanic Rune', 'Fire Rune']);
});

test('dataset: recompensas aleatorias ficam fora da tabela de precos', () => {
  const d = dataset.loadDataset();
  const idx = dataset.buildIndex(d);
  const both = idx.items.filter((i) => i.kind === 'both').length;
  assert.equal(idx.items.length, 263);
  assert.equal(233 + 34 - both, idx.items.length);
  assert.ok(both > 0 && both < 34, `itens que sao insumo e recompensa: ${both}`);
  assert.ok(!idx.byName.has('Unique Ring'));
  assert.ok(!idx.byName.has('Very Rare Unique item'));
  assert.ok(!idx.byName.has('5x Random Currency'));
  const randomUnique = d.combos.filter((c) => c.rewardKind === 'random-unique');
  assert.equal(randomUnique.length, 24);
  const ward = idx.byName.get('Ward Rune');
  assert.ok(ward.consumes.length > 0, 'Ward Rune e insumo em outras receitas');
  const blades = idx.byName.get('Ancient Rune of Blades');
  assert.equal(blades.produces.length, 1);
  assert.equal(blades.kind, 'reward');
  const volcanic = idx.byName.get('Volcanic Rune');
  assert.equal(volcanic.kind, 'input');
  assert.ok(volcanic.consumes.length > 5);
});

test('dataset: arquivo salvo e JSON valido e rastreavel', () => {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'runeshape-combos.json'), 'utf8'));
  assert.equal(raw.source, 'poe2db.tw');
  assert.match(raw.sourceUrl, /Runeshape_Combinations/);
  assert.ok(raw.fetchedAt);
});

// ------------------------------------------------------------------ ItemText

const FAMILIAS = ['Ancient Rune of Blades', 'Ancient Rune of Extraction', 'Artificer\'s Orb', 'Ward Rune', 'Lesser Ward Rune', 'Warding Rune of Protection', 'Mind Rune', 'Rune of Vital Flame', 'Divine Orb', 'Exalted Orb'];

test('ItemText: extrai o nome de uma copia de item do PoE 2 (Ctrl+C)', () => {
  const copied = [
    'Item Class: Stackable Currency',
    'Rarity: Currency',
    'Ancient Rune of Blades',
    '--------',
    'Stack Size: 3/10',
    '--------',
    'Requires: Level 30',
    '--------',
    'Sword: 20% reduced Movement Speed Penalty while Readied',
  ].join('\n');
  const parsed = ItemText.parseClipboardText(copied);
  assert.equal(parsed.isItemCopy, true);
  assert.equal(parsed.name, 'Ancient Rune of Blades');

  const res = ItemText.resolveItemName(copied, FAMILIAS);
  assert.equal(res.name, 'Ancient Rune of Blades');
  assert.equal(res.matchedBy, 'clipboard');
});

test('ItemText: aceita nome solto, com x2 junto e tags <<set:...>>', () => {
  assert.equal(ItemText.resolveItemName('Ancient Rune of Blades', FAMILIAS).name, 'Ancient Rune of Blades');
  assert.equal(ItemText.resolveItemName('Artificer\'s Orb x2', FAMILIAS).name, 'Artificer\'s Orb');
  assert.equal(ItemText.resolveItemName('Ancient Rune of Blades x3', FAMILIAS).matchedBy, 'clipboard');

  const withTags = 'Item Class: Stackable Currency\nRarity: Currency\n<<set:MS>><<set:M>><<set:S>>Ancient Rune of Blades\n--------\nStack Size: 1/10';
  assert.equal(ItemText.resolveItemName(withTags, FAMILIAS).name, 'Ancient Rune of Blades');
});

test('ItemText: normaliza CRLF, acentos tipograficos e espacos', () => {
  const raw = 'Item Class: Stackable Currency\r\nRarity: Currency\r\n  Ancient   Rune of Blades \r\n--------\r\n';
  assert.equal(ItemText.resolveItemName(raw, FAMILIAS).name, 'Ancient Rune of Blades');
  const curly = 'Item Class: Stackable Currency\nRarity: Currency\nArtificer\u2019s Orb\n--------\n';
  assert.equal(ItemText.resolveItemName(curly, FAMILIAS).name, "Artificer's Orb");
});

test('ItemText: escolhe o nome mais longo quando um e prefixo de outro', () => {
  // "Ward Rune" esta contido em "Lesser Ward Rune": o mais longo deve vencer
  assert.equal(ItemText.resolveItemName('Lesser Ward Rune', FAMILIAS).name, 'Lesser Ward Rune');
  assert.equal(ItemText.resolveItemName('Ward Rune', FAMILIAS).name, 'Ward Rune');
  // "Warding Rune of Protection" contem "Ward Rune"? nao (Warding != Ward Rune), mas "Rune of ..." nao deve casar errado
  assert.equal(ItemText.resolveItemName('Warding Rune of Protection', FAMILIAS).name, 'Warding Rune of Protection');
});

test('ItemText: procura nome conhecido dentro de texto maior (ex.: copia do trade)', () => {
  const tradeText = 'Ancient Rune of Blades\nStack Size: 1/10\nPrice: 1 exalted\nSeller: alguem';
  const res = ItemText.resolveItemName(tradeText, FAMILIAS);
  assert.equal(res.name, 'Ancient Rune of Blades');
  assert.equal(res.matchedBy, 'clipboard'); // primeira linha e o nome
  const messy = 'olha esse item aqui -> "Rune of Vital Flame" barato demais';
  const res2 = ItemText.resolveItemName(messy, FAMILIAS);
  assert.equal(res2.name, 'Rune of Vital Flame');
  assert.equal(res2.matchedBy, 'substring');
});

test('ItemText: texto desconhecido nao casa com nada', () => {
  const res = ItemText.resolveItemName('Item Class: Body Armours\nRarity: Rare\nDoom Bane\nVaal Regalia\n--------\nArmour: 1000', FAMILIAS);
  assert.equal(res.matchedBy, 'none');
  assert.equal(res.name, 'Doom Bane');
  assert.equal(ItemText.resolveItemName('', FAMILIAS).matchedBy, 'none');
  assert.equal(ItemText.resolveItemName('   \n  ', FAMILIAS).matchedBy, 'none');
});

test('ItemText: nao casa pedaco de palavra', () => {
  const res = ItemText.resolveItemName('um texto qualquer com Ward Runes e Mind Runes', FAMILIAS);
  // "Ward Runes" nao e "Ward Rune" (tem 's' depois) e "Mind Runes" tambem nao
  assert.equal(res.matchedBy, 'none');
});

// ------------------------------------------------------------------ RewardText (OCR do print)

// Nomes conhecidos como no app: itens do dataset + itens do poe.ninja (aqui os que aparecem no print)
const PRINT_NAMES = dataset.buildIndex(dataset.loadDataset()).items.map((i) => i.name).concat([
  "Blacksmith's Whetstone", "Arcanist's Etcher", "Armourer's Scrap",
  'Orb of Transmutation', 'Orb of Augmentation', 'Divine Orb', 'Exalted Orb', 'Chaos Orb',
]);

test('RewardText: le a lista de recompensas do print real (data/samples/exemplo.png)', () => {
  // Linhas reais devolvidas pelo OCR do Windows no exemplo.png (recorte com coordenadas)
  const lines = [
    { text: 'iwatlDW6', x: 321, y: 124 },
    { text: "6x Blacksmith's Whetstone", x: 310, y: 163 },
    { text: "6x Arcanist's Etcher", x: 372, y: 211 },
    { text: "6x Armourer's Scrap", x: 364, y: 258 },
    { text: 'GAME PAUSED', x: 1161, y: 141 },
    { text: "4x Blacksmith's Whetstone", x: 309, y: 305 },
    { text: "4x Arcanist's Etcher", x: 371, y: 352 },
    { text: "4x Armourer's Scrap", x: 363, y: 400 },
    { text: 'Monster Level: 79', x: 2409, y: 71 },
    { text: 'Speak to Ailith', x: 2098, y: 497 },
    { text: 'More than 50 monsters remain', x: 2301, y: 169 },
  ];
  const res = RewardText.parseRewardLines(lines, PRINT_NAMES);
  assert.deepEqual(res.rewards.map((r) => [r.qty, r.name]), [
    [6, "Blacksmith's Whetstone"],
    [6, "Arcanist's Etcher"],
    [6, "Armourer's Scrap"],
    [4, "Blacksmith's Whetstone"],
    [4, "Arcanist's Etcher"],
    [4, "Armourer's Scrap"],
  ]);
  assert.equal(res.unmatched.length, 0);
  assert.ok(res.rewards.every((r) => r.exact && r.qtyExplicit));
  assert.equal(res.lines.length, 11);
});

test('RewardText: le o print de pergaminho (data/samples/exemplo2.png) com "1x" lido como "IX"', () => {
  // Linhas reais devolvidas pelo OCR do Windows no exemplo2.png (painel "Runeshape Combinations")
  const lines = [
    { text: 'IX Ancient Rune of Splinters', x: 302, y: 163 },
    { text: 'IX Rune of the Blossom', x: 340, y: 211 },
    { text: 'IX Rune of Culmination', x: 340, y: 258 },
    { text: 'IX Rune of Vitality', x: 383, y: 305 },
    { text: "6x Armourer's Scrap", x: 364, y: 352 },
    { text: 'IX Greater Adept Rune', x: 349, y: 400 },
    { text: 'IX Greater Glacial Rune', x: 342, y: 447 },
    { text: "4x Armourer's Scrap", x: 363, y: 494 },
    { text: 'IX Adept Rune', x: 419, y: 541 },
    { text: 'IX Glacial Rune', x: 411, y: 589 },
    { text: 'GAME PAUSED', x: 1161, y: 141 },
    { text: 'MAP OBJECTIVES', x: 2408, y: 247 },
    { text: 'Defeat Vastweld, the Colossal Guardian', x: 2246, y: 276 },
    { text: 'Complete Rituals and Offer Tribute to the King', x: 2166, y: 643 },
  ];
  const res = RewardText.parseRewardLines(lines, PRINT_NAMES);
  assert.deepEqual(res.rewards.map((r) => [r.qty, r.name]), [
    [1, 'Ancient Rune of Splinters'],
    [1, 'Rune of the Blossom'],
    [1, 'Rune of Culmination'],
    [1, 'Rune of Vitality'],
    [6, "Armourer's Scrap"],
    [1, 'Greater Adept Rune'],
    [1, 'Greater Glacial Rune'],
    [4, "Armourer's Scrap"],
    [1, 'Adept Rune'],
    [1, 'Glacial Rune'],
  ]);
  assert.equal(res.unmatched.length, 0);
  assert.ok(res.rewards.every((r) => r.exact && r.qtyExplicit));
});

test('RewardText: le o print de pergaminho com runas Warding (data/samples/exemplo3.png)', () => {
  const lines = [
    { text: 'lx Warding Rune of Nourishment', x: 261, y: 163 },
    { text: 'IX Warding Rune of Courage', x: 294, y: 211 },
    { text: 'IX Warding Rune of Desperation', x: 263, y: 258 },
    { text: 'IX Warding Rune of Disintegration', x: 269, y: 306 },
    { text: 'IX Warding Rune of Protection', x: 276, y: 352 },
    { text: 'IX Warding Rune of Reinforcement', x: 265, y: 400 },
    { text: 'GAME PAUSED', x: 1161, y: 141 },
    { text: 'Short Allocation', x: 2420, y: 121 },
    { text: 'Speak to Ailith, First of the Keepers in the Monastery', x: 2119, y: 497 },
  ];
  const res = RewardText.parseRewardLines(lines, PRINT_NAMES);
  assert.deepEqual(res.rewards.map((r) => [r.qty, r.name]), [
    [1, 'Warding Rune of Nourishment'],
    [1, 'Warding Rune of Courage'],
    [1, 'Warding Rune of Desperation'],
    [1, 'Warding Rune of Disintegration'],
    [1, 'Warding Rune of Protection'],
    [1, 'Warding Rune of Reinforcement'],
  ]);
  assert.equal(res.unmatched.length, 0);
  assert.ok(res.rewards.every((r) => r.exact && r.qtyExplicit));
});

test('RewardText: variantes de quantidade do OCR (I/l/L = 1, O = 0) e token invalido nao perde a linha', () => {
  const res = RewardText.parseRewardLines([
    'Ix Rune of Vitality',
    'lX Adept Rune',
    'iX Glacial Rune',
    'LX Rune of the Blossom',
    '1Ox Orb of Transmutation',
    'lOx Orb of Augmentation',
    'Ox Divine Orb',
    'Gx Arcanist\u2019s Etcher',
  ], PRINT_NAMES);
  assert.deepEqual(res.rewards.map((r) => [r.qty, r.name]), [
    [1, 'Rune of Vitality'],
    [1, 'Adept Rune'],
    [1, 'Glacial Rune'],
    [1, 'Rune of the Blossom'],
    [10, 'Orb of Transmutation'],
    [10, 'Orb of Augmentation'],
    [null, 'Divine Orb'],
    [null, "Arcanist's Etcher"],
  ]);
  assert.equal(res.unmatched.length, 0);
  // "Gx"/"Ox" nao sao quantidade: qty null (nao chuta), mas o item e reconhecido
  assert.equal(res.rewards.find((r) => r.name === 'Divine Orb').qtyExplicit, false);
});

test('RewardText: tolera erros de OCR no nome e quantidade ilegivel', () => {
  const lines = [
    '6x Blacksmiths Whetstone',
    '4x Arcanist\u2019s Etcher',
    'Gx Armourer\u2019s Scrap',
    '1Ox Orb of Transmutation',
    'Ancient Rune of B1ades',
    '2x Artificers Orb',
  ];
  const res = RewardText.parseRewardLines(lines, PRINT_NAMES);
  assert.deepEqual(res.rewards.map((r) => [r.qty, r.name]), [
    [6, "Blacksmith's Whetstone"],
    [4, "Arcanist's Etcher"],
    [null, "Armourer's Scrap"],
    [10, 'Orb of Transmutation'],
    [1, 'Ancient Rune of Blades'],
    [2, "Artificer's Orb"],
  ]);
  const blades = res.rewards.find((r) => r.name === 'Ancient Rune of Blades');
  assert.equal(blades.exact, false);
  assert.ok(blades.score >= 0.9 && blades.score < 1, `score inesperado: ${blades.score}`);
  assert.equal(blades.qtyExplicit, false); // nome sem "Nx": quantidade considerada 1
  const scrap = res.rewards.find((r) => r.name === "Armourer's Scrap");
  assert.equal(scrap.qty, null); // "Gx" e ilegivel: nao chuta quantidade
  assert.equal(scrap.exact, true);
  assert.equal(res.unmatched.length, 0);
});

test('RewardText: linhas desconhecidas e ruido da tela nao viram recompensa', () => {
  const lines = [
    'GAME PAUSED',
    'Conquerors of Wraeclast League',
    'More than 50 monsters remain',
    'Mausoleum',
    '5x Random Currency',
    '2x Unique Ring',
    '4x Soul of Something Unknown',
    'Runeshape Combinations',
    'Monster Level: 79',
    'Mind Rune x2',
    '6x',
  ];
  const res = RewardText.parseRewardLines(lines, PRINT_NAMES);
  assert.equal(res.rewards.length, 0);
  assert.deepEqual(res.unmatched.map((u) => [u.qty, u.rawName]), [
    [5, 'Random Currency'],
    [2, 'Unique Ring'],
    [4, 'Soul of Something Unknown'],
  ]);
});

test('RewardText: aceita quantidade em linha separada, ordena por y/x e ignora repetidas', () => {
  const res = RewardText.parseRewardLines([
    { text: "4x Blacksmith's Whetstone", x: 0, y: 140 },
    { text: "Blacksmith's Whetstone", x: 40, y: 100 },
    { text: '4x', x: 0, y: 100 },
    '4\u00d7 Blacksmith\u2019s Whetstone',
    { text: '2x Ward Rune', x: 0, y: 200 },
  ], PRINT_NAMES);
  assert.deepEqual(res.rewards.map((r) => [r.qty, r.name, r.qtyExplicit]), [
    [4, "Blacksmith's Whetstone", true],
    [2, 'Ward Rune', true],
  ]);
  assert.equal(res.unmatched.length, 0);
});

// ------------------------------------------------------------------ history / trade helpers

test('history: compactacao mantem 7 dias completos, resume antigos e descarta > 90 dias', () => {
  const now = Date.UTC(2026, 11, 26, 12, 0, 0);
  const H = 3600 * 1000;
  const pts = [];
  // 100 dias de pontos horarios
  for (let t = now - 100 * 24 * H; t <= now; t += H) pts.push({ t, p: 1, v: 0 });
  const out = history._compact(pts, now);
  const last7 = out.filter((p) => now - p.t <= 7 * 24 * H).length;
  const older = out.filter((p) => now - p.t > 7 * 24 * H).length;
  assert.ok(last7 >= 7 * 24, `esperava >= 168 pontos nos ultimos 7 dias, veio ${last7}`);
  assert.ok(older < 500, 'pontos antigos devem ser resumidos');
  assert.ok(out.every((p) => now - p.t <= 90 * 24 * H), 'nada com mais de 90 dias');
  // 7 a 30 dias: no maximo ~1 a cada 6h
  const mid = out.filter((p) => { const age = now - p.t; return age > 7 * 24 * H && age <= 30 * 24 * H; });
  assert.ok(mid.length <= 23 * 4 + 2, `esperava <= ~94 pontos entre 7 e 30 dias, veio ${mid.length}`);
  // ordem preservada
  for (let i = 1; i < out.length; i++) assert.ok(out[i].t > out[i - 1].t);
});

test('trade: mediana', () => {
  assert.equal(trade._median([]), null);
  assert.equal(trade._median([5]), 5);
  assert.equal(trade._median([3, 1, 2]), 2);
  assert.equal(trade._median([4, 1, 3, 2]), 2.5);
});

// ------------------------------------------------------------------ parse do HTML (offline)

test('fetch-dataset: parser lida com recompensa em <a> e em <span> (item unico aleatorio)', () => {
  const { parseCombos } = require('../scripts/fetch-dataset.js');
  // Monta um HTML minimo com 324 blocos: 322 iguais + 2 variantes
  const anchorBlock = (n) => `<div class="col"><div class="d-flex border-top rounded"><div class="flex-shrink-0"></div><div class="flex-grow-1 ms-2"><div class="d-flex justify-content-between"><div><span><a class="whiteitem" href="X_${n}">X ${n}</a> </span> <span class="default small">Lv15-16</span></div><div>0.5 <a href="Economy_chaos"><img class="size32"/></a></div></div><div><a href="Volcanic_Rune"><img class="size32"/></a><a href="Fire_Rune"><img class="size32"/></a></div></div></div></div>`;
  const spanBlock = `<div class="col"><div class="d-flex border-top rounded"><div class="flex-shrink-0"></div><div class="flex-grow-1 ms-2"><div class="d-flex justify-content-between"><div><span>Unique Ring</span> <span class="default small">Lv65-74</span></div><div></div></div><div><a href="Celestial_Rune"><img class="size32"/></a><a href="Wisdom_Rune"><img class="size32"/></a></div></div></div></div>`;
  let html = '';
  for (let i = 1; i <= 322; i++) html += anchorBlock(i);
  html += spanBlock;
  html += anchorBlock(999).replace('</a> </span>', '</a> x2</span>');
  html += spanBlock;
  const combos = parseCombos(html);
  assert.equal(combos.length, 324);
  assert.equal(combos[0].reward, 'X 1');
  assert.equal(combos[0].rewardHref, 'X_1');
  assert.deepEqual(combos[0].inputs, ['Volcanic Rune', 'Fire Rune']);
  assert.equal(combos[0].rewardQty, 1);
  assert.equal(combos[322].reward, 'Unique Ring');
  assert.equal(combos[322].rewardKind, 'random-unique');
  assert.equal(combos[323].rewardQty, 2);
});
