'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('overlayAPI', {
  isElectron: true,
  // main -> renderer: texto do clipboard quando o atalho global e pressionado
  onLookup(callback) {
    const listener = (_event, text) => callback(text);
    ipcRenderer.on('overlay:lookup', listener);
    return () => ipcRenderer.removeListener('overlay:lookup', listener);
  },
  // main -> renderer: pede para mostrar uma view ('table' | 'item' | 'settings')
  onShow(callback) {
    const listener = (_event, view) => callback(view);
    ipcRenderer.on('overlay:show', listener);
    return () => ipcRenderer.removeListener('overlay:show', listener);
  },
  // main -> renderer: o atalho global de print foi pressionado; o renderer conduz a leitura
  onPrintRequest(callback) {
    const listener = () => callback();
    ipcRenderer.on('overlay:print-request', listener);
    return () => ipcRenderer.removeListener('overlay:print-request', listener);
  },
  // renderer -> main: tira UM print do monitor (escondendo o overlay), roda o OCR local e devolve as linhas lidas
  capturePrint() {
    return ipcRenderer.invoke('overlay:capture-print');
  },
  readClipboard() {
    return ipcRenderer.invoke('overlay:read-clipboard');
  },
  hide() {
    ipcRenderer.send('overlay:hide');
  },
  quit() {
    ipcRenderer.send('overlay:quit');
  },
  openExternal(url) {
    ipcRenderer.send('overlay:open-external', url);
  },
  // re-registra os 3 atalhos globais com a config atual (tela de configuracoes)
  reapplyHotkeys() {
    return ipcRenderer.invoke('overlay:reapply-hotkeys');
  },
  info() {
    return ipcRenderer.invoke('app:info');
  },
  checkUpdate() {
    return ipcRenderer.invoke('app:check-update');
  },
  getStartup() {
    return ipcRenderer.invoke('settings:get-startup');
  },
  setStartup(enabled) {
    return ipcRenderer.invoke('settings:set-startup', !!enabled);
  },
});
