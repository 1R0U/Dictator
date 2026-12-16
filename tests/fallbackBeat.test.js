const test = require('node:test');
const assert = require('node:assert/strict');
const { createContextualFallback } = require('../game/fallbackBeat');
const { advanceCollapseState, determineCollapseRoute } = require('../game/milestoneEnding');

function fallback(declaration, props = {}) {
  return createContextualFallback({
    allDeclarations: [declaration],
    milestoneLabel: '初日',
    previousEvents: [],
    ...props,
  });
}

test('代替ニュースと国家状態が一致し、宣言ごとに異なる', () => {
  const library = fallback('市民向けの図書館を増やす');
  const budget = fallback('国庫を使い切る');
  assert.match(library.news, /公共サービスが使いやすく/);
  assert.equal(library.stateDelta.infrastructure, 5);
  assert.equal(library.stateDelta.approval, 4);
  assert.match(budget.news, /行政の支払いが先送り/);
  assert.equal(budget.stateDelta.treasury, -15);
  assert.notDeepEqual(library.stateDelta, budget.stateDelta);
  assert.equal(Object.hasOwn(library, 'memo'), false);
  assert.equal(Object.hasOwn(budget, 'memo'), false);
  assert.deepEqual(library, fallback('市民向けの図書館を増やす'));
});

test('曖昧な宣言や否定文では危険な結果を推測しない', () => {
  for (const declaration of ['月曜の名前を変える', '国庫を使い切らない', '住民の追放を禁止する', '病院を閉鎖しない']) {
    const result = fallback(declaration);
    assert.ok(Object.values(result.stateDelta).every((x) => x === 0), declaration);
    assert.ok(Object.values(result.collapseSignals).every((x) => x === false));
  }
});

test('代替ニュースでも既存の国家状態を更新し、同じ滅亡判定に到達する', () => {
  const { stateDelta, collapseSignals } = fallback('国庫を使い切る');
  let pressure;
  for (let i = 1; i <= 5; ++i) {
    ({ pressure } = advanceCollapseState({ previousPressure: pressure, stateDelta }));
    assert.equal(determineCollapseRoute(pressure, collapseSignals), i < 5 ? null : 'collapse_national_bankruptcy');
  }
  assert.equal(pressure.treasury, 0);
});

test('確定済みの滅亡の代替文は原因を維持し、宣言の変化量を二重適用しない', () => {
  const result = fallback('国庫を使い切る', {
    previousEvents: [{ news: '公費の支払いに遅れが出た。' }],
    collapseTemplate: { label: '国家財政の破綻', body: '国庫は底をついた。' },
  });
  assert.match(result.news, /支払いに遅れ/);
  assert.match(result.news, /国庫は底をついた/);
  assert.ok(Object.values(result.stateDelta).every((x) => x === 0));
});
