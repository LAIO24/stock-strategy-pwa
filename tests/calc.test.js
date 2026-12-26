'use strict';

const assert = require('assert');
const C = require('../calc.js');

function approxEqual(actual, expected, tol = 1e-6, label = '') {
  assert.ok(
    Number.isFinite(actual) && Math.abs(actual - expected) <= tol,
    `${label}: expected ${expected} (±${tol}), got ${actual}`
  );
}

// 1. Sample ETF A holdings avgCost
const sumSampleEtfA = C.computeHoldingsSummary(
  [
    { qty: 7, price: 69.04 },
    { qty: 1, price: 90.78 },
  ],
  null,
  1000
);
assert.strictEqual(sumSampleEtfA.totalQty, 8);
approxEqual(sumSampleEtfA.avgCost, 71.7575, 1e-9, 'Sample ETF A avgCost');
approxEqual(sumSampleEtfA.totalCost, 574060, 1e-6, 'Sample ETF A totalCost');

// 2. Sample ETF B holdings avgCost
const sumSampleEtfB = C.computeHoldingsSummary(
  [
    { qty: 1, price: 79.8 },
    { qty: 2, price: 80.05 },
    { qty: 2, price: 75.2 },
    { qty: 2, price: 91.7 },
  ],
  null,
  1000
);
assert.strictEqual(sumSampleEtfB.totalQty, 7);
approxEqual(sumSampleEtfB.avgCost, 81.95714285714284, 1e-9, 'Sample ETF B avgCost');

// 3. Sample ETF grid (90.78, linear 0.92 / 1.08)
const gridSampleEtf = C.generateGridRows({
  basePrice: 90.78,
  levels: 9,
  down: { mode: 'linear', factor: 0.92 },
  up: { mode: 'linear', factor: 1.08 },
  qtyRule: 'pyramid',
});
assert.strictEqual(gridSampleEtf.length, 9);
approxEqual(gridSampleEtf[0].downPrice, 83.5176, 1e-6, 'Sample ETF L1 down');
approxEqual(gridSampleEtf[0].upPrice, 98.0424, 1e-6, 'Sample ETF L1 up');
approxEqual(gridSampleEtf[8].downPrice, 25.4184, 1e-6, 'Sample ETF L9 down');
approxEqual(gridSampleEtf[8].upPrice, 156.1416, 1e-6, 'Sample ETF L9 up');

// 4. Sample Stock A grid (33.3, down power 0.9 / up linear 1.1)
const gridSampleA = C.generateGridRows({
  basePrice: 33.3,
  levels: 9,
  down: { mode: 'power', factor: 0.9 },
  up: { mode: 'linear', factor: 1.1 },
  qtyRule: 'pyramid',
});
approxEqual(gridSampleA[0].downPrice, 29.97, 1e-6, 'Sample Stock A L1 down');
approxEqual(gridSampleA[0].upPrice, 36.63, 1e-6, 'Sample Stock A L1 up');
approxEqual(gridSampleA[1].downPrice, 26.973, 1e-6, 'Sample Stock A L2 down');
approxEqual(gridSampleA[1].upPrice, 39.96, 1e-6, 'Sample Stock A L2 up');
approxEqual(gridSampleA[8].downPrice, 12.9011022837, 1e-6, 'Sample Stock A L9 down');
approxEqual(gridSampleA[8].upPrice, 63.27, 1e-6, 'Sample Stock A L9 up');

// 5. Sample Base 20 grid (down linear 0.9 / up power 1.1)
const gridSampleBase20 = C.generateGridRows({
  basePrice: 20,
  levels: 9,
  down: { mode: 'linear', factor: 0.9 },
  up: { mode: 'power', factor: 1.1 },
  qtyRule: 'pyramid',
});
approxEqual(gridSampleBase20[0].downPrice, 18, 1e-6, 'Sample Base 20 L1 down');
approxEqual(gridSampleBase20[0].upPrice, 22, 1e-6, 'Sample Base 20 L1 up');
approxEqual(gridSampleBase20[1].downPrice, 16, 1e-6, 'Sample Base 20 L2 down');
approxEqual(gridSampleBase20[1].upPrice, 24.2, 1e-6, 'Sample Base 20 L2 up');
approxEqual(gridSampleBase20[8].downPrice, 2, 1e-6, 'Sample Base 20 L9 down');
approxEqual(gridSampleBase20[8].upPrice, 47.15895382, 1e-6, 'Sample Base 20 L9 up');

// 6. Sample Stock B grid (18.8, linear 0.9 / 1.1)
const gridSampleB = C.generateGridRows({
  basePrice: 18.8,
  levels: 9,
  down: { mode: 'linear', factor: 0.9 },
  up: { mode: 'linear', factor: 1.1 },
  qtyRule: 'pyramid',
});
approxEqual(gridSampleB[0].downPrice, 16.92, 1e-6, 'Sample Stock B L1 down');
approxEqual(gridSampleB[0].upPrice, 20.68, 1e-6, 'Sample Stock B L1 up');
approxEqual(gridSampleB[8].downPrice, 1.88, 1e-6, 'Sample Stock B L9 down');
approxEqual(gridSampleB[8].upPrice, 35.72, 1e-6, 'Sample Stock B L9 up');

// 7. 自訂間距模式 (0.9 起每階遞減 0.09 -> 0.9, 0.81, 0.72, 0.63)
const customMults = [1, 2, 3, 4].map((lv) =>
  C.computeMultiplier('down', 'custom', 0.9, lv, 0.09)
);
assert.deepStrictEqual(customMults, [0.9, 0.81, 0.72, 0.63], 'Custom step down multipliers');

// 8. 線性 0.8 下跌模式 (0.8, 0.6, 0.4, 0.2, 0 -> level 5 無效)
const gridDrop20 = C.generateGridRows({
  basePrice: 100,
  levels: 6,
  down: { mode: 'linear', factor: 0.8 },
  up: { mode: 'linear', factor: 1.2 },
  qtyRule: 'fixed',
});
assert.deepStrictEqual(
  gridDrop20.slice(0, 4).map((r) => r.downPrice),
  [80, 60, 40, 20]
);
assert.strictEqual(gridDrop20[4].downValid, false);
assert.strictEqual(gridDrop20[4].downPrice, null);
assert.strictEqual(gridDrop20[5].downValid, false);
assert.strictEqual(gridDrop20[5].downPrice, null);

// 9. 金字塔建議數量 1,1,2,2,3,3,4,4,5
const pyramidQtys = gridSampleA.map((r) => r.suggestedQty);
assert.deepStrictEqual(pyramidQtys, [1, 1, 2, 2, 3, 3, 4, 4, 5], 'Pyramid quantities');

// 10. 未實現損益 (張 & 股)
const pnlLot = C.computeHoldingsSummary([{ qty: 2, price: 50 }], 60, 1000);
approxEqual(pnlLot.totalCost, 100000, 1e-6, 'Lot totalCost');
approxEqual(pnlLot.marketValue, 120000, 1e-6, 'Lot marketValue');
approxEqual(pnlLot.unrealizedPnL, 20000, 1e-6, 'Lot unrealizedPnL');
approxEqual(pnlLot.unrealizedPct, 20, 1e-6, 'Lot unrealizedPct');

const pnlShare = C.computeHoldingsSummary([{ qty: 10, price: 100 }], 90, 1);
approxEqual(pnlShare.totalCost, 1000, 1e-6, 'Share totalCost');
approxEqual(pnlShare.marketValue, 900, 1e-6, 'Share marketValue');
approxEqual(pnlShare.unrealizedPnL, -100, 1e-6, 'Share unrealizedPnL');
approxEqual(pnlShare.unrealizedPct, -10, 1e-6, 'Share unrealizedPct');

// 11. Formula preview
assert.strictEqual(
  C.getFormulaPreview('down', 'custom', 0.9, 0.09, 3),
  '×0.9 → ×0.81 → ×0.72'
);
assert.strictEqual(
  C.getFormulaPreview('up', 'linear', 1.1, 0.1, 3),
  '×1.1 → ×1.2 → ×1.3'
);

// 12. 預估本益比 (對照使用者試算表：N=4, Base PE=10, MOS=0.85)
const pe4_5 = C.computePeMetrics(5, 4, 10, 0.85, null);
assert.strictEqual(pe4_5.valid, true);
approxEqual(pe4_5.estPE, 12.1550625, 1e-9, 'PE N=4 g=5% estPE');
approxEqual(pe4_5.mosPE, 10.331803125, 1e-9, 'PE N=4 g=5% mosPE');
assert.strictEqual(pe4_5.fairPrice, null);
assert.strictEqual(pe4_5.mosPrice, null);

const pe4_10 = C.computePeMetrics(10, 4, 10, 0.85, null);
approxEqual(pe4_10.estPE, 14.641, 1e-9, 'PE N=4 g=10% estPE');
approxEqual(pe4_10.mosPE, 12.44485, 1e-9, 'PE N=4 g=10% mosPE');

const pe4_50 = C.computePeMetrics(50, 4, 10, 0.85, null);
approxEqual(pe4_50.estPE, 50.625, 1e-9, 'PE N=4 g=50% estPE');
approxEqual(pe4_50.mosPE, 43.03125, 1e-9, 'PE N=4 g=50% mosPE');

const pe4_100 = C.computePeMetrics(100, 4, 10, 0.85, 12.5);
approxEqual(pe4_100.compoundMult, 16, 1e-9, 'PE N=4 g=100% mult');
approxEqual(pe4_100.estPE, 160, 1e-9, 'PE N=4 g=100% estPE');
approxEqual(pe4_100.mosPE, 136, 1e-9, 'PE N=4 g=100% mosPE');
approxEqual(pe4_100.fairPrice, 2000, 1e-9, 'PE N=4 g=100% fairPrice');
approxEqual(pe4_100.mosPrice, 1700, 1e-9, 'PE N=4 g=100% mosPrice');

// 13. 預估本益比 (預設 N=3, Base PE=10, MOS=0.85, EPS=10) & 20 列固定級距表
const fixedTable = C.generateFixedPeTable(3, 10, 0.85, 10);
assert.strictEqual(fixedTable.length, 20);
assert.strictEqual(fixedTable[0].growthPct, 5);
assert.strictEqual(fixedTable[19].growthPct, 100);
approxEqual(fixedTable[3].compoundMult, Math.pow(1.2, 3), 1e-12, 'Fixed table 20% N=3 mult');
approxEqual(fixedTable[3].estPE, 10 * Math.pow(1.2, 3), 1e-12, 'Fixed table 20% N=3 estPE');
approxEqual(fixedTable[3].mosPE, 10 * Math.pow(1.2, 3) * 0.85, 1e-12, 'Fixed table 20% N=3 mosPE');
approxEqual(fixedTable[3].fairPrice, 100 * Math.pow(1.2, 3), 1e-9, 'Fixed table 20% N=3 fairPrice');
approxEqual(fixedTable[3].mosPrice, 100 * Math.pow(1.2, 3) * 0.85, 1e-9, 'Fixed table 20% N=3 mosPrice');

// 無效輸入檢查
assert.strictEqual(C.computePeMetrics('', 3, 10, 0.85, null).valid, false);
assert.strictEqual(C.computePeMetrics(-100, 3, 10, 0.85, null).valid, false);

// 14. 每日排名反向計分、名稱標準化與日期計算
assert.strictEqual(C.computeRankScore(1, 10), 10);
assert.strictEqual(C.computeRankScore(10, 10), 1);
assert.strictEqual(C.computeRankScore(1, 5), 5);
assert.strictEqual(C.computeRankScore(5, 5), 1);
assert.strictEqual(C.computeRankScore(11, 10), 0);
assert.strictEqual(C.normalizeStockToken('  台積電   2330  '), '台積電 2330');
assert.strictEqual(C.shiftIsoDate('2026-01-01', -1), '2025-12-31');
assert.strictEqual(C.shiftIsoDate('2026-12-25', -29), '2026-11-26');

// 15. 區間總分排行榜（3 種模式 + 同分排序 + 明細）
const sampleRecords = {
  '2026-12-25': { date: '2026-12-25', topN: 5, items: ['StockA', 'StockB', '  StockC  ', '', ''] },
  '2026-12-24': { date: '2026-12-24', topN: 10, items: ['StockB', 'StockA'] },
  '2026-12-10': { date: '2026-12-10', topN: 5, items: ['StockC', 'StockD'] },
  '2026-11-01': { date: '2026-11-01', topN: 10, items: ['StockZ'] },
};

const lbCal = C.computeRankingLeaderboard(sampleRecords, {
  mode: 'calendar_days',
  days: 30,
  referenceDate: '2026-12-25',
});
assert.deepStrictEqual(lbCal.matchedDates, ['2026-12-25', '2026-12-24', '2026-12-10']);
assert.strictEqual(lbCal.rows[0].stock, 'StockA'); // 5 + 9 = 14 (tie -> alphabetical)
assert.strictEqual(lbCal.rows[0].totalScore, 14);
assert.strictEqual(lbCal.rows[0].appearances, 2);
assert.strictEqual(lbCal.rows[0].bestRank, 1);
assert.strictEqual(lbCal.rows[1].stock, 'StockB'); // 4 + 10 = 14
assert.strictEqual(lbCal.rows[2].stock, 'StockC'); // 3 + 5 = 8
assert.strictEqual(lbCal.rows[2].details.length, 2);

const lbRec = C.computeRankingLeaderboard(sampleRecords, {
  mode: 'recorded_days',
  days: 2,
});
assert.deepStrictEqual(lbRec.matchedDates, ['2026-12-25', '2026-12-24']);

const lbCustom = C.computeRankingLeaderboard(sampleRecords, {
  mode: 'custom_range',
  startDate: '2026-11-01',
  endDate: '2026-12-10',
});
assert.deepStrictEqual(lbCustom.matchedDates, ['2026-12-10', '2026-11-01']);

const known = C.getAllKnownRankingStocks(sampleRecords);
assert.ok(known.includes('StockC') && known.includes('StockZ'));

// 16. 多年度逐年不同成長率試算
const multi = C.computeMultiYearPeMetrics([50, 60, 30], 10, 0.85, 10);
assert.strictEqual(multi.valid, true);
assert.strictEqual(multi.validYears, 3);
const expectedMult = 1.5 * 1.6 * 1.3; // 3.12
approxEqual(multi.compoundMult, expectedMult, 1e-12, 'Multi-year mult');
approxEqual(multi.cagrPct, (Math.pow(expectedMult, 1 / 3) - 1) * 100, 1e-9, 'Multi-year CAGR');
approxEqual(multi.estPE, 10 * expectedMult, 1e-12, 'Multi-year estPE');
approxEqual(multi.mosPE, 10 * expectedMult * 0.85, 1e-12, 'Multi-year mosPE');
approxEqual(multi.fairPrice, 100 * expectedMult, 1e-9, 'Multi-year fairPrice');
approxEqual(multi.mosPrice, 100 * expectedMult * 0.85, 1e-9, 'Multi-year mosPrice');

// 空白年度自動忽略
const multiBlank = C.computeMultiYearPeMetrics([50, '', null, 20], 10, 0.85, '');
assert.strictEqual(multiBlank.validYears, 2);
approxEqual(multiBlank.compoundMult, 1.5 * 1.2, 1e-12, 'Multi-year blank skip mult');
assert.strictEqual(multiBlank.fairPrice, null);
assert.strictEqual(C.computeMultiYearPeMetrics(['', '', ''], 10, 0.85, 10).valid, false);

// 17. 台股代號雙向解析
const miniMap = { '2330': '台積電', '0050': '元大台灣50', '00631L': '元大台灣50正2', '2317': '鴻海' };
assert.strictEqual(C.resolveStockInput('2330', miniMap), '2330 台積電');
assert.strictEqual(C.resolveStockInput(' 00631l ', miniMap), '00631L 元大台灣50正2');
assert.strictEqual(C.resolveStockInput('台積電', miniMap), '2330 台積電');
assert.strictEqual(C.resolveStockInput('鴻海 2317', miniMap), '2317 鴻海');
assert.strictEqual(C.resolveStockInput('2330台積電', miniMap), '2330 台積電');
assert.strictEqual(C.resolveStockInput('9999 自訂股', miniMap), '9999 自訂股');
assert.strictEqual(C.resolveStockInput('   ', miniMap), '');

// 18. 台股代號嚴格過濾權證 & 驗證根目錄 tw_stocks.json
assert.strictEqual(C.isValidTwStockCode('2330'), true);
assert.strictEqual(C.isValidTwStockCode('0050'), true);
assert.strictEqual(C.isValidTwStockCode('00878'), true);
assert.strictEqual(C.isValidTwStockCode('00631l'), true);
assert.strictEqual(C.isValidTwStockCode('00679B'), true);
assert.strictEqual(C.isValidTwStockCode('030001'), false);
assert.strictEqual(C.isValidTwStockCode('081234'), false);
assert.strictEqual(C.isValidTwStockCode('700001'), false);
assert.strictEqual(C.isValidTwStockCode('01001T'), false);

const fs = require('fs');
const path = require('path');
const twJson = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'tw_stocks.json'), 'utf8'));
const twKeys = Object.keys(twJson);
assert.ok(twKeys.length >= 1800, 'Expected >= 1800 stocks in tw_stocks.json, got ' + twKeys.length);
assert.strictEqual(twJson['2330'], '台積電');
assert.strictEqual(twJson['0050'], '元大台灣50');
assert.ok(twKeys.every((k) => C.isValidTwStockCode(k)), 'All tw_stocks.json keys must pass isValidTwStockCode');

console.log('ALL 18 TEST SUITES PASSED (tw_stocks.json: ' + twKeys.length + ' entries)');
