'use strict';

/**
 * Configuracao do PriceLens.
 *
 * - `config.json` na raiz do app e o padrao de fabrica (vai junto no ZIP).
 * - No app empacotado, os ajustes do usuario ficam em %APPDATA%\PriceLens\config.json
 *   (o Electron main define PRICELENS_DATA_DIR / PRICELENS_CONFIG_FILE antes de carregar o servidor).
 * - Em desenvolvimento (npm start), os dados ficam em data/ e os ajustes em config.json na raiz.
 * - `loadConfig()` le fabrica + usuario + variaveis de ambiente e guarda em cache; `saveUserConfig()`
 *   grava so o patch do usuario e limpa o cache (o trade le a config a cada chamada, entao vale na hora).
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const APP_NAME = 'PriceLens';

const DEFAULTS = {
  port: 3217,
  host: '127.0.0.1',
  // Atalhos globais (formato Electron: https://www.electronjs.org/docs/latest/api/accelerator)
  hotkey: 'Alt+C',                // le o clipboard e consulta o item copiado (nao conflita com o Exiled Exchange 2: Ctrl+D / Ctrl+Alt+D)
  toggleHotkey: 'Control+Shift+D', // mostra/esconde o overlay
  printHotkey: 'Control+Alt+S',   // tira 1 print da tela, le as recompensas visiveis (OCR local) e mostra os precos
  defaultLeague: '',              // vazio = liga ativa (primeira do poe.ninja)
  currency: 'divine',             // divine | exalted | chaos
  pollMinutes: 10,                // de quanto em quanto tempo o front pede preco novo
  tradeCacheMinutes: 10,          // cache de consultas ao trade oficial
  tradeMaxListings: 8,            // quantos anuncios buscar por consulta (1-10)
  tradeStatus: 'online',          // online | any
  tradeMinIntervalMs: 3200,       // espacamento minimo entre requisicoes ao trade (limite ~5/15s por IP)
  poesessid: '',                  // opcional: cookie POESESSID para aumentar o limite da GGG
  autoCheckUpdates: true          // consulta a ultima Release no GitHub 1x por dia (sem enviar dados)
};

// Campos que a tela de configuracoes pode alterar via PUT /api/settings
const EDITABLE_KEYS = [
  'hotkey', 'toggleHotkey', 'printHotkey', 'defaultLeague', 'currency',
  'tradeMaxListings', 'tradeStatus', 'autoCheckUpdates',
];

let cached = null;

function dataDir() {
  return process.env.PRICELENS_DATA_DIR
    ? path.resolve(process.env.PRICELENS_DATA_DIR)
    : path.join(ROOT, 'data');
}

function dataPath(...parts) {
  return path.join(dataDir(), ...parts);
}

function factoryConfigPath() {
  return path.join(ROOT, 'config.json');
}

function userConfigPath() {
  return process.env.PRICELENS_CONFIG_FILE
    ? path.resolve(process.env.PRICELENS_CONFIG_FILE)
    : factoryConfigPath();
}

function readJson(file, label) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn(`[config] ${label} invalido (${file}), usando os padroes:`, e.message);
    return {};
  }
}

function loadConfig({ reload = false } = {}) {
  if (cached && !reload) return cached;
  const factoryFile = factoryConfigPath();
  const userFile = userConfigPath();
  const factory = readJson(factoryFile, 'config.json de fabrica');
  const user = userFile !== factoryFile ? readJson(userFile, 'config do usuario') : {};
  const cfg = { ...DEFAULTS, ...factory, ...user };
  if (process.env.PORT) cfg.port = Number(process.env.PORT) || cfg.port;
  if (process.env.POESESSID) cfg.poesessid = process.env.POESESSID;
  cached = cfg;
  return cfg;
}

/** Grava o patch no config.json do usuario (preservando o resto) e recarrega o cache. */
function saveUserConfig(patch) {
  const file = userConfigPath();
  const current = readJson(file, 'config do usuario');
  const next = { ...current, ...patch };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n');
  fs.renameSync(tmp, file);
  cached = null;
  return loadConfig();
}

function pickEditable(cfg) {
  const out = {};
  for (const k of EDITABLE_KEYS) out[k] = cfg[k];
  return out;
}

module.exports = {
  ROOT, APP_NAME, DEFAULTS, EDITABLE_KEYS,
  loadConfig, saveUserConfig, pickEditable,
  dataDir, dataPath, userConfigPath, factoryConfigPath,
};
