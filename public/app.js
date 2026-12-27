/* PriceLens — front-end (overlay Electron ou modo web) */
(function () {
  'use strict';

  var overlay = window.overlayAPI || null;
  var ItemText = window.ItemText;
  var RewardText = window.RewardText;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  var normKey = ItemText.normalizeKey;
  var ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC_MAP[c]; }); }

  var CUR = {
    divine: { label: 'div', noun: 'Divine' },
    exalted: { label: 'ex', noun: 'Exalted' },
    chaos: { label: 'chaos', noun: 'Chaos' }
  };
  var CUR_ORDER = ['divine', 'exalted', 'chaos'];
  var CATEGORY_LABEL = {
    Runes: 'Runa', Currency: 'Moeda', Fragments: 'Fragmento', Abyss: 'Abismo', UncutGems: 'Gema bruta',
    LineageSupportGems: 'Gema de linhagem', Essences: 'Essência', SoulCores: 'Núcleo de alma', Idols: 'Ídolo',
    Ritual: 'Ritual', Expedition: 'Expedição', Delirium: 'Delírio', Breach: 'Brecha', Verisium: 'Verisium', Forgemarks: 'Forgemark'
  };
  var STORAGE = { league: 'rp.league', currency: 'rp.currency', filter: 'rp.filter', sort: 'rp.sort', cat: 'pl.cat' };

  var state = {
    ready: false,
    leagues: [], league: '', defaultLeague: '',
    prices: null,
    dataset: null,
    byKey: new Map(), allNames: [], nameIndex: [], combosById: new Map(),
    groups: [],
    currency: 'divine',
    view: 'table',
    browse: 'runeshape',
    current: null,
    selectedLine: '',
    trade: null, tradeSeq: 0, gemContext: null,
    history: { status: 'idle', points: [] },
    print: { status: 'idle', rewards: [], unmatched: [], rawLines: [] },
    gemPrices: {}, gemSeq: 0,
    settings: {
      info: null, loading: false, error: null, dirty: false,
      saveMsg: '', saveKind: '', hotkeyStatus: null, recording: null, recNote: '',
      startup: null, appInfo: null, checkingUpdate: false, updateResult: null
    },
    updateInfo: null,
    filter: 'all',
    sort: { key: 'price', dir: 'desc' },
    suggest: [], suggestIdx: 0,
    config: { hotkey: 'Alt+C', toggleHotkey: 'Control+Shift+D', printHotkey: 'Control+Alt+S', pollMinutes: 10, currency: 'divine', autoCheckUpdates: true },
    pendingLookup: null
  };

  var toastTimer = null;

  // ------------------------------------------------------------------ utils

  function loadPref(key, fallback) {
    try { var v = localStorage.getItem(key); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  function savePref(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* ignora */ }
  }
  function rates() {
    return (state.prices && state.prices.rates) || { exalted: null, chaos: null };
  }
  function rateFor(cur) {
    if (cur === 'divine') return 1;
    var r = rates()[cur];
    return (typeof r === 'number' && isFinite(r) && r > 0) ? r : null;
  }
  function toCur(div, cur) {
    if (div == null || typeof div !== 'number' || !isFinite(div)) return null;
    var r = rateFor(cur);
    return r == null ? null : div * r;
  }
  function fmtNum(v) {
    if (v == null || typeof v !== 'number' || !isFinite(v)) return '—';
    var abs = Math.abs(v);
    if (abs === 0) return '0';
    if (abs >= 1000) return v.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
    if (abs >= 100) return v.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
    if (abs >= 1) return v.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
    if (abs >= 0.01) return v.toLocaleString('pt-BR', { maximumFractionDigits: 4 });
    if (abs >= 0.0001) return v.toLocaleString('pt-BR', { maximumFractionDigits: 6 });
    return v.toLocaleString('pt-BR', { maximumFractionDigits: 8 });
  }
  function fmtPrice(div, cur) { return fmtNum(toCur(div, cur)); }
  function fmtChange(v) {
    if (v == null || !isFinite(v)) return '—';
    var n = Math.abs(v) < 0.05 ? 0 : v;
    return (n > 0 ? '+' : '') + n.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%';
  }
  function changeClass(v) { return v == null ? 'flat' : (v > 0.05 ? 'up' : (v < -0.05 ? 'down' : 'flat')); }
  function plural(n, sing, plur) { return Number(n) === 1 ? sing : (plur || sing + 's'); }
  function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
  /** Chave do preco de uma gema do print (skill/support): tipo + nivel + nome. */
  function gemKeyOf(r) {
    return (r && r.gem) ? (r.gem.kind + '|' + (r.gem.level || '') + '|' + normKey(r.name)) : '';
  }
  function fmtTime(iso) {
    var d = iso ? new Date(iso) : new Date();
    return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }
  function fmtDateTime(iso) {
    var d = iso ? new Date(iso) : new Date();
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }
  function prettyHotkey(accel) {
    return String(accel || '').split('+').map(function (p) {
      var t = p.trim();
      if (t === 'Control' || t === 'CommandOrControl' || t === 'CmdOrCtrl') return 'Ctrl';
      if (t === 'Command' || t === 'Cmd') return 'Cmd';
      return t;
    }).join('+');
  }
  function currencyLabel(code) {
    if (code === 'divine') return 'div';
    if (code === 'exalted') return 'ex';
    if (code === 'chaos') return 'chaos';
    return String(code || '?');
  }
  function altLine(div, cur) {
    var parts = [];
    CUR_ORDER.forEach(function (c) {
      if (c === cur) return;
      var v = toCur(div, c);
      if (v != null) parts.push('≈ ' + fmtNum(v) + ' ' + CUR[c].label);
    });
    return parts.join(' · ');
  }

  function isUnique(n) { return !!(n && n.kind === 'unique'); }
  function groupCategories() {
    return [{ id: 'runeshape', label: 'Runeshape', categories: [{ id: 'runeshape', label: 'Combinações', kind: 'dataset' }] }].concat(state.groups || []);
  }
  function categoryLabel(id) {
    var groups = groupCategories();
    for (var i = 0; i < groups.length; i++) {
      for (var j = 0; j < groups[i].categories.length; j++) {
        if (groups[i].categories[j].id === id) return groups[i].categories[j].label;
      }
    }
    return CATEGORY_LABEL[id] || id || '';
  }
  function categoryExists(id) {
    if (id === 'runeshape') return true;
    var groups = state.groups || [];
    for (var i = 0; i < groups.length; i++) {
      for (var j = 0; j < groups[i].categories.length; j++) if (groups[i].categories[j].id === id) return true;
    }
    return false;
  }
  /** Linha (variante / corrompido) selecionada de um item unico; null para itens do exchange. */
  function currentLineFor(item) {
    var n = item && item.ninja;
    if (!isUnique(n)) return null;
    var lines = n.lines || [];
    for (var i = 0; i < lines.length; i++) if (lines[i].key === state.selectedLine) return lines[i];
    return lines[0] || null;
  }
  /** Preco/volume/7d/sparkline/chave do historico da linha atual (vale para exchange e unicos). */
  function summaryOf(n, line) {
    if (!n) return null;
    if (isUnique(n)) {
      var ln = line || (n.lines && n.lines[0]);
      if (!ln) return null;
      return { price: ln.price, volume: null, change7d: ln.change7d, sparkline: ln.sparkline || [], listingCount: ln.listingCount, histKey: ln.key, line: ln };
    }
    return { price: n.price, volume: n.volume, change7d: n.change7d, sparkline: n.sparkline || [], listingCount: null, histKey: n.name, line: null };
  }
  /** Baixa liquidez: exchange = volume < 1 div; unico = menos de 5 anuncios no poe.ninja. */
  function lowLiquidity(n, line) {
    if (isUnique(n)) {
      var ln = line || (n.lines && n.lines[0]);
      return !!(ln && typeof ln.listingCount === 'number' && ln.listingCount < 5);
    }
    return !!(n && n.volume < 1);
  }
  function lowLiquidityTitle(n) {
    return isUnique(n)
      ? 'Poucos anúncios no poe.ninja (< 5) — o preço pode não ser confiável'
      : 'Baixa liquidez: volume negociado < 1 div no poe.ninja — o preço pode não ser confiável';
  }

  function showToast(msg, kind) {
    var el = $('#toast');
    el.textContent = msg;
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 4200);
  }

  async function api(url, opts) {
    var res;
    try {
      res = await fetch(url, opts);
    } catch (e) {
      var off = new Error('servidor local indisponível');
      off.code = 'OFFLINE';
      throw off;
    }
    var data = null;
    try { data = await res.json(); } catch (e) { /* resposta sem JSON */ }
    if (!res.ok) {
      var err = new Error((data && data.error) || ('HTTP ' + res.status));
      err.status = res.status;
      err.code = data && data.code;
      err.retryAfter = data && data.retryAfter;
      throw err;
    }
    return data;
  }

  // ------------------------------------------------------------------ boot

  async function init() {
    document.documentElement.classList.toggle('overlay', !!overlay);

    var savedCur = loadPref(STORAGE.currency, '');
    state.currency = CUR[savedCur] ? savedCur : 'divine';
    var savedSort = loadPref(STORAGE.sort, '');
    if (savedSort) { try { var s = JSON.parse(savedSort); if (s && s.key) state.sort = { key: s.key, dir: s.dir === 'asc' ? 'asc' : 'desc' }; } catch (e) { /* ignora */ } }
    var savedFilter = loadPref(STORAGE.filter, '');
    if (['all', 'reward', 'input', 'unpriced'].indexOf(savedFilter) >= 0) state.filter = savedFilter;
    var savedCat = loadPref(STORAGE.cat, '');
    if (savedCat) state.browse = savedCat;

    bindUi();
    updateCurrencyButtons();

    if (overlay) {
      overlay.onLookup(handleLookupText);
      overlay.onShow(function (view) {
        if (view === 'table') showView('table');
        else if (view === 'settings') showView('settings');
        else if (view === 'print') showView('print');
        else { showView('item'); renderItem(); }
      });
      if (overlay.onPrintRequest) overlay.onPrintRequest(runPrintLookup);
    } else {
      $('#btnHide').hidden = true;
      $('#btnQuit').hidden = true;
      $('#btnPrint').hidden = true;
      $('#tabPrint').hidden = true;
      $('#updateBar').hidden = true;
    }

    try {
      var health = await api('/api/health');
      state.config.hotkey = health.hotkey || state.config.hotkey;
      state.config.toggleHotkey = health.toggleHotkey || state.config.toggleHotkey;
      state.config.printHotkey = health.printHotkey || state.config.printHotkey;
      state.config.pollMinutes = health.pollMinutes || state.config.pollMinutes;
      state.config.autoCheckUpdates = health.autoCheckUpdates !== false;
      if (health.currency && !loadPref(STORAGE.currency, '')) {
        state.currency = CUR[health.currency] ? health.currency : state.currency;
        updateCurrencyButtons();
      }
    } catch (e) { /* segue com padroes */ }
    renderHints();

    try {
      state.dataset = await api('/api/dataset');
    } catch (e) {
      setStatus('Falha ao carregar o dataset de Runeshape: ' + e.message + ' — rode "npm run dataset".', 'error');
      return;
    }
    rebuildItems();
    showView('table');

    try {
      var lg = await api('/api/leagues');
      state.leagues = lg.leagues || [];
      state.defaultLeague = lg.defaultLeague || '';
      var sel = $('#selLeague');
      sel.innerHTML = state.leagues.map(function (l) { return '<option value="' + esc(l.id) + '">' + esc(l.name) + '</option>'; }).join('');
      var savedLeague = loadPref(STORAGE.league, '');
      var hasSaved = state.leagues.some(function (l) { return l.id === savedLeague; });
      state.league = hasSaved ? savedLeague : (state.defaultLeague || (state.leagues[0] && state.leagues[0].id) || '');
      sel.value = state.league;
      sel.disabled = !state.leagues.length;
    } catch (e) {
      state.league = '';
      setStatus('Não consegui carregar as ligas do poe.ninja: ' + e.message, 'error', true);
    }

    if (state.league) await loadPrices({ force: false });
    state.ready = true;

    if (state.pendingLookup != null) {
      var pending = state.pendingLookup;
      state.pendingLookup = null;
      handleLookupText(pending);
    }
    startPolling();
    maybeAutoCheckUpdate();
  }

  function startPolling() {
    var minutes = Math.max(1, Number(state.config.pollMinutes) || 10);
    setInterval(function () {
      if (!state.league) return;
      if (!overlay && document.hidden) return;
      loadPrices({ force: false });
    }, minutes * 60 * 1000);
    setInterval(function () {
      $$('.countdown').forEach(function (el) {
        var at = Number(el.getAttribute('data-retry-at')) || 0;
        if (!at) return;
        var secs = Math.max(0, Math.ceil((at - Date.now()) / 1000));
        el.textContent = secs + 's';
      });
    }, 1000);
  }

  function renderHints() {
    var hk = esc(prettyHotkey(state.config.hotkey));
    var hintEl = $('#emptyHint');
    if (hintEl) {
      if (overlay) {
        hintEl.innerHTML = '<strong>Copie um item no jogo</strong> (Ctrl+C) e aperte <kbd id="hintHotkey">' + hk + '</kbd>';
      } else {
        hintEl.innerHTML = '<strong>Copie um item no jogo</strong> (Ctrl+C) e clique em <kbd>Colar</kbd> — ou busque pelo nome acima';
      }
    }
    var f = $('#footer');
    var shortcuts = overlay
      ? '<b>' + esc(prettyHotkey(state.config.hotkey)) + '</b> item copiado · <b>' + esc(prettyHotkey(state.config.printHotkey)) + '</b> print · <b>' + esc(prettyHotkey(state.config.toggleHotkey)) + '</b> mostrar/esconder'
      : 'modo web: use <b>Colar</b> ou a busca (print só no overlay)';
    f.innerHTML = '<span>Preços: poe.ninja (atualiza ~1h) + trade oficial GGG</span><span class="sep">·</span><span>' + shortcuts + '</span>';
  }

  // ------------------------------------------------------------------ data

  async function loadPrices(opts) {
    opts = opts || {};
    if (!state.league) return;
    setLoading(true);
    var league = state.league;
    try {
      var data = await api('/api/prices?league=' + encodeURIComponent(league) + '&refresh=' + (opts.force ? '1' : '0'));
      if (league !== state.league) return;
      state.prices = data;
      rebuildItems();
      setStatus(buildStatusText());
      renderAll();
      if (state.current) fetchHistory(state.current);
    } catch (e) {
      if (league !== state.league) return;
      state.prices = { league: league, rates: { exalted: null, chaos: null }, items: [], fetchedAt: null, error: e.message };
      rebuildItems();
      setStatus('poe.ninja indisponível para "' + league + '": ' + e.message, 'error', true);
      renderAll();
    } finally {
      setLoading(false);
    }
  }

  function setLoading(on) {
    var b = $('#btnRefresh');
    if (!b) return;
    b.classList.toggle('spinning', !!on);
    b.disabled = !!on;
  }

  function buildStatusText() {
    var p = state.prices;
    if (!p || !p.fetchedAt) return p && p.error ? p.error : '';
    var parts = ['poe.ninja ' + fmtDateTime(p.fetchedAt), p.items.length + ' itens'];
    var r = rates();
    if (typeof r.exalted === 'number') {
      parts.push('1 div = ' + fmtNum(r.exalted) + ' ex' + (typeof r.chaos === 'number' ? ' = ' + fmtNum(r.chaos) + ' chaos' : ''));
    }
    if (p.stale) parts.push('⚠ dados em cache (falha ao atualizar)');
    if (p.failedTypes && p.failedTypes.length) {
      parts.push(p.failedTypes.length === 1
        ? '1 categoria do ninja falhou'
        : p.failedTypes.length + ' categorias do ninja falharam');
    }
    return parts.join(' · ');
  }

  function setStatus(text, kind, retry) {
    var el = $('#statusLine');
    el.className = 'statusline' + (kind ? ' ' + kind : '');
    el.innerHTML = esc(text || '') + (retry ? ' <button class="link-btn retry-link" data-action="retry-prices">Tentar de novo</button>' : '');
    el.title = text || '';
  }

  function rebuildItems() {
    var byKey = new Map();
    var items = (state.prices && state.prices.items) || [];
    items.forEach(function (it) {
      var k = normKey(it.name);
      if (!byKey.has(k)) byKey.set(k, { key: k, name: it.name, ninja: it, ds: null });
    });
    var dsItems = (state.dataset && state.dataset.items) || [];
    dsItems.forEach(function (dit) {
      var k = normKey(dit.name);
      var ex = byKey.get(k);
      if (ex) ex.ds = dit;
      else byKey.set(k, { key: k, name: dit.name, ninja: null, ds: dit });
    });
    if (state.prices && Array.isArray(state.prices.groups)) state.groups = state.prices.groups;
    state.byKey = byKey;
    state.allNames = Array.from(byKey.values()).map(function (x) { return x.name; });
    state.nameIndex = RewardText.buildIndex(state.allNames);
    state.combosById = new Map(((state.dataset && state.dataset.combos) || []).map(function (c) { return [c.id, c]; }));
  }

  function getInfo(name) { return state.byKey.get(normKey(name)) || null; }

  // ------------------------------------------------------------------ views

  function showView(view) {
    if (!overlay && view === 'print') view = 'table';
    state.view = ['item', 'print', 'settings', 'table'].indexOf(view) >= 0 ? view : 'table';
    $('#viewItem').hidden = state.view !== 'item';
    $('#viewPrint').hidden = state.view !== 'print';
    $('#viewSettings').hidden = state.view !== 'settings';
    $('#viewTable').hidden = state.view !== 'table';
    $('#tabItem').classList.toggle('active', state.view === 'item');
    $('#tabPrint').classList.toggle('active', state.view === 'print');
    $('#tabTable').classList.toggle('active', state.view === 'table');
    $('#tabSettings').classList.toggle('active', state.view === 'settings');
    if (state.view === 'item') renderItem();
    else if (state.view === 'print') renderPrint();
    else if (state.view === 'settings') openSettings();
    else renderTable();
  }

  function renderAll() {
    if (state.view === 'item') renderItem();
    else if (state.view === 'print') renderPrint();
    else if (state.view === 'settings') { if (!state.settings.dirty) renderSettings(); }
    else renderTable();
  }

  // ------------------------------------------------------------------ item view

  function openItem(name, opts) {
    opts = opts || {};
    var info = getInfo(name);
    if (!info) { showToast('Item não encontrado: ' + name, 'error'); return; }
    state.current = info;
    state.selectedLine = opts.line || '';
    // Gema aberta pelo print: leva tipo/nivel para o trade filtrar o nivel da gema.
    state.gemContext = (opts.gem && opts.gem.kind) ? { name: info.name, kind: opts.gem.kind, level: opts.gem.level || null } : null;
    state.history = { status: 'loading', points: [] };
    hideSuggest();
    var search = $('#search');
    if (search) search.blur();
    showView('item');
    fetchHistory(info);
    fetchTrade(info, { force: !!opts.forceTrade });
  }

  function selectLine(key) {
    if (!state.current || !isUnique(state.current.ninja) || key === state.selectedLine) return;
    state.selectedLine = key;
    state.history = { status: 'loading', points: [] };
    renderItem();
    fetchHistory(state.current);
    fetchTrade(state.current, { force: false });
  }

  async function fetchHistory(info) {
    if (!state.league || !info.ninja) {
      if (state.current === info) state.history = { status: 'ok', points: [] };
      renderChartSection();
      return;
    }
    var sum = summaryOf(info.ninja, currentLineFor(info));
    var histName = sum ? sum.histKey : info.ninja.name;
    try {
      var data = await api('/api/history?league=' + encodeURIComponent(state.league) + '&name=' + encodeURIComponent(histName));
      if (state.current !== info) return;
      state.history = { status: 'ok', points: data.points || [] };
    } catch (e) {
      if (state.current !== info) return;
      state.history = { status: 'error', points: [], error: e.message };
    }
    if (state.current === info) renderChartSection();
  }

  async function fetchTrade(info, opts) {
    opts = opts || {};
    var seq = ++state.tradeSeq;
    if (!state.league) {
      state.trade = { status: 'error', error: 'Sem liga selecionada.', code: 'NO_LEAGUE' };
      renderTradeBox();
      return;
    }
    state.trade = { status: 'loading', name: info.name };
    renderTradeBox();
    var line = currentLineFor(info);
    var lineQuery = (isUnique(info.ninja) && line) ? '&line=' + encodeURIComponent(line.key) : '';
    var gem = (state.gemContext && state.gemContext.name === info.name) ? state.gemContext : null;
    var gemQuery = gem ? ('&kind=' + encodeURIComponent(gem.kind) + (gem.level ? '&level=' + encodeURIComponent(gem.level) : '')) : '';
    try {
      var data = await api('/api/trade?league=' + encodeURIComponent(state.league) + '&name=' + encodeURIComponent(info.name) + '&refresh=' + (opts.force ? '1' : '0') + lineQuery + gemQuery);
      if (seq !== state.tradeSeq || state.current !== info) return;
      state.trade = { status: 'ok', name: info.name, data: data };
    } catch (e) {
      if (seq !== state.tradeSeq || state.current !== info) return;
      state.trade = {
        status: 'error', name: info.name, error: e.message || 'falha no trade oficial', code: e.code,
        retryAfter: e.retryAfter, retryAt: e.retryAfter ? Date.now() + e.retryAfter * 1000 : 0
      };
      if (e.code === 'RATE_LIMITED' && e.retryAfter && e.retryAfter <= 120) {
        var retryInfo = info;
        var retrySeq = seq;
        setTimeout(function () {
          if (state.current === retryInfo && state.tradeSeq === retrySeq && state.trade && state.trade.code === 'RATE_LIMITED') {
            fetchTrade(retryInfo, { force: true });
          }
        }, (e.retryAfter + 1) * 1000);
      }
    }
    renderTradeBox();
  }

  function kindBadge(ds, compact) {
    if (!ds) return '';
    var produces = ds.produces && ds.produces.length;
    var consumes = ds.consumes && ds.consumes.length;
    if (produces && consumes) return '<span class="badge">' + (compact ? 'insumo+rec.' : 'insumo + recompensa') + '</span>';
    if (produces) return '<span class="badge">recompensa</span>';
    return '<span class="badge muted">insumo</span>';
  }

  function renderLineSelector(n, line, cur) {
    var box = $('#itemLines');
    if (!box) return;
    var lines = isUnique(n) ? (n.lines || []) : [];
    if (lines.length < 2) { box.hidden = true; box.innerHTML = ''; return; }
    var unit = CUR[cur].label;
    box.hidden = false;
    box.innerHTML = lines.map(function (l) {
      var active = line && l.key === line.key;
      return '<button type="button" class="line-chip' + (active ? ' active' : '') + '" data-line="' + esc(l.key) + '" title="' + esc(l.label) + '">' +
        '<span class="lc-label">' + esc(l.label) + '</span>' +
        '<span class="lc-price">' + fmtPrice(l.price, cur) + ' ' + esc(unit) + '</span></button>';
    }).join('');
  }

  function renderItem() {
    var empty = $('#itemEmpty');
    var card = $('#itemCard');
    var item = state.current;
    if (!item) { empty.hidden = false; card.hidden = true; return; }
    empty.hidden = true;
    card.hidden = false;

    var cur = state.currency;
    var unit = CUR[cur].label;
    var n = item.ninja;
    var ds = item.ds;
    var unique = isUnique(n);
    var line = currentLineFor(item);
    var sum = summaryOf(n, line);

    $('#itemName').textContent = item.name;
    var sub = $('#itemSub');
    if (sub) {
      if (unique && n.baseType) { sub.hidden = false; sub.textContent = n.baseType; }
      else { sub.hidden = true; sub.textContent = ''; }
    }

    var badges = [];
    if (ds) badges.push(kindBadge(ds, false));
    if (unique) badges.push('<span class="badge">Único</span>');
    if (unique && categoryLabel(n.type)) badges.push('<span class="badge muted">' + esc(categoryLabel(n.type)) + '</span>');
    else if (n && categoryLabel(n.type || n.category)) badges.push('<span class="badge muted">' + esc(categoryLabel(n.type || n.category)) + '</span>');
    if (n && lowLiquidity(n, line)) badges.push('<span class="badge warn" title="' + esc(lowLiquidityTitle(n)) + '">baixa liquidez</span>');
    if (!n) badges.push('<span class="badge warn sem-ninja">sem preço no poe.ninja</span>');
    $('#itemBadges').innerHTML = badges.join('');

    renderLineSelector(n, line, cur);

    if (n && sum) {
      $('#itemPrice').textContent = fmtPrice(sum.price, cur);
      $('#itemPriceUnit').textContent = unit;
      $('#itemPriceAlt').textContent = altLine(sum.price, cur);
      var meta = [];
      if (sum.change7d != null) meta.push('<span class="' + changeClass(sum.change7d) + '">' + fmtChange(sum.change7d) + '</span> em 7 dias');
      if (unique) {
        meta.push('Anúncios: ' + Number(sum.listingCount || 0).toLocaleString('pt-BR') + (lowLiquidity(n, line) ? ' <span class="warn-text" title="' + esc(lowLiquidityTitle(n)) + '">⚠ baixa liquidez</span>' : ''));
        if (line && line.levelRequired) meta.push('Nível ' + line.levelRequired);
      } else {
        meta.push('Volume: ' + fmtPrice(n.volume, cur) + ' ' + unit + (lowLiquidity(n, line) ? ' <span class="warn-text" title="' + esc(lowLiquidityTitle(n)) + '">⚠ baixa liquidez</span>' : ''));
      }
      if (state.prices && state.prices.fetchedAt) meta.push('<span class="dim">poe.ninja ' + esc(fmtDateTime(state.prices.fetchedAt)) + '</span>');
      $('#itemPriceMeta').innerHTML = meta.join('<span class="sep">·</span>');
    } else {
      $('#itemPrice').textContent = '—';
      $('#itemPriceUnit').textContent = '';
      $('#itemPriceAlt').textContent = 'Sem preço no poe.ninja';
      $('#itemPriceMeta').innerHTML = '<span class="dim">Este item não aparece no Currency Exchange do poe.ninja (não é negociável por lá). Veja o trade oficial abaixo.</span>';
    }

    renderChartSection();
    renderTradeBox();
    renderRecipes();
  }

  // ------------------------------------------------------------------ chart

  function currentSeries() {
    var item = state.current;
    if (!item || !item.ninja) return { series: [], title: 'Histórico', note: 'sem dados de mercado para este item' };
    var rate = rateFor(state.currency);
    if (rate == null) return { series: [], title: 'Histórico', note: 'sem cotação para a moeda selecionada' };
    var sum = summaryOf(item.ninja, currentLineFor(item));
    if (!sum) return { series: [], title: 'Histórico', note: 'sem dados de mercado para este item' };

    var pts = (state.history.points || []).filter(function (pt) { return pt && typeof pt.p === 'number' && pt.p > 0; });
    if (pts.length >= 2) {
      return {
        series: pts.map(function (pt) { return { t: pt.t, v: pt.p * rate }; }),
        title: 'Histórico local · ' + pts.length + ' pontos',
        note: 'coletado por este app a cada atualização do poe.ninja'
      };
    }
    var sp = sum.sparkline || [];
    if (sp.length >= 2) {
      var now = Date.now();
      var step = (7 * 24 * 3600 * 1000) / Math.max(1, sp.length - 1);
      var series = sp.map(function (d, i) {
        return { t: now - (sp.length - 1 - i) * step, v: (sum.price / (1 + d / 100)) * rate };
      }).filter(function (x) { return isFinite(x.v) && x.v > 0; });
      return {
        series: series,
        title: 'Tendência 7 dias (poe.ninja)',
        note: 'histórico local ainda sem 2 pontos — ele começa a partir de agora'
      };
    }
    return { series: [], title: 'Histórico', note: '' };
  }

  function renderChartSection() {
    var info = currentSeries();
    $('#chartTitle').textContent = info.title;
    $('#chartNote').textContent = info.note || '';
    var canvas = $('#chart');
    var emptyEl = $('#chartEmpty');
    if (!info.series || info.series.length < 2) {
      canvas.hidden = true;
      emptyEl.hidden = false;
      return;
    }
    canvas.hidden = false;
    emptyEl.hidden = true;
    drawChart(canvas, info.series);
  }

  function drawChart(canvas, series) {
    var dpr = window.devicePixelRatio || 1;
    var cssW = Math.max(220, canvas.clientWidth || 500);
    var cssH = 132;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    canvas.style.height = cssH + 'px';
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    if (!series || series.length < 2) return;

    var padL = 6, padR = 10, padT = 12, padB = 20;
    var w = cssW - padL - padR, h = cssH - padT - padB;
    var ts = series.map(function (p) { return p.t; });
    var vs = series.map(function (p) { return p.v; });
    var tMin = Math.min.apply(null, ts), tMax = Math.max.apply(null, ts);
    var vMin = Math.min.apply(null, vs), vMax = Math.max.apply(null, vs);
    if (vMax === vMin) {
      var bump = Math.abs(vMax) * 0.1 || 1;
      vMax += bump; vMin = Math.max(0, vMin - bump);
    }
    var vPad = (vMax - vMin) * 0.14;
    vMax += vPad; vMin = Math.max(0, vMin - vPad);

    function X(t) { return tMax === tMin ? padL + w / 2 : padL + ((t - tMin) / (tMax - tMin)) * w; }
    function Y(v) { return padT + (1 - (v - vMin) / (vMax - vMin)) * h; }

    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    for (var i = 0; i <= 2; i++) {
      var gy = Math.round(padT + (h * i) / 2) + 0.5;
      ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(cssW - padR, gy); ctx.stroke();
    }

    var up = vs[vs.length - 1] >= vs[0];
    var color = up ? '#74d39a' : '#e87b7b';
    var grad = ctx.createLinearGradient(0, padT, 0, padT + h);
    grad.addColorStop(0, up ? 'rgba(116,211,154,0.30)' : 'rgba(232,123,123,0.30)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');

    ctx.beginPath();
    ctx.moveTo(X(ts[0]), padT + h);
    for (var a = 0; a < series.length; a++) ctx.lineTo(X(ts[a]), Y(vs[a]));
    ctx.lineTo(X(ts[ts.length - 1]), padT + h);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    for (var b = 0; b < series.length; b++) {
      var px = X(ts[b]), py = Y(vs[b]);
      if (b === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(X(ts[ts.length - 1]), Y(vs[vs.length - 1]), 3.2, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();

    ctx.font = '10px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#8f8574';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(fmtNum(vMax), cssW - padR, padT + 3);
    ctx.fillText(fmtNum(vMin), cssW - padR, padT + h - 3);

    ctx.textBaseline = 'alphabetic';
    var days = (tMax - tMin) / 86400000;
    function fmtT(t) {
      var d = new Date(t);
      return days > 2
        ? d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
        : d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    }
    ctx.fillStyle = '#8f8574';
    ctx.textAlign = 'left';
    ctx.fillText(fmtT(tMin), padL, cssH - 5);
    ctx.textAlign = 'right';
    ctx.fillText(fmtT(tMax), cssW - padR, cssH - 5);
  }

  // ------------------------------------------------------------------ trade box

  /**
   * Item fora do poe.ninja (gema do Runeshape): usa o trade oficial como preco principal do card
   * (menor anuncio em destaque + mediana abaixo). Chamado por renderTradeBox a cada mudanca do trade.
   */
  function applyTradeAsPrice(item) {
    if (!item || state.current !== item || item.ninja) return;
    var t = state.trade;
    if (!t || t.name !== item.name) return;
    if (t.status !== 'ok' && t.status !== 'error') return;
    var priceEl = $('#itemPrice');
    if (!priceEl) return;
    if (t.status === 'error') {
      priceEl.textContent = '—';
      $('#itemPriceUnit').textContent = '';
      $('#itemPriceAlt').textContent = 'Trade oficial indisponível';
      $('#itemPriceMeta').innerHTML = '<span class="dim">' + esc(t.error || 'falha no trade oficial') + '</span>';
      return;
    }
    var d = t.data || {};
    if (!d.tradable) return; // nao listavel: o preco segue sem poe.ninja e o aviso fica no bloco do trade
    var cur = state.currency;
    var unit = CUR[cur].label;
    var badges = $('#itemBadges');
    if (badges) {
      var old = badges.querySelector('.sem-ninja');
      if (old && old.parentNode) old.parentNode.removeChild(old);
      if (!badges.querySelector('.trade-badge')) {
        var b = document.createElement('span');
        b.className = 'badge trade-badge';
        b.textContent = 'trade oficial';
        badges.appendChild(b);
      }
    }
    var hasListings = !!(d.listings && d.listings.length);
    if (hasListings) {
      priceEl.textContent = fmtPrice(d.lowest.div, cur);
      $('#itemPriceUnit').textContent = unit;
      $('#itemPriceAlt').textContent = (d.median != null ? 'mediana (top ' + d.listings.length + '): ' + fmtPrice(d.median, cur) + ' ' + unit : '');
    } else {
      priceEl.textContent = '—';
      $('#itemPriceUnit').textContent = '';
      $('#itemPriceAlt').textContent = 'Sem anúncio online no trade oficial';
    }
    var meta = [];
    meta.push('<span class="' + (hasListings ? '' : 'warn-text') + '">' + Number(d.total || 0).toLocaleString('pt-BR') + ' ' + plural(d.total || 0, 'anúncio', 'anúncios') + (hasListings ? ' online' : '') + '</span>');
    if (d.level) {
      if (d.levelFallback) meta.push('<span class="warn-text">sem anúncio no nível ' + Number(d.level) + ' — mostrando outro nível</span>');
      else meta.push('<span>gema de nível ' + Number(d.level) + '</span>');
    }
    if (d.fetchedAt) meta.push('<span class="dim">trade ' + esc(fmtTime(d.fetchedAt)) + (d.cached ? ' · cache 24h' : '') + '</span>');
    $('#itemPriceMeta').innerHTML = meta.join('<span class="sep">·</span>');
  }

  function renderTradeBox() {
    var box = $('#tradeBox');
    var item = state.current;
    var t = state.trade;
    if (!item) { box.innerHTML = ''; return; }
    applyTradeAsPrice(item);
    var cur = state.currency;
    var unit = CUR[cur].label;
    var refreshBtn = ' <button class="link-btn" data-action="trade-retry" title="Consultar o trade oficial de novo agora (ignora o cache)">Atualizar</button>';

    function head(right) {
      return '<div class="box-head"><span class="box-title">Trade oficial</span><span class="muted small">' + (right || '') + '</span></div>';
    }

    if (!t || t.status === 'loading') {
      box.innerHTML = head('') + '<div class="muted small loading">Consultando anúncios no trade oficial…</div>';
      return;
    }

    if (t.status === 'error') {
      var extra = '';
      if (t.code === 'RATE_LIMITED') {
        var secs = t.retryAt ? Math.max(0, Math.ceil((t.retryAt - Date.now()) / 1000)) : (t.retryAfter || 60);
        extra = ' Próxima tentativa automática em <span class="countdown" data-retry-at="' + (t.retryAt || 0) + '">' + secs + 's</span> (limite da GGG por IP; coloque um POESESSID no config.json para aumentar).';
      }
      box.innerHTML = head('') + '<div class="trade-error">' + esc(t.error) + extra + '</div>' +
        '<button class="btn small" data-action="trade-retry">Tentar de novo</button>';
      return;
    }

    var d = t.data;
    var stamp = 'consultado ' + fmtTime(d.fetchedAt) + (d.cached ? ' · cache' : '');

    if (!d.tradable) {
      box.innerHTML = head(stamp) + '<div class="muted small">Não listável no trade oficial — este item não é um base type negociável.</div>';
      return;
    }

    var link = d.tradeUrl
      ? '<button class="link-btn" data-external="' + esc(d.tradeUrl) + '" title="Abrir esta busca no site do trade oficial">Abrir no trade ↗</button>'
      : '';

    if (!d.listings || !d.listings.length) {
      var none = d.total
        ? (d.total + ' ' + plural(d.total, 'anúncio') + ', mas nenhum com preço em moeda reconhecida.')
        : 'Nenhum anúncio online agora.';
      box.innerHTML = head(stamp + ' ·' + refreshBtn) + '<div class="muted small">' + esc(none) + '</div>' + (link ? '<div class="trade-links">' + link + '</div>' : '');
      return;
    }

    var lowV = d.lowest ? toCur(d.lowest.div, cur) : null;
    var medV = d.median != null ? toCur(d.median, cur) : null;
    var rows = d.listings.slice(0, 5).map(function (l, i) {
      var v = toCur(l.div, cur);
      return '<tr>' +
        '<td class="dim">' + (i + 1) + '</td>' +
        '<td class="num">' + fmtNum(v) + ' <span class="unit-sm">' + unit + '</span></td>' +
        '<td class="muted small">' + esc(fmtNum(l.amount) + ' ' + currencyLabel(l.currency)) + '</td>' +
        '<td class="muted small seller" title="' + esc(l.seller) + '">' + esc(l.seller) + '</td>' +
        '</tr>';
    }).join('');

    box.innerHTML = head(d.total + ' ' + plural(d.total, 'anúncio') + ' online · ' + stamp + ' ·' + refreshBtn) +
      (d.level ? '<div class="muted small" style="margin-bottom:6px">' + (d.levelFallback
        ? '<span class="warn-text">⚠ Nenhum anúncio no nível ' + Number(d.level) + ' — mostrando anúncios de qualquer nível.</span>'
        : 'Filtrado para gemas de nível ' + Number(d.level) + '.') + '</div>' : '') +
      '<div class="trade-summary">' +
        '<div class="stat"><span class="k">Menor anúncio</span><span class="v">' + fmtNum(lowV) + ' <span class="unit-sm">' + unit + '</span></span></div>' +
        '<div class="stat"><span class="k">Mediana (top ' + d.listings.length + ')</span><span class="v">' + fmtNum(medV) + ' <span class="unit-sm">' + unit + '</span></span></div>' +
        (link ? '<div class="stat link-stat">' + link + '</div>' : '') +
      '</div>' +
      '<table class="mini-table trade-list"><thead><tr><th>#</th><th class="num">Preço (' + unit + ')</th><th>Anúncio</th><th>Vendedor</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      (d.unconverted ? '<div class="muted small">' + d.unconverted + ' ' + plural(d.unconverted, 'anúncio') + ' em moeda sem cotação no poe.ninja ' + (d.unconverted === 1 ? 'foi ignorado' : 'foram ignorados') + '.</div>' : '') +
      (d.total > d.listings.length ? '<div class="muted small">Mostrando os ' + Math.min(5, d.listings.length) + ' mais baratos de ' + d.total + '.</div>' : '');
  }

  // ------------------------------------------------------------------ recipes (dataset Runeshape)

  function comboLineHtml(c) {
    var chips = c.inputs.map(function (inp) {
      var info = getInfo(inp);
      var hasPrice = !!(info && info.ninja);
      var tip = hasPrice
        ? inp + ' — ' + fmtPrice(info.ninja.price, state.currency) + ' ' + CUR[state.currency].label
        : inp + ' — sem preço no poe.ninja';
      return '<button type="button" class="chip' + (hasPrice ? '' : ' unpriced') + '" data-open="' + esc(inp) + '" title="' + esc(tip) + '">' + esc(inp) + '</button>';
    }).join('');
    var rewardInfo = c.rewardKind === 'item' ? getInfo(c.reward) : null;
    var label = c.rewardQty + '× ' + c.reward;
    var rewardHtml = rewardInfo
      ? '<button type="button" class="chip reward" data-open="' + esc(c.reward) + '" title="Abrir ' + esc(c.reward) + '">' + esc(label) + '</button>'
      : '<span class="chip reward static">' + esc(label) + '</span>';
    var meta = [c.level, c.act].filter(Boolean).join(' · ');
    return '<div class="combo-line">' + chips + '<span class="arrow">→</span>' + rewardHtml +
      (meta ? '<span class="combo-meta">' + esc(meta) + '</span>' : '') + '</div>';
  }

  function renderRecipes() {
    var box = $('#recipesBox');
    var item = state.current;
    if (!item) { box.innerHTML = ''; return; }
    var ds = item.ds;
    if (!ds) {
      box.innerHTML = '<div class="box-head"><span class="box-title">Runeshape</span></div>' +
        '<div class="muted small">Este item não faz parte das 324 combinações do Runeshape (é um item do poe.ninja fora do dataset).</div>';
      return;
    }
    var html = '';
    if (ds.produces && ds.produces.length) {
      var combos = ds.produces.map(function (id) { return state.combosById.get(id); }).filter(Boolean);
      html += '<div class="box-head"><span class="box-title">Receita Runeshape</span><span class="muted small">' +
        (combos.length === 1 ? '1 combinação gera este item' : combos.length + ' combinações geram este item') + '</span></div>';
      html += combos.map(comboLineHtml).join('');
    }
    if (ds.consumes && ds.consumes.length) {
      var rows = ds.consumes.map(function (id) { return state.combosById.get(id); }).filter(Boolean).map(function (c) {
        var rewardInfo = c.rewardKind === 'item' ? getInfo(c.reward) : null;
        var label = c.rewardQty + '× ' + c.reward;
        var rewardHtml = rewardInfo
          ? '<button type="button" class="chip reward" data-open="' + esc(c.reward) + '" title="Abrir ' + esc(c.reward) + '">' + esc(label) + '</button>'
          : '<span class="chip reward static">' + esc(label) + '</span>';
        var meta = [c.level, c.act].filter(Boolean).join(' · ');
        return '<div class="combo-line"><span class="muted small">' + c.inputs.length + ' runa(s)</span><span class="arrow">→</span>' + rewardHtml +
          (meta ? '<span class="combo-meta">' + esc(meta) + '</span>' : '') + '</div>';
      }).join('');
      var openAttr = (ds.produces && ds.produces.length) ? '' : ' open';
      html += '<details class="usage"' + openAttr + '><summary><span class="box-title">Usado como insumo</span> ' +
        '<span class="muted small">em ' + ds.consumes.length + ' ' + plural(ds.consumes.length, 'receita') + '</span></summary><div class="usage-list">' + rows + '</div></details>';
    }
    if (!html) html = '<div class="muted small">Sem receitas Runeshape para este item.</div>';
    box.innerHTML = html;
  }

  // ------------------------------------------------------------------ table view

  function sparkSvg(data, change) {
    if (!Array.isArray(data) || data.length < 2) return '';
    var w = 64, h = 18, pad = 2;
    var min = Math.min.apply(null, data), max = Math.max.apply(null, data);
    var span = max - min || 1;
    var pts = data.map(function (d, i) {
      var px = pad + (i / (data.length - 1)) * (w - pad * 2);
      var py = pad + (1 - (d - min) / span) * (h - pad * 2);
      return px.toFixed(1) + ',' + py.toFixed(1);
    }).join(' ');
    var lastDelta = typeof change === 'number' ? change : data[data.length - 1] - data[0];
    var up = lastDelta >= 0;
    return '<svg class="spark ' + (up ? 'up' : 'down') + '" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true">' +
      '<polyline fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" points="' + pts + '"/></svg>';
  }

  function tableCounts() {
    var c = { all: 0, reward: 0, input: 0, unpriced: 0 };
    ((state.dataset && state.dataset.items) || []).forEach(function (ds) {
      c.all++;
      if (ds.produces && ds.produces.length) c.reward++;
      if (ds.consumes && ds.consumes.length) c.input++;
      var info = state.byKey.get(normKey(ds.name));
      if (!info || !info.ninja) c.unpriced++;
    });
    return c;
  }

  function tableRows() {
    var q = normKey($('#search').value);
    var rows = ((state.dataset && state.dataset.items) || []).map(function (ds) {
      var info = state.byKey.get(normKey(ds.name));
      return { ds: ds, ninja: info ? info.ninja : null };
    });
    rows = rows.filter(function (r) {
      if (state.filter === 'reward' && !(r.ds.produces && r.ds.produces.length)) return false;
      if (state.filter === 'input' && !(r.ds.consumes && r.ds.consumes.length)) return false;
      if (state.filter === 'unpriced' && r.ninja) return false;
      if (q && normKey(r.ds.name).indexOf(q) === -1) return false;
      return true;
    });
    var key = state.sort.key;
    var dir = state.sort.dir === 'asc' ? 1 : -1;
    function val(r) {
      if (key === 'name') return r.ds.name.toLowerCase();
      if (!r.ninja) return null;
      if (key === 'price') return r.ninja.price;
      if (key === 'volume') return r.ninja.volume;
      if (key === 'change') return r.ninja.change7d;
      return null;
    }
    rows.sort(function (a, b) {
      var av = val(a), bv = val(b);
      if (av == null && bv == null) return a.ds.name.localeCompare(b.ds.name, 'en');
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === 'string') return av.localeCompare(bv, 'en') * dir;
      if (av === bv) return a.ds.name.localeCompare(b.ds.name, 'en');
      return (av - bv) * dir;
    });
    return rows;
  }

  function renderFilterChips(counts) {
    var defs = [
      ['all', 'Todos', counts.all],
      ['reward', 'Recompensas', counts.reward],
      ['input', 'Insumos', counts.input],
      ['unpriced', 'Sem preço', counts.unpriced]
    ];
    $('#filterChips').innerHTML = defs.map(function (d) {
      return '<button type="button" class="filter-chip' + (state.filter === d[0] ? ' active' : '') + '" data-filter="' + d[0] + '">' +
        esc(d[1]) + ' <span class="cnt">' + d[2] + '</span></button>';
    }).join('');
  }

  function sortArrow(key) { return state.sort.key === key ? (state.sort.dir === 'asc' ? ' ▲' : ' ▼') : ''; }
  function thHtml(key, label, cls) {
    var c = [cls || '', state.sort.key === key ? 'sorted' : ''].filter(Boolean).join(' ');
    return '<th data-sort="' + key + '"' + (c ? ' class="' + c + '"' : '') + '>' + label + sortArrow(key) + '</th>';
  }

  function renderBrowseNav() {
    var nav = $('#browseNav');
    if (!nav) return;
    nav.innerHTML = groupCategories().map(function (g) {
      return '<div class="nav-group"><div class="nav-group-title">' + esc(g.label) + '</div>' +
        g.categories.map(function (c) {
          return '<button type="button" class="nav-item' + (state.browse === c.id ? ' active' : '') + '" data-cat="' + esc(c.id) + '">' + esc(c.label) + '</button>';
        }).join('') + '</div>';
    }).join('');
  }

  function renderTable() {
    if (!state.dataset) return;
    if (state.browse !== 'runeshape' && !categoryExists(state.browse)) state.browse = 'runeshape';
    renderBrowseNav();
    if (state.browse === 'runeshape') {
      $('#filterChips').hidden = false;
      renderRuneshapeTable();
    } else {
      $('#filterChips').innerHTML = '';
      $('#filterChips').hidden = true;
      renderNinjaTable(state.browse);
    }
  }

  function ninjaRows(cat) {
    var q = normKey($('#search').value);
    var rows = ((state.prices && state.prices.items) || []).filter(function (it) { return it.type === cat; });
    if (q) rows = rows.filter(function (it) { return normKey(it.name).indexOf(q) !== -1; });
    var key = state.sort.key;
    var dir = state.sort.dir === 'asc' ? 1 : -1;
    function val(it) {
      if (key === 'name') return it.name.toLowerCase();
      if (key === 'price') return it.price;
      if (key === 'change') return it.change7d;
      if (key === 'volume') return isUnique(it) ? it.listingCount : it.volume;
      return null;
    }
    rows.sort(function (a, b) {
      var av = val(a), bv = val(b);
      if (av == null && bv == null) return a.name.localeCompare(b.name, 'en');
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === 'string') return av.localeCompare(bv, 'en') * dir;
      if (av === bv) return a.name.localeCompare(b.name, 'en');
      return (av - bv) * dir;
    });
    return rows;
  }

  function renderNinjaTable(cat) {
    var cur = state.currency;
    var unit = CUR[cur].label;
    var wrap = $('#tableWrap');
    var prevScroll = wrap.scrollTop;

    var all = ((state.prices && state.prices.items) || []).filter(function (it) { return it.type === cat; });
    var rows = ninjaRows(cat);
    var anyUnique = all.some(isUnique);
    $('#tableCount').textContent = rows.length + ' de ' + all.length + ' itens · ' + categoryLabel(cat);

    $('#tableHead').innerHTML = '<tr>' +
      thHtml('name', 'Item') +
      thHtml('price', 'Preço (' + unit + ')', 'num') +
      thHtml('change', '7d', 'num') +
      thHtml('volume', anyUnique ? 'Anúncios' : 'Volume', 'num') +
      '<th class="spark-col">7 dias</th></tr>';

    var body = rows.map(function (n) {
      var info = getInfo(n.name);
      var ds = info ? info.ds : null;
      var lowLiq = lowLiquidity(n) ? ' <span class="dot-warn" title="' + esc(lowLiquidityTitle(n)) + '">⚠</span>' : '';
      var changeHtml = n.change7d != null
        ? '<span class="' + changeClass(n.change7d) + '">' + fmtChange(n.change7d) + '</span>'
        : '<span class="dim">—</span>';
      var volHtml = isUnique(n)
        ? Number(n.listingCount || 0).toLocaleString('pt-BR')
        : fmtPrice(n.volume, cur) + ' <span class="unit-sm">' + unit + '</span>';
      var priceHtml = '<span class="price-val">' + fmtPrice(n.price, cur) + '</span> <span class="unit-sm">' + unit + '</span>' + lowLiq;
      var badges = '';
      if (ds) badges += kindBadge(ds, true);
      var tip = 'Ver card, gráfico e anúncios do trade oficial' + (isUnique(n) && n.baseType ? ' — ' + n.baseType : '');
      return '<tr class="row" data-open="' + esc(n.name) + '" title="' + esc(tip) + '">' +
        '<td><div class="cell-name"><span class="name">' + esc(n.name) + '</span>' + badges + '</div></td>' +
        '<td class="num price-cell">' + priceHtml + '</td>' +
        '<td class="num">' + changeHtml + '</td>' +
        '<td class="num">' + volHtml + '</td>' +
        '<td class="spark-col">' + sparkSvg(n.sparkline, n.change7d) + '</td>' +
        '</tr>';
    }).join('');

    if (!rows.length) {
      var msg = state.prices
        ? ('Nenhum item nesta categoria' + (normKey($('#search').value) ? ' para essa busca.' : '.'))
        : 'Carregando preços do poe.ninja…';
      body = '<tr><td colspan="5" class="empty-row">' + msg + '</td></tr>';
    }
    $('#tableBody').innerHTML = body;
    wrap.scrollTop = prevScroll;
  }

  function renderRuneshapeTable() {
    var cur = state.currency;
    var unit = CUR[cur].label;
    var wrap = $('#tableWrap');
    var prevScroll = wrap.scrollTop;

    var counts = tableCounts();
    renderFilterChips(counts);

    var rows = tableRows();
    $('#tableCount').textContent = rows.length + ' de ' + counts.all + ' itens do dataset';

    $('#tableHead').innerHTML = '<tr>' +
      thHtml('name', 'Item') +
      thHtml('price', 'Preço (' + unit + ')', 'num') +
      thHtml('change', '7d', 'num') +
      thHtml('volume', 'Volume', 'num') +
      '<th class="spark-col">7 dias</th></tr>';

    var body = rows.map(function (r) {
      var n = r.ninja, ds = r.ds;
      var lowLiq = (n && n.volume < 1)
        ? ' <span class="dot-warn" title="Baixa liquidez: volume negociado &lt; 1 div no poe.ninja — o preço pode não ser confiável">⚠</span>'
        : '';
      var changeHtml = (n && n.change7d != null)
        ? '<span class="' + changeClass(n.change7d) + '">' + fmtChange(n.change7d) + '</span>'
        : '<span class="dim">—</span>';
      var volHtml = n ? fmtPrice(n.volume, cur) + ' <span class="unit-sm">' + unit + '</span>' : '<span class="dim">—</span>';
      var priceHtml = n
        ? '<span class="price-val">' + fmtPrice(n.price, cur) + '</span> <span class="unit-sm">' + unit + '</span>' + lowLiq
        : '<span class="dim">—</span>';
      var badges = kindBadge(ds, true) + (n ? '' : ' <span class="badge muted">sem preço</span>');
      var tip = n ? 'Ver card, gráfico e anúncios do trade oficial' : 'Sem preço no poe.ninja — clique para ver detalhes e tentar o trade oficial';
      return '<tr class="row' + (n ? '' : ' unpriced') + '" data-open="' + esc(ds.name) + '" title="' + esc(tip) + '">' +
        '<td><div class="cell-name"><span class="name">' + esc(ds.name) + '</span>' + badges + '</div></td>' +
        '<td class="num price-cell">' + priceHtml + '</td>' +
        '<td class="num">' + changeHtml + '</td>' +
        '<td class="num">' + volHtml + '</td>' +
        '<td class="spark-col">' + (n ? sparkSvg(n.sparkline, n.change7d) : '') + '</td>' +
        '</tr>';
    }).join('');

    $('#tableBody').innerHTML = body || '<tr><td colspan="5" class="empty-row">Nenhum item para esse filtro.</td></tr>';
    wrap.scrollTop = prevScroll;
  }

  function onSort(key) {
    if (['name', 'price', 'change', 'volume'].indexOf(key) === -1) return;
    if (state.sort.key === key) state.sort.dir = state.sort.dir === 'asc' ? 'desc' : 'asc';
    else state.sort = { key: key, dir: key === 'name' ? 'asc' : 'desc' };
    savePref(STORAGE.sort, JSON.stringify(state.sort));
    renderTable();
  }

  // ------------------------------------------------------------------ print view (OCR)

  /**
   * Fluxo do botao "Print" e do atalho global (Ctrl+Alt+S):
   *   1 chamada manual -> 1 captura de tela + 1 OCR local -> lista de recompensas reconhecidas.
   * Nao existe timer/loop lendo a tela. O resultado fica em state.print ate o proximo print.
   */
  async function runPrintLookup() {
    if (!overlay || typeof overlay.capturePrint !== 'function') {
      showToast('A leitura de print só está disponível no overlay (Electron).', 'error');
      return;
    }
    if (state.print && state.print.status === 'loading') return;
    if (!state.ready) {
      showToast('Ainda carregando os preços — tente o print de novo em instantes.', 'error');
      return;
    }
    hideSuggest();
    var prev = state.print || {};
    var keep = {
      rewards: prev.rewards || [], unmatched: prev.unmatched || [],
      rawLines: prev.rawLines || [], meta: prev.meta || null
    };
    state.print = { status: 'loading', rewards: keep.rewards, unmatched: keep.unmatched, rawLines: keep.rawLines, meta: keep.meta, error: null };
    showView('print');

    var res = null;
    try {
      res = await overlay.capturePrint();
    } catch (e) {
      state.print = { status: 'error', rewards: keep.rewards, unmatched: keep.unmatched, rawLines: keep.rawLines, meta: keep.meta, error: e.message || String(e) };
      showView('print');
      return;
    }
    if (!res || !res.ok) {
      state.print = { status: 'error', rewards: keep.rewards, unmatched: keep.unmatched, rawLines: keep.rawLines, meta: keep.meta, error: (res && res.error) || 'falha ao capturar a tela' };
      showView('print');
      return;
    }

    var lines = Array.isArray(res.lines) ? res.lines : [];
    var parsed = RewardText.parseRewardLines(lines, state.nameIndex);
    state.print = {
      status: 'ok',
      rewards: parsed.rewards,
      unmatched: parsed.unmatched,
      rawLines: parsed.lines,
      meta: {
        width: res.width, height: res.height, language: res.language, ocrMs: res.ocrMs, totalMs: res.totalMs,
        source: res.source, lineCount: lines.length, at: Date.now()
      },
      error: null
    };
    showView('print');
    pricifyPrintGems(); // skills/supports do Runeshape: preco pelo trade oficial, em fila
  }

  function printRewardRow(r) {
    var info = getInfo(r.name);
    var n = info ? info.ninja : null;
    var ds = info ? info.ds : null;
    var cur = state.currency;
    var unit = CUR[cur].label;

    var qtyTitle = !r.qty
      ? 'Quantidade ilegível no print'
      : (r.qtyExplicit ? 'Quantidade mostrada no print' : (r.qty === 1 ? 'Sem quantidade no print (considerado 1)' : 'Quantidade lida no print'));
    var qtyHtml = r.qty
      ? '<span class="print-qty" title="' + esc(qtyTitle) + '">' + r.qty + '×</span>'
      : '<span class="print-qty unknown" title="' + esc(qtyTitle) + '">?×</span>';

    var badges = '';
    var priceHtml = '';
    var alt = '';
    var hasPrice = false;
    var gemAttr = '';

    if (r.gem) {
      // Gema do Runeshape (skill/support): preco pelo trade oficial (cache de 24h em disco).
      var gkey = gemKeyOf(r);
      var g = state.gemPrices[gkey] || { status: 'loading' };
      gemAttr = ' data-gem-row="' + esc(gkey) + '" data-gem-kind="' + esc(r.gem.kind) + '" data-gem-level="' + esc(r.gem.level || '') + '"';
      badges += '<span class="badge">gema</span> <span class="badge muted">' + (r.gem.kind === 'support' ? 'support' : 'skill') + '</span>';
      if (r.gem.level) badges += ' <span class="badge muted">nível ' + esc(String(r.gem.level)) + '</span>';
      if (g.status === 'loading') {
        priceHtml = '<span class="dim">consultando o trade…</span>';
      } else if (g.status === 'waiting') {
        var waitSecs = Math.max(0, Math.ceil(((g.retryAt || 0) - Date.now()) / 1000));
        badges += ' <span class="badge warn">limite do trade</span>';
        priceHtml = '<span class="dim">tentando de novo em ' + waitSecs + 's…</span>';
      } else if (g.status === 'error') {
        badges += ' <span class="badge warn" title="' + esc(g.error || 'falha no trade oficial') + '">trade indisponível</span>';
        priceHtml = '<span class="dim">—</span>';
        alt = 'Abra o card e clique em Atualizar para tentar de novo';
      } else {
        var gd = g.data || {};
        if (gd.levelFallback) badges += ' <span class="badge warn" title="Nenhum anúncio no nível ' + esc(String(r.gem.level)) + '; mostrando anúncios de qualquer nível.">outro nível</span>';
        if (!gd.tradable) {
          badges += ' <span class="badge muted">não listável no trade</span>';
          priceHtml = '<span class="dim">—</span>';
        } else if (!gd.listings || !gd.listings.length) {
          badges += ' <span class="badge warn">sem anúncio online</span>';
          priceHtml = '<span class="dim">—</span>';
        } else {
          hasPrice = true;
          priceHtml = '<span class="price-val">' + fmtPrice(gd.lowest.div, cur) + '</span> <span class="unit-sm">' + unit + '</span>' +
            (gd.median != null ? '<div class="print-unit-price">mediana (top ' + gd.listings.length + '): ' + fmtPrice(gd.median, cur) + ' ' + unit + '</div>' : '');
          alt = altLine(gd.lowest.div, cur);
          badges += ' <span class="badge muted">' + Number(gd.total || 0).toLocaleString('pt-BR') + ' ' + plural(gd.total || 0, 'anúncio', 'anúncios') + '</span>';
          badges += ' <span class="badge muted" title="Menor anúncio do trade oficial; preço guardado em cache por 24h.">trade oficial</span>';
        }
      }
    } else {
      hasPrice = !!n;
      badges = kindBadge(ds, true);
      if (n && isUnique(n)) badges += (badges ? ' ' : '') + '<span class="badge muted">' + esc(n.baseType || 'único') + '</span>';
      if (n && lowLiquidity(n)) {
        badges += (badges ? ' ' : '') + '<span class="badge warn" title="' + esc(lowLiquidityTitle(n)) + '">baixa liquidez</span>';
      }
      if (!n) badges += (badges ? ' ' : '') + '<span class="badge muted">sem preço</span>';

      // Quantidade 2x ou mais: mostra o total da linha (quantidade x preco unitario) em destaque,
      // com o preco unitario logo abaixo. Quantidade 1x ou ilegivel (?x) continua so com o unitario.
      var isMulti = !!(n && typeof r.qty === 'number' && r.qty >= 2);
      var totalDiv = isMulti ? n.price * r.qty : null;
      if (!n) {
        priceHtml = '<span class="dim">—</span>';
      } else if (isMulti) {
        priceHtml = '<div class="print-total-tag">total</div>' +
          '<div><span class="price-val">' + fmtPrice(totalDiv, cur) + '</span> <span class="unit-sm">' + unit + '</span></div>' +
          '<div class="print-unit-price">' + r.qty + '× ' + fmtPrice(n.price, cur) + ' ' + unit + ' cada</div>';
        var altTotal = altLine(totalDiv, cur);
        alt = altTotal ? 'total ' + altTotal : '';
      } else {
        priceHtml = '<span class="price-val">' + fmtPrice(n.price, cur) + '</span> <span class="unit-sm">' + unit + '</span>';
        alt = altLine(n.price, cur);
      }
    }

    var tip = r.gem
      ? (hasPrice ? 'Abrir o card de ' + r.name + ' (trade oficial e receitas)' : r.name + ': abrir o card (trade oficial e receitas)')
      : (n ? 'Abrir o card de ' + r.name + ' (preço, gráfico, trade oficial e receitas)' : r.name + ': sem preço no poe.ninja — abrir o card');

    return '<div class="print-row' + (hasPrice ? '' : ' unpriced') + '" data-open="' + esc(r.name) + '"' + gemAttr + ' title="' + esc(tip) + '">' +
      '<div class="print-left">' + qtyHtml +
        '<div class="print-info">' +
          '<div class="cell-name"><span class="name">' + esc(r.name) + '</span>' + (badges ? ' ' + badges : '') + '</div>' +
          (alt ? '<div class="print-alt muted small">' + esc(alt) + '</div>' : '') +
        '</div>' +
      '</div>' +
      '<div class="print-price">' + priceHtml + '</div>' +
    '</div>';
  }

  // ------------------------------------------------------------------ print gems (trade oficial)

  function printGemNoteHtml() {
    var p = state.print || {};
    var gems = (p.rewards || []).filter(function (r) { return !!r.gem; });
    if (!gems.length) return '';
    var total = gems.length, done = 0, errors = 0, pending = 0, waiting = 0;
    gems.forEach(function (r) {
      var g = state.gemPrices[gemKeyOf(r)];
      if (g && g.status === 'ok') done++;
      else if (g && g.status === 'error') { done++; errors++; }
      else if (g && g.status === 'waiting') waiting++;
      else pending++;
    });
    var inner;
    if (pending || waiting) {
      inner = 'Consultando ' + total + ' ' + plural(total, 'gema', 'gemas') + ' no trade oficial, uma por vez… (' + Math.min(total, done + 1) + ' de ' + total + ')';
      if (waiting) inner += ' · limite da GGG atingido, aguardando para tentar de novo';
    } else if (errors) {
      inner = 'Gemas consultadas no trade oficial · <span class="warn-text">' + errors + ' ' + plural(errors, 'falhou', 'falharam') + '</span> — abra o card e clique em Atualizar para tentar de novo.';
    } else {
      inner = 'Gemas precificadas pelo trade oficial (menor anúncio + mediana) · preço guardado em cache por 24h.';
    }
    return '<div class="print-gems-note muted small" id="printGemNote">' + inner + '</div>';
  }

  /** Atualiza so as linhas de gema e a nota de progresso (sem redesenhar a lista toda). */
  function updatePrintGemUi() {
    if (state.view !== 'print') return;
    var box = $('#printBox');
    if (!box) return;
    var note = $('#printGemNote', box);
    var noteHtml = printGemNoteHtml();
    if (!noteHtml) return;
    if (note) note.outerHTML = noteHtml;
    else {
      var sum = $('.print-summary', box);
      if (sum) sum.insertAdjacentHTML('afterend', noteHtml);
    }
    var rewards = (state.print && state.print.rewards) || [];
    $$('[data-gem-row]', box).forEach(function (el) {
      var k = el.getAttribute('data-gem-row');
      var r = null;
      for (var i = 0; i < rewards.length; i++) if (gemKeyOf(rewards[i]) === k) { r = rewards[i]; break; }
      if (r) el.outerHTML = printRewardRow(r);
    });
  }

  async function lookupPrintGem(r, seq, league, force) {
    var key = gemKeyOf(r);
    var tries = 0;
    while (true) {
      if (seq !== state.gemSeq) return null;
      try {
        var url = '/api/trade?league=' + encodeURIComponent(league) + '&name=' + encodeURIComponent(r.name) +
          '&kind=' + encodeURIComponent(r.gem.kind) + (r.gem.level ? '&level=' + encodeURIComponent(r.gem.level) : '') +
          '&refresh=' + (force ? '1' : '0');
        var data = await api(url);
        if (seq !== state.gemSeq) return null;
        state.gemPrices[key] = { status: 'ok', data: data };
        updatePrintGemUi();
        return data;
      } catch (e) {
        if (seq !== state.gemSeq) return null;
        if (e.code === 'RATE_LIMITED' && (e.retryAfter || 60) <= 90 && tries < 3) {
          tries++;
          state.gemPrices[key] = { status: 'waiting', retryAt: Date.now() + (e.retryAfter || 60) * 1000 };
          updatePrintGemUi();
          await sleep(((e.retryAfter || 60) + 1) * 1000);
          if (seq !== state.gemSeq) return null;
          state.gemPrices[key] = { status: 'loading' };
          updatePrintGemUi();
          continue;
        }
        state.gemPrices[key] = { status: 'error', error: e.message || 'falha no trade oficial', code: e.code };
        updatePrintGemUi();
        return null;
      }
    }
  }

  /**
   * Precos das gemas do print pelo trade oficial: uma consulta por vez (cada gema = 2 requisicoes
   * ao trade, ~6s na fila). O servidor guarda cada preco em cache de 24h no disco; repetir a mesma
   * gema nesse periodo sai do cache, sem requisicao.
   */
  async function pricifyPrintGems() {
    var seq = ++state.gemSeq;
    var p = state.print;
    var gems = ((p && p.rewards) || []).filter(function (r) { return !!r.gem; });
    state.gemPrices = {};
    if (!gems.length) return;
    var league = state.league;
    // Sem liga nao ha consulta: marca erro em vez de deixar as linhas em "consultando…" para sempre.
    gems.forEach(function (r) {
      state.gemPrices[gemKeyOf(r)] = league ? { status: 'loading' } : { status: 'error', error: 'Sem liga selecionada.' };
    });
    updatePrintGemUi();
    if (!league) return;
    for (var i = 0; i < gems.length; i++) {
      if (seq !== state.gemSeq) return;
      await lookupPrintGem(gems[i], seq, league, false);
    }
  }

  function renderPrint() {
    var box = $('#printBox');
    if (!box) return;
    var p = state.print || { status: 'idle', rewards: [], unmatched: [], rawLines: [], meta: null, error: null };
    var hotkey = prettyHotkey(state.config.printHotkey);
    var unit = CUR[state.currency].label;
    var html = '';

    if (p.status === 'loading') {
      html = '<div class="print-head"><div><div class="box-title">Do print</div>' +
          '<div class="muted small">Tirando print do monitor e lendo as recompensas com OCR local…</div></div>' +
          '<button class="btn small" disabled>Lendo…</button></div>' +
        '<div class="print-state"><div class="print-spinner" aria-hidden="true"></div>' +
          '<div><strong>Tirando print e lendo os nomes…</strong>' +
          '<p class="muted small">O overlay some por um instante enquanto a tela é capturada. O print é processado localmente e não é salvo nem enviado para lugar nenhum.</p></div></div>';
      box.innerHTML = html;
      return;
    }

    if (p.status === 'idle') {
      html = '<div class="empty print-empty">' +
        '<div class="empty-mark" aria-hidden="true">▣</div>' +
        '<p><strong>Mostre a lista de recompensas no jogo e aperte <kbd>' + esc(hotkey) + '</kbd></strong><br>ou clique em <kbd>Print</kbd> ali em cima</p>' +
        '<p class="muted">O PriceLens tira um print do monitor, esconde o overlay durante a captura e lê os nomes com OCR local. As recompensas reconhecidas aparecem aqui com o preço em ' + esc(unit) + ' — clique em uma para abrir o card completo.</p>' +
        '<p class="muted">Cada print é uma leitura manual: 1 clique ou atalho = 1 captura + 1 leitura. O app não monitora a tela nem lê a memória do jogo.</p>' +
      '</div>';
      box.innerHTML = html;
      return;
    }

    var meta = p.meta;
    var metaBits = [];
    if (meta) {
      if (meta.at) metaBits.push('print de ' + fmtTime(new Date(meta.at).toISOString()));
      if (meta.width && meta.height) metaBits.push(meta.width + '×' + meta.height);
      if (typeof meta.totalMs === 'number') metaBits.push('OCR em ' + (meta.totalMs / 1000).toFixed(1).replace('.', ',') + ' s');
      if (typeof meta.lineCount === 'number') metaBits.push(meta.lineCount + ' ' + plural(meta.lineCount, 'linha lida', 'linhas lidas'));
    }
    html += '<div class="print-head"><div><div class="box-title">Do print</div>' +
      '<div class="muted small">' + (metaBits.length ? esc(metaBits.join(' · ')) : 'Recompensas reconhecidas no último print') + '</div></div>' +
      '<button class="btn small btn-print-again" data-action="print" title="Tirar outro print e ler de novo (' + esc(hotkey) + ')">Ler de novo</button></div>';

    if (p.status === 'error') {
      html += '<div class="print-error"><strong>Não consegui ler o print.</strong> ' + esc(p.error || 'erro desconhecido') +
        '<div class="muted small">Confira se o OCR do Windows está disponível (Configurações &gt; Hora e idioma &gt; Idioma) e tente de novo.</div></div>';
    }

    var rewards = p.rewards || [];
    var unmatched = p.unmatched || [];
    var rawLines = p.rawLines || [];

    if (rewards.length) {
      if (p.status === 'error') html += '<div class="muted small" style="margin-bottom:4px">Resultado do print anterior:</div>';
      html += '<div class="print-summary">' +
        '<span><b>' + rewards.length + '</b> ' + plural(rewards.length, 'recompensa reconhecida', 'recompensas reconhecidas') + '</span>' +
        (unmatched.length ? '<span class="sep">·</span><span class="warn-text"><b>' + unmatched.length + '</b> ' + plural(unmatched.length, 'linha não reconhecida', 'linhas não reconhecidas') + '</span>' : '') +
        '<span class="sep">·</span><span>preços em <b>' + esc(unit) + '</b> (mude a moeda no topo)</span>' +
        '<span class="sep">·</span><span>total nas linhas com <b>2× ou mais</b> (quantidade × preço unitário; sem soma entre linhas)</span>' +
      '</div>';
      html += printGemNoteHtml();
      html += '<div class="print-list">' + rewards.map(printRewardRow).join('') + '</div>';
    } else if (p.status === 'ok') {
      html += '<div class="empty print-empty">' +
        '<div class="empty-mark" aria-hidden="true">▣</div>' +
        '<p><strong>Nenhuma recompensa reconhecida neste print.</strong></p>' +
        '<p class="muted">Confira se a lista de recompensas está visível na tela (texto em inglês, sem nada por cima) e tente de novo. O texto que o OCR leu está listado abaixo para conferência.</p>' +
      '</div>';
    }

    if (unmatched.length) {
      html += '<details class="usage print-details"><summary><span class="box-title">Linhas não reconhecidas</span> ' +
        '<span class="muted small">' + unmatched.length + ' — clique para abrir e conferir</span></summary>' +
        '<div class="print-raw">' + unmatched.map(function (u) {
          return '<div class="raw-item raw-unmatched">' + esc(u.raw || ((u.qty || '?') + 'x ' + (u.rawName || ''))) + '</div>';
        }).join('') + '</div></details>';
    }

    if (rawLines.length) {
      html += '<details class="usage print-details"><summary><span class="box-title">Texto lido no print</span> ' +
        '<span class="muted small">' + rawLines.length + ' ' + plural(rawLines.length, 'linha', 'linhas') + ' — clique para abrir</span></summary>' +
        '<div class="print-raw">' + rawLines.map(function (l) { return '<div class="raw-item">' + esc(l) + '</div>'; }).join('') + '</div></details>';
    }

    box.innerHTML = html;
  }

  // ------------------------------------------------------------------ settings view

  function settingsRowHtml(title, hint, ctlHtml) {
    return '<div class="settings-row"><div class="settings-row-label"><div class="lbl">' + esc(title) + '</div>' +
      (hint ? '<div class="hint">' + esc(hint) + '</div>' : '') + '</div><div class="settings-ctl">' + ctlHtml + '</div></div>';
  }

  function settingsHotkeyRow(key, title, hint, cfg, defs, hkState) {
    var accel = cfg[key] || defs[key] || '';
    var st = hkState[key];
    var stHtml = st === true
      ? '<span class="settings-hotkey-state ok" title="Registrado agora">✓ registrado</span>'
      : (st === false ? '<span class="settings-hotkey-state bad" title="Outro app pode estar usando este atalho">✗ em uso</span>' : '<span class="settings-hotkey-state"></span>');
    var ctl = '<input class="settings-input settings-hotkey" type="text" readonly data-setting="' + key + '" data-raw="' + esc(accel) + '" value="' + esc(prettyHotkey(accel)) + '" title="Clique e pressione o novo atalho" aria-label="' + esc(title) + '">' + stHtml;
    return settingsRowHtml(title, hint, ctl);
  }

  /** Converte um keydown em acelerador do Electron (Control+Alt+S etc.). null = so modificador (espera). */
  function accelFromEvent(ev) {
    var key = ev.key;
    if (!key) return null;
    if (['Control', 'Alt', 'Shift', 'Meta', 'OS', 'CapsLock', 'Dead', 'Process', 'Unidentified'].indexOf(key) >= 0) return null;
    var named = {
      ' ': 'Space', 'Tab': 'Tab', 'Enter': 'Enter', 'Backspace': 'Backspace', 'Delete': 'Delete', 'Insert': 'Insert',
      'Home': 'Home', 'End': 'End', 'PageUp': 'PageUp', 'PageDown': 'PageDown',
      'ArrowUp': 'Up', 'ArrowDown': 'Down', 'ArrowLeft': 'Left', 'ArrowRight': 'Right',
      ',': 'Comma', '.': 'Period', '/': 'Slash', ';': 'Semicolon', '\\': 'Backslash', '-': 'Minus', '=': 'Equal',
      '`': 'Backquote', '[': 'BracketLeft', ']': 'BracketRight', '+': 'Plus'
    };
    var k;
    if (/^[a-zA-Z0-9]$/.test(key)) k = key.toUpperCase();
    else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(key)) k = key;
    else if (named[key]) k = named[key];
    else return null;
    var isFn = /^F([1-9]|1[0-9]|2[0-4])$/.test(k);
    if (!ev.ctrlKey && !ev.altKey && !isFn) return { error: 'Use Ctrl ou Alt junto com a tecla (ou uma tecla F1–F12).' };
    var mods = [];
    if (ev.ctrlKey) mods.push('Control');
    if (ev.altKey) mods.push('Alt');
    if (ev.shiftKey) mods.push('Shift');
    return { accel: mods.concat([k]).join('+') };
  }

  function cancelHotkeyRecording(input) {
    var s = state.settings;
    if (input) {
      input.value = prettyHotkey(input.getAttribute('data-raw') || '');
      input.classList.remove('recording');
    }
    s.recording = null;
    s.recNote = 'Clique em um campo e pressione o novo atalho (Ctrl/Alt + tecla ou F1–F12). Esc cancela.';
    var note = $('#hotkeyRecNote');
    if (note) note.textContent = s.recNote;
  }

  function onSettingsFocusIn(ev) {
    var input = ev.target && ev.target.closest ? ev.target.closest('.settings-hotkey') : null;
    if (!input) return;
    var s = state.settings;
    s.recording = input.getAttribute('data-setting');
    input.value = 'Pressione o atalho…';
    input.classList.add('recording');
    s.recNote = 'Pressione o novo atalho (Ctrl/Alt + tecla ou F1–F12). Esc cancela.';
    var note = $('#hotkeyRecNote');
    if (note) note.textContent = s.recNote;
  }

  function onSettingsFocusOut(ev) {
    var input = ev.target && ev.target.closest ? ev.target.closest('.settings-hotkey') : null;
    if (input && state.settings.recording) cancelHotkeyRecording(input);
  }

  function onSettingsKeydown(ev) {
    var s = state.settings;
    if (!s.recording) return;
    var input = ev.target && ev.target.closest ? ev.target.closest('.settings-hotkey') : null;
    if (!input) return;
    ev.preventDefault();
    ev.stopPropagation(); // Esc aqui cancela a gravacao, nao esconde o overlay
    if (ev.key === 'Escape') { cancelHotkeyRecording(input); return; }
    var res = accelFromEvent(ev);
    if (!res) return; // so modificador: continua esperando a tecla
    if (res.error) {
      s.recNote = res.error;
      var noteErr = $('#hotkeyRecNote');
      if (noteErr) noteErr.textContent = res.error;
      return;
    }
    input.setAttribute('data-raw', res.accel);
    input.value = prettyHotkey(res.accel);
    input.classList.remove('recording');
    s.recording = null;
    s.recNote = 'Atalho definido localmente; clique em "Salvar alterações" para aplicar.';
    var note = $('#hotkeyRecNote');
    if (note) note.textContent = s.recNote;
    if (s.hotkeyStatus) s.hotkeyStatus[input.getAttribute('data-setting')] = undefined;
    s.dirty = true;
    input.blur();
  }

  function onSettingsChange(ev) {
    var el = ev.target;
    if (!el || !el.getAttribute) return;
    var key = el.getAttribute('data-setting');
    if (!key) return;
    if (key === 'startup') {
      if (!overlay || !overlay.setStartup) return;
      var want = !!el.checked;
      el.disabled = true;
      overlay.setStartup(want).then(function (r) {
        state.settings.startup = { supported: r.supported, enabled: r.enabled, path: r.path };
        if (r && r.ok) showToast(r.enabled ? 'PriceLens vai iniciar com o Windows (minimizado na bandeja).' : 'Inicialização com o Windows desativada.');
        else showToast((r && r.error) || 'Não consegui alterar a inicialização com o Windows.', 'error');
        renderSettings();
      }).catch(function (e) {
        showToast(e.message || 'Não consegui alterar a inicialização com o Windows.', 'error');
        renderSettings();
      });
      return;
    }
    state.settings.dirty = true;
  }

  function setSettingsSaveMsg(kind, msg) {
    state.settings.saveKind = kind || '';
    state.settings.saveMsg = msg || '';
    var el = document.querySelector('#settingsBox .settings-save-msg');
    if (el) {
      el.className = 'settings-save-msg ' + (kind || '');
      el.textContent = msg || '';
    }
  }

  function settingsUpdateResultHtml() {
    var s = state.settings;
    if (s.checkingUpdate) return '<div id="settingsUpdateResult" class="settings-inline-result">Consultando a última release no GitHub…</div>';
    var r = s.updateResult;
    if (!r) return '<div id="settingsUpdateResult" class="settings-inline-result"></div>';
    if (!r.ok) return '<div id="settingsUpdateResult" class="settings-inline-result bad">Não consegui verificar: ' + esc(r.error || 'erro desconhecido') + '</div>';
    if (r.hasUpdate) {
      return '<div id="settingsUpdateResult" class="settings-inline-result ok">Nova versão <b>v' + esc(r.latest) + '</b> disponível (você tem v' + esc(r.current) + '). ' +
        '<button type="button" class="link-btn" data-external="' + esc(r.url || r.releasesUrl) + '">Abrir Releases</button></div>';
    }
    if (r.latest) return '<div id="settingsUpdateResult" class="settings-inline-result ok">Você está na versão mais recente (v' + esc(r.current) + ').</div>';
    return '<div id="settingsUpdateResult" class="settings-inline-result">' + esc(r.note || 'Nenhuma release publicada ainda.') + '</div>';
  }

  function renderSettingsUpdateArea() {
    if (!state.settings.info) return;
    var cur = $('#settingsUpdateResult');
    if (cur) cur.outerHTML = settingsUpdateResultHtml();
    var btn = document.querySelector('#settingsBox [data-action="check-update"]');
    if (btn) {
      btn.disabled = !!state.settings.checkingUpdate;
      btn.textContent = state.settings.checkingUpdate ? 'Verificando…' : 'Verificar agora';
    }
  }

  function renderSettings() {
    var box = $('#settingsBox');
    if (!box) return;
    var s = state.settings;
    if (s.loading && !s.info) {
      box.innerHTML = '<div class="settings-wrap"><div class="settings-section"><div class="muted small">Carregando configurações…</div></div></div>';
      return;
    }
    if (s.error && !s.info) {
      box.innerHTML = '<div class="settings-wrap"><div class="settings-section"><div class="print-error" style="margin:0"><strong>Não consegui carregar as configurações.</strong> ' + esc(s.error) + '</div>' +
        '<div style="margin-top:8px"><button type="button" class="btn small" data-action="settings-reload">Tentar de novo</button></div></div></div>';
      return;
    }
    if (!s.info) { box.innerHTML = ''; return; }

    var cfg = s.info.settings || {};
    var defs = s.info.defaults || {};
    var isOverlay = !!overlay;
    var hkState = s.hotkeyStatus || (s.appInfo && s.appInfo.hotkeyStatus) || {};
    var html = '<div class="settings-wrap">';

    if (isOverlay) {
      html += '<div class="settings-section"><div class="settings-section-head"><span class="box-title">Atalhos globais</span><span class="muted small">funcionam com o jogo em foco</span></div>' +
        settingsHotkeyRow('hotkey', 'Consultar item copiado', 'Lê o texto do item copiado no jogo (Ctrl+C) e abre o card.', cfg, defs, hkState) +
        settingsHotkeyRow('toggleHotkey', 'Mostrar / esconder overlay', 'Alterna a visibilidade do overlay sem fechar o app.', cfg, defs, hkState) +
        settingsHotkeyRow('printHotkey', 'Do print (OCR)', '1 toque = 1 captura do monitor + 1 leitura local das recompensas.', cfg, defs, hkState) +
        '<div class="settings-note" id="hotkeyRecNote">' + esc(s.recNote || 'Clique em um campo e pressione o novo atalho (Ctrl/Alt + tecla ou F1–F12). Esc cancela.') + '</div></div>';
    }

    var leagues = state.leagues || [];
    var leagueValue = cfg.defaultLeague || '';
    var knownLeagues = leagues.slice();
    if (leagueValue && !knownLeagues.some(function (l) { return l.id === leagueValue; })) {
      knownLeagues.push({ id: leagueValue, name: leagueValue + ' (indisponível agora)' });
    }
    var leagueOpts = '<option value=""' + (!leagueValue ? ' selected' : '') + '>Liga ativa (automática)</option>' + knownLeagues.map(function (l) {
      return '<option value="' + esc(l.id) + '"' + (l.id === leagueValue ? ' selected' : '') + '>' + esc(l.name) + '</option>';
    }).join('');
    var curOpts = CUR_ORDER.map(function (c) {
      return '<option value="' + c + '"' + (c === (cfg.currency || 'divine') ? ' selected' : '') + '>' + esc(CUR[c].noun) + ' (' + esc(CUR[c].label) + ')</option>';
    }).join('');
    html += '<div class="settings-section"><div class="settings-section-head"><span class="box-title">Preferências gerais</span></div>' +
      settingsRowHtml('Liga', 'Liga usada ao abrir o app; trocar aqui já muda a liga atual.', '<select class="settings-select" data-setting="defaultLeague"' + (leagues.length ? '' : ' disabled') + '>' + leagueOpts + '</select>') +
      settingsRowHtml('Moeda', 'Moeda dos preços na tabela, no card e no Do print.', '<select class="settings-select" data-setting="currency">' + curOpts + '</select>') +
      '</div>';

    var maxOpts = '';
    for (var i = 1; i <= 10; i++) {
      maxOpts += '<option value="' + i + '"' + (i === (Number(cfg.tradeMaxListings) || 8) ? ' selected' : '') + '>' + i + (i === 1 ? ' anúncio' : ' anúncios') + '</option>';
    }
    var statusOpts = '<option value="online"' + (cfg.tradeStatus === 'online' ? ' selected' : '') + '>Online (recomendado)</option>' +
      '<option value="any"' + (cfg.tradeStatus === 'any' ? ' selected' : '') + '>Qualquer status</option>';
    if (cfg.tradeStatus && ['online', 'any'].indexOf(cfg.tradeStatus) < 0) {
      statusOpts += '<option value="' + esc(cfg.tradeStatus) + '" selected>' + esc(cfg.tradeStatus) + '</option>';
    }
    html += '<div class="settings-section"><div class="settings-section-head"><span class="box-title">Trade oficial</span></div>' +
      settingsRowHtml('Anúncios por consulta', 'Quantos anúncios buscar e ordenar por preço (1–10). Mais anúncios = mais requisições à GGG.', '<select class="settings-select" data-setting="tradeMaxListings">' + maxOpts + '</select>') +
      settingsRowHtml('Status dos anúncios', 'Online costuma dar o preço real de venda; qualquer status inclui anúncios antigos.', '<select class="settings-select" data-setting="tradeStatus">' + statusOpts + '</select>') +
      '</div>';

    if (isOverlay) {
      var st = s.startup || { supported: false, enabled: false };
      html += '<div class="settings-section"><div class="settings-section-head"><span class="box-title">Inicialização e bandeja</span></div>' +
        settingsRowHtml('Iniciar com o Windows',
          st.supported ? 'Cria um atalho na pasta Inicializar do Windows; o app abre escondido na bandeja, com os atalhos já ativos.' : 'Disponível apenas no app empacotado para Windows (ZIP oficial do PriceLens).',
          '<input type="checkbox" class="settings-check" data-setting="startup"' + (st.enabled ? ' checked' : '') + (st.supported ? '' : ' disabled') + ' aria-label="Iniciar com o Windows">') +
        '<div class="settings-note">O overlay não aparece na barra de tarefas. Ao fechar (— ou Esc) ele é escondido e continua rodando na bandeja; para encerrar de vez use o ⏻ ou o menu Sair do ícone da bandeja.</div></div>';

      var info = s.appInfo || {};
      html += '<div class="settings-section"><div class="settings-section-head"><span class="box-title">Atualizações</span><span class="settings-version">v' + esc(info.version || s.info.version || '?') + '</span></div>' +
        settingsRowHtml('Verificar automaticamente ao abrir', 'Consulta a última Release no GitHub 1× por dia. É só um GET público; nenhum dado seu é enviado.', '<input type="checkbox" class="settings-check" data-setting="autoCheckUpdates"' + (cfg.autoCheckUpdates !== false ? ' checked' : '') + ' aria-label="Verificar atualizações automaticamente">') +
        settingsRowHtml('Verificar agora', 'Compara a versão atual com a última Release de github.com/' + (info.repo || 'TeCorp-OpenS/PriceLens') + '.',
          '<button type="button" class="btn small" data-external="' + esc(info.releasesUrl || 'https://github.com/TeCorp-OpenS/PriceLens/releases') + '">Releases</button>' +
          '<button type="button" class="btn small" data-action="check-update"' + (s.checkingUpdate ? ' disabled' : '') + '>' + (s.checkingUpdate ? 'Verificando…' : 'Verificar agora') + '</button>') +
        settingsUpdateResultHtml() + '</div>';
    }

    html += '<div class="settings-actions"><button type="button" class="btn" data-action="save-settings">Salvar alterações</button>' +
      '<span class="settings-save-msg ' + esc(s.saveKind || '') + '">' + esc(s.saveMsg || '') + '</span></div>';
    html += '<div class="settings-section"><div class="settings-section-head"><span class="box-title">Arquivos e dados</span></div>' +
      '<div class="settings-note">Configurações do usuário (config.json):</div><div class="settings-path">' + esc(s.info.userConfigPath || '') + '</div>' +
      '<div class="settings-note">Histórico local, posição da janela e cache ficam na mesma pasta. Nada disso é enviado para servidores.</div></div>';
    html += '</div>';
    box.innerHTML = html;
  }

  function settingsHotkeyKey(key) {
    var raw = String(key || '').trim();
    if (!raw) return '';
    var parts = raw.split('+').map(function (p) { return p.trim(); }).filter(Boolean);
    if (!parts.length) return '';
    var last = parts.pop();
    var mods = parts.map(function (p) {
      var l = p.toLowerCase();
      if (l === 'control' || l === 'ctrl' || l === 'commandorcontrol' || l === 'cmdorctrl') return 'Control';
      if (l === 'alt') return 'Alt';
      if (l === 'shift') return 'Shift';
      if (l === 'super' || l === 'meta') return 'Super';
      if (l === 'command' || l === 'cmd') return 'Command';
      return p;
    });
    var order = ['Control', 'Command', 'Alt', 'Shift', 'Super'];
    mods.sort(function (a, b) {
      var ia = order.indexOf(a), ib = order.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    var k = last.length === 1 ? last.toUpperCase() : last;
    return mods.concat([k]).join('+');
  }

  async function saveSettings() {
    var s = state.settings;
    var box = $('#settingsBox');
    if (!s.info || !box) return;
    var vals = {};
    ['hotkey', 'toggleHotkey', 'printHotkey'].forEach(function (k) {
      var el = box.querySelector('.settings-hotkey[data-setting="' + k + '"]');
      if (el) vals[k] = el.getAttribute('data-raw') || el.value;
    });
    var leagueEl = box.querySelector('[data-setting="defaultLeague"]');
    if (leagueEl) vals.defaultLeague = leagueEl.value;
    var curEl = box.querySelector('[data-setting="currency"]');
    if (curEl) vals.currency = curEl.value;
    var maxEl = box.querySelector('[data-setting="tradeMaxListings"]');
    if (maxEl) vals.tradeMaxListings = Number(maxEl.value);
    var statusEl = box.querySelector('[data-setting="tradeStatus"]');
    if (statusEl) vals.tradeStatus = statusEl.value;
    var autoEl = box.querySelector('[data-setting="autoCheckUpdates"]');
    if (autoEl) vals.autoCheckUpdates = !!autoEl.checked;

    if (overlay && vals.hotkey) {
      var hk = [settingsHotkeyKey(vals.hotkey), settingsHotkeyKey(vals.toggleHotkey), settingsHotkeyKey(vals.printHotkey)];
      if (hk[0] === hk[1] || hk[0] === hk[2] || hk[1] === hk[2]) {
        setSettingsSaveMsg('err', 'Os três atalhos precisam ser diferentes.');
        return;
      }
      vals.hotkey = hk[0]; vals.toggleHotkey = hk[1]; vals.printHotkey = hk[2];
    }

    var btn = box.querySelector('[data-action="save-settings"]');
    if (btn) { btn.disabled = true; btn.textContent = 'Salvando…'; }
    var res;
    try {
      res = await api('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(vals),
      });
    } catch (e) {
      setSettingsSaveMsg('err', e.message || 'falha ao salvar as configurações');
      if (btn) { btn.disabled = false; btn.textContent = 'Salvar alterações'; }
      return;
    }

    s.info = res;
    var sc = res.settings || {};
    state.config.hotkey = sc.hotkey || state.config.hotkey;
    state.config.toggleHotkey = sc.toggleHotkey || state.config.toggleHotkey;
    state.config.printHotkey = sc.printHotkey || state.config.printHotkey;
    state.config.autoCheckUpdates = sc.autoCheckUpdates !== false;
    state.config.defaultLeague = sc.defaultLeague || '';
    state.config.currency = sc.currency || state.config.currency;
    s.recNote = '';

    if (overlay && overlay.reapplyHotkeys) {
      try {
        var hkRes = await overlay.reapplyHotkeys();
        s.hotkeyStatus = (hkRes && hkRes.status) || null;
      } catch (e) { s.hotkeyStatus = null; }
    }
    var hkFailed = !!(s.hotkeyStatus && Object.keys(s.hotkeyStatus).some(function (k) { return s.hotkeyStatus[k] === false; }));

    var leagueChanged = false;
    if (sc.defaultLeague && sc.defaultLeague !== state.league && state.leagues.some(function (l) { return l.id === sc.defaultLeague; })) {
      leagueChanged = true;
      state.league = sc.defaultLeague;
      savePref(STORAGE.league, state.league);
      var sel = $('#selLeague');
      if (sel) sel.value = state.league;
      state.current = null;
      state.tradeSeq++;
      state.prices = null;
      state.history = { status: 'idle', points: [] };
      rebuildItems();
    } else if (sc.defaultLeague) {
      savePref(STORAGE.league, sc.defaultLeague);
    }
    if (CUR[sc.currency] && sc.currency !== state.currency) {
      state.currency = sc.currency;
      savePref(STORAGE.currency, state.currency);
      updateCurrencyButtons();
    }
    renderHints();
    s.dirty = false;
    s.saveMsg = hkFailed ? 'Salvo, mas um atalho não pôde ser registrado (em uso por outro app?).' : 'Configurações salvas.';
    s.saveKind = hkFailed ? 'err' : 'ok';
    renderSettings();
    if (!hkFailed) showToast('Configurações salvas.');
    if (leagueChanged) loadPrices({ force: false });
  }

  async function refreshSettingsMeta() {
    var s = state.settings;
    if (!overlay) return;
    try { if (overlay.getStartup) s.startup = await overlay.getStartup(); } catch (e) { /* ignora */ }
    try { if (overlay.info) s.appInfo = await overlay.info(); } catch (e) { /* ignora */ }
  }

  async function openSettings() {
    var s = state.settings;
    s.dirty = false;
    if (s.info) {
      renderSettings();
      if (overlay) {
        refreshSettingsMeta().then(function () {
          if (state.view === 'settings' && !state.settings.dirty) renderSettings();
        });
      }
      return;
    }
    s.loading = true;
    s.error = null;
    renderSettings();
    try {
      s.info = await api('/api/settings');
      s.loading = false;
      if (overlay) await refreshSettingsMeta();
    } catch (e) {
      s.loading = false;
      s.error = e.message || 'erro';
    }
    if (state.view === 'settings') renderSettings();
  }

  // ------------------------------------------------------------------ update notice (GitHub Releases)

  function showUpdateBar(info) {
    var bar = $('#updateBar');
    if (!bar) return;
    if (!overlay || !info || !info.hasUpdate || loadPref('pl.updateDismissed', '') === String(info.latest)) {
      bar.hidden = true;
      bar.innerHTML = '';
      return;
    }
    bar.innerHTML = '<span class="update-text">Nova versão <b>v' + esc(info.latest) + '</b> disponível (você tem v' + esc(info.current) + ')</span>' +
      '<button type="button" class="btn small" data-external="' + esc(info.url || info.releasesUrl) + '">Abrir Releases</button>' +
      '<button type="button" class="icon-btn" data-action="dismiss-update" title="Fechar aviso" aria-label="Fechar aviso">×</button>';
    bar.hidden = false;
  }

  async function runUpdateCheck(manual) {
    if (!overlay || typeof overlay.checkUpdate !== 'function') {
      if (manual) showToast('A verificação de atualizações só está disponível no overlay (Electron).', 'error');
      return null;
    }
    var s = state.settings;
    if (s.checkingUpdate) return null;
    s.checkingUpdate = true;
    if (manual) s.updateResult = null;
    if (state.view === 'settings') renderSettingsUpdateArea();
    var res = null;
    try { res = await overlay.checkUpdate(); } catch (e) { res = { ok: false, error: e.message || String(e) }; }
    s.checkingUpdate = false;
    s.updateResult = res;
    if (res && res.ok) savePref('pl.updateCheckedAt', String(Date.now()));
    if (res && res.ok && res.hasUpdate) {
      state.updateInfo = res;
      showUpdateBar(res);
    } else if (res && res.ok) {
      state.updateInfo = null;
      showUpdateBar(null);
    }
    if (manual) {
      if (res && res.ok) {
        if (res.hasUpdate) showToast('Nova versão v' + res.latest + ' disponível — veja o aviso no topo ou abra as Releases.');
        else if (res.latest) showToast('Você está na versão mais recente (v' + res.current + ').');
        else showToast(res.note || 'Nenhuma release publicada ainda.');
      } else {
        showToast('Não consegui verificar atualizações: ' + ((res && res.error) || 'erro'), 'error');
      }
    }
    if (state.view === 'settings') renderSettingsUpdateArea();
    return res;
  }

  function maybeAutoCheckUpdate() {
    if (!overlay || typeof overlay.checkUpdate !== 'function') return;
    if (state.config.autoCheckUpdates === false) return;
    var last = Number(loadPref('pl.updateCheckedAt', '0')) || 0;
    if (last && Date.now() - last < 24 * 3600 * 1000) return;
    setTimeout(function () { runUpdateCheck(false); }, 1800);
  }

  // ------------------------------------------------------------------ suggestions / search

  function computeSuggestions(q) {
    var key = normKey(q);
    if (!key) return [];
    var starts = [], has = [];
    state.byKey.forEach(function (info) {
      if (info.key.indexOf(key) === 0) starts.push(info);
      else if (info.key.indexOf(key) > 0) has.push(info);
    });
    function cmp(a, b) {
      var d = (b.ds ? 1 : 0) - (a.ds ? 1 : 0);
      if (d) return d;
      return a.name.localeCompare(b.name, 'en');
    }
    starts.sort(cmp);
    has.sort(cmp);
    return starts.concat(has).slice(0, 10);
  }

  function renderSuggest() {
    var q = $('#search').value;
    var box = $('#suggest');
    if (!q.trim() || !state.dataset) { hideSuggest(); return; }
    var list = computeSuggestions(q);
    state.suggest = list;
    state.suggestIdx = 0;
    if (!list.length) {
      box.innerHTML = '<div class="suggest-empty">Nada encontrado para "' + esc(q.trim()) + '"</div>';
      box.hidden = false;
      return;
    }
    box.innerHTML = list.map(function (info, i) {
      var n = info.ninja;
      var price = n
        ? fmtPrice(n.price, state.currency) + ' <span class="unit-sm">' + CUR[state.currency].label + '</span>'
        : '<span class="dim">sem preço</span>';
      var metaBadge = info.ds ? kindBadge(info.ds, true) : (isUnique(n) ? '<span class="badge muted">' + esc(n.baseType || 'único') + '</span>' : '');
      return '<div class="suggest-item' + (i === 0 ? ' active' : '') + '" data-suggest="' + i + '">' +
        '<span class="s-name">' + esc(info.name) + '</span>' +
        '<span class="s-meta">' + metaBadge + price + '</span></div>';
    }).join('');
    box.hidden = false;
  }

  function hideSuggest() {
    var box = $('#suggest');
    if (box) box.hidden = true;
    state.suggest = [];
  }

  function highlightSuggest() {
    $$('.suggest-item').forEach(function (el, i) { el.classList.toggle('active', i === state.suggestIdx); });
  }

  function onSearchKeydown(ev) {
    if (ev.key === 'ArrowDown' && state.suggest.length) {
      ev.preventDefault();
      state.suggestIdx = (state.suggestIdx + 1) % state.suggest.length;
      highlightSuggest();
    } else if (ev.key === 'ArrowUp' && state.suggest.length) {
      ev.preventDefault();
      state.suggestIdx = (state.suggestIdx - 1 + state.suggest.length) % state.suggest.length;
      highlightSuggest();
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      if (state.suggest.length) {
        var pick = state.suggest[Math.max(0, Math.min(state.suggestIdx, state.suggest.length - 1))];
        if (pick) openItem(pick.name);
      } else if (state.view === 'table' && state.dataset) {
        renderTable();
      }
    } else if (ev.key === 'Escape') {
      hideSuggest();
      ev.target.blur();
    }
  }

  // ------------------------------------------------------------------ clipboard lookup

  function handleLookupText(text) {
    if (!state.ready) { state.pendingLookup = text == null ? '' : String(text); return; }
    var raw = String(text == null ? '' : text);
    if (!raw.trim()) {
      showToast('Área de transferência vazia. Copie um item no jogo com Ctrl+C e tente de novo.', 'error');
      return;
    }
    var res = ItemText.resolveItemName(raw, state.allNames);
    if (res.matchedBy === 'none' || !res.name) {
      var label = (res.clipboardName || raw).replace(/\s+/g, ' ').trim().slice(0, 48);
      showToast('Item não reconhecido: "' + label + '"', 'error');
      return;
    }
    var info = getInfo(res.name);
    if (!info) { showToast('Item não reconhecido: "' + res.name + '"', 'error'); return; }
    openItem(info.name);
  }

  async function pasteFromClipboard() {
    var text = '';
    try {
      if (overlay) text = await overlay.readClipboard();
      else if (navigator.clipboard && navigator.clipboard.readText) text = await navigator.clipboard.readText();
    } catch (e) { text = ''; }
    if (!text || !String(text).trim()) {
      showToast('Não consegui ler a área de transferência. Copie o item no jogo (Ctrl+C) e tente de novo — ou digite o nome na busca.', 'error');
      $('#search').focus();
      return;
    }
    handleLookupText(text);
  }

  // ------------------------------------------------------------------ currency / league

  function updateCurrencyButtons() {
    $$('#segCurrency button').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-cur') === state.currency);
    });
  }

  function setCurrency(cur) {
    if (!CUR[cur] || cur === state.currency) return;
    state.currency = cur;
    savePref(STORAGE.currency, cur);
    updateCurrencyButtons();
    renderAll();
  }

  function onLeagueChange(e) {
    var league = e.target.value;
    if (!league || league === state.league) return;
    state.league = league;
    savePref(STORAGE.league, league);
    state.current = null;
    state.tradeSeq++;
    state.prices = null;
    state.history = { status: 'idle', points: [] };
    rebuildItems();
    showView(state.view);
    loadPrices({ force: false });
  }

  function openExternal(url) {
    if (!url) return;
    if (overlay) overlay.openExternal(url);
    else window.open(url, '_blank', 'noopener,noreferrer');
  }

  // ------------------------------------------------------------------ events

  function bindUi() {
    $('#selLeague').addEventListener('change', onLeagueChange);

    $('#segCurrency').addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-cur]');
      if (b) setCurrency(b.getAttribute('data-cur'));
    });

    $('#tabItem').addEventListener('click', function () { showView('item'); });
    $('#tabPrint').addEventListener('click', function () { showView('print'); });
    $('#tabTable').addEventListener('click', function () { showView('table'); });
    $('#tabSettings').addEventListener('click', function () { showView('settings'); });

    var settingsBox = $('#settingsBox');
    settingsBox.addEventListener('focusin', onSettingsFocusIn);
    settingsBox.addEventListener('focusout', onSettingsFocusOut);
    settingsBox.addEventListener('keydown', onSettingsKeydown);
    settingsBox.addEventListener('change', onSettingsChange);

    var search = $('#search');
    search.addEventListener('input', function () {
      renderSuggest();
      if (state.view === 'table') renderTable();
    });
    search.addEventListener('keydown', onSearchKeydown);
    search.addEventListener('focus', function () { if (search.value.trim()) renderSuggest(); });

    $('#suggest').addEventListener('mousedown', function (ev) {
      var item = ev.target.closest('[data-suggest]');
      if (!item) return;
      ev.preventDefault();
      var pick = state.suggest[Number(item.getAttribute('data-suggest'))];
      if (pick) openItem(pick.name);
    });

    document.addEventListener('mousedown', function (ev) {
      if (!ev.target.closest('.searchbar')) hideSuggest();
    });

    $('#shell').addEventListener('click', function (ev) {
      var catEl = ev.target.closest('[data-cat]');
      if (catEl) {
        var cat = catEl.getAttribute('data-cat');
        if (cat && cat !== state.browse) {
          state.browse = cat;
          savePref(STORAGE.cat, cat);
          var wrap = $('#tableWrap');
          if (wrap) wrap.scrollTop = 0;
          renderTable();
        }
        return;
      }

      var lineEl = ev.target.closest('[data-line]');
      if (lineEl && state.current) {
        var lk = lineEl.getAttribute('data-line');
        if (lk) selectLine(lk);
        return;
      }

      var openEl = ev.target.closest('[data-open]');
      if (openEl) {
        var gkind = openEl.getAttribute('data-gem-kind');
        var glevel = Number(openEl.getAttribute('data-gem-level')) || null;
        openItem(openEl.getAttribute('data-open'), gkind ? { gem: { kind: gkind, level: glevel } } : undefined);
        return;
      }

      var sortEl = ev.target.closest('[data-sort]');
      if (sortEl) { onSort(sortEl.getAttribute('data-sort')); return; }

      var extEl = ev.target.closest('[data-external]');
      if (extEl) { openExternal(extEl.getAttribute('data-external')); return; }

      var filterEl = ev.target.closest('[data-filter]');
      if (filterEl) {
        state.filter = filterEl.getAttribute('data-filter');
        savePref(STORAGE.filter, state.filter);
        renderTable();
        return;
      }

      var actEl = ev.target.closest('[data-action]');
      if (!actEl) return;
      var action = actEl.getAttribute('data-action');
      if (action === 'hide') { if (overlay) overlay.hide(); }
      else if (action === 'quit') { if (overlay) overlay.quit(); }
      else if (action === 'refresh' || action === 'retry-prices') { loadPrices({ force: true }); }
      else if (action === 'paste') { pasteFromClipboard(); }
      else if (action === 'print') { runPrintLookup(); }
      else if (action === 'trade-retry') { if (state.current) fetchTrade(state.current, { force: true }); }
      else if (action === 'save-settings') { saveSettings(); }
      else if (action === 'check-update') { runUpdateCheck(true); }
      else if (action === 'dismiss-update') {
        if (state.updateInfo && state.updateInfo.latest) savePref('pl.updateDismissed', String(state.updateInfo.latest));
        showUpdateBar(null);
      }
      else if (action === 'settings-reload') {
        state.settings.info = null;
        state.settings.error = null;
        openSettings();
      }
    });

    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      if (!$('#suggest').hidden) { hideSuggest(); return; }
      if (state.settings && state.settings.recording) return;
      if (overlay) overlay.hide();
    });

    window.addEventListener('resize', function () {
      if (state.view === 'item' && state.current) renderChartSection();
    });
  }

  // ------------------------------------------------------------------ start

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
