/* THE ROOM REMEMBERS — Studio self-test (studio.html?selftest=1), driven by tools/rr.py --studio-test.
   Builds a small fake music folder in memory, then checks indexing, search, the stereo-master
   positions, stem assignment and sync, relinking and the export file list. */
(function () {
  'use strict';
  const RR = window.RR;
  const steps = [];
  const add = (step, passed, detail) => { steps.push({ step, passed: !!passed, detail }); console.log('[studio-test]', step, passed, detail); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms) => { const t0 = performance.now(); while (performance.now() - t0 < ms) { if (fn()) return true; await sleep(40); } return false; };

  function wavFile(name, seconds, freq, lead) {
    const ctx = RR.studio.engine.ensure();
    const sr = 22050;
    const b = ctx.createBuffer(2, Math.round(seconds * sr), sr);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        d[i] = t < (lead || 0) ? 0 : 0.3 * Math.sin(2 * Math.PI * freq * (c ? 1.002 : 1) * t) * (0.6 + 0.4 * Math.sin(t * 3));
      }
    }
    const blob = RR.encodeWav(b, 0, seconds);
    return new File([blob], name.split('/').pop(), { type: 'audio/wav', lastModified: 1700000000000 });
  }

  async function run() {
    const ST = RR.studio;
    await until(() => ST.S.draft && ST.engine.duration > 0 && !ST.S.building, 20000);
    ST.engine.setMuted(true);
    // a pretend music folder with several songs and one Logic session
    const lib = [
      ['Music/Album A/01 Morning Line.wav', 24, 220], ['Music/Album A/02 Low Window.wav', 22, 247],
      ['Music/Album B/01 Paper Rooms.wav', 26, 262], ['Music/Album B/02 Copper.wav', 20, 294],
      ['Music/Singles/Late Afternoon.wav', 28, 330], ['Music/Singles/Tin Roof.wav', 21, 349],
      ['Music/Session 7/voice-stem.wav', 30, 392, 0.75], ['Music/Session 7/drone-stem.wav', 29.5, 147]
    ];
    const files = lib.map(([p, s, f, lead]) => ({ file: wavFile(p, s, f, lead), path: p }));
    ST.S.catalog = [];
    const decodedBefore = Array.from(ST.S.buffers.keys()).filter((k) => !k.startsWith('demo:')).length;
    ST.addFiles(files);
    add('index', ST.S.catalog.length === 8 && decodedBefore === 0 && Array.from(ST.S.buffers.keys()).filter((k) => !k.startsWith('demo:')).length === 0,
      'indexed ' + ST.S.catalog.length + ' files by name; decoded none of them yet');

    ST.S.query = 'session 7';
    ST.renderLibrary();
    const hits = document.querySelectorAll('#lib-list li').length;
    ST.S.query = 'copper';
    ST.renderLibrary();
    const hits2 = document.querySelectorAll('#lib-list li').length;
    ST.S.query = '';
    ST.renderLibrary();
    add('search', hits === 2 && hits2 === 1, '“session 7” found ' + hits + ' files, “copper” found ' + hits2);

    // ---- stereo master: one song, four listening positions
    const song = ST.S.catalog.find((e) => /Late Afternoon/.test(e.name));
    await ST.useAsMaster(song);
    await until(() => !ST.S.building, 15000);
    const d = ST.S.draft;
    const decoded = Array.from(ST.S.buffers.keys()).filter((k) => !k.startsWith('demo:'));
    const ws = d.master.positions.map((p) => { const m = RR.computeMix(d, p); return m.weights[m.positions.indexOf(p.id)]; });
    const matches = d.master.positions.map((p) => p.match || 1);
    add('master', d.mode === 'master' && Math.abs(ST.engine.duration - 28) < 0.05 && decoded.length === 1 && ws.every((w) => w > 0.9) && matches.every((m) => m >= 0.25 && m <= 4),
      'built around one song (' + ST.engine.duration.toFixed(2) + ' s), only that file decoded; at each position its own treatment dominates (' + ws.map((w) => w.toFixed(3)).join(', ') + '); level match ' + matches.map((m) => RR.gainToDb(m).toFixed(1) + ' dB').join(', '));
    ST.engine.setBypass(true);
    ST.view.setPos(d.master.positions[1]);
    await sleep(50);
    const ch = ST.engine.master.chains;
    await ST.engine.unlock();
    ST.engine.applyMix(RR.computeMix(d, ST.view.pos), true);
    const bypassOk = ch.chair.gain.gain.__last === 1 && ch.window.gain.gain.__last === 0 && ch.amp.gain.gain.__last === 0 && ch.table.gain.gain.__last === 0;
    ST.engine.setBypass(false);
    add('bypass', bypassOk, 'bypass at the window plays the untouched chair path only');

    // ---- stems: assign two session files, keep two demo layers
    document.querySelector('[data-mode="stems"]').click();
    await until(() => d.mode === 'stems' && !ST.S.building, 15000);
    const vo = ST.S.catalog.find((e) => e.name === 'voice-stem.wav');
    const dr = ST.S.catalog.find((e) => e.name === 'drone-stem.wav');
    const vi = d.sources.findIndex((s) => s.id === 'voice'), ti = d.sources.findIndex((s) => s.id === 'tone');
    await ST.assignStem(vo, vi);
    await ST.assignStem(dr, ti);
    await until(() => !ST.S.building, 15000);
    const panelText = document.getElementById('sources-panel').textContent;
    const flagged = /shorter than the longest stem/.test(panelText);
    add('stems', d.sources[vi].media.name === 'voice-stem.wav' && Math.abs(d.sources[vi].media.duration - 30) < 0.01 && flagged && ST.engine.tracks.length === 4,
      'assigned voice-stem.wav (' + d.sources[vi].media.duration + ' s, 0.75 s of leading silence kept) and drone-stem.wav; length mismatch against the 105 s demo layers is flagged, nothing stretched');

    // ---- one clock: pause and resume land on the same moment for every stem
    ST.engine.play(10);
    await sleep(700);
    ST.engine.pause();
    const pausedAt = ST.engine.time;
    await sleep(300);
    ST.engine.play();
    await sleep(80);
    const resumed = ST.engine.time;
    const restarted = ST.engine.live.length;
    ST.engine.pause();
    add('clock', restarted === 4 && resumed >= pausedAt - 0.001 && resumed - pausedAt < 0.2, 'paused at ' + pausedAt.toFixed(3) + ' s, resumed at ' + resumed.toFixed(3) + ' s with all ' + restarted + ' stems restarted together from the same offset');

    // ---- relink: browser forgot the files; layout and assignments survive
    const layout = JSON.stringify(d.sources.map((s) => [s.id, s.x, s.y, s.levelDb, s.media && s.media.name]));
    ST.S.catalog.forEach((e) => { e.file = null; });
    ST.S.buffers.clear();
    await ST.rebuildAudio();
    const missingN = ST.S.missing.length;
    const banner = !document.getElementById('relink-banner').classList.contains('hidden');
    ST.addFiles(files);
    await ST.rebuildAudio();
    add('relink', missingN === 2 && banner && ST.S.missing.length === 0 && JSON.stringify(d.sources.map((s) => [s.id, s.x, s.y, s.levelDb, s.media && s.media.name])) === layout,
      missingN + ' files reported missing with a relink banner; after choosing the folder again they relinked by name and size with the layout unchanged');

    // ---- export: exactly the selected media
    d.title = 'Self-test room';
    d.excerpt = null;
    const plan = await ST.planExport();
    const audio = plan.files.filter((f) => f.path.startsWith('audio/')).map((f) => f.path);
    const others = ST.S.catalog.filter((e) => !/stem/.test(e.name)).map((e) => e.name.replace(/\.wav$/, '').toLowerCase());
    const leaked = audio.filter((p) => others.some((o) => p.indexOf(o.replace(/\s+/g, '-')) >= 0));
    const total = plan.files.reduce((a, f) => a + f.size, 0);
    add('export', audio.length === 2 && leaked.length === 0 && plan.files.some((f) => f.path === 'room.json') && plan.files.some((f) => f.path === 'index.html'),
      plan.files.length + ' files, ' + RR.fmtBytes(total) + '; audio included: ' + audio.join(', ') + '; none of the other 6 songs in the folder');
    d.excerpt = { start: 5, end: 15 };
    const plan2 = await ST.planExport();
    const ex = plan2.files.filter((f) => f.path.startsWith('audio/'));
    const expected = 44 + 10 * ST.engine.ctx.sampleRate * 2 * 2; // decoded audio is at the device's sample rate
    add('excerpt', ex.length === 4 && ex.filter((f) => /stem-excerpt/.test(f.path)).every((f) => Math.abs(f.size - expected) < 400),
      'a 0:05–0:15 excerpt exports ' + ex.length + ' WAV files (' + ex.map((f) => RR.fmtBytes(f.size)).join(', ') + ') instead of the full songs');
    d.excerpt = null;
    const zip = await RR.makeZip(plan.files);
    if (/^https?:$/.test(location.protocol)) await fetch('/__export', { method: 'POST', body: zip });
    finish();
  }
  function finish() {
    const out = { version: 1, steps };
    document.title = 'SELFTEST-DONE';
    if (/^https?:$/.test(location.protocol)) fetch('/__selftest', { method: 'POST', body: JSON.stringify(out) }).catch(() => {});
  }
  run().catch((e) => { add('error', false, String((e && e.stack) || e)); finish(); });
})();
