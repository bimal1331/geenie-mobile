const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

function setup() {
  let auth = { status: 'ready', session: { userId: 'user-1' } };
  let authListener;
  const requests = [];
  const authStore = {
    getState: () => auth,
    subscribe: (listener) => { authListener = listener; },
  };
  const file = path.resolve(__dirname, '../src/features/bundles/store/bundle-detail-store.ts');
  const compiled = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = new Module(file, module);
  loaded.filename = file;
  loaded.paths = Module._nodeModulePaths(path.dirname(file));
  loaded.require = (name) => {
    if (name === '@/features/auth/store/auth-store') return { useAuthStore: authStore };
    if (name === '@/features/bundles/services/bundle-service') {
      return { getBundleDetail: (slug) => new Promise((resolve) => requests.push({ slug, resolve })) };
    }
    return require(name);
  };
  loaded._compile(compiled, file);

  return {
    ...loaded.exports,
    requests,
    switchUser(userId) {
      auth = { status: 'ready', session: userId ? { userId } : null };
      authListener(auth);
    },
  };
}

const voice = { languageCode: 'en', variantKey: 'default', providerVoiceId: 'voice-1' };

test('bundle data is shared, concurrent loads are deduplicated, and voices are separate', async () => {
  const store = setup();
  const first = store.loadBundleDetail('bundle', voice);
  const second = store.loadBundleDetail('bundle', voice);
  assert.equal(store.requests.length, 1);
  store.requests[0].resolve({ slug: 'bundle', isSaved: false });
  assert.equal(await first, await second);
  await store.loadBundleDetail('bundle', voice);
  assert.equal(store.requests.length, 1);

  const otherVoice = store.loadBundleDetail('bundle', { ...voice, providerVoiceId: 'voice-2' });
  assert.equal(store.requests.length, 2);
  store.requests[1].resolve({ slug: 'bundle' });
  await otherVoice;
});

test('an account change clears the cache and rejects an older response', async () => {
  const store = setup();
  const oldRequest = store.loadBundleDetail('bundle', voice);
  store.switchUser('user-2');
  const newRequest = store.loadBundleDetail('bundle', voice);
  store.requests[0].resolve({ slug: 'bundle', isLocked: false });
  await assert.rejects(oldRequest, /account changed/);
  store.requests[1].resolve({ slug: 'bundle', isLocked: true });
  assert.equal((await newRequest).isLocked, true);
  assert.equal(Object.keys(store.useBundleDetailStore.getState().entries).length, 1);
});

test('saving a bundle cannot be undone by an older in-flight response', async () => {
  const store = setup();
  const pending = store.loadBundleDetail('bundle', voice);
  store.updateCachedBundleSaved('bundle', true);
  store.requests[0].resolve({ slug: 'bundle', isSaved: false });
  assert.equal((await pending).isSaved, true);

  const refreshed = store.loadBundleDetail('bundle', voice, { refresh: true });
  store.requests[1].resolve({ slug: 'bundle', isSaved: false });
  assert.equal((await refreshed).isSaved, false);
});
