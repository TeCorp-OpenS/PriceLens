/*
 * shared/reward-text.js
 * Interpreta as linhas de OCR de um print e identifica as recompensas do Runeshape
 * mostradas na lista ("6x Blacksmith's Whetstone", "4x Arcanist's Etcher", ...).
 *
 * - Linhas com prefixo de quantidade ("6x ...", "4× ...") sao candidatas a recompensa;
 *   o nome e comparado com os itens conhecidos (exato e depois aproximado, tolerando erros de OCR).
 * - Linhas sem quantidade so valem se forem (quase) exatamente o nome de um item conhecido
 *   (ex.: "Rune of Vital Flame"), para nao confundir textos soltos da tela com recompensas.
 *
 * UMD: funciona no Node (testes/CLI) e no navegador (overlay).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RewardText = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // O OCR as vezes troca 0 por O/o e 1 por l/I/i. Em fontes com serifa (ex.: painel de pergaminho
  // do Runeshape) "1x" sai como "IX"/"Ix"/"lX". O token pode vir so com letras, desde que sejam
  // apenas I/l/O/o (que viram 1/0); "Ox" vira 0 (invalido) e "Gx" nao e quantidade.
  var QTY_PREFIX_RE = /^([0-9OolIiL]{1,3})\s*[xX\u00d7*\u2715\u2716]\s*(\S.*)$/;
  var QTY_ONLY_RE = /^([0-9OolIiL]{1,3})\s*[xX\u00d7*\u2715\u2716]$/;
  var BAD_QTY_RE = /^(\S{1,2})\s*[xX\u00d7]\s+(\S.*)$/;

  // Recompensas do Runeshape que sao gemas (nao tem preco no poe.ninja; sao precificadas pelo trade oficial):
  //   "Skill Level 20: Rain of Blades" (skill com nivel, nivel com O/l/I do OCR)
  //   "Skill: Voltaic Barrier"          (skill sem nivel no print)
  //   "Support: Runic Infusion"         (gema de suporte)
  var GEM_SKILL_LEVEL_RE = /^ski+l+\s+leve?l\s+([0-9OolIiL]{1,2})\s*[:\-;.,|]?\s*(\S.*)$/i;
  var GEM_SKILL_RE = /^ski+l+\s*[:\-;.,|]\s*(\S.*)$/i;
  var GEM_SUPPORT_RE = /^sup+p[o0]rt\s*[:\-;.,|]\s*(\S.*)$/i;

  function parseQtyToken(token) {
    var s = String(token || '');
    if (!s) return 0;
    if (!/[0-9]/.test(s) && !/^[IlLioO]+$/.test(s)) return 0;
    var n = parseInt(s.replace(/[Oo]/g, '0').replace(/[lIiL]/g, '1'), 10);
    return (n >= 1 && n <= 999) ? n : 0;
  }

  /** Normaliza para comparar: minusculas, sem acentos/pontuacao, sem apostrofos, espacos simples. */
  function normalizeName(value) {
    return String(value == null ? '' : value)
      .replace(/[\u2018\u2019\u02bc\u00b4`]/g, "'")
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/\u00a0/g, ' ')
      .replace(/[\u00d7\u2715\u2716]/g, 'x')
      .toLowerCase()
      .replace(/['"`]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function levenshtein(a, b) {
    var la = a.length;
    var lb = b.length;
    if (!la) return lb;
    if (!lb) return la;
    var prev = new Array(lb + 1);
    var cur = new Array(lb + 1);
    var i, j;
    for (j = 0; j <= lb; j++) prev[j] = j;
    for (i = 1; i <= la; i++) {
      cur[0] = i;
      var ca = a.charCodeAt(i - 1);
      for (j = 1; j <= lb; j++) {
        var cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
        var del = prev[j] + 1;
        var ins = cur[j - 1] + 1;
        var sub = prev[j - 1] + cost;
        cur[j] = del < ins ? (del < sub ? del : sub) : (ins < sub ? ins : sub);
      }
      var tmp = prev; prev = cur; cur = tmp;
    }
    return prev[lb];
  }

  /** Similaridade 0..1 entre dois textos ja normalizados. */
  function similarity(a, b) {
    if (a === b) return 1;
    var max = Math.max(a.length, b.length);
    if (!max) return 0;
    if (Math.abs(a.length - b.length) / max > 0.6) return 0;
    return 1 - levenshtein(a, b) / max;
  }

  /** Monta o indice de nomes conhecidos uma unica vez por sessao. */
  function buildIndex(names) {
    var list = [];
    var seen = {};
    var arr = Array.isArray(names) ? names : [];
    for (var i = 0; i < arr.length; i++) {
      var nm = arr[i];
      if (!nm || typeof nm !== 'string') continue;
      var k = normalizeName(nm);
      if (!k || seen[k]) continue;
      seen[k] = true;
      list.push({ name: nm, norm: k, len: k.length });
    }
    return list;
  }

  /**
   * Melhor item conhecido para um trecho lido pelo OCR.
   * Retorna { name, score, exact } ou null.
   */
  function matchName(part, index, minScore) {
    var p = normalizeName(part);
    if (!p) return null;
    var i;
    for (i = 0; i < index.length; i++) {
      if (index[i].norm === p) return { name: index[i].name, score: 1, exact: true };
    }
    var best = null;
    var padded = ' ' + p + ' ';
    for (i = 0; i < index.length; i++) {
      var cand = index[i];
      if (cand.len < 4) continue;
      var score = similarity(p, cand.norm);
      // nome inteiro contido no trecho (com sobra nas pontas, ex.: "Gx Blacksmith's Whetstone")
      if (cand.len >= 8 && score < 1 && padded.indexOf(' ' + cand.norm + ' ') >= 0) {
        var extra = p.length - cand.len;
        var contained = 0.97 - Math.min(0.15, Math.max(0, extra) * 0.012);
        if (contained > score) score = contained;
      }
      if (score >= minScore && score > 0) {
        if (!best || score > best.score || (score === best.score && cand.len > best.len)) {
          best = { name: cand.name, score: score, exact: false, len: cand.len };
        }
      }
    }
    return best ? { name: best.name, score: best.score, exact: false } : null;
  }

  function toLineList(lines) {
    var arr = Array.isArray(lines) ? lines.slice() : [];
    if (arr.length && arr[0] && typeof arr[0] === 'object') {
      arr = arr.filter(function (l) { return l && typeof l.text === 'string'; });
      arr.sort(function (a, b) {
        return ((Number(a.y) || 0) - (Number(b.y) || 0)) || ((Number(a.x) || 0) - (Number(b.x) || 0));
      });
      arr = arr.map(function (l) { return l.text; });
    }
    return arr
      .map(function (s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); })
      .filter(function (s) { return !!s; });
  }

  /**
   * Extrai as recompensas das linhas de OCR.
   *   lines: array de strings ou de { text, x, y } (ordenado por y/x quando ha coordenadas)
   *   names: array de nomes conhecidos (ou indice ja montado com buildIndex)
   *   opts:  { threshold: 0.8 }
   * Retorna:
   *   rewards:   [{ qty, qtyExplicit, name, rawName, raw, score, exact }]
   *   unmatched: [{ qty, rawName, raw }]  -> linhas "Nx ..." que nao casaram com nenhum item conhecido
   *   lines:     todas as linhas normalizadas examinadas
   */
  function parseRewardLines(lines, names, opts) {
    var index = (Array.isArray(names) && names.length && names[0] && typeof names[0] === 'object' && 'norm' in names[0])
      ? names
      : buildIndex(names);
    var threshold = opts && typeof opts.threshold === 'number' ? opts.threshold : 0.8;
    var textLines = toLineList(lines);
    var rewards = [];
    var unmatched = [];
    var seen = {};
    var pendingQty = 0;

    // Item reconhecido numa linha com quantidade ilegivel ("Gx ...", "Ox ..."): nao chuta a quantidade.
    function pushNoQty(hit, namePart, line) {
      var k = '?' + '|' + normalizeName(hit.name);
      if (seen[k]) return;
      seen[k] = true;
      rewards.push({
        qty: null, qtyExplicit: false, name: hit.name, rawName: namePart, raw: line,
        score: hit.score, exact: hit.exact
      });
    }

    for (var i = 0; i < textLines.length; i++) {
      var line = textLines[i];

      var only = QTY_ONLY_RE.exec(line);
      if (only) {
        pendingQty = parseQtyToken(only[1]);
        continue;
      }

      var m = QTY_PREFIX_RE.exec(line);
      if (m) {
        pendingQty = 0;
        var qty = parseQtyToken(m[1]);
        var namePart = m[2].replace(/^[\s\-–—:]+/, '').trim();
        if (!namePart) continue;
        var hit = matchName(namePart, index, threshold);
        if (qty) {
          if (!hit) {
            unmatched.push({ qty: qty, rawName: namePart, raw: line });
            continue;
          }
          var key = qty + '|' + normalizeName(hit.name);
          if (seen[key]) continue;
          seen[key] = true;
          rewards.push({
            qty: qty, qtyExplicit: true, name: hit.name, rawName: namePart, raw: line,
            score: hit.score, exact: hit.exact
          });
        } else {
          // O token parecia quantidade ("Ox ...", "|X ...") mas nao da para ler: o nome ainda vale.
          if (!hit) {
            unmatched.push({ qty: null, rawName: namePart, raw: line });
            continue;
          }
          pushNoQty(hit, namePart, line);
        }
        continue;
      }

      // Quantidade ilegivel (ex.: "Gx Blacksmith's Whetstone"): reconhece o item, mas nao chuta a quantidade.
      var bad = BAD_QTY_RE.exec(line);
      if (bad) {
        pendingQty = 0;
        var badName = bad[2].replace(/^[\s\-–—:]+/, '').trim();
        var badHit = badName ? matchName(badName, index, threshold) : null;
        if (badHit) {
          pushNoQty(badHit, badName, line);
        } else if (badName) {
          unmatched.push({ qty: null, rawName: badName, raw: line });
        }
        continue;
      }

      // Gemas do Runeshape (Skill Level N: X / Skill: X / Support: X): o nome depois do prefixo
      // e comparado com o indice; o reward leva `gem: { kind, level }` para o trade oficial.
      var gem = null;
      var gemName = '';
      var gm;
      var gmLv = GEM_SKILL_LEVEL_RE.exec(line);
      if (gmLv) {
        gem = { kind: 'skill', level: parseQtyToken(gmLv[1]) || null };
        gemName = gmLv[2];
      } else if ((gm = GEM_SUPPORT_RE.exec(line))) {
        gem = { kind: 'support', level: null };
        gemName = gm[1];
      } else if ((gm = GEM_SKILL_RE.exec(line))) {
        gem = { kind: 'skill', level: null };
        gemName = gm[1];
      }
      if (gem) {
        pendingQty = 0;
        gemName = gemName.replace(/^[\s\-\u2013\u2014:]+/, '').trim();
        var gHit = gemName ? matchName(gemName, index, threshold) : null;
        if (!gHit) {
          if (gemName) unmatched.push({ qty: null, rawName: gemName, raw: line });
          continue;
        }
        var gk = 'gem|' + gem.kind + '|' + (gem.level || '') + '|' + normalizeName(gHit.name);
        if (seen[gk]) continue;
        seen[gk] = true;
        rewards.push({
          qty: 1, qtyExplicit: false, name: gHit.name, rawName: gemName, raw: line,
          score: gHit.score, exact: gHit.exact, gem: gem
        });
        continue;
      }

      // Sem "Nx": so aceita se a linha for praticamente o nome de um item conhecido
      // (e nao parecer uma linha de quantidade malformada, ex.: "Mind Rune x2").
      var looksLikeQty = /\d+\s*[xX\u00d7]|[xX\u00d7]\s*\d+/.test(line);
      var bare = null;
      if (!looksLikeQty && line.length >= 5) bare = matchName(line, index, 0.9);
      var acceptBare = bare && (bare.exact || line.length <= bare.name.length * 1.35 + 4);
      if (acceptBare) {
        var hadPending = pendingQty > 0;
        var bqty = hadPending ? pendingQty : 1;
        pendingQty = 0;
        var bkey = bqty + '|' + normalizeName(bare.name);
        if (seen[bkey]) continue;
        seen[bkey] = true;
        rewards.push({
          qty: bqty, qtyExplicit: hadPending, name: bare.name, rawName: line, raw: line,
          score: bare.score, exact: bare.exact
        });
      } else {
        pendingQty = 0;
      }
    }

    return { rewards: rewards, unmatched: unmatched, lines: textLines };
  }

  return {
    normalizeName: normalizeName,
    similarity: similarity,
    buildIndex: buildIndex,
    matchName: matchName,
    parseRewardLines: parseRewardLines
  };
});
