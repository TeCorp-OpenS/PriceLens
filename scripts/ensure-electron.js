'use strict';

/**
 * Garante que o binario do Electron foi baixado (algumas instalacoes do npm pulam o postinstall).
 * Chamado automaticamente pelo "npm start" (script prestart).
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const electronDir = path.resolve(__dirname, '..', 'node_modules', 'electron');
const exe = process.platform === 'win32'
  ? path.join(electronDir, 'dist', 'electron.exe')
  : process.platform === 'darwin'
    ? path.join(electronDir, 'dist', 'Electron.app')
    : path.join(electronDir, 'dist', 'electron');

if (fs.existsSync(exe)) process.exit(0);

if (!fs.existsSync(path.join(electronDir, 'install.js'))) {
  console.error('[setup] Electron nao esta instalado. Rode: npm install');
  process.exit(1);
}

console.log('[setup] Binario do Electron ausente; baixando (pode demorar um pouco)...');
const r = spawnSync(process.execPath, [path.join(electronDir, 'install.js')], { stdio: 'inherit' });
if (r.status !== 0 || !fs.existsSync(exe)) {
  console.error('[setup] Falha ao baixar o Electron. Tente manualmente: node node_modules/electron/install.js');
  process.exit(1);
}
