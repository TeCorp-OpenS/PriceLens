'use strict';

/**
 * PriceLens — overlay Electron para Path of Exile 2.
 *
 * - Sobe o servidor local (Express) em 127.0.0.1:<porta>
 * - Abre uma janela transparente, sem borda, sempre no topo e fora da barra de tarefas
 * - Icone na bandeja (tray): abrir/esconder, Do print, Ajustes e Sair (fechar a janela so esconde)
 * - Atalho global (padrao Ctrl+D): le o clipboard (item copiado com Ctrl+C no jogo) e mostra o preco
 * - Atalho global (padrao Ctrl+Shift+D): mostra/esconde o overlay na tabela de precos
 * - Atalho global (padrao Ctrl+Alt+S) / botao "Print": tira UM print do monitor, le as
 *   recompensas visiveis com OCR local e mostra os precos (1 acionamento manual = 1 leitura;
 *   nada de monitorar a tela em timer/loop)
 * - Dados/ajustes: em %APPDATA%\PriceLens no app empacotado (data/ e config.json em desenvolvimento)
 */

const { app, BrowserWindow, globalShortcut, clipboard, ipcMain, shell, screen, desktopCapturer, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');

const { APP_NAME, loadConfig, dataPath } = require('../server/config.js');

app.setName(APP_NAME);
const ROOT = path.resolve(__dirname, '..');
const packaged = app.isPackaged;

// Define os caminhos de dados/config ANTES de carregar o servidor (ele usa essas envs).
if (packaged) {
  const runtimeDataDir = process.env.PRICELENS_DATA_DIR
    ? path.resolve(process.env.PRICELENS_DATA_DIR)
    : app.getPath('userData'); // %APPDATA%\PriceLens
  process.env.PRICELENS_DATA_DIR = runtimeDataDir;
  if (!process.env.PRICELENS_CONFIG_FILE) process.env.PRICELENS_CONFIG_FILE = path.join(runtimeDataDir, 'config.json');
  try {
    fs.mkdirSync(runtimeDataDir, { recursive: true });
    app.setPath('userData', runtimeDataDir);
  } catch (e) {
    console.warn('[PriceLens] nao consegui preparar a pasta de dados:', e.message);
  }
} else {
  // Em desenvolvimento, dados e perfil do Chromium ficam dentro do projeto: data/ e data/electron-profile
  try {
    fs.mkdirSync(path.join(ROOT, 'data', 'electron-profile'), { recursive: true });
    app.setPath('userData', path.join(ROOT, 'data', 'electron-profile'));
  } catch (e) {
    console.warn('[PriceLens] nao consegui definir userData local:', e.message);
  }
}

const { startServer } = require('../server/index.js');
const ocr = require('../server/ocr.js');

const WINDOW_FILE = dataPath('window.json');
const ICON_FILE = path.join(ROOT, 'build', 'icon.ico');
const ICON_PNG = path.join(ROOT, 'build', 'icon.png');
const TRAY_ICON_FILE = path.join(ROOT, 'build', 'tray.ico');
const WIDTH = 580;
const HEIGHT = 760;

// Repositorio publico usado no aviso de nova versao (GitHub Releases) e no link "Abrir Releases"
const UPDATE_REPO = 'TeCorp-OpenS/PriceLens';
const RELEASES_URL = `https://github.com/${UPDATE_REPO}/releases`;
const STARTUP_ARG = '--tray';
const APP_USER_MODEL_ID = 'io.github.tecorp-opens.pricelens';

const captureDir = process.env.PRICELENS_CAPTURE || '';
const captureMode = !!captureDir;
// Hook de teste: em vez de capturar a tela, le um PNG ja salvo (usado junto com PRICELENS_CAPTURE).
// PRICELENS_CAPTURE_PRINT=screen forca a captura real da tela no modo de teste.
const printSamplePath = process.env.PRICELENS_CAPTURE_PRINT || '';
const printFromFile = !!printSamplePath && printSamplePath !== 'screen' && printSamplePath !== '1';
// Opcional (depurar OCR): pasta onde uma copia do print capturado e salva
const debugPrintDir = process.env.PRICELENS_DEBUG_PRINT_DIR || '';

let win = null;
let tray = null;
let serverInfo = null;
let saveTimer = null;
let quitting = false;
let printInFlight = false;
let hotkeyGen = 0;
let hotkeyTimers = [];
let lastHotkeyStatus = {};
const startHidden = process.argv.includes(STARTUP_ARG);

function delay(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function defaultBounds() {
  const a = screen.getPrimaryDisplay().workArea;
  return {
    width: WIDTH,
    height: HEIGHT,
    x: Math.round(a.x + a.width - WIDTH - 24),
    y: Math.round(a.y + Math.max(24, (a.height - HEIGHT) / 2 - 40)),
  };
}

function loadBounds() {
  try {
    const b = JSON.parse(fs.readFileSync(WINDOW_FILE, 'utf8'));
    if (Number.isFinite(b.x) && Number.isFinite(b.y)) {
      const visible = screen.getAllDisplays().some((d) => {
        const a = d.workArea;
        return b.x >= a.x - 80 && b.y >= a.y - 80 && b.x < a.x + a.width - 80 && b.y < a.y + a.height - 80;
      });
      if (visible) return { width: WIDTH, height: HEIGHT, x: Math.round(b.x), y: Math.round(b.y) };
    }
  } catch { /* primeira execucao */ }
  return defaultBounds();
}

function scheduleBoundsSave() {
  if (captureMode || saveTimer || !win) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      const [x, y] = win.getPosition();
      fs.mkdirSync(path.dirname(WINDOW_FILE), { recursive: true });
      fs.writeFileSync(WINDOW_FILE, JSON.stringify({ x, y }));
    } catch { /* ignora */ }
  }, 400);
  if (saveTimer.unref) saveTimer.unref();
}

function showOverlay(channel, payload) {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.showInactive();
  win.setAlwaysOnTop(true, 'screen-saver');
  if (channel) win.webContents.send(channel, payload);
}

function quitApp() {
  quitting = true;
  app.quit();
}

function onLookupHotkey() {
  const text = clipboard.readText() || '';
  showOverlay('overlay:lookup', text);
}

function onToggleHotkey() {
  if (!win) return;
  if (win.isVisible()) win.hide();
  else showOverlay('overlay:show', 'table');
}

// O atalho so pede a leitura; quem comanda o fluxo (trocar de aba, mostrar "lendo...", chamar
// overlay:capture-print) e o renderer, para o botao e o atalho usarem exatamente o mesmo caminho.
// Segurar o atalho gera eventos repetidos (auto-repeat): so o primeiro dispara uma leitura,
// para garantir "1 toque manual = 1 captura".
let lastPrintHotkeyAt = 0;
function triggerPrint() {
  if (!win) return;
  showOverlay(); // se o overlay estava escondido, ele aparece ja na aba "Do print"
  win.webContents.send('overlay:print-request');
}
function onPrintHotkey() {
  if (!win) return;
  const now = Date.now();
  const delta = now - lastPrintHotkeyAt;
  lastPrintHotkeyAt = now;
  if (delta < 350) return;
  triggerPrint();
}

/**
 * Uma leitura de print por acionamento manual:
 *   esconde o overlay -> captura o monitor onde ele esta -> mostra o overlay -> OCR local.
 * O PNG fica so em memoria (vai para um arquivo temporario durante o OCR e e apagado em seguida).
 */
async function captureAndReadPrint() {
  if (printInFlight) return { ok: false, error: 'Já existe uma leitura de print em andamento.' };
  printInFlight = true;
  const t0 = Date.now();
  let shown = false;
  try {
    let png;
    let source;
    if (printFromFile) {
      png = await fs.promises.readFile(printSamplePath);
      source = 'file';
    } else {
      if (!win) throw new Error('Janela indisponível.');
      const display = screen.getDisplayMatching(win.getBounds()); // monitor onde o overlay esta
      const scale = display.scaleFactor || 1;
      win.hide();
      await delay(350); // deixa o compositor redesenhar a tela sem o overlay
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: {
          width: Math.round(display.size.width * scale),
          height: Math.round(display.size.height * scale),
        },
        fetchWindowIcons: false,
      });
      const src = sources.find((s) => String(s.display_id) === String(display.id)) || sources[0];
      if (!src || !src.thumbnail || src.thumbnail.isEmpty()) throw new Error('Não consegui capturar a tela.');
      const size = src.thumbnail.getSize();
      png = src.thumbnail.toPNG();
      source = 'screen';
      showOverlay(); // devolve o overlay enquanto o OCR roda
      shown = true;
      console.log(`[print] captura ${size.width}x${size.height} em ${Date.now() - t0} ms`);
    }

    if (debugPrintDir) {
      try {
        fs.mkdirSync(debugPrintDir, { recursive: true });
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        fs.writeFileSync(path.join(debugPrintDir, `print-${stamp}.png`), png);
      } catch (e) {
        console.warn('[print] nao consegui salvar copia de depuracao:', e.message);
      }
    }

    const ocrStart = Date.now();
    const res = await ocr.recognizeBuffer(png);
    const ocrMs = Date.now() - ocrStart;
    console.log(`[print] OCR ${res.width}x${res.height} (${res.language}) ${res.lines.length} linhas em ${ocrMs} ms | total ${Date.now() - t0} ms`);
    return {
      ok: true, source,
      width: res.width, height: res.height, language: res.language,
      lines: res.lines, ocrMs, totalMs: Date.now() - t0,
    };
  } catch (e) {
    return { ok: false, error: e.message || String(e), totalMs: Date.now() - t0 };
  } finally {
    if (!shown && win && !printFromFile && !win.isVisible()) {
      try { showOverlay(); } catch { /* ignora */ }
    }
    printInFlight = false;
  }
}

// ------------------------------------------------------------------ atalhos globais

function tryRegister(accelerator, handler) {
  try {
    return !!accelerator && globalShortcut.register(accelerator, handler);
  } catch {
    return false;
  }
}

const HOTKEY_DEFS = [
  { key: 'hotkey', handler: onLookupHotkey, label: 'consultar item copiado' },
  { key: 'toggleHotkey', handler: onToggleHotkey, label: 'mostrar/esconder' },
  { key: 'printHotkey', handler: onPrintHotkey, label: 'ler recompensas do print' },
];

/**
 * (Re)registra os 3 atalhos globais a partir da config atual.
 * Se falhar (ex.: outro app usa a combinacao), tenta de novo algumas vezes em segundo plano.
 * Devolve o resultado imediato de cada atalho ({ hotkey: bool, toggleHotkey: bool, printHotkey: bool }).
 */
function applyHotkeys({ retries = 4 } = {}) {
  const gen = ++hotkeyGen;
  hotkeyTimers.forEach((t) => clearTimeout(t));
  hotkeyTimers = [];
  try { globalShortcut.unregisterAll(); } catch { /* ignora */ }
  const cfgNow = loadConfig();
  const status = {};
  for (const def of HOTKEY_DEFS) {
    const accel = String(cfgNow[def.key] || '');
    status[def.key] = attemptRegister(gen, def, accel, retries, false);
  }
  return status;
}

function attemptRegister(gen, def, accel, attemptsLeft, isRetry) {
  if (gen !== hotkeyGen) return false;
  if (tryRegister(accel, def.handler)) {
    lastHotkeyStatus[def.key] = true;
    console.log(`[PriceLens] atalho "${accel}" (${def.label}): registrado${isRetry ? ' (retry)' : ''}`);
    return true;
  }
  lastHotkeyStatus[def.key] = false;
  if (attemptsLeft > 0) {
    const t = setTimeout(() => attemptRegister(gen, def, accel, attemptsLeft - 1, true), 1200);
    if (t.unref) t.unref();
    hotkeyTimers.push(t);
    return false;
  }
  console.log(`[PriceLens] atalho "${accel}" (${def.label}): FALHOU (em uso por outro app? troque em Ajustes ou no config.json)`);
  return false;
}

// ------------------------------------------------------------------ bandeja (tray)

function createTray() {
  try {
    let icon = nativeImage.createFromPath(TRAY_ICON_FILE);
    if (icon.isEmpty()) icon = nativeImage.createFromPath(ICON_PNG);
    tray = new Tray(icon);
    tray.setToolTip('PriceLens — preços do Path of Exile 2');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Mostrar overlay', click: () => showOverlay('overlay:show', 'table') },
      { label: 'Do print (ler recompensas)', click: () => triggerPrint() },
      { label: 'Ajustes…', click: () => showOverlay('overlay:show', 'settings') },
      { type: 'separator' },
      { label: 'Sair', click: () => quitApp() },
    ]));
    tray.on('click', () => {
      if (!win) return;
      if (win.isVisible()) win.hide();
      else showOverlay('overlay:show', 'table');
    });
    tray.on('double-click', () => showOverlay('overlay:show', 'table'));
  } catch (e) {
    console.warn('[PriceLens] nao consegui criar o icone da bandeja:', e.message);
  }
}

// ------------------------------------------------------------------ iniciar com o Windows

function startupLinkPath() {
  // %APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\PriceLens.lnk
  return path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'PriceLens.lnk');
}

function isStartupSupported() {
  return process.platform === 'win32' && packaged;
}

function getStartupState() {
  const supported = isStartupSupported();
  let enabled = false;
  if (supported) {
    try { enabled = fs.existsSync(startupLinkPath()); } catch { /* ignora */ }
  }
  return { supported, enabled, path: supported ? startupLinkPath() : null };
}

function setStartupState(enabled) {
  if (!isStartupSupported()) throw new Error('Iniciar com o Windows só está disponível na versão empacotada para Windows.');
  const link = startupLinkPath();
  if (enabled) {
    fs.mkdirSync(path.dirname(link), { recursive: true });
    // 'create' sobrescreve o atalho se ele ja existir; 'replace' falha quando o arquivo ainda nao existe.
    const ok = shell.writeShortcutLink(link, 'create', {
      target: process.execPath,
      args: STARTUP_ARG,
      cwd: path.dirname(process.execPath),
      description: 'PriceLens — preços do Path of Exile 2',
      icon: process.execPath,
      iconIndex: 0,
      appUserModelId: APP_USER_MODEL_ID,
    });
    if (!ok) throw new Error('Não consegui criar o atalho de inicialização do Windows.');
  } else {
    try { fs.unlinkSync(link); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
  return getStartupState();
}

// ------------------------------------------------------------------ atualizacoes (GitHub Releases)

function parseVersion(v) {
  const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?/.exec(String(v || '').trim());
  if (!m) return null;
  return { nums: [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0)], pre: m[4] || '' };
}

function compareVersions(a, b) {
  const pa = parseVersion(a), pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa.nums[i] !== pb.nums[i]) return pa.nums[i] > pb.nums[i] ? 1 : -1;
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1; // 1.0.0 > 1.0.0-beta
  if (!pb.pre) return -1;
  return pa.pre < pb.pre ? -1 : 1;
}

/**
 * Consulta a ultima Release publica no GitHub e compara com a versao do app.
 * Nao envia nenhum dado do usuario; so faz um GET em api.github.com.
 */
async function checkForUpdate() {
  const current = app.getVersion();
  const base = { current, repo: UPDATE_REPO, releasesUrl: RELEASES_URL };
  if (!/^[\w.-]+\/[\w.-]+$/.test(UPDATE_REPO) || /^SEU_USUARIO/i.test(UPDATE_REPO)) {
    return { ...base, ok: false, error: 'Repositório de atualizações ainda não configurado.' };
  }
  let res;
  try {
    res = await fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`, {
      headers: { 'User-Agent': `PriceLens/${current}`, Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) {
    const timedOut = e && (e.name === 'TimeoutError' || e.name === 'AbortError');
    return { ...base, ok: false, error: timedOut ? 'Tempo esgotado ao consultar o GitHub.' : 'Falha de rede ao consultar o GitHub: ' + ((e && e.message) || e) };
  }
  if (res.status === 404) {
    return { ...base, ok: true, latest: null, hasUpdate: false, note: 'Nenhuma release publicada ainda no GitHub.' };
  }
  if (res.status === 403) {
    return { ...base, ok: false, error: 'O GitHub limitou as consultas por agora (HTTP 403). Tente mais tarde.' };
  }
  if (!res.ok) return { ...base, ok: false, error: `GitHub respondeu HTTP ${res.status}.` };
  let rel;
  try { rel = await res.json(); } catch { return { ...base, ok: false, error: 'Resposta inválida do GitHub.' }; }
  const tag = String(rel.tag_name || '').trim();
  const latest = tag.replace(/^v/i, '');
  if (!parseVersion(latest)) return { ...base, ok: false, error: 'A última release não tem uma tag de versão válida.' };
  return {
    ...base, ok: true, latest, tag,
    hasUpdate: compareVersions(latest, current) > 0,
    name: rel.name || tag,
    url: rel.html_url || RELEASES_URL,
    publishedAt: rel.published_at || null,
  };
}

// ------------------------------------------------------------------ janela

function createWindow() {
  const bounds = loadBounds();
  win = new BrowserWindow({
    ...bounds,
    minWidth: WIDTH,
    minHeight: HEIGHT,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false, // janelas transparentes no Windows nao sao redimensionaveis de forma confiavel
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    title: 'PriceLens',
    icon: ICON_FILE,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });
  try { win.setAppDetails({ appId: APP_USER_MODEL_ID, relaunchCommand: process.execPath, relaunchDisplayName: 'PriceLens' }); } catch { /* opcional */ }

  win.setAlwaysOnTop(true, 'screen-saver');
  try { win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch { /* opcional */ }

  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });
  win.on('moved', scheduleBoundsSave);

  win.webContents.on('render-process-gone', (_e, details) => {
    console.error('[PriceLens] renderer caiu:', details && details.reason);
  });

  win.loadURL(`${serverInfo.url}/?overlay=1`);
  win.once('ready-to-show', () => {
    if (captureMode || !startHidden) win.showInactive();
    if (captureMode) runCapture();
  });
}

// Modo de teste visual: PRICELENS_CAPTURE=<pasta> npm start  -> salva um PNG e fecha sozinho
async function runCapture() {
  const name = process.env.PRICELENS_CAPTURE_NAME || 'capture.png';
  const lookup = process.env.PRICELENS_CAPTURE_LOOKUP || '';
  try {
    await delay(Number(process.env.PRICELENS_CAPTURE_WAIT) || 7000);
    const view = process.env.PRICELENS_CAPTURE_VIEW || '';
    if (view) {
      win.webContents.send('overlay:show', view);
      await delay(Number(process.env.PRICELENS_CAPTURE_VIEW_WAIT) || 900);
    }
    if (lookup) {
      win.webContents.send('overlay:lookup', lookup);
      await delay(Number(process.env.PRICELENS_CAPTURE_LOOKUP_WAIT) || 6000);
    }
    if (printSamplePath) {
      win.webContents.send('overlay:print-request');
      await delay(Number(process.env.PRICELENS_CAPTURE_PRINT_WAIT) || 7000);
      win.showInactive(); // a captura real esconde e mostra o overlay; garante que ele esta visivel para o capturePage
      await delay(300);
    }
    const scrollRaw = process.env.PRICELENS_CAPTURE_SCROLL;
    if (scrollRaw != null && scrollRaw !== '' && Number.isFinite(Number(scrollRaw))) {
      const sel = JSON.stringify(process.env.PRICELENS_CAPTURE_SCROLL_SEL || '#viewItem');
      await win.webContents.executeJavaScript(
        "(() => { const v = document.querySelector(" + sel + "); if (v) v.scrollTop = " + Math.round(Number(scrollRaw)) + "; return true; })()"
      ).catch(() => {});
      await delay(400);
    }
    const img = await win.webContents.capturePage();
    fs.mkdirSync(captureDir, { recursive: true });
    fs.writeFileSync(path.join(captureDir, name), img.toPNG());
    console.log('[capture] salvo:', path.join(captureDir, name));
  } catch (e) {
    console.error('[capture] erro:', e.message);
  }
  quitApp();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showOverlay('overlay:show', 'table'));

  app.whenReady().then(async () => {
    try {
      serverInfo = await startServer();
      console.log('[PriceLens] servidor local:', serverInfo.url);
      console.log(`[PriceLens] dados: ${process.env.PRICELENS_DATA_DIR || dataPath()}`);
    } catch (e) {
      console.error('[PriceLens] falha ao subir o servidor local:', e.message);
      app.quit();
      return;
    }

    createWindow();
    createTray();
    lastHotkeyStatus = applyHotkeys();
  });

  app.on('will-quit', () => {
    quitting = true;
    hotkeyTimers.forEach((t) => clearTimeout(t));
    globalShortcut.unregisterAll();
    try { if (tray) tray.destroy(); } catch { /* ignora */ }
    if (serverInfo && serverInfo.server) {
      try { serverInfo.server.close(); } catch { /* ignora */ }
    }
  });

  app.on('window-all-closed', () => {
    // O overlay fecha para a bandeja; o app so encerra pelo menu "Sair" ou pelo botao de energia.
  });
}

// ------------------------- IPC -------------------------
ipcMain.on('overlay:hide', () => { if (win) win.hide(); });

ipcMain.on('overlay:quit', () => quitApp());

ipcMain.on('overlay:open-external', (_e, url) => {
  try {
    const u = new URL(String(url));
    const allowed = ['pathofexile.com', 'www.pathofexile.com', 'poe.ninja', 'www.poe.ninja', 'github.com', 'www.github.com'];
    if (u.protocol === 'https:' && allowed.includes(u.hostname)) shell.openExternal(u.toString());
  } catch { /* url invalida: ignora */ }
});

ipcMain.handle('overlay:read-clipboard', () => clipboard.readText() || '');

ipcMain.handle('overlay:capture-print', () => captureAndReadPrint());

ipcMain.handle('overlay:reapply-hotkeys', () => {
  const status = applyHotkeys({ retries: 4 });
  return { ok: Object.values(status).every(Boolean), status };
});

ipcMain.handle('app:info', () => ({
  version: app.getVersion(),
  packaged,
  platform: process.platform,
  repo: UPDATE_REPO,
  releasesUrl: RELEASES_URL,
  hotkeyStatus: { ...lastHotkeyStatus },
}));

ipcMain.handle('app:check-update', () => checkForUpdate());

ipcMain.handle('settings:get-startup', () => getStartupState());

ipcMain.handle('settings:set-startup', (_e, enabled) => {
  try {
    return { ok: true, ...setStartupState(!!enabled) };
  } catch (e) {
    return { ok: false, error: e.message || String(e), ...getStartupState() };
  }
});
