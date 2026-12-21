(function () {
  'use strict';

  const C = window.StockCalc;
  const STORAGE_KEY = 'stock_strategy_tracker_v1';
  const THEME_KEY = 'stock_strategy_theme_v1';
  const CLOUD_KEY = 'stock_strategy_cloud_v1';

  let toastTimer = null;
  let autoSyncTimer = null;
  let cloudCfg = loadCloudCfg();

  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function escapeHtml(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function makeGrid(overrides) {
    const o = overrides || {};
    return {
      id: o.id || uid('grid'),
      label: o.label || '',
      basePrice: o.basePrice !== undefined ? o.basePrice : 100,
      levels: o.levels !== undefined ? o.levels : 9,
      down: {
        mode: (o.down && o.down.mode) || 'power',
        factor: o.down && o.down.factor !== undefined ? o.down.factor : 0.9,
        customStep: o.down && o.down.customStep !== undefined ? o.down.customStep : 0.09,
      },
      up: {
        mode: (o.up && o.up.mode) || 'linear',
        factor: o.up && o.up.factor !== undefined ? o.up.factor : 1.1,
        customStep: o.up && o.up.customStep !== undefined ? o.up.customStep : 0.1,
      },
      qtyRule: o.qtyRule || 'pyramid',
      customQtys: Array.isArray(o.customQtys) ? o.customQtys : [],
      triggeredDown: o.triggeredDown && typeof o.triggeredDown === 'object' ? o.triggeredDown : {},
      triggeredUp: o.triggeredUp && typeof o.triggeredUp === 'object' ? o.triggeredUp : {},
    };
  }

  function createSeedState() {
    const s1 = {
      id: 'demo_etf',
      name: '範例 ETF（等差 8%）',
      unitSize: 1000,
      decimals: 2,
      currentPrice: null,
      holdings: [
        { id: 'h_demo_etf_1', qty: 2, price: 95, note: '示範批次' },
      ],
      grids: [
        makeGrid({
          id: 'g_demo_etf_1',
          label: '等差 8%',
          basePrice: 100,
          levels: 9,
          down: { mode: 'linear', factor: 0.92, customStep: 0.08 },
          up: { mode: 'linear', factor: 1.08, customStep: 0.08 },
          qtyRule: 'pyramid',
        }),
      ],
      activeGridId: 'g_demo_etf_1',
    };

    const s2 = {
      id: 'demo_stock_a',
      name: '範例標的 A（次方跌 / 等差漲）',
      unitSize: 1000,
      decimals: 2,
      currentPrice: null,
      holdings: [
        { id: 'h_demo_a_1', qty: 1, price: 50, note: '示範批次' },
      ],
      grids: [
        makeGrid({
          id: 'g_demo_a_1',
          label: '基準 50',
          basePrice: 50,
          levels: 9,
          down: { mode: 'power', factor: 0.9, customStep: 0.09 },
          up: { mode: 'linear', factor: 1.1, customStep: 0.1 },
          qtyRule: 'pyramid',
        }),
        makeGrid({
          id: 'g_demo_a_2',
          label: '基準 60',
          basePrice: 60,
          levels: 9,
          down: { mode: 'power', factor: 0.9, customStep: 0.09 },
          up: { mode: 'linear', factor: 1.1, customStep: 0.1 },
          qtyRule: 'pyramid',
        }),
      ],
      activeGridId: 'g_demo_a_1',
    };

    const s3 = {
      id: 'demo_stock_b',
      name: '範例標的 B（等差跌 / 次方漲）',
      unitSize: 1000,
      decimals: 2,
      currentPrice: null,
      holdings: [],
      grids: [
        makeGrid({
          id: 'g_demo_b_1',
          label: '基準 20',
          basePrice: 20,
          levels: 9,
          down: { mode: 'linear', factor: 0.9, customStep: 0.1 },
          up: { mode: 'power', factor: 1.1, customStep: 0.1 },
          qtyRule: 'pyramid',
        }),
      ],
      activeGridId: 'g_demo_b_1',
    };

    const s4 = {
      id: 'demo_stock_c',
      name: '範例標的 C（自訂間距 0.9, 0.81, 0.72…）',
      unitSize: 1000,
      decimals: 2,
      currentPrice: null,
      holdings: [],
      grids: [
        makeGrid({
          id: 'g_demo_c_1',
          label: '自訂遞減',
          basePrice: 100,
          levels: 9,
          down: { mode: 'custom', factor: 0.9, customStep: 0.09 },
          up: { mode: 'power', factor: 1.1, customStep: 0.1 },
          qtyRule: 'pyramid',
        }),
      ],
      activeGridId: 'g_demo_c_1',
    };

    return {
      version: 1,
      activeStockId: s1.id,
      gridViewMode: 'single',
      stocks: [s1, s2, s3, s4],
    };
  }

  let state = loadState();
  let currentView = 'detail'; // 'detail' | 'calc'
  let searchQuery = '';
  let mobileSectionTab = 'grids'; // 'grids' | 'holdings'
  let mobileParamsOpen = false;

  const qcState = {
    basePrice: 100,
    levels: 9,
    decimals: 2,
    qtyRule: 'pyramid',
    down: { mode: 'power', factor: 0.9, customStep: 0.09 },
    up: { mode: 'power', factor: 1.1, customStep: 0.1 },
  };

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.stocks)) {
          return parsed;
        }
      }
    } catch (_) {
      // ignore storage read errors
    }
    return createSeedState();
  }

  function saveState(skipCloud) {
    state.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      showToast('儲存空間不足，請先匯出 JSON 備份');
    }
    if (!skipCloud) {
      scheduleAutoCloudPush();
    }
  }

  /* ---- 雲端同步 (Google Sheets / GAS) ---- */

  function loadCloudCfg() {
    try {
      const raw = localStorage.getItem(CLOUD_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return {
            gasUrl: String(parsed.gasUrl || '').trim(),
            secret: String(parsed.secret || ''),
            autoSync: parsed.autoSync !== false,
            lastSyncedAt: parsed.lastSyncedAt || null,
          };
        }
      }
    } catch (_) {}
    return { gasUrl: '', secret: '', autoSync: true, lastSyncedAt: null };
  }

  function saveCloudCfg() {
    try {
      localStorage.setItem(CLOUD_KEY, JSON.stringify(cloudCfg));
    } catch (_) {}
  }

  function formatTimeShort(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('zh-TW', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  }

  function setCloudStatus(mode, label, detailMsg) {
    const dot = document.getElementById('cloud-status-dot');
    const txt = document.getElementById('cloud-status-text');
    const info = document.getElementById('cloud-sync-info');

    if (dot) {
      dot.className = 'status-dot status-' + mode;
    }
    if (txt) {
      txt.textContent = label || '雲端同步';
    }
    if (info && detailMsg !== undefined) {
      info.textContent = detailMsg;
      info.classList.remove('is-ok', 'is-err');
      if (mode === 'synced') info.classList.add('is-ok');
      else if (mode === 'error') info.classList.add('is-err');
    }
  }

  function syncCloudModalUI() {
    document.getElementById('cloud-gas-url').value = cloudCfg.gasUrl || '';
    document.getElementById('cloud-secret').value = cloudCfg.secret || '';
    document.getElementById('cloud-auto-sync').checked = cloudCfg.autoSync !== false;

    const hasUrl = Boolean(cloudCfg.gasUrl);
    document.getElementById('btn-cloud-push').disabled = !hasUrl;
    document.getElementById('btn-cloud-pull').disabled = !hasUrl;
    document.getElementById('btn-cloud-clear').disabled = !hasUrl;

    if (!hasUrl) {
      setCloudStatus('idle', '雲端同步', '尚未設定雲端網址，目前僅儲存在本機瀏覽器。');
    } else if (cloudCfg.lastSyncedAt) {
      setCloudStatus('synced', '已同步', '上次同步時間：' + formatTimeShort(cloudCfg.lastSyncedAt));
    } else {
      setCloudStatus('idle', '待同步', '已設定雲端網址，尚未同步資料。');
    }
  }

  function buildGasGetUrl(action) {
    const sep = cloudCfg.gasUrl.includes('?') ? '&' : '?';
    let url = cloudCfg.gasUrl + sep + 'action=' + encodeURIComponent(action);
    if (cloudCfg.secret) {
      url += '&secret=' + encodeURIComponent(cloudCfg.secret);
    }
    return url;
  }

  function scheduleAutoCloudPush() {
    if (!cloudCfg.gasUrl || !cloudCfg.autoSync) return;
    clearTimeout(autoSyncTimer);
    setCloudStatus('syncing', '待上傳…');
    autoSyncTimer = setTimeout(() => {
      cloudPush(true);
    }, 1800);
  }

  async function cloudPing() {
    if (!cloudCfg.gasUrl) return;
    setCloudStatus('syncing', '連線中…', '正在測試 Google Sheets 連線…');
    try {
      const res = await fetch(buildGasGetUrl('ping'), { method: 'GET' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || '連線回應異常');
      const msg = data.hasData
        ? '連線成功！雲端已有 ' + data.stockCount + ' 檔標的（更新於 ' + formatTimeShort(data.updatedAt) + '）。'
        : '連線成功！雲端試算表目前是空的，可按「立即上傳至雲端」建立初始備份。';
      setCloudStatus('synced', '已連線', msg);
      showToast('☁️ 雲端連線成功');
    } catch (err) {
      setCloudStatus('error', '連線失敗', '連線失敗：' + (err && err.message ? err.message : err) + '。請確認已部署為「所有人」存取且網址結尾為 /exec。');
      showToast('雲端連線失敗');
    }
  }

  async function cloudPush(silent) {
    if (!cloudCfg.gasUrl) {
      if (!silent) showToast('請先設定 Google Apps Script 網址');
      return;
    }
    clearTimeout(autoSyncTimer);
    setCloudStatus('syncing', '上傳中…', silent ? undefined : '正在上傳資料至 Google Sheets…');
    try {
      const payload = {
        action: 'save',
        secret: cloudCfg.secret || '',
        state: {
          ...state,
          updatedAt: state.updatedAt || new Date().toISOString(),
        },
      };
      // Must use text/plain to prevent GAS CORS preflight failure
      const res = await fetch(cloudCfg.gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || '上傳失敗');
      cloudCfg.lastSyncedAt = data.updatedAt || new Date().toISOString();
      state.updatedAt = cloudCfg.lastSyncedAt;
      saveCloudCfg();
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch (_) {}
      setCloudStatus('synced', '已同步', '已上傳 ' + data.stockCount + ' 檔標的（' + formatTimeShort(cloudCfg.lastSyncedAt) + '）。');
      if (!silent) showToast('☁️ 已成功上傳至雲端');
    } catch (err) {
      setCloudStatus('error', '同步失敗', '上傳失敗：' + (err && err.message ? err.message : err));
      if (!silent) showToast('雲端上傳失敗');
    }
  }

  async function cloudPull(isStartup) {
    if (!cloudCfg.gasUrl) {
      if (!isStartup) showToast('請先設定 Google Apps Script 網址');
      return;
    }
    if (!isStartup && state.stocks.length > 0) {
      if (!confirm('確定要從雲端載入並覆蓋目前的本機資料嗎？')) return;
    }
    setCloudStatus('syncing', '同步中…', isStartup ? undefined : '正在從 Google Sheets 讀取最新資料…');
    try {
      const res = await fetch(buildGasGetUrl('load'), { method: 'GET' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || '讀取失敗');

      if (!data.hasData || !data.state || !Array.isArray(data.state.stocks)) {
        if (isStartup) {
          setCloudStatus('idle', '雲端空白');
        } else {
          setCloudStatus('idle', '雲端空白', '雲端試算表目前尚無資料，請先按「立即上傳至雲端」。');
          showToast('雲端目前尚無資料');
        }
        return;
      }

      const cloudTime = data.updatedAt ? Date.parse(data.updatedAt) : 0;
      const localTime = state.updatedAt ? Date.parse(state.updatedAt) : 0;

      if (isStartup && localTime > 0 && cloudTime <= localTime) {
        cloudCfg.lastSyncedAt = data.updatedAt || cloudCfg.lastSyncedAt;
        saveCloudCfg();
        setCloudStatus('synced', '已同步');
        return;
      }

      state = data.state;
      state.updatedAt = data.updatedAt || new Date().toISOString();
      if (!state.activeStockId && state.stocks[0]) state.activeStockId = state.stocks[0].id;
      cloudCfg.lastSyncedAt = state.updatedAt;
      saveCloudCfg();
      saveState(true);
      currentView = 'detail';
      renderAll();
      setCloudStatus('synced', '已同步', '已從雲端載入 ' + state.stocks.length + ' 檔標的（' + formatTimeShort(state.updatedAt) + '）。');
      showToast('☁️ 已從雲端同步最新資料');
    } catch (err) {
      setCloudStatus('error', '同步失敗', '載入失敗：' + (err && err.message ? err.message : err));
      if (!isStartup) showToast('雲端載入失敗');
    }
  }

  function getActiveStock() {
    if (!state.stocks.length) return null;
    const found = state.stocks.find((s) => s.id === state.activeStockId);
    if (found) return found;
    state.activeStockId = state.stocks[0].id;
    return state.stocks[0];
  }

  function getActiveGrid(stock) {
    if (!stock || !Array.isArray(stock.grids) || !stock.grids.length) return null;
    const found = stock.grids.find((g) => g.id === stock.activeGridId);
    if (found) return found;
    stock.activeGridId = stock.grids[0].id;
    return stock.grids[0];
  }

  function modeLabel(mode) {
    if (mode === 'power') return '次方';
    if (mode === 'linear') return '等差';
    if (mode === 'custom') return '自訂';
    return mode;
  }

  function unitLabel(unitSize) {
    return Number(unitSize) === 1 ? '股' : '張';
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 2400);
  }

  function applyTheme(theme) {
    const next = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    const icon = document.getElementById('theme-icon');
    if (icon) icon.textContent = next === 'dark' ? '☀️' : '🌙';
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch (_) {}
  }

  function initTheme() {
    let saved = null;
    try {
      saved = localStorage.getItem(THEME_KEY);
    } catch (_) {}
    if (!saved && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      saved = 'dark';
    }
    applyTheme(saved || 'light');
  }

  function openMobileSidebar() {
    document.getElementById('sidebar').classList.add('open');
    document.getElementById('sidebar-backdrop').hidden = false;
  }

  function closeMobileSidebar() {
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('sidebar-backdrop').hidden = true;
  }

  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.hidden = false;
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.hidden = true;
  }

  /* ---- 渲染函式 ---- */

  function renderSidebar() {
    const listEl = document.getElementById('stock-list');
    const countEl = document.getElementById('portfolio-count');
    const totalCostEl = document.getElementById('portfolio-total-cost');

    let portfolioCost = 0;
    state.stocks.forEach((s) => {
      const sum = C.computeHoldingsSummary(s.holdings, s.currentPrice, s.unitSize);
      portfolioCost += sum.totalCost;
    });

    countEl.textContent = String(state.stocks.length);
    totalCostEl.textContent = C.formatCurrency(portfolioCost);

    // 手機版橫向快速切換列
    const pillsEl = document.getElementById('mobile-stock-pills');
    if (pillsEl) {
      pillsEl.innerHTML = state.stocks
        .map((s) => {
          const active = currentView === 'detail' && s.id === state.activeStockId;
          return (
            '<button type="button" class="mobile-pill' + (active ? ' active' : '') + '" data-stock-id="' + escapeHtml(s.id) + '">' +
            escapeHtml(s.name) +
            '</button>'
          );
        })
        .join('');
    }

    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? state.stocks.filter((s) => s.name.toLowerCase().includes(q))
      : state.stocks;

    if (!filtered.length) {
      listEl.innerHTML = '<li class="holdings-empty" style="font-size:0.82rem;">找不到符合的標的</li>';
      return;
    }

    listEl.innerHTML = filtered
      .map((s) => {
        const active = currentView === 'detail' && s.id === state.activeStockId;
        const sum = C.computeHoldingsSummary(s.holdings, s.currentPrice, s.unitSize);
        const u = unitLabel(s.unitSize);
        const avgText = sum.totalQty > 0 ? '均價 ' + C.formatNumber(sum.avgCost, s.decimals || 2) : '尚無庫存';
        const qtyText = sum.totalQty > 0 ? C.formatNumber(sum.totalQty, sum.totalQty % 1 === 0 ? 0 : 2) + ' ' + u : '0 ' + u;
        return (
          '<li>' +
          '<button type="button" class="stock-item' + (active ? ' active' : '') + '" data-stock-id="' + escapeHtml(s.id) + '" role="option" aria-selected="' + active + '">' +
          '<div class="stock-item-top">' +
          '<span class="stock-item-name">' + escapeHtml(s.name) + '</span>' +
          '<span class="badge badge-muted tabular">' + qtyText + '</span>' +
          '</div>' +
          '<div class="stock-item-meta">' +
          '<span class="tabular">' + avgText + '</span>' +
          '<span>' + s.grids.length + ' 組網格</span>' +
          '</div>' +
          '</button>' +
          '</li>'
        );
      })
      .join('');
  }

  function renderViewSwitch() {
    document.getElementById('view-detail').hidden = currentView !== 'detail';
    document.getElementById('view-calc').hidden = currentView !== 'calc';
  }

  function renderKPIs(stock) {
    const sum = C.computeHoldingsSummary(stock.holdings, stock.currentPrice, stock.unitSize);
    const dec = stock.decimals || 2;
    const u = unitLabel(stock.unitSize);

    document.getElementById('kpi-total-qty').textContent =
      C.formatNumber(sum.totalQty, sum.totalQty % 1 === 0 ? 0 : 2) + ' ' + u;
    document.getElementById('kpi-avg-cost').textContent =
      sum.totalQty > 0 ? C.formatNumber(sum.avgCost, dec) : '—';
    document.getElementById('kpi-total-cost').textContent = C.formatCurrency(sum.totalCost);

    const pnlCard = document.getElementById('kpi-pnl-card');
    const pnlEl = document.getElementById('kpi-pnl');
    const pnlPctEl = document.getElementById('kpi-pnl-pct');
    pnlCard.classList.remove('is-up', 'is-down');

    if (sum.unrealizedPnL !== null) {
      const sign = sum.unrealizedPnL > 0 ? '+' : '';
      pnlEl.textContent = sign + C.formatCurrency(sum.unrealizedPnL);
      pnlPctEl.textContent =
        sign + C.formatNumber(sum.unrealizedPct, 2) + '%（市值 ' + C.formatCurrency(sum.marketValue) + '）';
      if (sum.unrealizedPnL > 0) pnlCard.classList.add('is-up');
      else if (sum.unrealizedPnL < 0) pnlCard.classList.add('is-down');
    } else {
      pnlEl.textContent = '—';
      pnlPctEl.textContent = sum.totalQty > 0 ? '填入目前市價即可計算' : '尚無庫存';
    }
  }

  function renderHoldings(stock) {
    const tbody = document.getElementById('holdings-tbody');
    const tfoot = document.getElementById('holdings-tfoot');
    const dec = stock.decimals || 2;
    const unit = Number(stock.unitSize) === 1 ? 1 : 1000;
    const u = unitLabel(unit);

    document.getElementById('holding-qty-label').textContent = '數量 (' + u + ')';
    const mobileCountEl = document.getElementById('mobile-holdings-count');
    if (mobileCountEl) mobileCountEl.textContent = String(stock.holdings.length);

    if (!stock.holdings.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="holdings-empty">尚無庫存紀錄，可在上方新增或從下方網格點「+入庫」</td></tr>';
      tfoot.innerHTML = '';
      return;
    }

    tbody.innerHTML = stock.holdings
      .map((h) => {
        const sub = (Number(h.qty) || 0) * (Number(h.price) || 0) * unit;
        return (
          '<tr data-holding-id="' + escapeHtml(h.id) + '">' +
          '<td class="cell-h-qty" data-label="數量 (' + u + ')"><input type="number" class="cell-input tabular" data-field="qty" step="any" min="0" value="' + escapeHtml(h.qty) + '" aria-label="數量"></td>' +
          '<td class="cell-h-price" data-label="成交價"><input type="number" class="cell-input tabular" data-field="price" step="any" min="0" value="' + escapeHtml(h.price) + '" aria-label="成交價"></td>' +
          '<td class="tabular subtotal-cell cell-h-sub" data-label="小計">' + C.formatCurrency(sub) + '</td>' +
          '<td class="cell-h-note" data-label="備註"><input type="text" class="cell-input" data-field="note" value="' + escapeHtml(h.note || '') + '" placeholder="備註" aria-label="備註"></td>' +
          '<td class="col-actions cell-h-actions"><button type="button" class="btn btn-danger-ghost btn-xs" data-action="delete-holding" title="刪除">刪除</button></td>' +
          '</tr>'
        );
      })
      .join('');

    const sum = C.computeHoldingsSummary(stock.holdings, stock.currentPrice, unit);
    tfoot.innerHTML =
      '<tr>' +
      '<td class="tabular">合計 ' + C.formatNumber(sum.totalQty, sum.totalQty % 1 === 0 ? 0 : 2) + ' ' + u + '</td>' +
      '<td class="tabular">均價 ' + C.formatNumber(sum.avgCost, dec) + '</td>' +
      '<td class="tabular">' + C.formatCurrency(sum.totalCost) + '</td>' +
      '<td colspan="2"></td>' +
      '</tr>';
  }

  function updateHoldingsFooterOnly(stock) {
    const tfoot = document.getElementById('holdings-tfoot');
    const dec = stock.decimals || 2;
    const unit = Number(stock.unitSize) === 1 ? 1 : 1000;
    const u = unitLabel(unit);
    if (!stock.holdings.length) {
      tfoot.innerHTML = '';
      return;
    }
    const sum = C.computeHoldingsSummary(stock.holdings, stock.currentPrice, unit);
    tfoot.innerHTML =
      '<tr>' +
      '<td class="tabular">合計 ' + C.formatNumber(sum.totalQty, sum.totalQty % 1 === 0 ? 0 : 2) + ' ' + u + '</td>' +
      '<td class="tabular">均價 ' + C.formatNumber(sum.avgCost, dec) + '</td>' +
      '<td class="tabular">' + C.formatCurrency(sum.totalCost) + '</td>' +
      '<td colspan="2"></td>' +
      '</tr>';
  }

  function renderGridTabs(stock) {
    const tabsEl = document.getElementById('grid-tabs');
    const toggleEl = document.getElementById('grid-view-toggle');
    document.getElementById('detail-grid-count').textContent = stock.grids.length + ' 組網格';

    if (stock.grids.length >= 2) {
      toggleEl.hidden = false;
      toggleEl.querySelectorAll('.seg-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.gridView === state.gridViewMode);
      });
    } else {
      toggleEl.hidden = true;
      state.gridViewMode = 'single';
    }

    tabsEl.innerHTML = stock.grids
      .map((g) => {
        const active = g.id === stock.activeGridId;
        const text = g.label ? g.label + ' (' + g.basePrice + ')' : '基準 ' + g.basePrice;
        return (
          '<button type="button" class="grid-tab' + (active ? ' active' : '') + '" data-grid-id="' + escapeHtml(g.id) + '" role="tab" aria-selected="' + active + '">' +
          escapeHtml(text) +
          '</button>'
        );
      })
      .join('');
  }

  function syncGridParamInputs(grid) {
    document.getElementById('grid-base-price').value = grid.basePrice === null || grid.basePrice === undefined ? '' : grid.basePrice;
    document.getElementById('grid-label').value = grid.label || '';
    document.getElementById('grid-levels').value = grid.levels || 9;
    document.getElementById('grid-qty-rule').value = grid.qtyRule || 'pyramid';

    document.getElementById('down-factor').value = grid.down.factor;
    document.getElementById('down-mode').value = grid.down.mode;
    document.getElementById('down-step').value = grid.down.customStep;
    document.getElementById('down-step-wrap').hidden = grid.down.mode !== 'custom';

    document.getElementById('up-factor').value = grid.up.factor;
    document.getElementById('up-mode').value = grid.up.mode;
    document.getElementById('up-step').value = grid.up.customStep;
    document.getElementById('up-step-wrap').hidden = grid.up.mode !== 'custom';

    updateGridPreviews(grid);
  }

  function updateGridPreviews(grid) {
    document.getElementById('down-preview').textContent =
      C.getFormulaPreview('down', grid.down.mode, grid.down.factor, grid.down.customStep, 4);
    document.getElementById('up-preview').textContent =
      C.getFormulaPreview('up', grid.up.mode, grid.up.factor, grid.up.customStep, 4);
    const summaryEl = document.getElementById('grid-params-summary');
    if (summaryEl) {
      summaryEl.textContent =
        '跌 ' + modeLabel(grid.down.mode) + '×' + grid.down.factor +
        ' ／ 漲 ' + modeLabel(grid.up.mode) + '×' + grid.up.factor +
        ' ／ ' + (grid.levels || 9) + '階';
    }
  }

  function buildStrategyRowsHtml(grid, decimals, currentPrice, interactive) {
    const rows = C.generateGridRows(grid);
    const showQty = grid.qtyRule !== 'none';
    const hasCp = Number.isFinite(Number(currentPrice)) && Number(currentPrice) > 0;
    const cp = Number(currentPrice);

    return rows
      .map((r) => {
        const downTriggered = Boolean(grid.triggeredDown && grid.triggeredDown[r.level]);
        const upTriggered = Boolean(grid.triggeredUp && grid.triggeredUp[r.level]);
        const downHit = hasCp && r.downValid && cp <= r.downPrice;
        const upHit = hasCp && r.upValid && cp >= r.upPrice;

        const downPriceText = r.downValid ? C.formatNumber(r.downPrice, decimals) : '≤ 0（無效）';
        const upPriceText = r.upValid ? C.formatNumber(r.upPrice, decimals) : '≤ 0（無效）';

        const downPctStr = r.downPct !== null ? (r.downPct > 0 ? '+' : '') + C.formatNumber(r.downPct, 1) + '%' : '';
        const upPctStr = r.upPct !== null ? (r.upPct > 0 ? '+' : '') + C.formatNumber(r.upPct, 1) + '%' : '';

        const downMultText = Number.isFinite(r.downMult)
          ? '<span class="mult-main">×' + C.formatMultiplier(r.downMult) + '</span>' +
            '<span class="mult-pct">(' + downPctStr + ')</span>'
          : '—';
        const upMultText = Number.isFinite(r.upMult)
          ? '<span class="mult-main">×' + C.formatMultiplier(r.upMult) + '</span>' +
            '<span class="mult-pct">(' + upPctStr + ')</span>'
          : '—';

        const downSubMult = Number.isFinite(r.downMult)
          ? '<span class="price-sub-mult tabular">×' + C.formatMultiplier(r.downMult) + ' (' + downPctStr + ')</span>'
          : '';
        const upSubMult = Number.isFinite(r.upMult)
          ? '<span class="price-sub-mult tabular">×' + C.formatMultiplier(r.upMult) + ' (' + upPctStr + ')</span>'
          : '';

        const downCellInner = interactive
          ? '<div class="price-cell-inner">' +
              '<label class="price-check-label">' +
                (r.downValid ? '<input type="checkbox" data-trigger="down" data-level="' + r.level + '"' + (downTriggered ? ' checked' : '') + '>' : '') +
                '<span class="price-stack">' +
                  '<span class="' + (r.downValid ? 'price-val price-down tabular' : 'price-invalid') + '">' + downPriceText + '</span>' +
                  downSubMult +
                '</span>' +
                (downHit ? '<span class="badge badge-hit-down">已觸價</span>' : '') +
              '</label>' +
              (r.downValid ? '<button type="button" class="btn btn-add-holding btn-xs" data-action="quick-buy" data-level="' + r.level + '" data-price="' + r.downPrice + '" data-qty="' + (r.suggestedQty || 1) + '">+入庫</button>' : '') +
            '</div>'
          : '<span class="price-stack">' +
              '<span class="' + (r.downValid ? 'price-val price-down tabular' : 'price-invalid') + '">' + downPriceText + '</span>' +
              downSubMult +
            '</span>';

        const upCellInner = interactive
          ? '<div class="price-cell-inner">' +
              '<label class="price-check-label">' +
                (r.upValid ? '<input type="checkbox" data-trigger="up" data-level="' + r.level + '"' + (upTriggered ? ' checked' : '') + '>' : '') +
                '<span class="price-stack">' +
                  '<span class="' + (r.upValid ? 'price-val price-up tabular' : 'price-invalid') + '">' + upPriceText + '</span>' +
                  upSubMult +
                '</span>' +
                (upHit ? '<span class="badge badge-hit-up">已達標</span>' : '') +
              '</label>' +
            '</div>'
          : '<span class="price-stack">' +
              '<span class="' + (r.upValid ? 'price-val price-up tabular' : 'price-invalid') + '">' + upPriceText + '</span>' +
              upSubMult +
            '</span>';

        const qtyTd = showQty
          ? '<td class="col-qty tabular"><span class="qty-pill">' + r.suggestedQty + '</span></td>'
          : '';

        return (
          '<tr>' +
          '<td class="col-level tabular">' + r.level + '</td>' +
          '<td class="cell-down' + (downTriggered ? ' cell-triggered' : '') + (downHit ? ' cell-hit' : '') + '">' + downCellInner + '</td>' +
          '<td class="cell-down tabular col-mult">' + downMultText + '</td>' +
          '<td class="cell-up' + (upTriggered ? ' cell-triggered' : '') + (upHit ? ' cell-hit' : '') + '">' + upCellInner + '</td>' +
          '<td class="cell-up tabular col-mult">' + upMultText + '</td>' +
          qtyTd +
          '</tr>'
        );
      })
      .join('');
  }

  function renderStrategyTableOnly(stock, grid) {
    const showQty = grid.qtyRule !== 'none';
    document.getElementById('strategy-qty-th').hidden = !showQty;
    document.getElementById('strategy-tbody').innerHTML = buildStrategyRowsHtml(
      grid,
      stock.decimals || 2,
      stock.currentPrice,
      true
    );
  }

  function renderCompareView(stock) {
    const container = document.getElementById('compare-cards');
    const dec = stock.decimals || 2;
    container.innerHTML = stock.grids
      .map((g) => {
        const rows = C.generateGridRows(g);
        const sub =
          '跌 ' + modeLabel(g.down.mode) + ' ' + g.down.factor +
          ' ／ 漲 ' + modeLabel(g.up.mode) + ' ' + g.up.factor;
        const body = rows
          .map((r) => {
            const dt = g.triggeredDown && g.triggeredDown[r.level];
            const ut = g.triggeredUp && g.triggeredUp[r.level];
            return (
              '<tr>' +
              '<td class="tabular">' + r.level + '</td>' +
              '<td class="cell-down tabular' + (dt ? ' cell-triggered' : '') + '">' + (r.downValid ? C.formatNumber(r.downPrice, dec) : '≤0') + '</td>' +
              '<td class="cell-up tabular' + (ut ? ' cell-triggered' : '') + '">' + (r.upValid ? C.formatNumber(r.upPrice, dec) : '≤0') + '</td>' +
              (g.qtyRule !== 'none' ? '<td class="tabular">' + r.suggestedQty + '</td>' : '') +
              '</tr>'
            );
          })
          .join('');

        return (
          '<div class="compare-card">' +
            '<div class="compare-card-head">' +
              '<div>' +
                '<div class="compare-base tabular">' + escapeHtml(g.label || '基準') + ' · ' + g.basePrice + '</div>' +
                '<div class="compare-sub">' + escapeHtml(sub) + '</div>' +
              '</div>' +
              '<button type="button" class="btn btn-outline btn-xs" data-open-grid="' + escapeHtml(g.id) + '">編輯</button>' +
            '</div>' +
            '<table class="compare-table">' +
              '<thead><tr><th>階</th><th class="th-down">買進</th><th class="th-up">賣出</th>' +
              (g.qtyRule !== 'none' ? '<th>量</th>' : '') +
              '</tr></thead>' +
              '<tbody>' + body + '</tbody>' +
            '</table>' +
          '</div>'
        );
      })
      .join('');
  }

  function renderDetail() {
    const stock = getActiveStock();
    const emptyEl = document.getElementById('empty-state');
    const contentEl = document.getElementById('stock-detail-content');

    if (!stock) {
      emptyEl.hidden = false;
      contentEl.hidden = true;
      return;
    }

    emptyEl.hidden = true;
    contentEl.hidden = false;
    contentEl.dataset.mobileTab = mobileSectionTab;

    document.getElementById('detail-name').value = stock.name;
    document.getElementById('detail-unit').value = String(stock.unitSize || 1000);
    document.getElementById('detail-current-price').value =
      stock.currentPrice === null || stock.currentPrice === undefined ? '' : stock.currentPrice;
    document.getElementById('detail-decimals').value = String(stock.decimals || 2);

    renderKPIs(stock);
    renderHoldings(stock);

    if (!stock.grids.length) {
      stock.grids.push(makeGrid({ basePrice: 100 }));
      stock.activeGridId = stock.grids[0].id;
    }

    renderGridTabs(stock);
    const grid = getActiveGrid(stock);
    document.getElementById('btn-delete-grid').disabled = stock.grids.length <= 1;

    const isCompare = state.gridViewMode === 'compare' && stock.grids.length >= 2;
    document.getElementById('grid-single-view').hidden = isCompare;
    document.getElementById('grid-compare-view').hidden = !isCompare;

    if (isCompare) {
      renderCompareView(stock);
    } else {
      syncGridParamInputs(grid);
      renderStrategyTableOnly(stock, grid);
    }
  }

  function renderQuickCalc() {
    document.getElementById('qc-down-step-wrap').hidden = qcState.down.mode !== 'custom';
    document.getElementById('qc-up-step-wrap').hidden = qcState.up.mode !== 'custom';
    document.getElementById('qc-down-preview').textContent =
      C.getFormulaPreview('down', qcState.down.mode, qcState.down.factor, qcState.down.customStep, 4);
    document.getElementById('qc-up-preview').textContent =
      C.getFormulaPreview('up', qcState.up.mode, qcState.up.factor, qcState.up.customStep, 4);
    document.getElementById('qc-qty-th').hidden = qcState.qtyRule === 'none';
    document.getElementById('qc-tbody').innerHTML = buildStrategyRowsHtml(
      qcState,
      qcState.decimals,
      null,
      false
    );
  }

  function syncQuickCalcInputs() {
    document.getElementById('qc-base-price').value = qcState.basePrice;
    document.getElementById('qc-levels').value = qcState.levels;
    document.getElementById('qc-qty-rule').value = qcState.qtyRule;
    document.getElementById('qc-decimals').value = String(qcState.decimals);
    document.getElementById('qc-down-factor').value = qcState.down.factor;
    document.getElementById('qc-down-mode').value = qcState.down.mode;
    document.getElementById('qc-down-step').value = qcState.down.customStep;
    document.getElementById('qc-up-factor').value = qcState.up.factor;
    document.getElementById('qc-up-mode').value = qcState.up.mode;
    document.getElementById('qc-up-step').value = qcState.up.customStep;
    renderQuickCalc();
  }

  function renderAll() {
    renderViewSwitch();
    renderSidebar();
    if (currentView === 'detail') renderDetail();
    else renderQuickCalc();
  }

  /* ---- 匯出 / 匯入 ---- */

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function exportJson() {
    const ts = new Date().toISOString().slice(0, 10);
    downloadFile('stock-strategy-backup-' + ts + '.json', JSON.stringify(state, null, 2), 'application/json');
    showToast('已匯出 JSON 備份');
  }

  function csvCell(val) {
    const s = val === null || val === undefined ? '' : String(val);
    if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function exportCsv() {
    const lines = [];
    lines.push(['標的名稱', '單位', '網格標籤', '基準價', '階數', '下跌模式', '下跌係數', '買進價(下跌)', '下跌%', '上漲模式', '上漲係數', '賣出價(上漲)', '上漲%', '建議數量'].join(','));

    state.stocks.forEach((s) => {
      const dec = s.decimals || 2;
      const u = unitLabel(s.unitSize);
      s.grids.forEach((g) => {
        const rows = C.generateGridRows(g);
        rows.forEach((r) => {
          lines.push(
            [
              csvCell(s.name),
              u,
              csvCell(g.label || ''),
              g.basePrice,
              r.level,
              modeLabel(g.down.mode),
              g.down.factor,
              r.downValid ? r.downPrice.toFixed(dec) : '',
              r.downPct !== null ? r.downPct.toFixed(2) + '%' : '',
              modeLabel(g.up.mode),
              g.up.factor,
              r.upValid ? r.upPrice.toFixed(dec) : '',
              r.upPct !== null ? r.upPct.toFixed(2) + '%' : '',
              r.suggestedQty !== null ? r.suggestedQty : '',
            ].join(',')
          );
        });
      });
    });

    const ts = new Date().toISOString().slice(0, 10);
    // Prepend UTF-8 BOM so Windows Excel renders Traditional Chinese cleanly
    downloadFile('stock-strategy-' + ts + '.csv', '\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8');
    showToast('已匯出 CSV 試算表');
  }

  /* ---- 事件綁定 ---- */

  function bindEvents() {
    // Theme toggle
    document.getElementById('btn-theme-toggle').addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme');
      applyTheme(cur === 'dark' ? 'light' : 'dark');
    });

    // Mobile sidebar
    document.getElementById('btn-mobile-menu').addEventListener('click', openMobileSidebar);
    document.getElementById('sidebar-backdrop').addEventListener('click', closeMobileSidebar);

    // Quick Calc switch
    document.getElementById('btn-quick-calc').addEventListener('click', () => {
      currentView = currentView === 'calc' ? 'detail' : 'calc';
      closeMobileSidebar();
      renderAll();
      if (currentView === 'calc') syncQuickCalcInputs();
    });

    document.getElementById('btn-calc-back').addEventListener('click', () => {
      currentView = 'detail';
      renderAll();
    });

    // Save Quick Calc as new stock
    document.getElementById('btn-calc-save').addEventListener('click', () => {
      const base = Number(qcState.basePrice) || 100;
      const stock = {
        id: uid('stock'),
        name: '試算標的 (' + base + ')',
        unitSize: 1000,
        decimals: qcState.decimals,
        currentPrice: null,
        holdings: [],
        grids: [
          makeGrid({
            label: '基準 ' + base,
            basePrice: base,
            levels: qcState.levels,
            down: { ...qcState.down },
            up: { ...qcState.up },
            qtyRule: qcState.qtyRule,
          }),
        ],
        activeGridId: null,
      };
      stock.activeGridId = stock.grids[0].id;
      state.stocks.unshift(stock);
      state.activeStockId = stock.id;
      state.gridViewMode = 'single';
      currentView = 'detail';
      saveState();
      renderAll();
      showToast('已存成新標的，可在上方修改名稱');
    });

    // Modals
    document.getElementById('btn-add-stock').addEventListener('click', () => openModal('modal-add-stock'));
    document.getElementById('btn-empty-add').addEventListener('click', () => openModal('modal-add-stock'));
    document.getElementById('btn-import-export').addEventListener('click', () => openModal('modal-io'));
    document.getElementById('btn-cloud-sync').addEventListener('click', () => {
      syncCloudModalUI();
      openModal('modal-cloud');
    });

    // Cloud Sync modal actions
    document.getElementById('btn-cloud-save-cfg').addEventListener('click', async () => {
      const url = document.getElementById('cloud-gas-url').value.trim();
      const secret = document.getElementById('cloud-secret').value;
      const autoSync = document.getElementById('cloud-auto-sync').checked;
      if (url && !/^https:\/\/script\.google\.com\//.test(url)) {
        if (!confirm('這個網址看起來不是標準的 Google Apps Script 網址（https://script.google.com/...），確定要繼續儲存嗎？')) {
          return;
        }
      }
      cloudCfg.gasUrl = url;
      cloudCfg.secret = secret;
      cloudCfg.autoSync = autoSync;
      saveCloudCfg();
      syncCloudModalUI();
      if (url) {
        await cloudPing();
      } else {
        showToast('已清除雲端網址設定');
      }
    });

    document.getElementById('cloud-auto-sync').addEventListener('change', (e) => {
      cloudCfg.autoSync = e.target.checked;
      saveCloudCfg();
    });

    document.getElementById('btn-cloud-push').addEventListener('click', () => cloudPush(false));
    document.getElementById('btn-cloud-pull').addEventListener('click', () => cloudPull(false));

    document.getElementById('btn-cloud-clear').addEventListener('click', () => {
      if (!confirm('確定要中斷雲端連線嗎？（本機與 Google 試算表的資料皆會保留）')) return;
      clearTimeout(autoSyncTimer);
      cloudCfg = { gasUrl: '', secret: '', autoSync: true, lastSyncedAt: null };
      saveCloudCfg();
      syncCloudModalUI();
      showToast('已中斷雲端連線');
    });

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => {
        if (e.target === bd) bd.hidden = true;
      });
    });

    // Search
    document.getElementById('stock-search').addEventListener('input', (e) => {
      searchQuery = e.target.value;
      renderSidebar();
    });

    // Stock list selection
    document.getElementById('stock-list').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-stock-id]');
      if (!btn) return;
      state.activeStockId = btn.dataset.stockId;
      currentView = 'detail';
      saveState();
      closeMobileSidebar();
      renderAll();
    });

    // Mobile horizontal stock pills & section tabs & param toggle
    document.getElementById('mobile-stock-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-stock-id]');
      if (!btn) return;
      state.activeStockId = btn.dataset.stockId;
      currentView = 'detail';
      saveState();
      renderAll();
      btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    });

    document.getElementById('btn-mobile-add-stock').addEventListener('click', () => {
      openModal('modal-add-stock');
    });

    document.getElementById('mobile-section-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-mobile-tab]');
      if (!btn) return;
      mobileSectionTab = btn.dataset.mobileTab;
      document.getElementById('stock-detail-content').dataset.mobileTab = mobileSectionTab;
      document.querySelectorAll('#mobile-section-tabs .mobile-sec-btn').forEach((b) => {
        const active = b.dataset.mobileTab === mobileSectionTab;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
    });

    document.getElementById('btn-toggle-params').addEventListener('click', () => {
      mobileParamsOpen = !mobileParamsOpen;
      const panel = document.getElementById('grid-advanced-params');
      const btn = document.getElementById('btn-toggle-params');
      const label = document.getElementById('toggle-params-label');
      panel.classList.toggle('is-open', mobileParamsOpen);
      btn.setAttribute('aria-expanded', String(mobileParamsOpen));
      label.textContent = mobileParamsOpen ? '收合 ▴' : '調整 ▾';
    });

    // Add stock form
    document.getElementById('add-stock-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('new-stock-name').value.trim();
      if (!name) return;
      const baseRaw = document.getElementById('new-stock-base').value;
      const basePrice = baseRaw !== '' && Number(baseRaw) > 0 ? Number(baseRaw) : 100;
      const unitSize = Number(document.getElementById('new-stock-unit').value) || 1000;
      const downFactor = Number(document.getElementById('new-stock-down-factor').value) || 0.9;
      const downMode = document.getElementById('new-stock-down-mode').value;
      const upFactor = Number(document.getElementById('new-stock-up-factor').value) || 1.1;
      const upMode = document.getElementById('new-stock-up-mode').value;

      const grid = makeGrid({
        label: '基準 ' + basePrice,
        basePrice,
        down: { mode: downMode, factor: downFactor, customStep: Number((1 - downFactor).toFixed(4)) || 0.09 },
        up: { mode: upMode, factor: upFactor, customStep: Number((upFactor - 1).toFixed(4)) || 0.1 },
      });

      const stock = {
        id: uid('stock'),
        name,
        unitSize,
        decimals: 2,
        currentPrice: null,
        holdings: [],
        grids: [grid],
        activeGridId: grid.id,
      };
      state.stocks.unshift(stock);
      state.activeStockId = stock.id;
      state.gridViewMode = 'single';
      currentView = 'detail';
      saveState();
      e.target.reset();
      document.getElementById('new-stock-down-factor').value = '0.9';
      document.getElementById('new-stock-up-factor').value = '1.1';
      closeModal('modal-add-stock');
      renderAll();
      showToast('已建立「' + name + '」');
    });

    // Stock header inline edits (no focus loss)
    document.getElementById('detail-name').addEventListener('input', (e) => {
      const stock = getActiveStock();
      if (!stock) return;
      stock.name = e.target.value;
      saveState();
      renderSidebar();
    });

    document.getElementById('detail-unit').addEventListener('change', (e) => {
      const stock = getActiveStock();
      if (!stock) return;
      stock.unitSize = Number(e.target.value) || 1000;
      saveState();
      renderKPIs(stock);
      renderHoldings(stock);
      renderSidebar();
    });

    document.getElementById('detail-decimals').addEventListener('change', (e) => {
      const stock = getActiveStock();
      if (!stock) return;
      stock.decimals = Number(e.target.value) || 2;
      saveState();
      renderKPIs(stock);
      updateHoldingsFooterOnly(stock);
      if (state.gridViewMode === 'compare') renderCompareView(stock);
      else renderStrategyTableOnly(stock, getActiveGrid(stock));
      renderSidebar();
    });

    document.getElementById('detail-current-price').addEventListener('input', (e) => {
      const stock = getActiveStock();
      if (!stock) return;
      const val = e.target.value;
      stock.currentPrice = val === '' ? null : Number(val);
      saveState();
      renderKPIs(stock);
      if (state.gridViewMode !== 'compare') {
        renderStrategyTableOnly(stock, getActiveGrid(stock));
      }
    });

    document.getElementById('btn-duplicate-stock').addEventListener('click', () => {
      const stock = getActiveStock();
      if (!stock) return;
      const copy = JSON.parse(JSON.stringify(stock));
      copy.id = uid('stock');
      copy.name = stock.name + ' (複製)';
      copy.holdings = copy.holdings.map((h) => ({ ...h, id: uid('h') }));
      copy.grids = copy.grids.map((g) => ({ ...g, id: uid('grid') }));
      copy.activeGridId = copy.grids[0] ? copy.grids[0].id : null;
      state.stocks.unshift(copy);
      state.activeStockId = copy.id;
      saveState();
      renderAll();
      showToast('已複製標的');
    });

    document.getElementById('btn-delete-stock').addEventListener('click', () => {
      const stock = getActiveStock();
      if (!stock) return;
      if (!confirm('確定要刪除「' + stock.name + '」及其所有庫存與網格嗎？')) return;
      state.stocks = state.stocks.filter((s) => s.id !== stock.id);
      state.activeStockId = state.stocks[0] ? state.stocks[0].id : null;
      saveState();
      renderAll();
      showToast('已刪除標的');
    });

    // Holdings add
    document.getElementById('holding-add-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const stock = getActiveStock();
      if (!stock) return;
      const qty = Number(document.getElementById('holding-qty').value);
      const price = Number(document.getElementById('holding-price').value);
      const note = document.getElementById('holding-note').value.trim();
      if (!(qty > 0) || !(price >= 0)) return;
      stock.holdings.push({ id: uid('h'), qty, price, note });
      saveState();
      e.target.reset();
      renderKPIs(stock);
      renderHoldings(stock);
      renderSidebar();
      showToast('已新增庫存');
    });

    // Holdings inline edit & delete (no focus loss)
    document.getElementById('holdings-tbody').addEventListener('input', (e) => {
      const tr = e.target.closest('tr[data-holding-id]');
      if (!tr) return;
      const stock = getActiveStock();
      if (!stock) return;
      const h = stock.holdings.find((item) => item.id === tr.dataset.holdingId);
      if (!h) return;
      const field = e.target.dataset.field;
      if (field === 'qty' || field === 'price') {
        h[field] = e.target.value === '' ? 0 : Number(e.target.value);
        const unit = Number(stock.unitSize) === 1 ? 1 : 1000;
        tr.querySelector('.subtotal-cell').textContent = C.formatCurrency((Number(h.qty) || 0) * (Number(h.price) || 0) * unit);
      } else if (field === 'note') {
        h.note = e.target.value;
      }
      saveState();
      renderKPIs(stock);
      updateHoldingsFooterOnly(stock);
      renderSidebar();
    });

    document.getElementById('holdings-tbody').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action="delete-holding"]');
      if (!btn) return;
      const tr = btn.closest('tr[data-holding-id]');
      const stock = getActiveStock();
      if (!stock || !tr) return;
      stock.holdings = stock.holdings.filter((h) => h.id !== tr.dataset.holdingId);
      saveState();
      renderKPIs(stock);
      renderHoldings(stock);
      renderSidebar();
    });

    // Apply avg cost to current/new grid
    document.getElementById('btn-use-avg-update').addEventListener('click', () => {
      const stock = getActiveStock();
      if (!stock) return;
      const sum = C.computeHoldingsSummary(stock.holdings, stock.currentPrice, stock.unitSize);
      if (!(sum.totalQty > 0)) {
        showToast('目前尚無庫存可計算均價');
        return;
      }
      const grid = getActiveGrid(stock);
      if (!grid) return;
      const avg = Number(sum.avgCost.toFixed(stock.decimals || 2));
      grid.basePrice = avg;
      state.gridViewMode = 'single';
      saveState();
      renderDetail();
      showToast('已套用均價 ' + avg + ' 為目前基準價');
    });

    document.getElementById('btn-use-avg-new').addEventListener('click', () => {
      const stock = getActiveStock();
      if (!stock) return;
      const sum = C.computeHoldingsSummary(stock.holdings, stock.currentPrice, stock.unitSize);
      if (!(sum.totalQty > 0)) {
        showToast('目前尚無庫存可計算均價');
        return;
      }
      const avg = Number(sum.avgCost.toFixed(stock.decimals || 2));
      const cur = getActiveGrid(stock);
      const newGrid = makeGrid({
        label: '均價 ' + avg,
        basePrice: avg,
        levels: cur ? cur.levels : 9,
        down: cur ? { ...cur.down } : undefined,
        up: cur ? { ...cur.up } : undefined,
        qtyRule: cur ? cur.qtyRule : 'pyramid',
      });
      stock.grids.push(newGrid);
      stock.activeGridId = newGrid.id;
      state.gridViewMode = 'single';
      saveState();
      renderDetail();
      renderSidebar();
      showToast('已建立均價網格 ' + avg);
    });

    // Grid view toggle
    document.getElementById('grid-view-toggle').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-grid-view]');
      if (!btn) return;
      state.gridViewMode = btn.dataset.gridView;
      saveState();
      renderDetail();
    });

    // Grid tab switch
    document.getElementById('grid-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-grid-id]');
      if (!btn) return;
      const stock = getActiveStock();
      if (!stock) return;
      stock.activeGridId = btn.dataset.gridId;
      state.gridViewMode = 'single';
      saveState();
      renderDetail();
    });

    // Add / delete grid
    document.getElementById('btn-add-grid').addEventListener('click', () => {
      const stock = getActiveStock();
      if (!stock) return;
      const cur = getActiveGrid(stock);
      const newGrid = makeGrid({
        label: '新基準',
        basePrice: cur ? cur.basePrice : 100,
        levels: cur ? cur.levels : 9,
        down: cur ? { ...cur.down } : undefined,
        up: cur ? { ...cur.up } : undefined,
        qtyRule: cur ? cur.qtyRule : 'pyramid',
      });
      stock.grids.push(newGrid);
      stock.activeGridId = newGrid.id;
      state.gridViewMode = 'single';
      saveState();
      renderDetail();
      renderSidebar();
      const input = document.getElementById('grid-base-price');
      input.focus();
      input.select();
    });

    document.getElementById('btn-delete-grid').addEventListener('click', () => {
      const stock = getActiveStock();
      if (!stock || stock.grids.length <= 1) return;
      const grid = getActiveGrid(stock);
      if (!confirm('確定刪除此組網格（基準價 ' + grid.basePrice + '）？')) return;
      stock.grids = stock.grids.filter((g) => g.id !== grid.id);
      stock.activeGridId = stock.grids[0].id;
      if (stock.grids.length < 2) state.gridViewMode = 'single';
      saveState();
      renderDetail();
      renderSidebar();
    });

    // Compare view "編輯" button
    document.getElementById('compare-cards').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-open-grid]');
      if (!btn) return;
      const stock = getActiveStock();
      if (!stock) return;
      stock.activeGridId = btn.dataset.openGrid;
      state.gridViewMode = 'single';
      saveState();
      renderDetail();
    });

    // Grid parameter edits (update ONLY table & previews — preserve input focus!)
    function onGridParamChange(handler) {
      return (e) => {
        const stock = getActiveStock();
        if (!stock) return;
        const grid = getActiveGrid(stock);
        if (!grid) return;
        handler(grid, e.target);
        saveState();
        updateGridPreviews(grid);
        renderStrategyTableOnly(stock, grid);
      };
    }

    document.getElementById('grid-base-price').addEventListener(
      'input',
      onGridParamChange((grid, el) => {
        grid.basePrice = el.value === '' ? '' : Number(el.value);
        const tab = document.querySelector('.grid-tab.active');
        if (tab) {
          tab.textContent = grid.label ? grid.label + ' (' + grid.basePrice + ')' : '基準 ' + grid.basePrice;
        }
      })
    );

    document.getElementById('grid-label').addEventListener(
      'input',
      onGridParamChange((grid, el) => {
        grid.label = el.value;
        const tab = document.querySelector('.grid-tab.active');
        if (tab) {
          tab.textContent = grid.label ? grid.label + ' (' + grid.basePrice + ')' : '基準 ' + grid.basePrice;
        }
      })
    );

    document.getElementById('grid-levels').addEventListener(
      'input',
      onGridParamChange((grid, el) => {
        const n = Math.floor(Number(el.value));
        if (Number.isFinite(n) && n >= 1) grid.levels = Math.min(30, n);
      })
    );

    document.getElementById('grid-qty-rule').addEventListener(
      'change',
      onGridParamChange((grid, el) => {
        grid.qtyRule = el.value;
      })
    );

    document.getElementById('down-factor').addEventListener(
      'input',
      onGridParamChange((grid, el) => {
        if (el.value !== '') grid.down.factor = Number(el.value);
      })
    );

    document.getElementById('down-mode').addEventListener(
      'change',
      onGridParamChange((grid, el) => {
        grid.down.mode = el.value;
        document.getElementById('down-step-wrap').hidden = el.value !== 'custom';
      })
    );

    document.getElementById('down-step').addEventListener(
      'input',
      onGridParamChange((grid, el) => {
        if (el.value !== '') grid.down.customStep = Number(el.value);
      })
    );

    document.getElementById('up-factor').addEventListener(
      'input',
      onGridParamChange((grid, el) => {
        if (el.value !== '') grid.up.factor = Number(el.value);
      })
    );

    document.getElementById('up-mode').addEventListener(
      'change',
      onGridParamChange((grid, el) => {
        grid.up.mode = el.value;
        document.getElementById('up-step-wrap').hidden = el.value !== 'custom';
      })
    );

    document.getElementById('up-step').addEventListener(
      'input',
      onGridParamChange((grid, el) => {
        if (el.value !== '') grid.up.customStep = Number(el.value);
      })
    );

    // Strategy table interactions: trigger checkbox & one-click buy
    document.getElementById('strategy-tbody').addEventListener('change', (e) => {
      const cb = e.target.closest('input[type="checkbox"][data-trigger]');
      if (!cb) return;
      const stock = getActiveStock();
      if (!stock) return;
      const grid = getActiveGrid(stock);
      if (!grid) return;
      const lv = cb.dataset.level;
      if (cb.dataset.trigger === 'down') {
        if (cb.checked) grid.triggeredDown[lv] = true;
        else delete grid.triggeredDown[lv];
      } else {
        if (cb.checked) grid.triggeredUp[lv] = true;
        else delete grid.triggeredUp[lv];
      }
      saveState();
      const td = cb.closest('td');
      if (td) td.classList.toggle('cell-triggered', cb.checked);
    });

    document.getElementById('strategy-tbody').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action="quick-buy"]');
      if (!btn) return;
      const stock = getActiveStock();
      if (!stock) return;
      const grid = getActiveGrid(stock);
      const dec = stock.decimals || 2;
      const lv = btn.dataset.level;
      const price = Number(Number(btn.dataset.price).toFixed(dec));
      const qty = Number(btn.dataset.qty) || 1;
      stock.holdings.push({ id: uid('h'), qty, price, note: '網格第 ' + lv + ' 階加碼' });
      if (grid) grid.triggeredDown[lv] = true;
      saveState();
      renderKPIs(stock);
      renderHoldings(stock);
      renderStrategyTableOnly(stock, grid);
      renderSidebar();
      showToast('已入庫 ' + qty + ' ' + unitLabel(stock.unitSize) + ' @ ' + price);
    });

    // Quick Calc inputs
    const bindQc = (id, eventName, handler) => {
      document.getElementById(id).addEventListener(eventName, (e) => {
        handler(e.target);
        renderQuickCalc();
      });
    };

    bindQc('qc-base-price', 'input', (el) => { qcState.basePrice = el.value === '' ? '' : Number(el.value); });
    bindQc('qc-levels', 'input', (el) => {
      const n = Math.floor(Number(el.value));
      if (Number.isFinite(n) && n >= 1) qcState.levels = Math.min(30, n);
    });
    bindQc('qc-qty-rule', 'change', (el) => { qcState.qtyRule = el.value; });
    bindQc('qc-decimals', 'change', (el) => { qcState.decimals = Number(el.value) || 2; });
    bindQc('qc-down-factor', 'input', (el) => { if (el.value !== '') qcState.down.factor = Number(el.value); });
    bindQc('qc-down-mode', 'change', (el) => { qcState.down.mode = el.value; });
    bindQc('qc-down-step', 'input', (el) => { if (el.value !== '') qcState.down.customStep = Number(el.value); });
    bindQc('qc-up-factor', 'input', (el) => { if (el.value !== '') qcState.up.factor = Number(el.value); });
    bindQc('qc-up-mode', 'change', (el) => { qcState.up.mode = el.value; });
    bindQc('qc-up-step', 'input', (el) => { if (el.value !== '') qcState.up.customStep = Number(el.value); });

    // Preset chips
    document.querySelector('.preset-chips').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-preset]');
      if (!chip) return;
      const p = chip.dataset.preset;
      if (p === 'power-10') {
        qcState.down = { mode: 'power', factor: 0.9, customStep: 0.09 };
        qcState.up = { mode: 'power', factor: 1.1, customStep: 0.1 };
      } else if (p === 'linear-10') {
        qcState.down = { mode: 'linear', factor: 0.9, customStep: 0.1 };
        qcState.up = { mode: 'linear', factor: 1.1, customStep: 0.1 };
      } else if (p === 'mixed-csv') {
        qcState.down = { mode: 'linear', factor: 0.9, customStep: 0.1 };
        qcState.up = { mode: 'power', factor: 1.1, customStep: 0.1 };
      } else if (p === 'etf-08') {
        qcState.down = { mode: 'linear', factor: 0.92, customStep: 0.08 };
        qcState.up = { mode: 'linear', factor: 1.08, customStep: 0.08 };
      } else if (p === 'drop-20') {
        qcState.down = { mode: 'linear', factor: 0.8, customStep: 0.2 };
        qcState.up = { mode: 'linear', factor: 1.2, customStep: 0.2 };
      } else if (p === 'custom-09') {
        qcState.down = { mode: 'custom', factor: 0.9, customStep: 0.09 };
        qcState.up = { mode: 'power', factor: 1.1, customStep: 0.1 };
      }
      syncQuickCalcInputs();
    });

    // Import / Export
    document.getElementById('btn-export-json').addEventListener('click', exportJson);
    document.getElementById('btn-export-csv').addEventListener('click', exportCsv);

    document.getElementById('input-import-json').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!parsed || !Array.isArray(parsed.stocks)) {
            throw new Error('格式錯誤');
          }
          state = parsed;
          if (!state.activeStockId && state.stocks[0]) state.activeStockId = state.stocks[0].id;
          saveState();
          currentView = 'detail';
          closeModal('modal-io');
          renderAll();
          showToast('已成功匯入 ' + state.stocks.length + ' 檔標的');
        } catch (_) {
          alert('無法讀取此 JSON 檔案，請確認是否為本 App 匯出的備份檔。');
        }
      };
      reader.readAsText(file, 'utf-8');
      e.target.value = '';
    });

    document.getElementById('btn-reset-data').addEventListener('click', () => {
      if (!confirm('確定要重設回預設範例資料嗎？現有資料將會被取代。')) return;
      state = createSeedState();
      currentView = 'detail';
      saveState();
      closeModal('modal-io');
      renderAll();
      showToast('已還原預設範例資料');
    });

    // Escape closes modals
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeModal('modal-add-stock');
        closeModal('modal-io');
        closeModal('modal-cloud');
        closeMobileSidebar();
      }
    });
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  function normalizeUrlPath() {
    if (!location.protocol.startsWith('http')) return;
    if (/\/index\.html$/i.test(location.pathname)) {
      const cleanPath = location.pathname.replace(/\/index\.html$/i, '/');
      history.replaceState(null, '', cleanPath + location.search + location.hash);
    }
  }

  function init() {
    normalizeUrlPath();
    initTheme();
    bindEvents();
    renderAll();
    registerServiceWorker();
    if (cloudCfg.gasUrl) {
      cloudPull(true);
    } else {
      setCloudStatus('idle', '雲端同步');
    }
  }

  init();
})();
