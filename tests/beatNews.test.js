const test = require('node:test');
const assert = require('node:assert/strict');
const { extractBeatNews } = require('../game/beatNews');
const { parseNationStateAssessment } = require('../game/nationStateAssessment');

const state = '### STATE_DELTA\n{"treasury":-3}\n### COLLAPSE_SIGNALS\n{"aiTakeover":true}';

test('ニュースだけの応答から本文と状態データを読み分ける', () => {
  const response = ('### HEADLINE\n開館\n### NEWS\n図書館が開館した。\n' + state).replace(/\n/g, '\r\n');
  assert.deepEqual(extractBeatNews(response), { headline: '開館', news: '図書館が開館した。' });
  assert.equal(parseNationStateAssessment(response).stateDelta.treasury, -3);
  assert.equal(parseNationStateAssessment(response).collapseSignals.aiTakeover, true);
});

test('予期せず旧形式が返っても、メモを表示・保存用の本文に含めない', () => {
  const response = '### NEWS\n開館した。\n### MEMO\n参照しない旧メモ。\n' + state;
  assert.deepEqual(extractBeatNews(response), { headline: '', news: '開館した。' });
});

test('本文なしなら無効、状態セクションなしでも本文は保持する', () => {
  assert.equal(extractBeatNews('### NEWS\n### MEMO\n旧メモのみ。\n' + state), null);
  assert.equal(extractBeatNews(null), null);
  assert.deepEqual(extractBeatNews('### NEWS\n開館した。'), { headline: '', news: '開館した。' });
});
