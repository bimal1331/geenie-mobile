const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

const auth = { status: 'ready', session: { userId: 'user-1' } };
const file = path.resolve(__dirname, '../src/features/bundles/services/player-bundle-handoff.ts');
const compiled = ts.transpileModule(readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const loaded = new Module(file, module);
loaded.filename = file;
loaded.paths = Module._nodeModulePaths(path.dirname(file));
loaded.require = (name) => name === '@/features/auth/store/auth-store'
  ? { useAuthStore: { getState: () => auth } }
  : require(name);
loaded._compile(compiled, file);

const { rememberBundleForPlayer, takeBundleForPlayer } = loaded.exports;
const voice = { languageCode: 'en', variantKey: 'default', providerVoiceId: 'voice-1' };
const bundle = { slug: 'self-love' };

test('player reuses the matching recent bundle, including repeated effect setup', () => {
  rememberBundleForPlayer(bundle, voice);
  assert.equal(takeBundleForPlayer('self-love', voice), bundle);
  assert.equal(takeBundleForPlayer('self-love', voice), bundle);
});

test('player rejects a handoff after account, voice, slug, or expiry changes', (t) => {
  let now = 1000;
  t.mock.method(Date, 'now', () => now);
  rememberBundleForPlayer(bundle, voice);
  auth.session = { userId: 'user-2' };
  assert.equal(takeBundleForPlayer('self-love', voice), null);
  auth.session = { userId: 'user-1' };

  rememberBundleForPlayer(bundle, voice);
  assert.equal(takeBundleForPlayer('self-love', { ...voice, providerVoiceId: 'voice-2' }), null);
  rememberBundleForPlayer(bundle, voice);
  assert.equal(takeBundleForPlayer('another-bundle', voice), null);
  rememberBundleForPlayer(bundle, voice);
  now += 10_000;
  assert.equal(takeBundleForPlayer('self-love', voice), null);
});
