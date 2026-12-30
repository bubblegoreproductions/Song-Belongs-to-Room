// Run with Node 20+ from the room directory: node --test tools/check-public.cjs
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const room = require('../room.json');

// Exercise the public scripts in isolation without network, audio output or disk storage.
const memory = new Map();
global.window = { addEventListener() {}, CompressionStream, DecompressionStream };
Object.defineProperty(global, 'localStorage', { value: {
  getItem: key => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, value)
} });
require('../room.js');
require('../js/core.js');
require('../js/demo-composition.js');
require('../js/room-view.js');
require('../js/walks.js');
const { RR, RR_ROOM } = window;

test('online and offline rooms use the same four audible, synchronized layers', async () => {
  assert.deepEqual(RR_ROOM, room);
  const buffers = await RR.Demo.render();
  assert.equal(room.sources.length, 4);
  assert.equal(RR.Demo.duration, 105);
  for (const source of room.sources) {
    const data = buffers[source.media.demo];
    assert.equal(data.length, RR.Demo.sampleRate * 105);
    let peak = 0;
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
    assert.ok(peak > 0.01 && peak <= 1, source.name + ' peak ' + peak);
  }
});

function recordWalk() {
  const view = new RR.RoomView({ style: {}, addEventListener() {}, getContext() {} });
  view.setRoom(room);
  view.setPos(room.start);
  const recorder = new RR.Walks.Recorder();
  recorder.begin(view.pos);
  view.walkTo(room.sources.find(s => s.id === 'guitar').stand);
  for (let frame = 1; frame <= 180; frame++) {
    view.step(1 / 60);
    assert.ok(RR.pointInPoly(view.pos, room.floor));
    recorder.sample(frame / 60, view.pos);
  }
  return RR.Walks.makeWalk(recorder.finish(3, view.pos), room, 'Chair → amplifier');
}

test('a recorded walk changes the mix and survives a share link and file round trip', async () => {
  const walk = recordWalk();
  assert.equal(walk.points.length, 3 * RR.MECH.recordRate + 1);
  const link = await RR.Walks.encodeLink(walk);
  const replay = await RR.Walks.decodeLink(link);
  assert.equal(replay.name, walk.name);
  assert.equal(replay.room.version, RR.roomVersion(room));
  assert.equal(replay.duration, 3);
  for (const [time, x, y] of replay.points) {
    const expected = RR.Walks.positionAt(walk, time);
    assert.ok(Math.hypot(expected.x - x, expected.y - y) < 0.001);
  }
  const loudest = t => RR.computeMix(room, RR.Walks.positionAt(replay, t))
    .sources.sort((a, b) => b.gain - a.gain)[0].id;
  assert.equal(loudest(0), 'voice');
  assert.equal(loudest(3), 'guitar');
  assert.deepEqual(RR.Walks.validate(JSON.parse(RR.Walks.toFile(walk))), walk);
});

test('invalid links and missing routes are rejected, and a repeated save updates one walk', async () => {
  const walk = recordWalk();
  await assert.rejects(RR.Walks.decodeLink('r.AQ'));
  assert.throws(() => RR.Walks.validate({ ...walk, points: [] }));
  RR.walkStore.save(room.id, walk);
  const renamed = { ...walk, name: 'Updated' };
  RR.walkStore.save(room.id, renamed);
  assert.deepEqual(RR.walkStore.list(room.id), [renamed]);
});
