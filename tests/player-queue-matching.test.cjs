const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

const file = path.resolve(__dirname, '../src/features/player/audio/helpers.ts');
const source = readFileSync(file, 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const loaded = new Module(file, module);
loaded.filename = file;
loaded.paths = Module._nodeModulePaths(path.dirname(file));
loaded._compile(compiled, file);
const { matchesPlayableQueue } = loaded.exports;

test('a refreshed signed URL for the same audio does not restart the queue', () => {
  const queue = [{ affirmationId: 'affirmation', audioAssetId: 'asset', audioUrl: 'signed-one' }];
  const items = [{ affirmationId: 'affirmation', audioAssetId: 'asset', audioUrl: 'signed-two' }];

  assert.equal(matchesPlayableQueue(queue, items), true);
  assert.equal(matchesPlayableQueue(queue, [{ ...items[0], audioAssetId: 'different-voice' }]), false);
  assert.equal(matchesPlayableQueue(queue, [{ ...items[0], affirmationId: 'different-affirmation' }]), false);
  assert.equal(matchesPlayableQueue(queue, []), false);
});

test('older items without an asset ID still compare their audio URLs', () => {
  const queue = [{ affirmationId: 'affirmation', audioAssetId: null, audioUrl: 'url' }];

  assert.equal(matchesPlayableQueue(queue, [{ ...queue[0] }]), true);
  assert.equal(matchesPlayableQueue(queue, [{ ...queue[0], audioUrl: 'other' }]), false);
});
