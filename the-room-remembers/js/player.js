/* THE ROOM REMEMBERS — the public room: enter, walk, record a walk, replay, share. */
(function () {
  'use strict';
  const RR = window.RR;
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const isTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

  const state = {
    room: null,
    version: '',
    mode: 'loading', // loading | ready | explore | countdown | record | review | replay
    entered: false,
    take: null,
    takeCount: 0,
    replayWalk: null,
    pendingWalk: null,
    missing: [],
    recLimit: RR.MECH.recordLimit,
    countdownTimer: null,
    lastNear: '',
    hintTimer: null,
    hintStage: 0,
    showRoute: true,
    lastTakeReason: ''
  };
  const engine = new RR.Engine();
  const view = new RR.RoomView($('room-canvas'), { fitCanvas: true, onWalk: () => onUserWalk() });
  const recorder = new RR.Walks.Recorder();
  RR.player = { state, engine, view, recorder, api: {} };

  /* ---------------- loading ---------------- */
  async function loadManifest() {
    let room = null;
    if (/^https?:$/.test(location.protocol)) {
      try {
        const r = await fetch('room.json', { cache: 'no-cache' });
        if (r.ok) room = await r.json();
      } catch (e) { /* fall back to room.js */ }
    }
    if (!room && window.RR_ROOM) room = JSON.parse(JSON.stringify(window.RR_ROOM));
    if (!room) throw new Error('No room.json was found next to this page.');
    return room;
  }
  function loadImage(src) {
    return new Promise((resolve) => {
      if (!src) return resolve(null);
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }
  async function fetchAudio(media) {
    const r = await fetch(media.src);
    if (!r.ok) throw new Error(r.status + ' ' + r.statusText);
    return RR.decodeAudio(engine, await r.arrayBuffer());
  }

  async function init() {
    setEnter('Preparing the room…', true);
    let room;
    try {
      room = await loadManifest();
    } catch (e) {
      setEnter('This room could not be opened', true);
      $('enter-note').textContent = e.message;
      return;
    }
    state.room = room;
    state.version = RR.roomVersion(room);
    applyText(room);
    const art = room.artwork && room.artwork.room;
    const img = await loadImage(art && art.src);
    if (img && art && !art.width) { art.width = img.naturalWidth; art.height = img.naturalHeight; }
    document.documentElement.style.setProperty('--ar', art && art.width ? (art.width / art.height).toFixed(4) : '1.6');
    view.setRoom(room, img);
    view.setPos(room.start || { x: 0.5, y: 0.8 });
    buildGoto();
    applyPrefs();
    requestAnimationFrame(frame);

    // a shared walk in the address?
    if (RR.isPublicLocation()) $('btn-share').classList.remove('hidden');
    const m = location.hash.match(/[#&]walk=([^&]+)/);
    if (m) {
      try {
        const w = await RR.Walks.decodeLink(decodeURIComponent(m[1]));
        state.pendingWalk = w;
      } catch (e) {
        state.linkError = 'This walk link is incomplete. You can still enter the room.';
      }
    }

    try {
      await prepareAudio((p) => setEnter('Tuning the room… ' + Math.round(p * 100) + '%', true));
    } catch (e) {
      console.error(e);
      setEnter('The sound could not be prepared', true);
      $('enter-note').textContent = e.message;
      return;
    }
    $('t-dur').textContent = RR.fmtTime(engine.duration);
    state.mode = 'ready';
    if (state.pendingWalk) {
      const w = state.pendingWalk;
      if (w.room.version !== state.version) {
        setEnter('Enter room', false);
        $('enter-note').innerHTML = '<span class="warn">A walk was shared with you, but it was recorded in a different version of this room (' + RR.escape(w.room.version) + ', this room is ' + RR.escape(state.version) + '). It will not be played against different music. </span><button type="button" id="btn-mismatch-play" class="ghost">Play it anyway</button>';
        $('btn-mismatch-play').onclick = () => { w._acceptMismatch = true; enter(); };
        state.pendingWalk = null;
        state._mismatchWalk = w;
      } else {
        setEnter('Play the shared walk', false);
        $('enter-note').textContent = '“' + w.name + '” · ' + RR.fmtTime(w.duration) + ' — a walk recorded in this room. Tap Play to hear it.';
      }
    } else {
      setEnter('Enter room', false);
      $('enter-note').textContent = state.missing.length ? 'Some sounds are missing. The rest will play.' : state.linkError || '';
    }
    $('btn-play').disabled = false;
    if (params.has('selftest')) loadScript('js/selftest.js');
  }

  async function prepareAudio(onProgress) {
    const room = state.room;
    engine.ensure();
    state.missing = [];
    if (room.mode === 'master') {
      const media = room.master && room.master.media;
      if (!media || !media.src) throw new Error('This room has no recording assigned yet.');
      let buf;
      try { buf = await fetchAudio(media); } catch (e) { throw new Error('The recording “' + (media.name || media.src) + '” is missing (' + e.message + ').'); }
      engine.setMaster(buf, room.master.positions);
      const match = await RR.matchMasterLevels(buf, room.master.positions);
      room.master.positions.forEach((p) => { if (p.match) match[p.id] = p.match; });
      engine.setMatch(match);
      return;
    }
    const sources = room.sources || [];
    const needsDemo = sources.some((s) => s.media && s.media.demo);
    const demo = needsDemo ? await RR.Demo.render(onProgress) : null;
    const list = [];
    for (const s of sources) {
      try {
        let buffer;
        if (s.media && s.media.demo) buffer = engine.bufferFromFloat(demo[s.media.demo], RR.Demo.sampleRate);
        else if (s.media && s.media.src) buffer = await fetchAudio(s.media);
        else throw new Error('no file assigned');
        list.push({ id: s.id, buffer });
      } catch (e) {
        s._missing = true;
        state.missing.push((s.media && (s.media.name || s.media.src)) || s.name);
        list.push({ id: s.id, buffer: null });
      }
    }
    if (list.every((l) => !l.buffer)) throw new Error('None of this room\'s sound files could be found.');
    engine.setStems(list);
    if (state.missing.length) status('Missing audio: ' + state.missing.join(', ') + '. The room plays without ' + (state.missing.length > 1 ? 'them' : 'it') + '.', true);
  }

  function applyText(room) {
    document.title = (room.title || 'The Room Remembers') + (room.artist ? ' — ' + room.artist : '');
    $('room-title').textContent = room.title || 'The Room Remembers';
    $('enter-title').textContent = room.title || 'The Room Remembers';
    $('room-byline').textContent = [room.artist, room.release].filter(Boolean).join(' · ');
    if (room.intro) $('enter').querySelector('.lead').textContent = room.intro;
  }
  function setEnter(label, disabled) {
    const b = $('btn-enter');
    b.textContent = label;
    b.disabled = !!disabled;
  }
  function loadScript(src) { const s = document.createElement('script'); s.src = src; document.body.appendChild(s); }

  /* ---------------- entering and modes ---------------- */
  async function enter() {
    if (state.mode !== 'ready' || state.entering) return;
    state.entering = true;
    try {
      if (!await engine.unlock()) throw new Error('Audio is paused');
    } catch (e) {
      $('enter-note').textContent = 'Allow audio in your browser and tap again to start.';
      return;
    } finally { state.entering = false; }
    $('app').classList.remove('waiting');
    $('enter').classList.add('hidden');
    state.entered = true;
    const w = state.pendingWalk || (state._mismatchWalk && state._mismatchWalk._acceptMismatch ? state._mismatchWalk : null);
    state.pendingWalk = null;
    state._mismatchWalk = null;
    if (w) { startReplay(w); return; }
    setMode('explore');
    engine.applyMix(RR.computeMix(state.room, view.pos), true);
    engine.play(0);
    hint((isTouch ? 'Tap' : 'Click') + ' the floor or choose an object to move closer to its sound.', 0);
    $('room-canvas').focus({ preventScroll: true });
  }

  function setMode(mode) {
    state.mode = mode;
    $('btn-explore').setAttribute('aria-pressed', String(mode === 'explore' || mode === 'review'));
    $('btn-replay').setAttribute('aria-pressed', String(mode === 'replay'));
    const rec = $('btn-record');
    const recording = mode === 'record' || mode === 'countdown';
    rec.classList.toggle('recording', recording);
    rec.setAttribute('aria-pressed', String(recording));
    rec.textContent = recording ? 'Stop' : 'Record a walk';
    $('rec-badge').classList.toggle('hidden', !(mode === 'record' || mode === 'replay'));
    $('rec-badge').classList.toggle('replay', mode === 'replay');
    $('take-panel').classList.toggle('hidden', mode !== 'review');
    if (mode === 'record' || mode === 'countdown' || mode === 'replay') $('walks-panel').classList.add('hidden');
    if (mode !== 'replay' && mode !== 'review') { view.trace = null; view.traceUpTo = null; }
  }

  function togglePlay() {
    if (!state.entered) return enter();
    if (state.mode === 'countdown') return;
    if (engine.playing) {
      engine.pause();
      if (state.mode === 'record') status('Paused. The take is paused too; press play to carry on.');
      else status('Paused.');
    } else {
      if (state.mode === 'review') setMode('explore');
      engine.unlock().then(() => {
        engine.play(engine.time >= engine.duration - 0.05 ? 0 : engine.pausedAt);
        status('');
      });
    }
  }

  /* ---------------- recording a walk ---------------- */
  function startRecording() {
    if (!state.entered || state.mode === 'loading') return;
    clearTimeout(state.countdownTimer);
    engine.stop();
    state.replayWalk = null;
    setMode('countdown');
    $('hint').classList.add('hidden');
    state.hintStage = 1;
    status('Choose your starting spot. Only your path is recorded.');
    const el = $('countdown');
    el.classList.remove('hidden');
    let n = RR.MECH.countdown;
    const tick = () => {
      if (state.mode !== 'countdown') return;
      if (n === 0) {
        el.classList.add('hidden');
        beginTake();
        return;
      }
      $('countdown-n').textContent = n;
      el.classList.remove('pulse'); void el.offsetWidth; if (!view.reducedMotion) el.classList.add('pulse');
      n--;
      state.countdownTimer = setTimeout(tick, RR.MECH.countdownBeat * 1000);
    };
    tick();
  }
  function cancelCountdown() {
    clearTimeout(state.countdownTimer);
    $('countdown').classList.add('hidden');
    setMode('explore');
    status('Recording cancelled.');
  }
  function beginTake() {
    state.recLimit = Math.min(RR.MECH.recordLimit, engine.duration);
    $('rec-limit').textContent = RR.fmtTime(state.recLimit);
    recorder.begin(view.pos);
    engine.applyMix(RR.computeMix(state.room, view.pos), true);
    engine.play(0);
    setMode('record');
    status('Recording. Walk, pause, or press Stop. The take ends by itself at ' + RR.fmtTime(state.recLimit) + '.');
  }
  function finishTake(reason) {
    if (state.mode !== 'record') return;
    const t = Math.min(engine.time, state.recLimit);
    const take = recorder.finish(t, view.pos);
    engine.pause();
    state.takeCount++;
    const walk = RR.Walks.makeWalk(take, state.room, 'Walk ' + (RR.walkStore.list(state.room.id).length + state.takeCount));
    walk.saved = false;
    state.take = walk;
    state.lastTakeReason = reason;
    setMode('review');
    view.trace = state.showRoute ? walk.points : null;
    view.traceUpTo = null;
    $('take-title').textContent = 'Take ' + state.takeCount;
    const why = reason === 'limit' ? 'stopped at the ' + RR.fmtTime(RR.MECH.recordLimit) + ' limit' : reason === 'end' ? 'the song ended' : 'you stopped it';
    $('take-info').textContent = RR.fmtTime(walk.duration) + ' · ' + why;
    $('take-name').value = walk.name;
    $('share-box').classList.add('hidden');
    $('take-name').readOnly = false;
    $('take-save').textContent = 'Save & share';
    $('take-save').disabled = false;
    status('Take finished. Replay it, save it, or record another and make a different choice.');
    announce('Take finished, ' + RR.fmtTime(walk.duration) + '.');
  }

  /* ---------------- replay ---------------- */
  function startReplay(walk) {
    if (!walk) return;
    if (walk.room.version !== state.version && !walk._acceptMismatch) {
      confirmBox('This walk belongs to a different version of the room',
        '<p>It was recorded in room version <b>' + RR.escape(walk.room.version) + '</b>' + (walk.room.title ? ' of “' + RR.escape(walk.room.title) + '”' : '') + '. This room is version <b>' + RR.escape(state.version) + '</b>. The music or layout has changed, so the walk would not sound the way it was made.</p><p class="muted small">To hear it as intended, open it in the matching room.</p>',
        'Play anyway', () => { walk._acceptMismatch = true; startReplay(walk); });
      return;
    }
    clearTimeout(state.countdownTimer);
    $('countdown').classList.add('hidden');
    engine.stop();
    view.stopWalking();
    view.pos = { x: walk.points[0][1], y: walk.points[0][2] };
    state.replayWalk = walk;
    setMode('replay');
    view.trace = state.showRoute ? walk.points : null;
    view.traceUpTo = 0;
    $('rec-limit').textContent = RR.fmtTime(walk.duration);
    engine.applyMix(RR.computeMix(state.room, view.pos), true);
    engine.play(0);
    status('Replaying “' + walk.name + '”. Press Explore to take over from here.');
  }
  function endReplay(handOver) {
    const w = state.replayWalk;
    state.replayWalk = null;
    if (handOver) {
      setMode('explore');
      status('You have taken over the walk.');
      return;
    }
    engine.pause();
    if (w && state.take && w.id === state.take.id) {
      setMode('review');
      view.trace = state.showRoute ? w.points : null;
    } else {
      setMode('explore');
      view.trace = state.showRoute && w ? w.points : null;
    }
    view.traceUpTo = null;
    status('Replay finished. Record another to make a different choice.');
  }

  /* ---------------- saving, walks list, sharing ---------------- */
  function saveTake() {
    const w = state.take;
    if (!w) return;
    w.name = ($('take-name').value || '').trim() || w.name;
    const copy = Object.assign({}, w);
    delete copy.saved; delete copy._acceptMismatch;
    // Some browsers deny storage to embedded games. Keep the route shareable.
    try {
      RR.walkStore.save(state.room.id, copy);
      w.saved = true;
    } catch (e) { w.saved = false; }
    $('take-save').textContent = w.saved ? 'Saved' : 'Retry save';
    $('take-save').disabled = w.saved;
    $('take-name').readOnly = w.saved;
    renderShare(w, $('share-box'));
    status(w.saved ? 'Walk saved in this browser.' : 'Browser storage unavailable. Keep your walk using the link or file below.', !w.saved);
  }
  function renderWalks() {
    const ul = $('walks-list');
    ul.innerHTML = '';
    const items = [];
    if (state.take && !state.take.saved) items.push(Object.assign({ _unsaved: true }, state.take));
    RR.walkStore.list(state.room.id).forEach((w) => items.push(w));
    if (!items.length) {
      ul.innerHTML = '<li class="muted">No walks yet. Press “Record a walk” to make one.</li>';
      return;
    }
    items.forEach((w) => {
      const li = document.createElement('li');
      const mismatch = w.room.version !== state.version;
      li.innerHTML = '<span class="name"><strong>' + RR.escape(w.name) + '</strong> <span class="muted">' + RR.fmtTime(w.duration) + (w._unsaved ? ' · not saved' : '') + (mismatch ? ' · <span class="warn">other room version</span>' : '') + '</span></span>';
      const b = (label, fn) => { const x = document.createElement('button'); x.type = 'button'; x.textContent = label; x.onclick = fn; li.appendChild(x); };
      b('Replay', () => { $('walks-panel').classList.add('hidden'); startReplay(w._unsaved ? state.take : w); });
      b('Share', () => shareDialog(w));
      if (!w._unsaved) {
        b('Download', () => RR.download(RR.Walks.fileName(w), RR.Walks.toFile(stripWalk(w)), 'application/json'));
        b('Delete', () => confirmBox('Delete this walk?', '<p>' + RR.escape(w.name) + '</p>', 'Delete', () => {
          try { RR.walkStore.remove(state.room.id, w.id); renderWalks(); }
          catch (e) { status('Your browser blocked the change. Please try again.', true); }
        }));
      }
      ul.appendChild(li);
    });
  }
  function stripWalk(w) { const c = Object.assign({}, w); delete c._unsaved; delete c.saved; delete c._acceptMismatch; return c; }

  async function renderShare(w, box) {
    box.classList.remove('hidden');
    const dl = '<button type="button" class="dl-walk">Download walk file</button>';
    const needRoom = '<p class="muted small">A walk file contains your path. Open it in this room under Replay.</p>';
    if (!RR.isPublicLocation()) {
      box.innerHTML = '<p>Share links become available once this room is hosted at a public web address. Right now it is running at <b>' + RR.escape(location.host || 'a file on this computer') + '</b>, which other people cannot open.</p>' + dl + needRoom;
    } else {
      let code = '';
      try { code = await RR.Walks.encodeLink(stripWalk(w)); } catch (e) { code = ''; }
      const url = location.origin + location.pathname + '#walk=' + code;
      if (!code || url.length > RR.MECH.linkMaxChars) {
        box.innerHTML = '<p>This walk is too detailed for a tidy link (' + url.length + ' characters). Download the walk file and send it together with the room\'s address.</p>' + dl + needRoom;
      } else {
        box.innerHTML = '<p>Send this link to replay your walk.</p><input type="text" aria-label="Walk link" readonly value="' + RR.escape(url) + '"><button type="button" class="copy-link primary">Copy link</button> ' + dl + needRoom;
        box.querySelector('.copy-link').onclick = async () => {
          try {
            await navigator.clipboard.writeText(url);
            box.querySelector('.copy-link').textContent = 'Copied';
          } catch (e) { box.querySelector('input').select(); box.querySelector('.copy-link').textContent = 'Select and copy above'; }
        };
      }
    }
    if (box === $('share-box') && state.mode === 'review') box.scrollIntoView({ block: 'nearest' });
    box.querySelector('.dl-walk').onclick = () => RR.download(RR.Walks.fileName(w), RR.Walks.toFile(stripWalk(w)), 'application/json');
  }
  function shareDialog(w) {
    const div = document.createElement('div');
    div.className = 'share';
    confirmBox('Share “' + w.name + '”', '', null, null, div);
    renderShare(w, div);
  }

  async function openWalkFile(file) {
    try {
      const w = RR.Walks.validate(JSON.parse(await file.text()));
      $('walks-panel').classList.add('hidden');
      if (!state.entered) { await engine.unlock(); $('enter').classList.add('hidden'); state.entered = true; }
      startReplay(w);
    } catch (e) {
      status('That file could not be opened: ' + e.message, true);
    }
  }

  /* ---------------- dialogs ---------------- */
  function confirmBox(title, html, okLabel, onOk, node) {
    const d = $('dlg-confirm');
    $('confirm-title').textContent = title;
    const body = $('confirm-body');
    body.innerHTML = html;
    if (node) body.appendChild(node);
    $('confirm-ok').textContent = okLabel || 'Close';
    $('confirm-cancel').classList.toggle('hidden', !onOk);
    d.onclose = () => { if (d.returnValue === 'ok' && onOk) onOk(); };
    d.returnValue = '';
    if (d.showModal) d.showModal(); else d.setAttribute('open', '');
  }
  function showCredits() {
    const r = state.room;
    const cover = r.artwork && r.artwork.cover && r.artwork.cover.src ? '<img class="cover" alt="" src="' + RR.escape(r.artwork.cover.src) + '">' : '';
    const rows = [];
    if (r.artist) rows.push(['Artist', r.artist]);
    if (r.release) rows.push(['Project', r.release]);
    (r.credits || []).forEach((c) => rows.push([c.role || '', c.name || '']));
    const demo = r.demoComposition || (r.sources || []).some((s) => s.media && s.media.demo);
    let html = '<div class="credits">' + cover + '<h3>' + RR.escape(r.title || 'The Room Remembers') + '</h3>';
    if (demo) html += '<span class="demo-tag">Demo composition</span>';
    html += '<dl>' + rows.map((x) => '<dt>' + RR.escape(x[0]) + '</dt><dd>' + RR.escape(x[1]) + '</dd>').join('') + '</dl>';
    if (demo) html += '<p class="muted small">Your browser plays four original layers together. Move between the voice, plucked guitar, pencil and tin, and the tone at the window to bring each one forward.</p>';
    if (r.spotifyUrl && /^https:\/\/open\.spotify\.com\//.test(r.spotifyUrl)) html += '<p><a href="' + RR.escape(r.spotifyUrl) + '" target="_blank" rel="noopener">Hear the original on Spotify</a></p>';
    if (r.mode === 'master') html += '<p class="muted small">This room transforms one finished stereo recording: the chair is the original mix; the window, amplifier and worktable each change the whole recording.</p>';
    html += '<p class="ver">Room version ' + RR.escape(state.version) + (r.revision ? ' · revision ' + r.revision : '') + '</p></div>';
    $('credits-body').innerHTML = html;
    $('dlg-credits').showModal();
  }

  /* ---------------- HUD, hints, accessibility ---------------- */
  function buildGoto() {
    const box = $('goto-buttons');
    box.innerHTML = '';
    const room = state.room;
    const items = room.mode === 'master'
      ? room.master.positions.map((p) => ({ label: p.label || p.id, sub: '', spot: { x: p.x, y: p.y } }))
      : room.sources.map((s) => ({ label: s.object || s.name, sub: s.object ? s.name : '', spot: RR.standSpot(room, s) }));
    items.forEach((it) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = RR.escape(it.label) + (it.sub ? '<small>' + RR.escape(it.sub) + '</small>' : '');
      b.setAttribute('aria-label', 'Walk to the ' + it.label + (it.sub ? ' (' + it.sub + ')' : ''));
      b.onclick = () => {
        if (!state.entered) { enter().then(() => view.walkTo(it.spot)); return; }
        if (state.mode === 'replay') endReplay(true);
        view.walkTo(it.spot);
        onUserWalk();
      };
      box.appendChild(b);
    });
  }
  function hint(text, stage, sticky) {
    const h = $('hint');
    clearTimeout(state.hintTimer);
    h.textContent = text;
    h.classList.remove('hidden', 'fade');
    state.hintStage = stage;
    if (!sticky) state.hintTimer = setTimeout(() => h.classList.add('fade'), stage === 0 ? 14000 : 7000);
  }
  function onUserWalk() {
    if (state.mode === 'review') { setMode('explore'); }
    if (state.hintStage === 0 && state.entered) {
      setTimeout(() => {
        if (state.hintStage === 0.5 && state.mode === 'explore') hint('Record a walk to share up to 90 seconds of your path through the music.', 1);
      }, 4500);
      $('hint').classList.add('fade');
      state.hintStage = 0.5;
    }
  }
  function status(text, warn) {
    const s = $('status-line');
    s.textContent = text;
    s.classList.toggle('warn', !!warn);
  }
  function announce(t) { $('live').textContent = t; }

  function updateHud(mix) {
    const t = engine.time;
    $('t-now').textContent = RR.fmtTime(t);
    $('progress-bar').style.width = (engine.duration ? (100 * t) / engine.duration : 0).toFixed(2) + '%';
    if (state.mode === 'record' || state.mode === 'replay') $('rec-time').textContent = RR.fmtTime(t);
    const playing = engine.playing;
    const btn = $('btn-play');
    const want = playing ? 'pause' : 'play';
    if (btn.dataset.state !== want) {
      btn.dataset.state = want;
      btn.innerHTML = '<span class="ico ' + want + '"></span>';
      btn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    }
    // accessible note of what is in focus
    if (mix && mix.mode === 'stems' && !view.walking) {
      let best = null;
      mix.sources.forEach((s, i) => { if (!best || s.focus > best.focus) best = Object.assign({ i }, s); });
      if (best) {
        const src = state.room.sources[best.i];
        const label = (src.object ? src.object + ': ' : '') + src.name;
        if (label !== state.lastNear) { state.lastNear = label; announce('In focus: ' + label); }
      }
    }
  }

  /* ---------------- the frame loop ---------------- */
  let lastT = performance.now();
  function frame(ms) {
    const dt = Math.max(0, (ms - lastT) / 1000);
    lastT = ms;
    const now = ms / 1000;
    if (state.room) {
      const frozen = state.mode === 'replay' || (state.mode === 'record' && !engine.playing) || !state.entered;
      view.inputEnabled = !frozen;
      if (state.mode === 'replay' && state.replayWalk) {
        const t = engine.time;
        const p = RR.Walks.positionAt(state.replayWalk, t);
        if (dt > 0 && engine.playing) {
          const ky = RR.metric(state.room).ky;
          view.vel = { x: (p.x - view.pos.x) / dt, y: ((p.y - view.pos.y) * ky) / dt };
        } else view.vel = { x: 0, y: 0 };
        view.pos = p;
        view.traceUpTo = t;
        if (engine.playing && t >= state.replayWalk.duration - 0.005) endReplay(false);
      } else {
        view.step(dt);
      }
      const mix = RR.computeMix(state.room, view.pos);
      state.lastMix = mix;
      engine.applyMix(mix);
      engine.update();
      if (state.mode === 'record' && engine.playing) {
        recorder.sample(engine.time, view.pos);
        if (engine.time >= state.recLimit - 0.001) finishTake('limit');
      }
      updateHud(mix);
      view.draw(mix, now);
    }
    requestAnimationFrame(frame);
  }

  engine.events.on('ended', () => {
    if (state.mode === 'record') finishTake('end');
    else if (state.mode === 'replay') endReplay(false);
    else if (state.mode === 'explore') engine.play(0); // the room keeps the song going
  });
  engine.events.on('interrupted', (e) => {
    if (!state.entered) return;
    $('resume-at').textContent = RR.fmtTime(e.time);
    $('resume').classList.remove('hidden');
    if (state.mode === 'record') status('The music was interrupted. The take is paused at ' + RR.fmtTime(e.time) + '.');
  });

  /* ---------------- wiring ---------------- */
  $('btn-enter').onclick = enter;
  $('btn-resume').onclick = async () => {
    await engine.unlock();
    $('resume').classList.add('hidden');
    engine.play(engine.pausedAt);
  };
  $('btn-play').onclick = togglePlay;
  $('btn-explore').onclick = () => {
    if (state.mode === 'record') return finishTake('stop');
    if (state.mode === 'countdown') return cancelCountdown();
    if (state.mode === 'replay') return endReplay(true);
    if (state.mode === 'review') { setMode('explore'); if (!engine.playing) engine.play(); }
  };
  $('btn-record').onclick = () => {
    if (!state.entered) return enter().then(() => { if (state.entered) startRecording(); });
    if (state.mode === 'record') return finishTake('stop');
    if (state.mode === 'countdown') return cancelCountdown();
    startRecording();
  };
  $('btn-replay').onclick = () => {
    if (!state.entered) return;
    if (state.mode === 'countdown') cancelCountdown();
    if (state.mode === 'replay') return endReplay(false);
    if (state.mode === 'record') finishTake('stop');
    const p = $('walks-panel');
    if (p.classList.contains('hidden')) { renderWalks(); p.classList.remove('hidden'); } else p.classList.add('hidden');
  };
  $('walks-close').onclick = () => $('walks-panel').classList.add('hidden');
  $('take-replay').onclick = () => { if (state.take) { state.take.name = $('take-name').value.trim() || state.take.name; startReplay(state.take); } };
  $('take-save').onclick = saveTake;
  $('take-another').onclick = startRecording;
  $('walk-file').onchange = (e) => { if (e.target.files[0]) openWalkFile(e.target.files[0]); e.target.value = ''; };
  $('btn-share').onclick = async () => {
    const url = location.origin + location.pathname;
    if (isTouch && navigator.share) {
      try { await navigator.share({ title: document.title, url }); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    const box = document.createElement('div');
    box.className = 'share';
    box.innerHTML = '<input readonly aria-label="Room link"><button type="button" class="primary">Copy room link</button>';
    const input = box.querySelector('input'), copy = box.querySelector('button');
    input.value = url;
    copy.onclick = async () => {
      try { await navigator.clipboard.writeText(url); copy.textContent = 'Copied'; }
      catch (e) { input.select(); copy.textContent = 'Select and copy above'; }
    };
    confirmBox('Share the room', '', null, null, box);
  };
  $('btn-credits').onclick = () => state.room && showCredits();
  $('btn-settings').onclick = () => $('dlg-settings').showModal();

  function applyPrefs() {
    let prefs = {};
    try { prefs = JSON.parse(localStorage.getItem('rr.prefs') || '{}'); } catch (e) { /* */ }
    const sysReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const reduced = prefs.reduced != null ? prefs.reduced : sysReduced;
    $('opt-reduced').checked = reduced;
    $('opt-labels').checked = prefs.labels !== false;
    $('opt-route').checked = prefs.route !== false;
    $('opt-route-inline').checked = prefs.route !== false;
    setPrefs();
  }
  function setPrefs() {
    view.reducedMotion = $('opt-reduced').checked;
    document.body.classList.toggle('reduced', view.reducedMotion);
    view.showLabels = $('opt-labels').checked;
    state.showRoute = $('opt-route').checked;
    if (!state.showRoute) view.trace = null;
    else if (state.replayWalk) view.trace = state.replayWalk.points;
    try { localStorage.setItem('rr.prefs', JSON.stringify({ reduced: view.reducedMotion, labels: view.showLabels, route: state.showRoute })); } catch (e) { /* */ }
  }
  ['opt-reduced', 'opt-labels', 'opt-route'].forEach((id) => { $(id).onchange = () => { if (id === 'opt-route') $('opt-route-inline').checked = $(id).checked; setPrefs(); }; });
  $('opt-route-inline').onchange = () => { $('opt-route').checked = $('opt-route-inline').checked; setPrefs(); };

  const KEYMAP = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', a: 'left', d: 'right', w: 'up', s: 'down', A: 'left', D: 'right', W: 'up', S: 'down' };
  window.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.metaKey || e.ctrlKey || e.altKey) return;
    if (document.querySelector('dialog[open]')) return;
    const k = KEYMAP[e.key];
    if (k) {
      if (!state.entered) return;
      if (state.mode === 'replay') endReplay(true);
      view.keys[k] = true;
      if (state.mode === 'review') setMode('explore');
      onUserWalk();
      e.preventDefault();
      return;
    }
    if (e.key === ' ' && tag !== 'BUTTON') { e.preventDefault(); togglePlay(); }
    else if (e.key === 'r' || e.key === 'R') $('btn-record').click();
    else if (e.key === 'Escape') { if (state.mode === 'record' || state.mode === 'countdown' || state.mode === 'replay') $('btn-explore').click(); }
  });
  window.addEventListener('keyup', (e) => { const k = KEYMAP[e.key]; if (k) view.keys[k] = false; });
  window.addEventListener('blur', () => { view.keys = { left: false, right: false, up: false, down: false }; });
  window.addEventListener('hashchange', () => { if (/walk=/.test(location.hash)) location.reload(); });

  RR.player.api = { enter, startRecording, finishTake, startReplay, endReplay, saveTake, togglePlay, setMode, renderWalks, status };
  init();
})();
