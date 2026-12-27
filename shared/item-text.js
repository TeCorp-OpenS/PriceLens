/*
 * shared/item-text.js
 * Interpreta o texto copiado do jogo (Ctrl+C) e descobre o nome do item.
 * Funciona no Node (server/electron) e no navegador (script classico) via UMD.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ItemText = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TAG_RE = /<<set:[^>]*>>/g;
  var DASH_RE = /^-{3,}$/;

  function normalizeKey(value) {
    return String(value == null ? '' : value)
      .replace(/[\u2018\u2019\u02bc]/g, "'")
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function cleanNameLine(line) {
    return String(line || '')
      .replace(TAG_RE, '')
      .replace(/\{[^{}]*\}/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Formato de copia de item do PoE 2:
   *   Item Class: Stackable Currency
   *   Rarity: Currency
   *   Ancient Rune of Blades
   *   --------
   *   Stack Size: 1/10
   * O nome fica na primeira linha nao vazia depois de "Rarity:".
   * Se o texto nao tiver "Rarity:", assume que e um nome solto (primeira linha).
   */
  function parseClipboardText(raw) {
    var text = String(raw == null ? '' : raw).replace(/\r\n?/g, '\n').replace(TAG_RE, '');
    if (!text.trim()) return { name: '', isItemCopy: false };
    var lines = text.split('\n').map(function (l) {
      return l.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();
    });

    var rarityIdx = -1;
    for (var i = 0; i < lines.length; i++) {
      if (/^Rarity:/i.test(lines[i])) { rarityIdx = i; break; }
    }
    if (rarityIdx >= 0) {
      for (var j = rarityIdx + 1; j < lines.length; j++) {
        if (!lines[j]) continue;
        if (DASH_RE.test(lines[j])) break;
        var name = cleanNameLine(lines[j]);
        if (name) return { name: name, isItemCopy: true };
      }
      return { name: '', isItemCopy: true };
    }

    for (var k = 0; k < lines.length; k++) {
      if (lines[k] && !DASH_RE.test(lines[k])) {
        return { name: cleanNameLine(lines[k]), isItemCopy: false };
      }
    }
    return { name: '', isItemCopy: false };
  }

  function escapeRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /**
   * Descobre qual item conhecido corresponde ao texto copiado.
   * 1) nome extraido do clipboard bate exatamente com um item conhecido;
   * 2) senao, procura o nome conhecido mais longo contido no texto (com fronteira de palavra).
   * Retorna { name, matchedBy: 'clipboard' | 'substring' | 'none', clipboardName }.
   */
  function resolveItemName(raw, names) {
    var list = Array.isArray(names) ? names : [];
    var byKey = {};
    var i;
    for (i = 0; i < list.length; i++) {
      var nm = list[i];
      if (!nm) continue;
      var k = normalizeKey(nm);
      if (k && !byKey[k]) byKey[k] = nm;
    }

    var parsed = parseClipboardText(raw);
    var clipKey = normalizeKey(parsed.name);
    var clipKeyNoQty = clipKey.replace(/\s+x\s*\d+$/, '');
    if (clipKey && byKey[clipKey]) {
      return { name: byKey[clipKey], matchedBy: 'clipboard', clipboardName: parsed.name };
    }
    if (clipKeyNoQty && byKey[clipKeyNoQty]) {
      return { name: byKey[clipKeyNoQty], matchedBy: 'clipboard', clipboardName: parsed.name };
    }

    var hay = normalizeKey(String(raw == null ? '' : raw).replace(TAG_RE, ''));
    var sorted = Object.keys(byKey).sort(function (a, b) { return b.length - a.length; });
    for (var s = 0; s < sorted.length; s++) {
      var key = sorted[s];
      if (key.length < 4) continue;
      var re = new RegExp('(^|[^a-z0-9])' + escapeRe(key) + '($|[^a-z0-9])');
      if (re.test(hay)) {
        return { name: byKey[key], matchedBy: 'substring', clipboardName: parsed.name };
      }
    }
    return { name: parsed.name || '', matchedBy: 'none', clipboardName: parsed.name || '' };
  }

  return {
    normalizeKey: normalizeKey,
    parseClipboardText: parseClipboardText,
    resolveItemName: resolveItemName
  };
});
