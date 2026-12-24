/* THE ROOM REMEMBERS — automatic self-test (index.html?selftest=1).
   Plays the room the way a visitor would — enter, walk, record, pause, stop, save, reload,
   replay, share-encode — and measures each step from the room's own state. */
(function () {
  'use strict';
  const RR = window.RR;
  const P = RR.player;
  const steps = [];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const add = (step, passed, detail) => { steps.push({ step, passed: !!passed, detail }); console.log('[selftest]', step, passed, detail); };
  const until = async (fn, ms) => { const t0 = performance.now(); while (performance.now() - t0 < ms) { if (fn()) return true; await sleep(30); } return false; };
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
  const mixOf = (id) => P.state.lastMix.sources.find((s) => s.id === id);
  const fmt = (v) => (Math.round(v * 1000) / 1000).toString();

  function tap(pt) {
    const c = P.view.canvas;
    const b = c.getBoundingClientRect();
    const s = P.view.toScreen(pt);
    const o = { clientX: b.left + s.x, clientY: b.top + s.y, pointerId: 7, bubbles: true, isPrimary: true, pointerType: 'mouse' };
    c.dispatchEvent(new PointerEvent('pointerdown', o));
    c.dispatchEvent(new PointerEvent('pointerup', o));
  }
  const room = () => P.state.room;
  const spot = (id) => RR.standSpot(room(), room().sources.find((s) => s.id === id));

  async function run() {
    const t0 = performance.now();
    P.engine.setMuted(true);
    const ready = await until(() => P.state.mode === 'ready', 20000);
    add('load', ready, ready ? 'room and four demo layers ready in ' + Math.round(performance.now() - t0) + ' ms' : 'room never became ready (mode ' + P.state.mode + ')');
    if (!ready) return finish();

    // ---- enter: a deliberate action starts the sound
    const before = P.engine.playing;
    await P.api.enter();
    P.engine.setMuted(true);
    const a0 = P.engine.time;
    await sleep(1200);
    const a1 = P.engine.time;
    add('enter', !before && P.engine.playing && a1 - a0 > 0.8, 'silent before Enter (' + before + '), song advanced ' + fmt(a1 - a0) + ' s after Enter, ctx ' + (P.engine.ctx && P.engine.ctx.state));

    // ---- move: tap near the window and listen to the focus change
    await frame();
    const startPos = Object.assign({}, P.view.pos);
    const v0 = mixOf('voice').gain, w0 = mixOf('tone').gain;
    tap(spot('tone'));
    await sleep(3200);
    const endPos = P.view.pos;
    const ky = RR.metric(room()).ky;
    const walked = Math.hypot(endPos.x - startPos.x, (endPos.y - startPos.y) * ky);
    const v1 = mixOf('voice').gain, w1 = mixOf('tone').gain;
    add('move', walked > 0.2 && v1 < v0 * 0.6 && w1 > w0 * 2, 'tap-to-walk covered ' + fmt(walked) + ' room widths; voice gain ' + fmt(v0) + '→' + fmt(v1) + ', window tone ' + fmt(w0) + '→' + fmt(w1));

    // keyboard walking
    const kp = Object.assign({}, P.view.pos);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    await sleep(600);
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft' }));
    add('keys', P.view.pos.x < kp.x - 0.05, 'arrow key moved x ' + fmt(kp.x) + '→' + fmt(P.view.pos.x));

    // ---- sync: a far stem keeps advancing on the shared clock
    const sync = P.engine.tracks.every((t) => t.buffer) && P.engine.live.length === P.engine.tracks.length;
    add('sync', sync, P.engine.live.length + ' sources running on one clock, started together at offset ' + fmt(P.engine.playFrom));

    // ---- act: record a walk with a pause in it, stop early
    P.api.startRecording();
    const counted = await until(() => P.state.mode === 'record', 4000);
    P.engine.setMuted(true);
    const startOfTake = Object.assign({}, P.view.pos);
    const marks = [2, 4.5, 7];
    const live = [];
    let paused = null;
    let walkedTo = 0;
    while (P.state.mode === 'record') {
      await frame();
      const t = P.engine.time;
      if (walkedTo === 0 && t > 0.5) { tap(spot('guitar')); walkedTo = 1; }
      if (walkedTo === 1 && t > 3.2 && !paused) {
        P.api.togglePlay();
        const pt = P.engine.time, n = P.recorder.raw.length;
        await sleep(900);
        paused = { dt: P.engine.time - pt, dn: P.recorder.raw.length - n, inputLocked: !P.view.inputEnabled };
        P.api.togglePlay();
        await sleep(100);
        tap(spot('rhythm'));
        walkedTo = 2;
      }
      marks.forEach((m) => { if (t >= m && !live.find((l) => l.m === m)) live.push({ m, t, pos: Object.assign({}, P.view.pos) }); });
      if (t >= 8) P.api.finishTake('stop');
    }
    const take = P.state.take;
    const evenlySpaced = take && take.points.every((p, i) => i === 0 || (p[0] > take.points[i - 1][0] && p[0] - take.points[i - 1][0] <= 0.0501)) && Math.abs(take.points[take.points.length - 1][0] - take.duration) < 1e-3;
    const okTake = counted && take && Math.abs(take.duration - 8) < 0.15 && evenlySpaced &&
      Math.abs(take.points[0][1] - startOfTake.x) < 1e-3 && Math.abs(take.points[0][2] - startOfTake.y) < 1e-3;
    add('record', okTake && paused && paused.dt < 0.05 && paused.dn === 0 && paused.inputLocked,
      'countdown then take of ' + (take ? fmt(take.duration) : '?') + ' s, ' + (take ? take.points.length : 0) + ' route points; during a 0.9 s pause the song moved ' + (paused ? fmt(paused.dt) : '?') + ' s and the recorder added ' + (paused ? paused.dn : '?') + ' points; early Stop worked');

    // ---- save, reload from storage, replay, compare three marked moments
    P.state.take.name = 'Self-test walk';
    document.getElementById('take-name').value = 'Self-test walk';
    P.api.saveTake();
    const stored = RR.walkStore.list(room().id).find((w) => w.id === take.id);
    const reloaded = RR.Walks.validate(JSON.parse(JSON.stringify(stored)));
    P.api.startReplay(reloaded);
    P.engine.setMuted(true);
    const checks = [];
    while (P.state.mode === 'replay') {
      await frame();
      const t = P.engine.time;
      live.forEach((l) => {
        if (t >= l.m && !checks.find((c) => c.m === l.m)) {
          const exp = RR.Walks.positionAt(reloaded, t);
          const got = P.view.pos;
          const mixExp = RR.computeMix(room(), exp);
          const mixGot = P.state.lastMix;
          const mixErr = Math.max(...mixExp.sources.map((s, i) => Math.abs(s.gain - mixGot.sources[i].gain)));
          const posErr = Math.hypot(got.x - exp.x, got.y - exp.y);
          const liveExp = RR.Walks.positionAt(reloaded, l.t);
          const liveErr = Math.hypot(liveExp.x - l.pos.x, liveExp.y - l.pos.y);
          checks.push({ m: l.m, posErr, mixErr, liveErr });
        }
      });
    }
    const replayOk = checks.length === 3 && checks.every((c) => c.posErr < 1e-6 && c.mixErr < 1e-6 && c.liveErr < 0.004);
    add('replay', replayOk, checks.map((c) => 'at ' + c.m + ' s: replay vs saved route ' + c.posErr.toExponential(1) + ', mix diff ' + c.mixErr.toExponential(1) + ', vs live take ' + fmt(c.liveErr)).join('; '));

    // ---- share-link round trip
    const code = await RR.Walks.encodeLink(reloaded);
    const back = await RR.Walks.decodeLink(code);
    let linkErr = 0;
    for (let t = 0; t <= reloaded.duration; t += 0.25) {
      const a = RR.Walks.positionAt(reloaded, t), b = RR.Walks.positionAt(back, t);
      linkErr = Math.max(linkErr, Math.hypot(a.x - b.x, a.y - b.y));
    }
    add('share', back.room.version === P.state.version && linkErr < 0.01 && !RR.isPublicLocation({ protocol: 'http:', hostname: '127.0.0.1' }) && !RR.isPublicLocation({ protocol: 'http:', hostname: '192.168.1.20' }) && RR.isPublicLocation({ protocol: 'https:', hostname: 'rooms.example.org' }),
      'link code ' + code.length + ' chars, largest route error ' + fmt(linkErr) + '; localhost and LAN addresses are never offered as public links');

    // ---- version mismatch is identified, not silently played
    const bad = JSON.parse(JSON.stringify(reloaded));
    bad.room.version = 'deadbeef';
    P.api.startReplay(bad);
    await sleep(100);
    const dlg = document.getElementById('dlg-confirm');
    const flagged = dlg.open && P.state.mode !== 'replay';
    if (dlg.open) dlg.close('cancel');
    add('version', flagged, flagged ? 'a walk from room version deadbeef opened a warning instead of playing' : 'mismatch was not flagged');

    // ---- the 90-second limit (shortened to 3 s here so the test stays quick; same code path)
    const keep = RR.MECH.recordLimit;
    RR.MECH.recordLimit = 3;
    P.api.startRecording();
    await until(() => P.state.mode === 'record', 4000);
    P.engine.setMuted(true);
    await until(() => P.state.mode === 'review', 6000);
    RR.MECH.recordLimit = keep;
    add('limit', P.state.lastTakeReason === 'limit' && Math.abs(P.state.take.duration - 3) < 0.06, 'take ended by itself at ' + fmt(P.state.take.duration) + ' s (reason: ' + P.state.lastTakeReason + '); real limit is ' + keep + ' s');

    // ---- hud
    await sleep(100);
    const vis = (id) => { const e = document.getElementById(id); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    document.getElementById('btn-credits').click();
    await sleep(50);
    const creditsText = document.getElementById('credits-body').textContent;
    document.getElementById('dlg-credits').close();
    const hudOk = vis('room-title') && vis('t-now') && vis('btn-play') && vis('btn-record') && vis('btn-replay') && vis('btn-explore') &&
      document.querySelectorAll('#goto-buttons button').length === 4 && /Demo composition/.test(creditsText) && P.view.showLabels;
    add('hud', hudOk, 'title, song clock ' + document.getElementById('t-now').textContent + '/' + document.getElementById('t-dur').textContent + ', Explore/Record/Replay, 4 walk-to buttons, sound labels on the artwork, credits say “Demo composition”');

    // ---- missing audio is reported and the room still plays
    const expectMissing = Number(new URLSearchParams(location.search).get('expectMissing') || 0);
    add('media', P.state.missing.length === expectMissing && P.engine.duration > 0, P.state.missing.length ? 'missing: ' + P.state.missing.join(', ') + ' — reported, and the room plays without it' : 'all ' + P.engine.tracks.length + ' sound files loaded');

    // ---- the artwork's floor stays clear of the controls
    const st = document.getElementById('stage').getBoundingClientRect();
    const dock = document.querySelector('.dock').getBoundingClientRect();
    add('layout', dock.top >= st.bottom - 1, 'controls start at ' + Math.round(dock.top) + ' px, room ends at ' + Math.round(st.bottom) + ' px (' + window.innerWidth + '×' + window.innerHeight + ')');
    finish();
  }

  function finish() {
    const core = ['move', 'act', 'hud'];
    const by = (n) => steps.find((s) => s.step === n);
    // the three core steps Craft Anything looks for
    const act = by('record') && by('replay') && { step: 'act', passed: by('record').passed && by('replay').passed, detail: 'recorded a walk and replayed it: ' + by('record').detail + ' | ' + by('replay').detail };
    const out = { version: 1, steps: [] };
    out.steps.push(by('move') || { step: 'move', passed: false, detail: 'not reached' });
    out.steps.push(act || { step: 'act', passed: false, detail: 'not reached' });
    out.steps.push(by('hud') || { step: 'hud', passed: false, detail: 'not reached' });
    steps.forEach((s) => { if (core.indexOf(s.step) < 0) out.steps.push(s); });
    const json = JSON.stringify(out, null, 2);
    window.__selftest = out;
    document.title = 'SELFTEST-DONE';
    const pre = document.createElement('pre');
    pre.id = 'selftest-result';
    pre.textContent = json;
    pre.style.display = 'none';
    document.body.appendChild(pre);
    if (/^https?:$/.test(location.protocol)) fetch('/__selftest', { method: 'POST', body: json }).catch(() => {});
  }

  run().catch((e) => { add('error', false, String(e && e.stack || e)); finish(); });
})();
