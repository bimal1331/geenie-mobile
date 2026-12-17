const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function makeCoordinator(getAudioUrl) {
  const events = [];
  const player = {
    sessionRevision: 1,
    currentIndex: 0,
    isPlaying: true,
    isInAffirmationGap: false,
    syncPlaybackSnapshot: (update) => Object.assign(player, update),
    setGapActive: (value) => { player.isInAffirmationGap = value; },
  };
  class VoiceEngine {
    async loadTrack(item) { events.push(['load', item.affirmationId]); }
    async play() { events.push(['play']); }
    pause() { events.push(['pause']); }
    async clearTrack() {}
    destroy() {}
  }
  class MusicEngine { destroy() {} }
  const mocks = {
    'expo-audio': { setAudioModeAsync: async () => {} },
    '@/features/bundles/services/bundle-service': {
      getBundleAudioBatch: async (slug, ids) => {
        const url = await getAudioUrl(slug, ids[0]);
        return { expiresIn: 3600, urls: ids.map((assetId) => ({ assetId, audioUrl: url })) };
      },
    },
    '@/features/music/services/music-service': {},
    '@/features/player/audio/engines/background-music-engine': { BackgroundMusicEngine: MusicEngine },
    '@/features/player/audio/engines/voice-track-engine': { VoiceTrackEngine: VoiceEngine },
    '@/features/player/audio/helpers': { createQueueSignature: (queue) => JSON.stringify(queue) },
    '@/features/player/services/continue-listening-service': {},
    '@/features/player/services/bundle-play-service': {},
    '@/features/player/store/player-store': { usePlayerStore: { getState: () => player } },
  };
  const file = path.resolve(__dirname, '../src/features/player/audio/player-audio-coordinator.ts');
  const source = readFileSync(file, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = new Module(file, module);
  loaded.filename = file;
  loaded.paths = Module._nodeModulePaths(path.dirname(file));
  loaded.require = (name) => name in mocks ? mocks[name] : require(name);
  loaded._compile(compiled, file);

  const session = {
    sessionRevision: 1,
    activeBundleSlug: 'bundle',
    bundleTitle: 'Bundle',
    bundleCoverImageUrl: null,
    currentIndex: 0,
    isPlaying: true,
    queue: [
      { affirmationId: 'first', audioAssetId: 'asset-1', audioUrl: 'old-1' },
      { affirmationId: 'second', audioAssetId: 'asset-2', audioUrl: 'old-2' },
    ],
  };

  player.queue = session.queue;

  return { coordinator: new loaded.exports.PlayerAudioCoordinator(), events, player, session };
}

test('repeated session updates share a pending track load', async () => {
  const request = deferred();
  let requests = 0;
  const { coordinator, events, session } = makeCoordinator(() => {
    requests += 1;
    return request.promise;
  });

  coordinator.syncSession(session);
  coordinator.syncSession(session);
  assert.equal(requests, 1);

  request.resolve('signed-url');
  await new Promise(setImmediate);
  assert.deepEqual(events, [['load', 'first'], ['play']]);
});

test('advancing within a batch reuses the URLs already received', async () => {
  const requested = [];
  const { coordinator, events, session } = makeCoordinator((slug, asset) => {
    requested.push(asset);
    return Promise.resolve('signed-url');
  });

  coordinator.syncSession(session);
  await new Promise(setImmediate);
  coordinator.goToNext();
  coordinator.syncSession({ ...session, currentIndex: 1 });
  assert.deepEqual(requested, ['asset-1']);
  await new Promise(setImmediate);
  assert.deepEqual(events, [['load', 'first'], ['play'], ['load', 'second'], ['play']]);
});

test('eleven affirmations require two batches and reusing an unexpired URL needs no request', async () => {
  const batches = [];
  const { session } = makeCoordinator(() => Promise.resolve('signed-url'));
  for (let index = 2; index < 11; index += 1) {
    session.queue.push({ affirmationId: `item-${index}`, audioAssetId: `asset-${index + 1}`, audioUrl: null });
  }

  // The mock records each call's first asset; the second request must start at item 11.
  const actual = makeCoordinator((slug, firstAsset) => {
    batches.push(firstAsset);
    return Promise.resolve('signed-url');
  });
  actual.session.queue = session.queue;
  actual.player.queue = session.queue;
  actual.coordinator.syncSession(actual.session);
  await new Promise(setImmediate);

  actual.player.currentIndex = 10;
  actual.coordinator.syncSession({ ...actual.session, currentIndex: 10 });
  await new Promise(setImmediate);
  assert.deepEqual(batches, ['asset-1', 'asset-11']);

  actual.player.currentIndex = 0;
  actual.coordinator.syncSession(actual.session);
  await new Promise(setImmediate);
  assert.deepEqual(batches, ['asset-1', 'asset-11']);
});

test('replaying after a batch expires requests a fresh batch', async (t) => {
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  let requests = 0;
  const { coordinator, player, session } = makeCoordinator(() => {
    requests += 1;
    return Promise.resolve('signed-url');
  });

  coordinator.syncSession(session);
  await new Promise(setImmediate);
  coordinator.goToNext();
  await new Promise(setImmediate);
  assert.equal(requests, 1);

  now += 3_600_000;
  player.currentIndex = 0;
  coordinator.syncSession(session);
  await new Promise(setImmediate);
  assert.equal(requests, 2);
});

test('pause and skip while a URL is loading do not start stale audio', async () => {
  const first = deferred();
  const second = deferred();
  const { coordinator, events, player, session } = makeCoordinator((slug, asset) =>
    asset === 'asset-1' ? first.promise : second.promise,
  );

  coordinator.syncSession(session);
  player.currentIndex = 1;
  coordinator.syncSession({ ...session, currentIndex: 1 });
  first.resolve('stale-url');
  await new Promise(setImmediate);
  assert.deepEqual(events, []);

  player.isPlaying = false;
  second.resolve('fresh-url');
  await new Promise(setImmediate);
  assert.deepEqual(events, [['load', 'second'], ['pause']]);
});
