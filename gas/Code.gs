/**
 * ============================================================================
 * 持股策略追蹤器 (stock-strategy-pwa) — Google Apps Script 雲端同步後端
 * ----------------------------------------------------------------------------
 * 架構：純前端 PWA + Google Sheets 資料庫 + GAS Web App API
 * 執行環境：Google Apps Script (V8 Runtime)
 *
 * 【部署步驟】
 * 1. 建立一份新的 Google 試算表。
 * 2. 點選「擴充功能 → Apps Script」，將此檔案內容完整貼入 Code.gs 並儲存。
 * 3. （選填）如需密碼保護，請在下方 SYNC_SECRET 填入自訂驗證碼（須與 App 內相同）。
 * 4. 上方函數選單選擇 setupSheets 並點擊「執行」（首次執行需允許權限）。
 * 5. 右上角「部署 → 新增部署作業 → 類型：網頁應用程式」：
 *    - 執行身分：我
 *    - 誰可以存取：所有人
 * 6. 複製產生的 Web App 網址（.../exec），貼到 App 右上角「☁️ 雲端同步」設定中。
 * ============================================================================
 */

// 選填：填入驗證碼以保護存取（留空字串 '' 表示不設驗證碼）
const SYNC_SECRET = '';

const CHUNK_SIZE = 45000;
const STOCK_MAP_CACHE_PREFIX = 'tw_stock_map_v1_';
const STOCK_MAP_CACHE_TTL = 21600; // 6 hours
const STOCK_MAP_CHUNK_SIZE = 80000; // safe under CacheService 100 KB per-key limit

const SHEETS = {
  STATE: '00_完整狀態JSON',
  HOLDINGS: '01_庫存總覽',
  GRIDS: '02_策略網格',
  PE_CUSTOM: 'PE_Custom',
  DAILY_RANKINGS: 'Daily_Rankings',
};

const HEADERS = {
  [SHEETS.STATE]: ['區塊', '更新時間', '內容JSON'],
  [SHEETS.HOLDINGS]: ['標的名稱', '單位', '數量', '成交價', '備註', '加權均價', '總投入成本', '目前市價', '更新時間'],
  [SHEETS.GRIDS]: ['標的名稱', '網格標籤', '基準價', '階數', '下跌模式', '下跌係數', '買進價', '上漲模式', '上漲係數', '賣出價', '建議數量', '更新時間'],
  [SHEETS.PE_CUSTOM]: ['類型', '股名/備註', '目前EPS', '成長率%', '年數N', '基礎PE', '安全邊際', '複合倍數', '預估本益比', '安全邊際PE', '合理目標價', '安全邊際買進價', '更新時間'],
  [SHEETS.DAILY_RANKINGS]: ['日期', '當日名額N', '名次', '股票', '得分', '更新時間'],
};

/**
 * 非破壞性初始化工作表（已存在的工作表不會清空資料）
 */
function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(HEADERS).forEach((name) => {
    ensureSheet_(ss, name, HEADERS[name]);
  });
  return { ok: true, sheets: Object.keys(HEADERS) };
}

function ensureSheet_(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  }
  return sheet;
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function isAuthorized_(provided) {
  if (!SYNC_SECRET) return true;
  return String(provided || '') === String(SYNC_SECRET);
}

function readStateFromSheet_(ss) {
  const sheet = ensureSheet_(ss, SHEETS.STATE, HEADERS[SHEETS.STATE]);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    return { hasData: false, updatedAt: null, state: null };
  }
  const rows = sheet.getRange(2, 1, lastRow - 1, 3).getValues();
  rows.sort((a, b) => Number(a[0]) - Number(b[0]));
  const updatedAt = rows[0][1] ? String(rows[0][1]) : null;
  const raw = rows.map((r) => String(r[2] || '')).join('');
  if (!raw) {
    return { hasData: false, updatedAt, state: null };
  }
  const state = JSON.parse(raw);
  return { hasData: true, updatedAt: updatedAt || state.updatedAt || null, state };
}

function writeMirrorSheets_(ss, state, updatedAt) {
  const stocks = Array.isArray(state.stocks) ? state.stocks : [];

  // 01_庫存總覽
  const hSheet = ensureSheet_(ss, SHEETS.HOLDINGS, HEADERS[SHEETS.HOLDINGS]);
  const hRows = [];
  stocks.forEach((s) => {
    const unitSize = Number(s.unitSize) === 1 ? 1 : 1000;
    const unitLabel = unitSize === 1 ? '股' : '張';
    const holdings = Array.isArray(s.holdings) ? s.holdings : [];
    let totalQty = 0;
    let weightedSum = 0;
    holdings.forEach((h) => {
      const q = Number(h.qty) || 0;
      const p = Number(h.price) || 0;
      if (q > 0 && p >= 0) {
        totalQty += q;
        weightedSum += q * p;
      }
    });
    const avgCost = totalQty > 0 ? Number((weightedSum / totalQty).toFixed(4)) : 0;
    const totalCost = Math.round(weightedSum * unitSize);
    const cp = s.currentPrice !== null && s.currentPrice !== undefined && s.currentPrice !== '' ? Number(s.currentPrice) : '';

    if (holdings.length === 0) {
      hRows.push([s.name || '', unitLabel, 0, '', '尚無庫存', '', 0, cp, updatedAt]);
    } else {
      holdings.forEach((h) => {
        hRows.push([
          s.name || '',
          unitLabel,
          Number(h.qty) || 0,
          Number(h.price) || 0,
          h.note || '',
          avgCost,
          totalCost,
          cp,
          updatedAt,
        ]);
      });
    }
  });
  replaceSheetData_(hSheet, HEADERS[SHEETS.HOLDINGS], hRows);

  // 02_策略網格
  const gSheet = ensureSheet_(ss, SHEETS.GRIDS, HEADERS[SHEETS.GRIDS]);
  const gRows = [];
  stocks.forEach((s) => {
    const dec = Math.min(6, Math.max(0, Number(s.decimals) || 2));
    const grids = Array.isArray(s.grids) ? s.grids : [];
    grids.forEach((g) => {
      const base = Number(g.basePrice);
      const hasBase = Number.isFinite(base) && base > 0;
      const levels = Math.min(30, Math.max(1, Math.floor(Number(g.levels) || 9)));
      const down = g.down || { mode: 'power', factor: 0.9, customStep: 0.09 };
      const up = g.up || { mode: 'linear', factor: 1.1, customStep: 0.1 };
      for (let lv = 1; lv <= levels; lv++) {
        const dm = computeMult_('down', down.mode, Number(down.factor), lv, Number(down.customStep));
        const um = computeMult_('up', up.mode, Number(up.factor), lv, Number(up.customStep));
        const dPrice = hasBase && Number.isFinite(dm) && dm > 0 ? Number((base * dm).toFixed(dec)) : '';
        const uPrice = hasBase && Number.isFinite(um) && um > 0 ? Number((base * um).toFixed(dec)) : '';
        const qty = computeQty_(g.qtyRule || 'pyramid', lv);
        gRows.push([
          s.name || '',
          g.label || '',
          hasBase ? base : '',
          lv,
          modeLabel_(down.mode),
          down.factor,
          dPrice,
          modeLabel_(up.mode),
          up.factor,
          uPrice,
          qty,
          updatedAt,
        ]);
      }
    });
  });
  replaceSheetData_(gSheet, HEADERS[SHEETS.GRIDS], gRows);

  // PE_Custom (預估本益比自訂與全域預設參數)
  const peSheet = ensureSheet_(ss, SHEETS.PE_CUSTOM, HEADERS[SHEETS.PE_CUSTOM]);
  const pe = state.peEstimator && typeof state.peEstimator === 'object' ? state.peEstimator : null;
  const peRows = [];
  if (pe) {
    const years = Number(pe.years) > 0 ? Number(pe.years) : 3;
    const basePE = Number(pe.basePE) > 0 ? Number(pe.basePE) : 10;
    const mos = Number(pe.mos) > 0 ? Number(pe.mos) : 0.85;
    peRows.push(['全域預設參數', '預設設定', '', '', years, basePE, mos, '', '', '', '', '', updatedAt]);
    const customList = Array.isArray(pe.customRows) ? pe.customRows : [];
    customList.forEach((row) => {
      if (!row) return;
      const gPct = row.growthPct === '' || row.growthPct === null || row.growthPct === undefined ? NaN : Number(row.growthPct);
      const eps = row.eps === '' || row.eps === null || row.eps === undefined ? NaN : Number(row.eps);
      const valid = Number.isFinite(gPct) && (1 + gPct / 100) > 0;
      const mult = valid ? Math.pow(1 + gPct / 100, years) : '';
      const estPE = valid ? basePE * mult : '';
      const mosPE = valid ? estPE * mos : '';
      const hasEps = Number.isFinite(eps) && eps > 0;
      const fairPrice = valid && hasEps ? Number((eps * estPE).toFixed(2)) : '';
      const mosPrice = valid && hasEps ? Number((eps * mosPE).toFixed(2)) : '';
      peRows.push([
        '自訂試算列',
        row.name || '',
        hasEps ? eps : '',
        Number.isFinite(gPct) ? gPct : '',
        years,
        basePE,
        mos,
        valid ? Number(mult.toFixed(4)) : '',
        valid ? Number(estPE.toFixed(2)) : '',
        valid ? Number(mosPE.toFixed(2)) : '',
        fairPrice,
        mosPrice,
        updatedAt,
      ]);
    });
    const multiList = Array.isArray(pe.multiYearRows) ? pe.multiYearRows : [];
    multiList.forEach((row) => {
      if (!row) return;
      const rawRates = Array.isArray(row.rates) ? row.rates : [];
      const validRates = [];
      rawRates.forEach((v) => {
        if (v === '' || v === null || v === undefined) return;
        const gPct = Number(v);
        if (Number.isFinite(gPct) && (1 + gPct / 100) > 0) validRates.push(gPct);
      });
      const validYears = validRates.length;
      const valid = validYears > 0;
      let mult = 1;
      if (valid) {
        validRates.forEach((g) => { mult *= (1 + g / 100); });
      }
      const eps = row.eps === '' || row.eps === null || row.eps === undefined ? NaN : Number(row.eps);
      const estPE = valid ? basePE * mult : '';
      const mosPE = valid ? estPE * mos : '';
      const hasEps = Number.isFinite(eps) && eps > 0;
      const fairPrice = valid && hasEps ? Number((eps * estPE).toFixed(2)) : '';
      const mosPrice = valid && hasEps ? Number((eps * mosPE).toFixed(2)) : '';
      const rateSummary = rawRates.map((v) => (v === '' || v === null || v === undefined ? '-' : v + '%')).join(' / ');
      peRows.push([
        '多年度試算',
        row.name || '',
        hasEps ? eps : '',
        rateSummary,
        valid ? validYears : '',
        basePE,
        mos,
        valid ? Number(mult.toFixed(4)) : '',
        valid ? Number(estPE.toFixed(2)) : '',
        valid ? Number(mosPE.toFixed(2)) : '',
        fairPrice,
        mosPrice,
        updatedAt,
      ]);
    });
  }
  replaceSheetData_(peSheet, HEADERS[SHEETS.PE_CUSTOM], peRows);

  // Daily_Rankings (每日股票排名與分數)
  const rSheet = ensureSheet_(ss, SHEETS.DAILY_RANKINGS, HEADERS[SHEETS.DAILY_RANKINGS]);
  const dr = state.dailyRankings && typeof state.dailyRankings === 'object' ? state.dailyRankings : null;
  const rRows = [];
  if (dr && dr.records && typeof dr.records === 'object') {
    const dates = Object.keys(dr.records).sort((a, b) => b.localeCompare(a));
    dates.forEach((date) => {
      const rec = dr.records[date];
      if (!rec || !Array.isArray(rec.items)) return;
      const topN = Math.max(1, Math.floor(Number(rec.topN) || rec.items.length || 10));
      for (let i = 0; i < Math.min(topN, rec.items.length); i++) {
        const stock = String(rec.items[i] || '').trim().replace(/\s+/g, ' ');
        if (!stock) continue;
        const rank = i + 1;
        const score = topN - rank + 1;
        rRows.push([date, topN, rank, stock, score, rec.updatedAt || updatedAt]);
      }
    });
  }
  replaceSheetData_(rSheet, HEADERS[SHEETS.DAILY_RANKINGS], rRows);
}

function replaceSheetData_(sheet, headers, rows) {
  sheet.clearContents();
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  sheet.setFrozenRows(1);
  if (rows.length > 0) {
    sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  }
}

function computeMult_(direction, mode, factor, level, customStep) {
  if (!Number.isFinite(factor)) return NaN;
  if (mode === 'power') return Math.pow(factor, level);
  if (mode === 'linear') {
    return direction === 'down' ? 1 - level * (1 - factor) : 1 + level * (factor - 1);
  }
  if (mode === 'custom') {
    const step = Number.isFinite(customStep) ? customStep : 0;
    return direction === 'down' ? factor - (level - 1) * Math.abs(step) : factor + (level - 1) * step;
  }
  return Math.pow(factor, level);
}

function computeQty_(rule, level) {
  switch (rule) {
    case 'pyramid': return Math.ceil(level / 2);
    case 'fixed': return 1;
    case 'linear': return level;
    case 'double': return Math.pow(2, level - 1);
    case 'none': return '';
    default: return Math.ceil(level / 2);
  }
}

function modeLabel_(mode) {
  if (mode === 'power') return '次方';
  if (mode === 'linear') return '等差';
  if (mode === 'custom') return '自訂';
  return String(mode || '');
}

/**
 * 判斷是否保留此台股代號（4 碼一般股，或 00 開頭 4～6 碼 ETF，過濾權證等）
 */
function isValidTwStockCode_(code) {
  const c = String(code || '').trim().toUpperCase();
  return /^[1-9]\d{3}$/.test(c) || /^00\d{2,4}[A-Z]?$/.test(c);
}

/**
 * 供 Apps Script 編輯器下拉選單手動執行一次（完成 UrlFetchApp 授權並測試抓取結果）
 */
function getStockMap() {
  const result = getTwStockMap_(true);
  Logger.log(
    'ok=' + result.ok +
    ', count=' + result.count +
    ', sources=' + JSON.stringify(result.sources) +
    ', warnings=' + JSON.stringify(result.warnings)
  );
  return {
    ok: result.ok,
    count: result.count,
    sources: result.sources,
    warnings: result.warnings,
    updatedAt: result.updatedAt,
    sample2330: result.map && result.map['2330'],
    sample0050: result.map && result.map['0050'],
  };
}

function getTwStockMap_(forceRefresh) {
  let cache = null;
  try {
    cache = CacheService.getScriptCache();
  } catch (_) {}

  if (!forceRefresh && cache) {
    try {
      const metaRaw = cache.get(STOCK_MAP_CACHE_PREFIX + 'meta');
      if (metaRaw) {
        const meta = JSON.parse(metaRaw);
        const parts = [];
        let ok = true;
        for (let i = 0; i < meta.chunks; i++) {
          const piece = cache.get(STOCK_MAP_CACHE_PREFIX + i);
          if (!piece) { ok = false; break; }
          parts.push(piece);
        }
        if (ok && parts.length > 0) {
          const map = JSON.parse(parts.join(''));
          return {
            ok: true,
            cached: true,
            updatedAt: meta.updatedAt,
            count: meta.count || Object.keys(map).length,
            sources: meta.sources || ['cache'],
            warnings: [],
            map,
          };
        }
      }
    } catch (_) {}
  }

  const map = {};
  const sources = [];
  const warnings = [];
  const fetchOpts = {
    muteHttpExceptions: true,
    followRedirects: true,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept': 'application/json,text/plain,*/*',
    },
  };

  let hadSourceError = false;

  // 1. 上市（TWSE）：優先輕量 OpenAPI（約 300KB），失敗再試 www.twse.com.tw RWD
  let twseCount = 0;
  try {
    const res = UrlFetchApp.fetch('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL', fetchOpts);
    const code = res.getResponseCode();
    if (code === 200) {
      const arr = JSON.parse(res.getContentText('UTF-8'));
      if (Array.isArray(arr)) {
        arr.forEach((item) => {
          const stockCode = String(item.Code || '').trim().toUpperCase();
          const stockName = String(item.Name || '').trim();
          if (isValidTwStockCode_(stockCode) && stockName && !map[stockCode]) {
            map[stockCode] = stockName;
            twseCount++;
          }
        });
      }
      if (twseCount > 0) sources.push('TWSE_OpenAPI(' + twseCount + ')');
      else warnings.push('TWSE_OpenAPI 回傳 0 筆');
    } else {
      warnings.push('TWSE_OpenAPI HTTP ' + code);
    }
  } catch (err) {
    warnings.push('TWSE_OpenAPI 錯誤: ' + String(err && err.message ? err.message : err));
  }

  if (twseCount === 0) {
    try {
      const res = UrlFetchApp.fetch('https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY_ALL?response=json', fetchOpts);
      const code = res.getResponseCode();
      if (code === 200) {
        const json = JSON.parse(res.getContentText('UTF-8'));
        if (json && Array.isArray(json.data)) {
          json.data.forEach((row) => {
            const stockCode = String(row[0] || '').trim().toUpperCase();
            const stockName = String(row[1] || '').trim();
            if (isValidTwStockCode_(stockCode) && stockName && !map[stockCode]) {
              map[stockCode] = stockName;
              twseCount++;
            }
          });
        }
        if (twseCount > 0) sources.push('TWSE_RWD(' + twseCount + ')');
        else warnings.push('TWSE_RWD 回傳 0 筆');
      } else {
        warnings.push('TWSE_RWD HTTP ' + code);
      }
    } catch (err) {
      warnings.push('TWSE_RWD 錯誤: ' + String(err && err.message ? err.message : err));
    }
  }
  if (twseCount === 0) hadSourceError = true;

  // 2a. 上櫃（TPEx）：優先輕量公司基本資料 mopsfin_t187ap03_O
  let tpexCount = 0;
  try {
    const res = UrlFetchApp.fetch('https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O', fetchOpts);
    const code = res.getResponseCode();
    if (code === 200) {
      const arr = JSON.parse(res.getContentText('UTF-8'));
      if (Array.isArray(arr)) {
        arr.forEach((item) => {
          const stockCode = String(item.SecuritiesCompanyCode || '').trim().toUpperCase();
          const stockName = String(item.CompanyAbbreviation || item.CompanyName || '').trim();
          if (isValidTwStockCode_(stockCode) && stockName && !map[stockCode]) {
            map[stockCode] = stockName;
            tpexCount++;
          }
        });
      }
      if (tpexCount > 0) sources.push('TPEx_Info(' + tpexCount + ')');
      else warnings.push('TPEx_Info 回傳 0 筆');
    } else {
      hadSourceError = true;
      warnings.push('TPEx_Info HTTP ' + code);
    }
  } catch (err) {
    hadSourceError = true;
    warnings.push('TPEx_Info 錯誤: ' + String(err && err.message ? err.message : err));
  }

  // 2b. 上櫃 ETF 與剩餘上櫃股（tpex_mainboard_daily_close_quotes）
  let tpexEtfCount = 0;
  try {
    const res = UrlFetchApp.fetch('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes', fetchOpts);
    const code = res.getResponseCode();
    if (code === 200) {
      const arr = JSON.parse(res.getContentText('UTF-8'));
      if (Array.isArray(arr)) {
        arr.forEach((item) => {
          const stockCode = String(item.SecuritiesCompanyCode || '').trim().toUpperCase();
          const stockName = String(item.CompanyName || '').trim();
          if (isValidTwStockCode_(stockCode) && stockName && !map[stockCode]) {
            map[stockCode] = stockName;
            tpexEtfCount++;
          }
        });
      }
      if (tpexEtfCount > 0) sources.push('TPEx_Quotes(' + tpexEtfCount + ')');
    } else {
      hadSourceError = true;
      warnings.push('TPEx_Quotes HTTP ' + code);
    }
  } catch (err) {
    hadSourceError = true;
    warnings.push('TPEx_Quotes 錯誤: ' + String(err && err.message ? err.message : err));
  }

  // 3. 備援來源（FinMind 免費開放資料集）：若任一來源失敗或總筆數少於 500 筆則自動補抓
  if (hadSourceError || Object.keys(map).length < 500) {
    let fmCount = 0;
    try {
      const res = UrlFetchApp.fetch('https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockInfo', fetchOpts);
      const code = res.getResponseCode();
      if (code === 200) {
        const json = JSON.parse(res.getContentText('UTF-8'));
        if (json && Array.isArray(json.data)) {
          json.data.forEach((item) => {
            const stockCode = String(item.stock_id || '').trim().toUpperCase();
            const stockName = String(item.stock_name || '').trim();
            if (isValidTwStockCode_(stockCode) && stockName && !map[stockCode]) {
              map[stockCode] = stockName;
              fmCount++;
            }
          });
        }
        if (fmCount > 0) sources.push('FinMind(' + fmCount + ')');
      } else {
        warnings.push('FinMind HTTP ' + code);
      }
    } catch (err) {
      warnings.push('FinMind 錯誤: ' + String(err && err.message ? err.message : err));
    }
  }

  const count = Object.keys(map).length;
  const updatedAt = new Date().toISOString();

  // 防 CacheService 100KB 崩潰：獨立 try/catch，快取失敗不影響 JSON 回傳
  if (count > 0 && cache) {
    try {
      const serialized = JSON.stringify(map);
      const chunks = Math.ceil(serialized.length / STOCK_MAP_CHUNK_SIZE);
      const putObj = {};
      for (let i = 0; i < chunks; i++) {
        putObj[STOCK_MAP_CACHE_PREFIX + i] = serialized.slice(i * STOCK_MAP_CHUNK_SIZE, (i + 1) * STOCK_MAP_CHUNK_SIZE);
      }
      putObj[STOCK_MAP_CACHE_PREFIX + 'meta'] = JSON.stringify({ chunks, count, updatedAt, sources });
      cache.putAll(putObj, STOCK_MAP_CACHE_TTL);
    } catch (_) {
      try {
        warnings.push('CacheService 寫入略過');
      } catch (__) {}
    }
  }

  return {
    ok: count > 0,
    cached: false,
    updatedAt,
    count,
    sources,
    warnings,
    map,
    error: count > 0 ? undefined : '所有台股資料來源皆失敗：' + warnings.join('；'),
  };
}

/**
 * GET API:
 * - ?action=ping&secret=...
 * - ?action=load&secret=...
 * - ?action=getStockMap&secret=...(&force=1)
 */
function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    if (!isAuthorized_(params.secret)) {
      return jsonResponse_({ ok: false, error: '驗證碼錯誤，請檢查同步驗證碼設定。' });
    }
    const action = String(params.action || 'load');

    if (action === 'getStockMap') {
      const force = params.force === '1' || params.force === 'true';
      return jsonResponse_(getTwStockMap_(force));
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const data = readStateFromSheet_(ss);

    if (action === 'ping') {
      const st = data.state || {};
      const peRowCount = st.peEstimator && Array.isArray(st.peEstimator.customRows)
        ? st.peEstimator.customRows.length
        : 0;
      const rankingDayCount = st.dailyRankings && st.dailyRankings.records && typeof st.dailyRankings.records === 'object'
        ? Object.keys(st.dailyRankings.records).length
        : 0;
      return jsonResponse_({
        ok: true,
        app: 'stock-strategy-pwa',
        hasData: data.hasData,
        updatedAt: data.updatedAt,
        stockCount: Array.isArray(st.stocks) ? st.stocks.length : 0,
        peRowCount,
        rankingDayCount,
      });
    }

    return jsonResponse_({
      ok: true,
      hasData: data.hasData,
      updatedAt: data.updatedAt,
      state: data.state,
    });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

/**
 * POST API (frontend sends Content-Type: text/plain;charset=utf-8 to avoid CORS preflight):
 * - { action: 'save', secret: '...', state: { version: 1, stocks: [...] } }
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return jsonResponse_({ ok: false, error: '系統忙碌中，請稍後再試。' });
  }
  try {
    const rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const body = JSON.parse(rawBody);

    if (!isAuthorized_(body.secret)) {
      return jsonResponse_({ ok: false, error: '驗證碼錯誤，請檢查同步驗證碼設定。' });
    }

    if (body.action !== 'save') {
      return jsonResponse_({ ok: false, error: '不支援的操作：' + body.action });
    }

    const incoming = body.state;
    if (!incoming || !Array.isArray(incoming.stocks)) {
      return jsonResponse_({ ok: false, error: '資料格式錯誤（缺少 stocks 陣列）。' });
    }

    const updatedAt = incoming.updatedAt || new Date().toISOString();
    incoming.updatedAt = updatedAt;

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const stateSheet = ensureSheet_(ss, SHEETS.STATE, HEADERS[SHEETS.STATE]);
    const serialized = JSON.stringify(incoming);

    const chunkRows = [];
    for (let i = 0; i < serialized.length; i += CHUNK_SIZE) {
      chunkRows.push([Math.floor(i / CHUNK_SIZE), updatedAt, serialized.slice(i, i + CHUNK_SIZE)]);
    }
    if (chunkRows.length === 0) {
      chunkRows.push([0, updatedAt, '{}']);
    }

    replaceSheetData_(stateSheet, HEADERS[SHEETS.STATE], chunkRows);
    writeMirrorSheets_(ss, incoming, updatedAt);

    return jsonResponse_({
      ok: true,
      updatedAt,
      stockCount: incoming.stocks.length,
    });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    lock.releaseLock();
  }
}
