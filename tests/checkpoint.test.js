const test = require('node:test');
const assert = require('node:assert/strict');
const { MILESTONES } = require('../data/milestones');
const { CHECKPOINT_KEY, createCheckpointStore, parseCheckpoint } = require('../game/checkpoint');
const { DESIRE_KEYS } = require('../game/desireScale');
const { INITIAL_NATION_STATE } = require('../game/nationState');

const desireAxes = Object.fromEntries(DESIRE_KEYS.map((key, index) => [key, index - 2]));
const report = {
  headline: '共同図書館が開館', news: '市民が利用を始めた。', memo: '利用状況を記録。',
  isFallback: false, collapsePressure: { ...INITIAL_NATION_STATE, approval: 79 },
  collapseRisk: 30, collapseRoute: null, desireAxesSnapshot: desireAxes,
};
const snapshot = {
  runId: 'run-1',
  generationInput: { declaration: '市民の図書館を増やす', tone: 'pop' },
  milestoneIndex: 3,
  desireAxes, handledCheckups: [], additionalDeclarations: [],
  milestoneReports: { day1: report, week1: report, month1: report },
};
const parse = (data) => parseCheckpoint(JSON.stringify({ version: 1, ...data }), MILESTONES);

test('検診中に閉じても、未確定の検診結果はなく、同じ節目から再開する', () => {
  assert.deepEqual(parse(snapshot), snapshot);
  assert.equal(parse({ ...snapshot, handledCheckups: ['halfYear'] }), null);
  assert.equal(parse({
    ...snapshot, additionalDeclarations: [{ milestoneKey: 'halfYear', declaration: '広場を作る' }],
  }), null);
});

test('検診の宣言・欲望軸・レポート・国家の状態は確定後に一緒に残る', () => {
  const completed = {
    ...snapshot, milestoneIndex: 4, handledCheckups: ['halfYear'],
    additionalDeclarations: [{ milestoneKey: 'halfYear', declaration: '広場を作る' }],
    milestoneReports: { ...snapshot.milestoneReports, halfYear: report },
  };
  assert.deepEqual(parse(completed), completed);
  assert.deepEqual(parse({ ...completed, milestoneIndex: 0 }), { ...completed, milestoneIndex: 0 });
  assert.equal(parse({ ...completed, additionalDeclarations: [...completed.additionalDeclarations, ...completed.additionalDeclarations] }), null);
});

test('不正な値、穴のあるレポート、未対応バージョンを無視する', () => {
  assert.equal(parseCheckpoint('{壊れたデータ', MILESTONES), null);
  for (const invalid of [
    { milestoneIndex: -1 }, { milestoneIndex: 4 }, { version: 0 },
    { generationInput: { declaration: '規則', tone: '未知' } },
    { desireAxes: { ...desireAxes, madness: 101 } },
    { milestoneReports: { day1: report, week1: { ...report, collapsePressure: { ...report.collapsePressure, approval: -1 } }, month1: report } },
    { milestoneReports: { day1: report, week1: report, missing: report } },
    { milestoneReports: { day1: { ...report, collapseRoute: 'collapse_anarchy' }, week1: report, month1: report } },
  ]) {
    assert.equal(parse({ ...snapshot, ...invalid }), null);
  }
});

function sharedStorage() {
  let blocked = false;
  const entries = new Map();
  const store = createCheckpointStore(() => ({
    getItem: (key) => entries.get(key) ?? null,
    setItem(key, value) {
      if (blocked) throw new Error('quota exceeded');
      entries.set(key, value);
    },
    removeItem: (key) => entries.delete(key),
  }), MILESTONES);
  return { store, entries, blockWrites: (value) => { blocked = value; } };
}

test('旧メモの有無が混在しても、既存の進行を保存し直して再開できる', () => {
  const { memo, ...newsOnly } = report;
  const mixed = { ...snapshot, milestoneReports: { day1: report, week1: newsOnly, month1: newsOnly } };
  const { store, entries } = sharedStorage();
  entries.set(CHECKPOINT_KEY, JSON.stringify({ ...snapshot, version: 1 }));
  const tab = store.open();
  assert.equal(tab.snapshot.milestoneReports.day1.memo, memo);
  assert.equal(tab.write(mixed), 'saved');
  assert.deepEqual(store.open().snapshot, mixed);
  assert.equal(Object.hasOwn(store.read().milestoneReports.week1, 'memo'), false);
});

test('破損した保存は新規プレイで置き換えられ、不正な新データは保存しない', () => {
  const { store, entries } = sharedStorage();
  entries.set(CHECKPOINT_KEY, 'broken');
  const tab = store.open();
  assert.equal(tab.snapshot, null);
  assert.equal(tab.write(snapshot), 'saved');
  assert.equal(tab.write({ ...snapshot, milestoneIndex: 12 }), 'unavailable');
  assert.deepEqual(store.read(), snapshot);
  tab.clear('old-run');
  assert.deepEqual(store.read(), snapshot);
  tab.clear(snapshot.runId);
  assert.equal(store.read(), null);
});

test('古いタブの書き込みと遅れた完了処理は、別タブの新しいプレイを変えない', () => {
  const { store } = sharedStorage();
  const oldTab = store.open();
  assert.equal(oldTab.write(snapshot), 'saved');
  const next = { ...snapshot, runId: 'run-2' };
  const newTab = store.open();
  assert.equal(newTab.write(next), 'saved');
  assert.equal(oldTab.write({ ...snapshot, milestoneIndex: 1 }), 'changed');
  oldTab.clear(snapshot.runId);
  assert.deepEqual(store.read(), next);
});

test('同じプレイを再開した別タブにも古い版は書き込めず、完了後の再作成も防ぐ', () => {
  const { store } = sharedStorage();
  const first = store.open();
  assert.equal(first.write(snapshot), 'saved');
  const resumed = store.open();
  assert.deepEqual(resumed.snapshot, snapshot);
  assert.equal(resumed.write(snapshot), 'saved');
  assert.equal(first.write(snapshot), 'changed');
  first.clear(snapshot.runId);
  assert.deepEqual(store.read(), snapshot);
  resumed.clear(snapshot.runId);
  assert.equal(first.write(snapshot), 'changed');
  assert.equal(store.read(), null);
});

test('容量不足は未保存を返し、再試行が成功するまで既存の進行は保持する', () => {
  const { store, blockWrites } = sharedStorage();
  const tab = store.open();
  assert.equal(tab.write(snapshot), 'saved');
  blockWrites(true);
  const next = { ...snapshot, milestoneIndex: 1 };
  assert.equal(tab.write(next), 'unavailable');
  assert.deepEqual(store.read(), snapshot);
  blockWrites(false);
  assert.equal(tab.write(next), 'saved');
  assert.deepEqual(store.read(), next);
  const denied = createCheckpointStore(() => { throw new Error('storage denied'); }, MILESTONES);
  const locked = denied.open();
  assert.equal(locked.snapshot, null);
  assert.equal(locked.write(snapshot), 'unavailable');
  assert.doesNotThrow(() => locked.clear(snapshot.runId));
});
