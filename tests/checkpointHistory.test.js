const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, globals = {}) {
  const source = fs.readFileSync(require.resolve(file), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, ...globals });
  return exports;
}

test('結果がメモリにしか保存できない場合は、途中保存の削除へ進まない', async () => {
  const entries = new Map([['@dictator/current-play', 'checkpoint']]);
  let blockHistory = true;
  const storage = {
    getItem: (key) => entries.get(key) ?? null,
    setItem(key, value) {
      if (key === '@dictator/history' && blockHistory) throw new Error('quota exceeded');
      entries.set(key, value);
    },
  };
  const shim = load('../shims/async-storage.ts', { window: { localStorage: storage } });
  const { saveResult } = load('../data/history.js', {
    require(id) {
      if (id === '@react-native-async-storage/async-storage') return shim;
      if (id === '../lib/supabase') return { supabase: null };
      throw new Error(id);
    },
  });
  const finish = () => saveResult({ declarationSummary: '図書館を作る' }, { requireDurableLocal: true })
    .then(() => entries.delete('@dictator/current-play'));
  await assert.rejects(finish(), /quota exceeded/);
  assert.equal(entries.get('@dictator/current-play'), 'checkpoint');
  assert.equal(entries.has('@dictator/history'), false);

  blockHistory = false;
  await finish();
  assert.equal(entries.has('@dictator/current-play'), false);
  const results = JSON.parse(entries.get('@dictator/history'));
  assert.equal(results.length, 1);
  assert.equal(results[0].declarationSummary, '図書館を作る');
});


test('別タブから同じ完了結果を再送しても増えず、既存の記録を維持する', async () => {
  const key = '@dictator/history';
  const entries = new Map([[key, JSON.stringify([{ declarationSummary: '以前のプレイ' }])]]);
  let canWrite = true;
  const storage = {
    getItem: (name) => entries.get(name) ?? null,
    setItem(name, value) {
      if (!canWrite) throw new Error('quota exceeded');
      entries.set(name, value);
    },
  };
  const open = () => {
    const shim = load('../shims/async-storage.ts', { window: { localStorage: storage } });
    return load('../data/history.js', {
      require(id) {
        if (id === '@react-native-async-storage/async-storage') return shim;
        if (id === '../lib/supabase') return { supabase: null };
        throw new Error(id);
      },
    });
  };
  const first = open();
  const second = open();
  const opts = { requireDurableLocal: true, runId: 'same-play' };
  await first.saveResult({ declarationSummary: '最初の結果' }, opts);
  canWrite = false;
  const same = await second.saveResult({ declarationSummary: '再送された別の文章' }, opts);
  assert.equal(same.declarationSummary, '最初の結果');
  assert.equal(JSON.parse(entries.get(key)).length, 2);

  canWrite = true;
  await second.saveResult({ declarationSummary: '新しいプレイ' }, { ...opts, runId: 'new-play' });
  const history = await first.loadResults();
  assert.equal(history.length, 3);
  assert.equal(history[0].declarationSummary, '新しいプレイ');
});
