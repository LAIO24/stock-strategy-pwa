(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof window !== 'undefined') {
    window.StockCalc = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function cleanFloat(val) {
    if (typeof val !== 'number' || !Number.isFinite(val)) return NaN;
    if (Math.abs(val) < 1e-12) return 0;
    return Number(val.toPrecision(12));
  }

  function toFiniteNumber(val, fallback) {
    if (val === null || val === undefined || val === '') return fallback;
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  }

  /**
   * 計算單一階的乘數
   * @param {'down'|'up'} direction
   * @param {'power'|'linear'|'custom'} mode
   * @param {number} factor - 基礎係數（如 0.9、1.1、0.92、1.08、0.8）
   * @param {number} level - 階數 (>= 1)
   * @param {number} [customStep] - 自訂模式每階間距（如 0.09 代表 0.9, 0.81, 0.72...）
   * @returns {number}
   */
  function computeMultiplier(direction, mode, factor, level, customStep) {
    const lv = Math.max(1, Math.floor(toFiniteNumber(level, 1)));
    const f = toFiniteNumber(factor, NaN);
    if (!Number.isFinite(f)) return NaN;

    let result;
    if (mode === 'power') {
      result = Math.pow(f, lv);
    } else if (mode === 'linear') {
      if (direction === 'down') {
        result = 1 - lv * (1 - f);
      } else {
        result = 1 + lv * (f - 1);
      }
    } else if (mode === 'custom') {
      const step = toFiniteNumber(customStep, 0);
      if (direction === 'down') {
        result = f - (lv - 1) * Math.abs(step);
      } else {
        result = f + (lv - 1) * step;
      }
    } else {
      result = Math.pow(f, lv);
    }

    return cleanFloat(result);
  }

  /**
   * 計算建議數量
   * @param {'pyramid'|'fixed'|'linear'|'double'|'custom'|'none'} rule
   * @param {number} level
   * @param {number[]} [customQtys]
   * @returns {number|null}
   */
  function computeSuggestedQty(rule, level, customQtys) {
    const lv = Math.max(1, Math.floor(toFiniteNumber(level, 1)));
    switch (rule) {
      case 'pyramid':
        return Math.ceil(lv / 2);
      case 'fixed':
        return 1;
      case 'linear':
        return lv;
      case 'double':
        return Math.pow(2, lv - 1);
      case 'custom': {
        if (Array.isArray(customQtys) && customQtys[lv - 1] !== undefined && customQtys[lv - 1] !== null) {
          const q = Number(customQtys[lv - 1]);
          return Number.isFinite(q) && q >= 0 ? q : 1;
        }
        return 1;
      }
      case 'none':
        return null;
      default:
        return Math.ceil(lv / 2);
    }
  }

  /**
   * 產生完整策略網格列資料
   * @param {object} config
   */
  function generateGridRows(config) {
    const cfg = config || {};
    const basePrice = toFiniteNumber(cfg.basePrice, NaN);
    const hasValidBase = Number.isFinite(basePrice) && basePrice > 0;
    const rawLevels = Math.floor(toFiniteNumber(cfg.levels, 9));
    const levels = Math.min(30, Math.max(1, Number.isFinite(rawLevels) ? rawLevels : 9));

    const downCfg = cfg.down || { mode: 'power', factor: 0.9, customStep: 0.09 };
    const upCfg = cfg.up || { mode: 'linear', factor: 1.1, customStep: 0.1 };
    const qtyRule = cfg.qtyRule || 'pyramid';
    const customQtys = cfg.customQtys || [];

    const rows = [];
    for (let lv = 1; lv <= levels; lv++) {
      const downMult = computeMultiplier('down', downCfg.mode, downCfg.factor, lv, downCfg.customStep);
      const downValid = hasValidBase && Number.isFinite(downMult) && downMult > 0;
      const downPrice = downValid ? cleanFloat(basePrice * downMult) : null;
      const downPct = Number.isFinite(downMult) ? cleanFloat((downMult - 1) * 100) : null;

      const upMult = computeMultiplier('up', upCfg.mode, upCfg.factor, lv, upCfg.customStep);
      const upValid = hasValidBase && Number.isFinite(upMult) && upMult > 0;
      const upPrice = upValid ? cleanFloat(basePrice * upMult) : null;
      const upPct = Number.isFinite(upMult) ? cleanFloat((upMult - 1) * 100) : null;

      rows.push({
        level: lv,
        downMult,
        downValid,
        downPrice,
        downPct,
        upMult,
        upValid,
        upPrice,
        upPct,
        suggestedQty: computeSuggestedQty(qtyRule, lv, customQtys),
      });
    }
    return rows;
  }

  /**
   * 計算庫存彙總與損益
   * @param {Array<{qty:number, price:number}>} holdings
   * @param {number|null|undefined} currentPrice
   * @param {number} [unitSize=1000]
   */
  function computeHoldingsSummary(holdings, currentPrice, unitSize) {
    const unit = toFiniteNumber(unitSize, 1000) > 0 ? toFiniteNumber(unitSize, 1000) : 1000;
    const list = Array.isArray(holdings) ? holdings : [];

    let totalQty = 0;
    let weightedSum = 0;

    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!item) continue;
      const qty = toFiniteNumber(item.qty, 0);
      const price = toFiniteNumber(item.price, 0);
      if (qty > 0 && price >= 0) {
        totalQty += qty;
        weightedSum += qty * price;
      }
    }

    totalQty = cleanFloat(totalQty);
    weightedSum = cleanFloat(weightedSum);

    const avgCost = totalQty > 0 ? cleanFloat(weightedSum / totalQty) : 0;
    const totalCost = cleanFloat(weightedSum * unit);

    const cp = toFiniteNumber(currentPrice, NaN);
    const hasMarket = Number.isFinite(cp) && cp > 0 && totalQty > 0;

    const marketValue = hasMarket ? cleanFloat(totalQty * cp * unit) : null;
    const unrealizedPnL = hasMarket ? cleanFloat(marketValue - totalCost) : null;
    const unrealizedPct = hasMarket && totalCost > 0 ? cleanFloat((unrealizedPnL / totalCost) * 100) : null;

    return {
      totalQty,
      weightedSum,
      avgCost,
      totalCost,
      unitSize: unit,
      currentPrice: Number.isFinite(cp) && cp > 0 ? cp : null,
      marketValue,
      unrealizedPnL,
      unrealizedPct,
    };
  }

  /**
   * 格式化數字
   * @param {number|null|undefined} val
   * @param {number} [decimals=2]
   * @param {boolean} [useGrouping=true]
   */
  function formatNumber(val, decimals, useGrouping) {
    if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
    const d = decimals === undefined ? 2 : Math.min(6, Math.max(0, Math.floor(decimals)));
    const grouping = useGrouping !== false;
    return Number(val).toLocaleString('zh-TW', {
      minimumFractionDigits: d,
      maximumFractionDigits: d,
      useGrouping: grouping,
    });
  }

  /**
   * 格式化倍數（去除多餘尾零）
   */
  function formatMultiplier(val) {
    if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
    const cleaned = cleanFloat(Number(val));
    if (cleaned === 0) return '0';
    return Number(cleaned.toFixed(4)).toString();
  }

  /**
   * 產生即時乘數預覽字串，例如：×0.9 → ×0.81 → ×0.729
   */
  function getFormulaPreview(direction, mode, factor, customStep, count) {
    const n = count || 3;
    const parts = [];
    for (let lv = 1; lv <= n; lv++) {
      const m = computeMultiplier(direction, mode, factor, lv, customStep);
      if (!Number.isFinite(m)) return '請輸入有效數值';
      if (m <= 0) {
        parts.push('≤0');
        break;
      }
      parts.push('×' + formatMultiplier(m));
    }
    return parts.join(' → ');
  }

  /**
   * 格式化台幣金額
   */
  function formatCurrency(val) {
    if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
    return 'NT$' + Math.round(Number(val)).toLocaleString('zh-TW');
  }

  /**
   * 計算成長性預估本益比與目標價（內部全程保留完整浮點精度，不提前四捨五入）
   * @param {number|string} growthPct - 年複合成長率百分比（例如 20 代表 20%）
   * @param {number|string} years - 複合成長年數 N
   * @param {number|string} basePE - 基礎本益比
   * @param {number|string} mos - 安全邊際係數（例如 0.85）
   * @param {number|string|null} [eps] - 目前 EPS（選填）
   */
  function computePeMetrics(growthPct, years, basePE, mos, eps) {
    const gPct = toFiniteNumber(growthPct, NaN);
    const n = toFiniteNumber(years, NaN);
    const bPe = toFiniteNumber(basePE, NaN);
    const m = toFiniteNumber(mos, NaN);
    const e = toFiniteNumber(eps, NaN);

    const g = gPct / 100;
    const valid =
      Number.isFinite(gPct) &&
      Number.isFinite(n) && n > 0 &&
      Number.isFinite(bPe) && bPe > 0 &&
      Number.isFinite(m) && m > 0 &&
      (1 + g) > 0;

    if (!valid) {
      return {
        valid: false,
        growthPct: Number.isFinite(gPct) ? gPct : null,
        compoundMult: null,
        estPE: null,
        mosPE: null,
        fairPrice: null,
        mosPrice: null,
      };
    }

    const compoundMult = Math.pow(1 + g, n);
    const estPE = bPe * compoundMult;
    const mosPE = estPE * m;
    const hasEps = Number.isFinite(e) && e > 0;
    const fairPrice = hasEps ? e * estPE : null;
    const mosPrice = hasEps ? e * mosPE : null;

    return {
      valid: true,
      growthPct: gPct,
      compoundMult,
      estPE,
      mosPE,
      fairPrice,
      mosPrice,
    };
  }

  /**
   * 產生 5% ~ 100%（每 5% 一階，共 20 列）固定級距預估本益比對照表
   */
  function generateFixedPeTable(years, basePE, mos, quickEps) {
    const rows = [];
    for (let pct = 5; pct <= 100; pct += 5) {
      rows.push(computePeMetrics(pct, years, basePE, mos, quickEps));
    }
    return rows;
  }

  /**
   * 反向計分規則：第 r 名得分 = N - r + 1
   */
  function computeRankScore(rank, topN) {
    const r = Math.floor(toFiniteNumber(rank, 0));
    const n = Math.floor(toFiniteNumber(topN, 0));
    if (n <= 0 || r < 1 || r > n) return 0;
    return n - r + 1;
  }

  /**
   * 標準化股票名稱／代號（去除前後與多餘連續空白）
   */
  function normalizeStockToken(name) {
    return String(name === null || name === undefined ? '' : name)
      .trim()
      .replace(/\s+/g, ' ');
  }

  /**
   * 純 UTC 日曆加減天數，避免時區/夏令時間偏移
   * @param {string} isoDate - 'YYYY-MM-DD'
   * @param {number} deltaDays
   */
  function shiftIsoDate(isoDate, deltaDays) {
    const parts = String(isoDate || '').split('-').map(Number);
    if (parts.length !== 3 || parts.some((x) => !Number.isFinite(x))) return '';
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + Math.trunc(deltaDays)));
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  /**
   * 取得所有出現過的股票名稱清單（去重排序，供自動補全使用）
   */
  function getAllKnownRankingStocks(recordsMap, extraNames) {
    const set = new Set();
    if (recordsMap && typeof recordsMap === 'object') {
      Object.keys(recordsMap).forEach((date) => {
        const rec = recordsMap[date];
        if (!rec || !Array.isArray(rec.items)) return;
        rec.items.forEach((raw) => {
          const token = normalizeStockToken(raw);
          if (token) set.add(token);
        });
      });
    }
    if (Array.isArray(extraNames)) {
      extraNames.forEach((raw) => {
        const token = normalizeStockToken(raw);
        if (token) set.add(token);
      });
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  }

  /**
   * 計算區間總分排行榜
   * @param {object} recordsMap - { 'YYYY-MM-DD': { date, topN, items: string[] } }
   * @param {object} options - { mode, days, startDate, endDate, referenceDate }
   */
  function computeRankingLeaderboard(recordsMap, options) {
    const opts = options || {};
    const mode = opts.mode || 'calendar_days';
    const rawDays = Math.floor(toFiniteNumber(opts.days, 30));
    const days = Math.max(1, Number.isFinite(rawDays) ? rawDays : 30);
    const refDate = opts.referenceDate || '';
    const map = recordsMap && typeof recordsMap === 'object' ? recordsMap : {};

    // 找出所有至少有一筆有效股票的日期，由新到舊排序
    const validDates = Object.keys(map)
      .filter((d) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
        const rec = map[d];
        return rec && Array.isArray(rec.items) && rec.items.some((x) => normalizeStockToken(x) !== '');
      })
      .sort((a, b) => b.localeCompare(a));

    let matchedDates = [];
    let rangeLabel = '';

    if (mode === 'recorded_days') {
      matchedDates = validDates.slice(0, days);
      rangeLabel = matchedDates.length
        ? '最近 ' + matchedDates.length + ' 個有紀錄日（' + matchedDates[matchedDates.length - 1] + ' ～ ' + matchedDates[0] + '）'
        : '最近 ' + days + ' 個有紀錄日（目前無紀錄）';
    } else if (mode === 'custom_range') {
      const start = opts.startDate || '';
      const end = opts.endDate || '';
      matchedDates = validDates.filter((d) => (!start || d >= start) && (!end || d <= end));
      rangeLabel = (start || '最早') + ' ～ ' + (end || '最新');
    } else {
      // calendar_days
      const end = refDate || (validDates[0] || '');
      const start = end ? shiftIsoDate(end, -(days - 1)) : '';
      matchedDates = end
        ? validDates.filter((d) => d >= start && d <= end)
        : [];
      rangeLabel = start && end ? '近 ' + days + ' 天（' + start + ' ～ ' + end + '）' : '近 ' + days + ' 天';
    }

    const agg = Object.create(null);

    matchedDates.forEach((date) => {
      const rec = map[date];
      const topN = Math.max(1, Math.floor(toFiniteNumber(rec.topN, rec.items.length || 10)));
      const limit = Math.min(topN, rec.items.length);
      for (let i = 0; i < limit; i++) {
        const stock = normalizeStockToken(rec.items[i]);
        if (!stock) continue;
        const rank = i + 1;
        const score = computeRankScore(rank, topN);
        if (!agg[stock]) {
          agg[stock] = {
            stock,
            totalScore: 0,
            appearances: 0,
            bestRank: rank,
            lastDate: date,
            details: [],
          };
        }
        const entry = agg[stock];
        entry.totalScore += score;
        entry.appearances += 1;
        if (rank < entry.bestRank) entry.bestRank = rank;
        if (date > entry.lastDate) entry.lastDate = date;
        entry.details.push({ date, rank, topN, score });
      }
    });

    const rows = Object.keys(agg).map((k) => {
      const e = agg[k];
      e.avgScore = e.appearances > 0 ? cleanFloat(e.totalScore / e.appearances) : 0;
      e.details.sort((a, b) => (b.date !== a.date ? b.date.localeCompare(a.date) : a.rank - b.rank));
      return e;
    });

    rows.sort((a, b) => {
      if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
      if (b.appearances !== a.appearances) return b.appearances - a.appearances;
      if (a.bestRank !== b.bestRank) return a.bestRank - b.bestRank;
      if (b.lastDate !== a.lastDate) return b.lastDate.localeCompare(a.lastDate);
      return a.stock.localeCompare(b.stock, 'zh-Hant');
    });

    return {
      rows,
      matchedDates,
      rangeLabel,
    };
  }

  /**
   * 計算多年度逐年不同成長率預估本益比（內部全程保留完整浮點精度）
   * 僅連乘有填寫有效數值且 (1 + g%) > 0 的年度，空白年度自動忽略。
   * @param {Array<number|string|null|undefined>} growthRates
   * @param {number|string} basePE
   * @param {number|string} mos
   * @param {number|string|null} [eps]
   */
  function computeMultiYearPeMetrics(growthRates, basePE, mos, eps) {
    const bPe = toFiniteNumber(basePE, NaN);
    const m = toFiniteNumber(mos, NaN);
    const e = toFiniteNumber(eps, NaN);
    const list = Array.isArray(growthRates) ? growthRates : [];

    const validRates = [];
    for (let i = 0; i < list.length; i++) {
      const val = list[i];
      if (val === '' || val === null || val === undefined) continue;
      const gPct = Number(val);
      if (Number.isFinite(gPct) && (1 + gPct / 100) > 0) {
        validRates.push(gPct);
      }
    }

    const validYears = validRates.length;
    if (validYears === 0 || !Number.isFinite(bPe) || bPe <= 0 || !Number.isFinite(m) || m <= 0) {
      return {
        valid: false,
        validYears: 0,
        compoundMult: null,
        cagrPct: null,
        estPE: null,
        mosPE: null,
        fairPrice: null,
        mosPrice: null,
      };
    }

    let compoundMult = 1;
    for (let i = 0; i < validRates.length; i++) {
      compoundMult *= (1 + validRates[i] / 100);
    }

    const cagrPct = (Math.pow(compoundMult, 1 / validYears) - 1) * 100;
    const estPE = bPe * compoundMult;
    const mosPE = estPE * m;
    const hasEps = Number.isFinite(e) && e > 0;
    const fairPrice = hasEps ? e * estPE : null;
    const mosPrice = hasEps ? e * mosPE : null;

    return {
      valid: true,
      validYears,
      compoundMult,
      cagrPct,
      estPE,
      mosPE,
      fairPrice,
      mosPrice,
    };
  }

  /**
   * 判斷是否為有效台股代號（僅保留 4 碼一般股與 00 開頭 4～6 碼 ETF，過濾權證／ETN／可轉債等）
   */
  function isValidTwStockCode(code) {
    const c = String(code === null || code === undefined ? '' : code).trim().toUpperCase();
    return /^[1-9]\d{3}$/.test(c) || /^00\d{2,4}[A-Z]?$/.test(c);
  }

  /**
   * 台股代號／名稱雙向自動解析為「代號 名稱」標準格式
   * @param {string} rawInput
   * @param {Record<string, string>} stockMap
   */
  function resolveStockInput(rawInput, stockMap) {
    const token = normalizeStockToken(rawInput);
    if (!token) return '';
    if (!stockMap || typeof stockMap !== 'object') return token;

    const upper = token.toUpperCase();
    // 1. 完全符合代號（如 2330、0050、00631l）
    if (Object.prototype.hasOwnProperty.call(stockMap, upper) && stockMap[upper]) {
      return upper + ' ' + stockMap[upper];
    }

    // 2. 前置代號（如 "2330 台積電"、"2330台積電"）
    const leadMatch = token.match(/^([0-9]{4,6}[A-Za-z]?)\s*(.*)$/);
    if (leadMatch) {
      const code = leadMatch[1].toUpperCase();
      if (Object.prototype.hasOwnProperty.call(stockMap, code) && stockMap[code]) {
        return code + ' ' + stockMap[code];
      }
    }

    // 3. 後置代號（如 "台積電 2330"）
    const trailMatch = token.match(/^(.+?)\s+([0-9]{4,6}[A-Za-z]?)$/);
    if (trailMatch) {
      const code = trailMatch[2].toUpperCase();
      if (Object.prototype.hasOwnProperty.call(stockMap, code) && stockMap[code]) {
        return code + ' ' + stockMap[code];
      }
    }

    // 4. 中文名稱反向比對（如 "台積電" -> "2330 台積電"）
    const lowerToken = token.toLowerCase();
    const keys = Object.keys(stockMap);
    for (let i = 0; i < keys.length; i++) {
      const code = keys[i];
      const name = stockMap[code];
      if (name && String(name).toLowerCase() === lowerToken) {
        return code + ' ' + name;
      }
    }

    // 5. 找不到則保留原輸入（已去多餘空白）
    return token;
  }

  return {
    cleanFloat,
    computeMultiplier,
    computeSuggestedQty,
    generateGridRows,
    computeHoldingsSummary,
    formatNumber,
    formatMultiplier,
    formatCurrency,
    getFormulaPreview,
    computePeMetrics,
    generateFixedPeTable,
    computeMultiYearPeMetrics,
    computeRankScore,
    normalizeStockToken,
    isValidTwStockCode,
    resolveStockInput,
    shiftIsoDate,
    getAllKnownRankingStocks,
    computeRankingLeaderboard,
  };
});
