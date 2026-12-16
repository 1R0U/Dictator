const test = require('node:test');
const assert = require('node:assert/strict');
const { toImageSource } = require('../game/imageAsset');

test('Nextの静的画像をURIに変換し、元画像の縦横寸法を保持する', () => {
  const nextImage = { src: '/_next/static/media/collapse.png', width: 941, height: 1672, blurDataURL: 'placeholder' };
  const expected = { uri: nextImage.src, width: 941, height: 1672 };
  assert.deepEqual(toImageSource(nextImage), expected);
  assert.deepEqual(toImageSource({ default: nextImage }), expected);
});

test('ネイティブ画像ID、既存のURI形式、画像なしは変更しない', () => {
  const source = { uri: '/other.png', width: 56 };
  assert.equal(toImageSource(source), source);
  assert.equal(toImageSource(37), 37);
  assert.equal(toImageSource(null), null);
  assert.deepEqual(toImageSource({ src: '/other.png', width: 0 }), { uri: '/other.png' });
});
