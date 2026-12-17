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
  const file = path.resolve(__dirname, '../src/features/bundles/store/saved-bundles-store.ts');
  const compiled = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = new Module(file, module);
  loaded.filename = file;
  loaded.paths = Module._nodeModulePaths(path.dirname(file));
  loaded.require = (name) => {
    if (name === '@/features/auth/store/auth-store') {
      return { useAuthStore: {
        getState: () => auth,
        subscribe: (listener) => { authListener = listener; },
      } };
    }
    if (name === '@/features/bundles/services/bundle-service') {
      return { listSavedBundles: () => new Promise((resolve) => requests.push({ resolve })) };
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

test('loads once, shares concurrent requests, and reuses even an empty library', async () => {
  const store = setup();
  const first = store.loadSavedBundles('user-1');
  const second = store.loadSavedBundles('user-1');
  assert.equal(store.requests.length, 1);
  store.requests[0].resolve([]);
  await Promise.all([first, second]);
  await store.loadSavedBundles('user-1');
  assert.equal(store.requests.length, 1);
});

test('invalidation waits for a new load and rejects stale in-flight data', async () => {
  const store = setup();
  const oldRequest = store.loadSavedBundles('user-1');
  store.invalidateSavedBundles('user-1');
  assert.equal(store.requests.length, 1);

  const newRequest = store.loadSavedBundles('user-1');
  store.requests[0].resolve([{ id: 'old' }]);
  await oldRequest;
  assert.equal(store.useSavedBundlesStore.getState().isValid, false);
  store.requests[1].resolve([{ id: 'new' }]);
  await newRequest;
  assert.deepEqual(store.useSavedBundlesStore.getState().bundles, [{ id: 'new' }]);
});

test('switching accounts clears the old library and prevents stale responses', async () => {
  const store = setup();
  const oldRequest = store.loadSavedBundles('user-1');
  store.switchUser('user-2');
  const newRequest = store.loadSavedBundles('user-2');
  store.requests[0].resolve([{ id: 'private-to-user-1' }]);
  await oldRequest;
  assert.deepEqual(store.useSavedBundlesStore.getState().bundles, []);
  store.requests[1].resolve([{ id: 'user-2-bundle' }]);
  await newRequest;
  assert.deepEqual(store.useSavedBundlesStore.getState().bundles, [{ id: 'user-2-bundle' }]);
  store.switchUser(null);
  assert.deepEqual(store.useSavedBundlesStore.getState().bundles, []);
});
