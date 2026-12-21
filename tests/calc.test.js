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

console.log('ALL 11 TEST SUITES PASSED');
