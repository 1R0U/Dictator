import test from 'node:test';
import assert from 'node:assert/strict';
import { FEW_SHOT_BEATS, FEW_SHOT_ENDING } from '../data/prompts.js';

const within = (text, min, max) => {
  const count = [...text].length;
  assert.ok(count >= min && count <= max, `${count} not in ${min}–${max}`);
};

test('the example news, memo and ending fit their requested size', () => {
  const firstBeat = FEW_SHOT_BEATS[0];
  within(firstBeat.headline, 15, 25);
  within(firstBeat.text, 100, 160);
  within(firstBeat.memo, 60, 100);
  within(FEW_SHOT_ENDING.body, 180, 260);
  const sentences = FEW_SHOT_ENDING.body.match(/。/gu)?.length ?? 0;
  assert.ok(sentences >= 3 && sentences <= 5);
  assert.ok(FEW_SHOT_ENDING.stats.length >= 5 && FEW_SHOT_ENDING.stats.length <= 8);
});
