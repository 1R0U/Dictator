const test = require('node:test');
const assert = require('node:assert/strict');

const { buildEndingStoryContext, getPreviousMilestoneEvents } = require('../game/storyContext');

const milestones = [
  { key: 'day1', label: '初日' },
  { key: 'week1', label: '1週間後' },
  { key: 'month1', label: '1か月後' },
];

test('現在より前の生成済みレポートを節目順で返す', () => {
  const reports = {
    week1: { news: '週のニュース', memo: '週のメモ' },
    day1: { news: '初日のニュース', memo: '初日のメモ' },
  };

  assert.deepEqual(getPreviousMilestoneEvents(milestones, reports, 2), [
    { milestoneLabel: '初日', news: '初日のニュース', memo: '初日のメモ' },
    { milestoneLabel: '1週間後', news: '週のニュース', memo: '週のメモ' },
  ]);
});

test('現在以降のレポートと未生成の節目は含めない', () => {
  const reports = {
    day1: { news: '初日のニュース', memo: '初日のメモ' },
    month1: { news: '未来のニュース', memo: '未来のメモ' },
  };

  assert.deepEqual(getPreviousMilestoneEvents(milestones, reports, 2), [
    { milestoneLabel: '初日', news: '初日のニュース', memo: '初日のメモ' },
  ]);
});

test('空白のレポートは物語コンテキストへ含めない', () => {
  assert.deepEqual(getPreviousMilestoneEvents(milestones, {
    day1: { news: '   ', memo: '' },
  }, 1), []);
});


test('結末用コンテキストは最後の確定ニュースと国家状態を時系列で渡す', () => {
  const state = { population: 70, treasury: 65, infrastructure: 68, publicOrder: 30, governance: 62, approval: 0 };
  const reports = {
    month1: { news: 'まだ起きていないこと', collapsePressure: { ...state, approval: 100 } },
    week1: { headline: '秩序が崩れる', news: '首都の秩序が失われた。', collapsePressure: state, collapseRoute: 'collapse_anarchy' },
    day1: { news: '図書館が開館した。' },
  };
  assert.deepEqual(buildEndingStoryContext(milestones, reports, 1), {
    events: [
      { milestone: '初日', headline: '', news: '図書館が開館した。' },
      { milestone: '1週間後', headline: '秩序が崩れる', news: '首都の秩序が失われた。' },
    ],
    finalMilestone: '1週間後',
    finalState: state,
    collapseRoute: 'collapse_anarchy',
  });
});

test('結末用ニュースの長さを抑え、不明な国家状態には初期値を補わない', () => {
  const input = '📘'.repeat(500);
  const context = buildEndingStoryContext(milestones, {
    day1: { headline: input, news: input, collapsePressure: { approval: 100 } },
  }, 2);
  assert.equal(Array.from(context.events[0].headline).length, 80);
  assert.equal(Array.from(context.events[0].news).length, 240);
  assert.equal(context.finalMilestone, '初日');
  assert.equal(context.finalState, null);
  assert.equal(context.collapseRoute, null);
});
