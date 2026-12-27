'use strict';

const fs = require('fs');
const path = require('path');
const { ROOT } = require('./config');

const DATASET_FILE = path.join(ROOT, 'data', 'runeshape-combos.json');

let cachedDataset = null;
let cachedIndex = null;

function loadDataset() {
  if (cachedDataset) return cachedDataset;
  const raw = JSON.parse(fs.readFileSync(DATASET_FILE, 'utf8'));
  if (!raw || !Array.isArray(raw.combos) || !raw.combos.length) {
    throw new Error('data/runeshape-combos.json invalido ou vazio. Rode: npm run dataset');
  }
  cachedDataset = raw;
  return raw;
}

/**
 * Monta a lista de itens do dataset (recompensas especificas + runas de entrada).
 * Recompensas aleatorias ("Unique Ring", "Very Rare Unique item", "5x Random Currency")
 * e genéricas ("Uncut Skill Gem" sem nivel) ficam de fora da tabela de precos.
 *
 * item = {
 *   name, kind: 'reward' | 'input' | 'both',
 *   produces: [combo...]  (combos que geram este item),
 *   consumes: [combo...]  (combos que usam este item como insumo)
 * }
 */
function buildIndex(dataset) {
  if (cachedIndex) return cachedIndex;
  const map = new Map();
  const ensure = (name) => {
    let it = map.get(name);
    if (!it) {
      it = { name, kind: 'input', produces: [], consumes: [] };
      map.set(name, it);
    }
    return it;
  };
  for (const c of dataset.combos) {
    for (const input of c.inputs) ensure(input).consumes.push(c);
    if (c.rewardKind === 'item') ensure(c.reward).produces.push(c);
  }
  const items = [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'en'));
  for (const it of items) {
    it.kind = it.produces.length && it.consumes.length ? 'both' : (it.produces.length ? 'reward' : 'input');
  }
  cachedIndex = { items, byName: map };
  return cachedIndex;
}

module.exports = { DATASET_FILE, loadDataset, buildIndex };
