'use strict';

/**
 * OCR local de prints usando o Windows.Media.Ocr (WinRT), via scripts/win-ocr.ps1.
 *
 * - Roda 100% na maquina do usuario: nenhum print sai daqui.
 * - O PNG e gravado num arquivo temporario so para o OCR conseguir le-lo e apagado em seguida.
 * - Disponivel apenas no Windows 10/11 (com pelo menos um pacote de idioma OCR instalado).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { ROOT } = require('./config');

const SCRIPT = path.join(ROOT, 'scripts', 'win-ocr.ps1');
const POWERSHELL = process.platform === 'win32'
  ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  : 'powershell.exe';
const OCR_TIMEOUT_MS = 30000;

function recognizeFile(pngPath, { timeoutMs = OCR_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'win32') {
      reject(new Error('A leitura de print (OCR) está disponível apenas no Windows.'));
      return;
    }
    let child;
    try {
      child = spawn(POWERSHELL, [
        '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
        '-File', SCRIPT, '-Path', pngPath,
      ], { windowsHide: true });
    } catch (e) {
      reject(new Error('Não consegui iniciar o OCR do Windows: ' + e.message));
      return;
    }

    let out = '';
    let err = '';
    let finished = false;
    const finish = (fn, value) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      fn(value);
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignora */ }
      finish(reject, new Error('O OCR demorou demais para responder (timeout).'));
    }, timeoutMs);

    child.stdout.on('data', (d) => { out += d.toString('utf8'); });
    child.stderr.on('data', (d) => { err += d.toString('utf8'); });
    child.on('error', (e) => finish(reject, new Error('Não consegui iniciar o OCR do Windows: ' + e.message)));
    child.on('close', (code) => {
      const text = out.replace(/^\uFEFF/, '').trim();
      if (code !== 0 || !text) {
        const msg = err.replace(/\s+/g, ' ').trim().slice(0, 300) || 'falha desconhecida';
        finish(reject, new Error('OCR do Windows falhou: ' + msg));
        return;
      }
      try {
        const json = JSON.parse(text.slice(text.indexOf('{')));
        const lines = Array.isArray(json.lines) ? json.lines : [];
        finish(resolve, {
          width: Number(json.width) || 0,
          height: Number(json.height) || 0,
          language: String(json.language || ''),
          lines: lines
            .filter((l) => l && typeof l.text === 'string')
            .map((l) => ({
              text: l.text,
              x: Number(l.x) || 0,
              y: Number(l.y) || 0,
              w: Number(l.w) || 0,
              h: Number(l.h) || 0,
            })),
        });
      } catch {
        finish(reject, new Error('O OCR do Windows devolveu uma resposta inválida.'));
      }
    });
  });
}

/** Reconhece o texto de um PNG em memoria (Buffer). */
async function recognizeBuffer(pngBuffer) {
  if (!pngBuffer || !pngBuffer.length) throw new Error('Print vazio.');
  const tmp = path.join(
    os.tmpdir(),
    `pricelens-print-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.png`
  );
  await fs.promises.writeFile(tmp, pngBuffer);
  try {
    return await recognizeFile(tmp);
  } finally {
    try { await fs.promises.unlink(tmp); } catch { /* ignora */ }
  }
}

module.exports = { SCRIPT, recognizeFile, recognizeBuffer };
