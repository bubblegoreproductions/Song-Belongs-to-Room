/* THE ROOM REMEMBERS — Studio (local artist editor).
   Library of your own files (indexed by name first, decoded only when used), stereo-master and
   stem modes, placement on the room image, auditioning, saved versions, relinking and export. */
(function () {
  'use strict';
  const RR = window.RR;
  const $ = (id) => document.getElementById(id);
  const AUDIO_RE = /\.(mp3|wav|wave|m4a|aif|aiff|aifc|flac|ogg|oga|aac)$/i;
  const MAX_STEMS = 4;
  const DEMO_ART = { src: 'media/room-demo.svg', width: 1600, height: 1000, demo: true };

  const S = {
    draft: null,
    catalog: [],
    query: '',
    dirHandle: null,
    buffers: new Map(),
    roomBlob: null,
    coverBlob: null,
    roomURL: null,
    coverURL: null,
    selected: 0,
    tool: 'listen',
    align: false,
    solo: null,
    versions: [],
    missing: [],
    demo: null,
    drag: null,
    building: false
  };
  const engine = new RR.Engine();
  const view = new RR.RoomView($('s-canvas'), {});
  RR.studio = { S, engine, view };

  const clone = (o) => JSON.parse(JSON.stringify(o));
  const mediaId = (m) => (m ? (m.demo ? 'demo:' + m.demo : (m.name || '') + '|' + (m.size || 0)) : '');
  const parseTime = (s) => {
    s = String(s || '').trim();
    if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
    const m = s.match(/^(\d+):(\d{1,2}(?:\.\d+)?)$/);
    return m ? parseInt(m[1], 10) * 60 + parseFloat(m[2]) : NaN;
  };
  const fmtDur = (s) => (s == null || !isFinite(s) ? '–' : RR.fmtTime(s) + '.' + String(Math.round((s % 1) * 1000)).padStart(3, '0'));
  function toast(msg, ms) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(t._h);
    t._h = setTimeout(() => t.classList.add('hidden'), ms || 3800);
  }

  /* ================= persistence ================= */
  let saveTimer = null;
  function saveDraft() {
    clearTimeout(saveTimer);
    $('save-state').textContent = 'Saving…';
    saveTimer = setTimeout(async () => {
      try {
        await RR.idb.set('studio.draft', JSON.stringify(stripInternal(S.draft)));
        $('save-state').textContent = 'Draft saved in this browser';
      } catch (e) { $('save-state').textContent = 'Could not save the draft: ' + e.message; }
      updateVersionInfo();
    }, 350);
  }
  function stripInternal(room) {
    const r = clone(room);
    (r.sources || []).forEach((s) => { delete s._missing; delete s.muted; });
    return r;
  }
  function saveCatalogIndex() {
    const idx = S.catalog.map((e) => ({ id: e.id, name: e.name, path: e.path, size: e.size, lastModified: e.lastModified, type: e.type, tags: e.tags || null }));
    RR.idb.set('studio.catalog', idx).catch(() => {});
  }

  const PREVIEW_ONLY = /[?&]screenshot/.test(location.search); // picture-taking mode: never touches saved drafts
  if (PREVIEW_ONLY) {
    RR.idb = { get: () => Promise.resolve(undefined), set: () => Promise.resolve(), del: () => Promise.resolve(), keys: () => Promise.resolve([]) };
  }
  async function boot() {
    let draft = null;
    try { const s = await RR.idb.get('studio.draft'); if (s) draft = JSON.parse(s); } catch (e) { /* first run */ }
    if (!draft) draft = freshDraft();
    S.draft = draft;
    try { S.versions = (await RR.idb.get('studio.versions')) || []; } catch (e) { S.versions = []; }
    try {
      const idx = (await RR.idb.get('studio.catalog')) || [];
      S.catalog = idx.map((e) => Object.assign({}, e, { file: null }));
    } catch (e) { /* */ }
    try { S.roomBlob = (await RR.idb.get('studio.img.room')) || null; } catch (e) { /* */ }
    try { S.coverBlob = (await RR.idb.get('studio.img.cover')) || null; } catch (e) { /* */ }
    try { S.dirHandle = (await RR.idb.get('studio.dir')) || null; } catch (e) { /* */ }
    if (S.dirHandle && S.dirHandle.queryPermission) {
      try { if ((await S.dirHandle.queryPermission({ mode: 'read' })) === 'granted') await scanHandle(S.dirHandle, true); } catch (e) { /* needs a click */ }
    }
    await applyArtwork();
    fillDetails();
    renderLibrary();
    setTool('listen');
    renderModeButtons();
    view.setPos(S.draft.start || { x: 0.5, y: 0.8 });
    requestAnimationFrame(frame);
    await rebuildAudio();
  }
  function freshDraft() {
    const d = clone(window.RR_ROOM);
    d.id = 'room-' + RR.uid();
    d.revision = 1;
    d.title = 'The Room Remembers';
    return d;
  }

  /* ================= library ================= */
  function addFiles(items) {
    let added = 0;
    const byId = new Map(S.catalog.map((e) => [e.id, e]));
    items.forEach(({ file, path }) => {
      if (!AUDIO_RE.test(file.name)) return;
      const p = path || file.webkitRelativePath || file.name;
      const id = p + '|' + file.size;
      const ex = byId.get(id);
      if (ex) { ex.file = file; ex.lastModified = file.lastModified; }
      else {
        const e = { id, name: file.name, path: p, size: file.size, lastModified: file.lastModified, type: file.type, file, tags: null };
        S.catalog.push(e); byId.set(id, e); added++;
      }
    });
    S.catalog.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
    saveCatalogIndex();
    renderLibrary();
    readTagsInBackground();
    return added;
  }
  async function scanHandle(handle, quiet) {
    const out = [];
    async function walk(dir, prefix) {
      for await (const [name, h] of dir.entries()) {
        if (name.startsWith('.')) continue;
        if (h.kind === 'file' && AUDIO_RE.test(name)) out.push({ file: await h.getFile(), path: prefix + name });
        else if (h.kind === 'directory') await walk(h, prefix + name + '/');
      }
    }
    await walk(handle, handle.name + '/');
    const n = addFiles(out);
    if (!quiet) toast('Indexed ' + out.length + ' audio files from “' + handle.name + '” (' + n + ' new). Nothing was uploaded.');
    await afterLibraryChange();
  }
  async function pickFolder() {
    if (window.showDirectoryPicker) {
      try {
        const h = await window.showDirectoryPicker({ id: 'rr-music', mode: 'read' });
        S.dirHandle = h;
        RR.idb.set('studio.dir', h).catch(() => {});
        await scanHandle(h);
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
    }
    $('in-folder').click();
  }
  async function afterLibraryChange() {
    if (S.missing.length) await rebuildAudio();
  }
  let tagBusy = false;
  async function readTagsInBackground() {
    if (tagBusy) return;
    tagBusy = true;
    let changed = 0;
    for (const e of S.catalog) {
      if (e.tags || !e.file) continue;
      e.tags = /\.mp3$/i.test(e.name) ? await RR.readTags(e.file) : {};
      if (++changed % 25 === 0) renderLibrary();
    }
    tagBusy = false;
    if (changed) { renderLibrary(); saveCatalogIndex(); }
  }
  function usedIds() {
    const d = S.draft, set = new Set();
    if (d.mode === 'master' && d.master.media) set.add(mediaId(d.master.media));
    if (d.mode !== 'master') (d.sources || []).forEach((s) => s.media && set.add(mediaId(s.media)));
    if (d.reference && d.reference.media) set.add(mediaId(d.reference.media));
    return set;
  }
  function renderLibrary() {
    const ul = $('lib-list');
    const q = S.query.toLowerCase().split(/\s+/).filter(Boolean);
    const used = usedIds();
    const hits = S.catalog.filter((e) => {
      if (!q.length) return true;
      const hay = [e.path, e.tags && e.tags.title, e.tags && e.tags.artist, e.tags && e.tags.album, e.tags && e.tags.year].join(' ').toLowerCase();
      return q.every((w) => hay.indexOf(w) >= 0);
    });
    const connected = S.catalog.filter((e) => e.file).length;
    $('lib-count').textContent = S.catalog.length
      ? hits.length + ' of ' + S.catalog.length + ' files' + (connected < S.catalog.length ? ' · ' + (S.catalog.length - connected) + ' need the folder chosen again' : '')
      : 'Choose a folder or some files. Only file names are read at first; a song is decoded only when you use it.';
    ul.innerHTML = '';
    const sel = currentSource();
    hits.slice(0, 300).forEach((e) => {
      const li = document.createElement('li');
      const isUsed = used.has(e.name + '|' + e.size);
      if (isUsed) li.className = 'active';
      const t = e.tags || {};
      const meta = [t.artist, t.title, t.album, t.year].filter(Boolean).join(' · ');
      li.innerHTML = '<div class="fn">' + RR.escape(e.path) + '</div><div class="meta">' + RR.escape(meta) + (meta ? ' · ' : '') + RR.fmtBytes(e.size) + (isUsed ? ' · <b>in this room</b>' : '') + (e.file ? '' : ' · <span class="warn">not connected</span>') + '</div>';
      const acts = document.createElement('div');
      acts.className = 'acts';
      const b = (label, fn, title) => { const x = document.createElement('button'); x.type = 'button'; x.textContent = label; if (title) x.title = title; x.disabled = !e.file; x.onclick = fn; acts.appendChild(x); };
      b('Build around this song', () => useAsMaster(e), 'Stereo master mode: one finished mix, four listening positions');
      if (S.draft.mode !== 'master') {
        if (sel) b('Assign to ' + (sel.name || 'selected sound'), () => assignStem(e, S.selected));
        if ((S.draft.sources || []).length < MAX_STEMS) b('Add as new stem', () => addStem(e));
        b('Set as reference', () => setReference(e), 'A finished master to compare against in the editor; it is never played on top of the stems');
      }
      li.appendChild(acts);
      ul.appendChild(li);
    });
    if (hits.length > 300) { const li = document.createElement('li'); li.className = 'muted'; li.textContent = (hits.length - 300) + ' more — refine the search.'; ul.appendChild(li); }
  }
  function mediaFromEntry(e) {
    return { name: e.name, path: e.path, size: e.size, lastModified: e.lastModified, type: e.type || '' };
  }
  function fileFor(media) {
    if (!media || media.demo) return null;
    const c = S.catalog.filter((e) => e.file && e.name === media.name && e.size === media.size);
    if (!c.length) return null;
    return (c.find((e) => e.path === media.path) || c[0]).file;
  }

  async function useAsMaster(e) {
    const d = S.draft;
    d.mode = 'master';
    d.master = d.master || clone(window.RR_ROOM.master);
    d.master.media = mediaFromEntry(e);
    d.master.positions.forEach((p) => { delete p.match; });
    const t = e.tags || {};
    if (t.title && (!d.title || d.title === 'The Room Remembers')) d.title = t.title;
    if (t.artist && !d.artist) d.artist = t.artist;
    d.demoComposition = false;
    S.selected = 0;
    fillDetails();
    renderModeButtons();
    saveDraft();
    await rebuildAudio();
    toast('“' + e.name + '” is now the room. Walk to hear the four listening positions.');
  }
  async function assignStem(e, i) {
    const s = S.draft.sources[i];
    if (!s) return;
    s.media = mediaFromEntry(e);
    if (/^(Voice|Guitar|Pencil and tin|Window tone|New sound)$/.test(s.name)) s.name = e.name.replace(/\.[^.]+$/, '');
    S.draft.demoComposition = S.draft.sources.some((x) => x.media && x.media.demo);
    saveDraft();
    await rebuildAudio();
  }
  async function addStem(e) {
    const d = S.draft;
    if (d.sources.length >= MAX_STEMS) return toast('A room holds up to ' + MAX_STEMS + ' stems.');
    const spots = [{ x: 0.335, y: 0.7, object: 'Chair' }, { x: 0.728, y: 0.7, object: 'Amplifier' }, { x: 0.375, y: 0.41, object: 'Worktable' }, { x: 0.6625, y: 0.255, object: 'Window' }];
    const free = spots.find((p) => !d.sources.some((s) => Math.abs(s.x - p.x) < 0.02 && Math.abs(s.y - p.y) < 0.02)) || { x: 0.5, y: 0.6, object: 'Room' };
    d.sources.push({ id: 's' + RR.uid().slice(0, 6), name: e ? e.name.replace(/\.[^.]+$/, '') : 'New sound', object: free.object, x: free.x, y: free.y, levelDb: 0, near: 0.07, range: 0.5, farDb: -36, media: e ? mediaFromEntry(e) : null });
    S.selected = d.sources.length - 1;
    saveDraft();
    await rebuildAudio();
  }
  async function setReference(e) {
    S.draft.reference = { media: mediaFromEntry(e) };
    saveDraft();
    await rebuildAudio();
    toast('Reference set. Tick “Hear reference master” to switch between the room and the reference.');
  }

  /* ================= audio ================= */
  async function getBuffer(media) {
    if (!media) return null;
    if (media.demo) {
      if (!S.demo) S.demo = await RR.Demo.render();
      const k = 'demo:' + media.demo;
      if (!S.buffers.has(k)) S.buffers.set(k, engine.bufferFromFloat(S.demo[media.demo], RR.Demo.sampleRate));
      media.duration = Math.round(RR.Demo.duration * 1000) / 1000;
      return S.buffers.get(k);
    }
    const k = mediaId(media);
    if (S.buffers.has(k)) return S.buffers.get(k);
    const f = fileFor(media);
    if (!f) return null;
    const buf = await RR.decodeAudio(engine, f);
    media.duration = Math.round(buf.duration * 1000) / 1000;
    S.buffers.set(k, buf);
    // keep only what the active room uses
    const used = usedIds();
    for (const key of Array.from(S.buffers.keys())) if (!key.startsWith('demo:') && !used.has(key)) S.buffers.delete(key);
    return buf;
  }
  async function rebuildAudio() {
    if (S.building) { S.rebuildAgain = true; return; }
    S.building = true;
    try {
      const d = S.draft;
      const wasPlaying = engine.playing;
      const t = engine.time;
      engine.ensure();
      S.missing = [];
      $('s-tip').textContent = 'Preparing audio…';
      if (d.mode === 'master') {
        const m = d.master && d.master.media;
        let buf = null;
        if (m) {
          try { buf = await getBuffer(m); } catch (e) { toast('Could not decode ' + m.name + ': ' + e.message); }
          if (!buf) S.missing.push({ media: m, where: 'the song' });
        }
        if (buf) {
          engine.setMaster(buf, d.master.positions);
          const pre = {};
          d.master.positions.forEach((p) => { pre[p.id] = p.match || 1; });
          engine.setMatch(pre);
          if (d.master.positions.some((p) => p.id !== 'chair' && !p.match)) {
            const match = await RR.matchMasterLevels(buf, d.master.positions);
            d.master.positions.forEach((p) => { p.match = Math.round(match[p.id] * 1000) / 1000; });
            engine.setMatch(match);
            saveDraft();
          }
        } else engine.clear();
      } else {
        const list = [];
        for (const s of d.sources) {
          let buf = null;
          try { buf = await getBuffer(s.media); } catch (e) { toast('Could not decode ' + (s.media && s.media.name) + ': ' + e.message); }
          s._missing = !!(s.media && !buf);
          if (s._missing) S.missing.push({ media: s.media, where: s.name });
          list.push({ id: s.id, buffer: buf });
        }
        engine.setStems(list);
        if (d.reference && d.reference.media) {
          const rb = await getBuffer(d.reference.media).catch(() => null);
          if (!rb) S.missing.push({ media: d.reference.media, where: 'reference master' });
          engine.setReference(rb);
        }
      }
      engine.setListenReference($('s-ref').checked && d.mode !== 'master');
      engine.setBypass($('s-bypass').checked && d.mode === 'master');
      $('s-dur').textContent = RR.fmtTime(engine.duration);
      engine.pausedAt = Math.min(t, engine.duration);
      if (wasPlaying && engine.duration) engine.play(engine.pausedAt);
      $('s-tip').textContent = tipText();
    } finally {
      S.building = false;
    }
    renderPanel();
    renderLibrary();
    renderRelink();
    renderModeButtons();
    updateVersionInfo();
    if (S.rebuildAgain) { S.rebuildAgain = false; await rebuildAudio(); }
  }
  function tipText() {
    if (S.tool === 'place') return 'Click the picture to place the selected ' + (S.draft.mode === 'master' ? 'listening position' : 'sound') + ', or drag a marker.';
    if (S.tool === 'floor') return 'Drag the corners of the walkable floor so it matches your picture.';
    return 'Click the picture to walk the listener (Shift-click to jump). Press play to audition.';
  }

  /* ================= relink ================= */
  function renderRelink() {
    const b = $('relink-banner');
    if (!S.missing.length) { b.classList.add('hidden'); return; }
    b.classList.remove('hidden');
    const names = S.missing.map((m) => '<b>' + RR.escape(m.media.name) + '</b> (' + RR.escape(m.where) + ')').join(', ');
    b.innerHTML = '<div>' + S.missing.length + ' file' + (S.missing.length > 1 ? 's' : '') + ' used by this room ' + (S.missing.length > 1 ? 'are' : 'is') + ' not available right now: ' + names + '. Browsers forget file access when a page closes. Your room layout, assignments and walks are kept; just point the Studio at the files again.</div>';
    if (S.dirHandle && S.dirHandle.requestPermission) {
      const r = document.createElement('button');
      r.type = 'button'; r.textContent = 'Reconnect “' + S.dirHandle.name + '”';
      r.onclick = async () => { try { if ((await S.dirHandle.requestPermission({ mode: 'read' })) === 'granted') await scanHandle(S.dirHandle); } catch (e) { toast(e.message); } };
      b.appendChild(r);
    }
    const f = document.createElement('button');
    f.type = 'button'; f.textContent = 'Choose the folder again…';
    f.onclick = pickFolder;
    b.appendChild(f);
    const l = document.createElement('label');
    l.className = 'filebtn'; l.innerHTML = 'Choose the missing files…<input type="file" multiple accept="audio/*,.mp3,.wav,.m4a,.aif,.aiff,.flac,.ogg">';
    l.querySelector('input').onchange = async (e) => {
      const files = Array.from(e.target.files);
      addFiles(files.map((file) => ({ file, path: file.name })));
      // a file with the same name but a different size can still be linked, with a warning
      S.missing.forEach((m) => {
        if (fileFor(m.media)) return;
        const alt = files.find((x) => x.name === m.media.name) || (files.length === 1 && S.missing.length === 1 ? files[0] : null);
        if (alt) {
          toast('Linked ' + alt.name + ' (size differs from the original: the room version will change).', 6000);
          Object.assign(m.media, { name: alt.name, size: alt.size, lastModified: alt.lastModified, path: alt.name });
          delete m.media.duration;
        }
      });
      saveDraft();
      await rebuildAudio();
    };
    b.appendChild(l);
  }

  /* ================= editor panels ================= */
  function currentSource() {
    const d = S.draft;
    return d.mode === 'master' ? null : d.sources[S.selected] || null;
  }
  function renderModeButtons() {
    document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === (S.draft.mode === 'master' ? 'master' : 'stems'))));
    const master = S.draft.mode === 'master';
    $('wrap-bypass').classList.toggle('hidden', !master);
    $('wrap-align').classList.toggle('hidden', master);
    $('wrap-ref').classList.toggle('hidden', master || !(S.draft.reference && S.draft.reference.media));
  }
  function setTool(t) {
    S.tool = t;
    document.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === t)));
    view.inputEnabled = t === 'listen';
    $('s-tip').textContent = tipText();
  }
  function slider(label, min, max, step, value, fmt, on) {
    const l = document.createElement('label');
    l.innerHTML = '<span>' + label + ' <output></output></span><input type="range" min="' + min + '" max="' + max + '" step="' + step + '">';
    const i = l.querySelector('input'), o = l.querySelector('output');
    i.value = value; o.textContent = fmt(+value);
    i.oninput = () => { o.textContent = fmt(+i.value); on(+i.value, false); };
    i.onchange = () => on(+i.value, true);
    return l;
  }
  const dbFmt = (v) => (v > 0 ? '+' : '') + v.toFixed(1) + ' dB';
  function renderPanel() {
    const box = $('sources-panel');
    box.innerHTML = '';
    const d = S.draft;
    if (d.mode === 'master') return renderMasterPanel(box);
    const durs = d.sources.map((s) => (s.media && s.media.duration) || 0);
    const longest = Math.max(0, ...durs);
    const ex = document.createElement('div');
    ex.className = 'explain';
    ex.innerHTML = '<b>Stem mode.</b> Each file becomes a sound in the room, all started together on one clock: a distant stem keeps playing in sync, and nothing is stretched. Leading silence and natural decays are kept exactly as exported from Logic. Select a sound, then use “Place sound” and click the picture.';
    box.appendChild(ex);
    d.sources.forEach((s, i) => {
      const div = document.createElement('div');
      div.className = 'src' + (i === S.selected ? ' sel' : '');
      div.onclick = (e) => { if (S.selected !== i && !/INPUT|BUTTON|SELECT|OUTPUT/.test(e.target.tagName)) { S.selected = i; renderPanel(); renderLibrary(); } };
      const head = document.createElement('div');
      head.className = 'src-head';
      head.innerHTML = '<span class="swatch"></span><input type="text" class="nm" aria-label="Sound name"><span class="muted small">on</span><input type="text" class="ob" aria-label="Object it belongs to">';
      const nm = head.querySelector('.nm'), ob = head.querySelector('.ob');
      nm.value = s.name || ''; ob.value = s.object || '';
      nm.oninput = () => { s.name = nm.value; saveDraft(); };
      ob.oninput = () => { s.object = ob.value; saveDraft(); };
      nm.onfocus = ob.onfocus = () => { if (S.selected !== i) { S.selected = i; document.querySelectorAll('.src').forEach((x, k) => x.classList.toggle('sel', k === i)); renderLibrary(); } };
      div.appendChild(head);
      const file = document.createElement('div');
      file.className = 'src-file';
      const m = s.media;
      let ftxt;
      if (!m) ftxt = '<span class="warn">No file yet.</span> Select this sound, then choose “Assign to …” in the library.';
      else if (m.demo) ftxt = 'Demo layer “' + RR.escape(RR.Demo.layers[m.demo] ? RR.Demo.layers[m.demo].label : m.demo) + '” <span class="dur">· ' + fmtDur(m.duration) + '</span>';
      else {
        ftxt = RR.escape(m.name) + ' <span class="dur">· ' + fmtDur(m.duration) + ' · ' + RR.fmtBytes(m.size || 0) + '</span>';
        if (s._missing) ftxt += ' <span class="warn">· missing — relink above</span>';
      }
      const diff = longest - (m && m.duration ? m.duration : longest);
      if (m && m.duration && diff > 0.02) ftxt += '<br><span class="warn">⚠ ' + diff.toFixed(3) + ' s shorter than the longest stem. It is not stretched; it will simply end early. Check that all stems were exported from the same start point.</span>';
      file.innerHTML = ftxt;
      div.appendChild(file);
      const grid = document.createElement('div');
      grid.className = 'src-grid';
      grid.appendChild(slider('Level', -24, 6, 0.5, s.levelDb || 0, dbFmt, (v, done) => { s.levelDb = v; if (done) saveDraft(); }));
      grid.appendChild(slider('Audible range', 0.12, 1.4, 0.01, s.range != null ? s.range : 0.5, (v) => v.toFixed(2) + ' room widths', (v, done) => { s.range = v; if (done) saveDraft(); }));
      grid.appendChild(slider('Full level within', 0, 0.45, 0.01, s.near != null ? s.near : 0.07, (v) => v.toFixed(2), (v, done) => { s.near = v; if (done) saveDraft(); }));
      grid.appendChild(slider('At the far wall', -60, -12, 1, s.farDb != null ? s.farDb : -60, (v) => (v <= -60 ? 'fades to silence' : 'faint, ' + v + ' dB'), (v, done) => { s.farDb = v; if (done) saveDraft(); }));
      grid.appendChild(slider('Stereo placement', 0, 1, 0.05, s.panWidth != null ? s.panWidth : 1, (v) => Math.round(v * 100) + '%', (v, done) => { s.panWidth = v; if (done) saveDraft(); }));
      div.appendChild(grid);
      const acts = document.createElement('div');
      acts.className = 'acts';
      const b = (label, fn) => { const x = document.createElement('button'); x.type = 'button'; x.textContent = label; x.onclick = (e) => { e.stopPropagation(); fn(x); }; acts.appendChild(x); return x; };
      b('Place on picture', () => { S.selected = i; setTool('place'); renderPanel(); });
      b('Walk listener here', () => { view.walkTo(RR.standSpot(d, s)); setTool('listen'); });
      const so = b(S.solo === s.id ? 'Unsolo' : 'Solo', () => { S.solo = S.solo === s.id ? null : s.id; renderPanel(); });
      if (S.solo === s.id) so.classList.add('primary');
      b(s.muted ? 'Unmute' : 'Mute', () => { s.muted = !s.muted; renderPanel(); });
      b('Remove', async () => {
        if (d.sources.length <= 1) return toast('A room needs at least one sound.');
        d.sources.splice(i, 1);
        S.selected = Math.min(S.selected, d.sources.length - 1);
        saveDraft();
        await rebuildAudio();
      });
      div.appendChild(acts);
      box.appendChild(div);
    });
    if (d.sources.length < MAX_STEMS) {
      const add = document.createElement('button');
      add.type = 'button'; add.textContent = 'Add a sound';
      add.style.marginTop = '10px';
      add.onclick = () => addStem(null);
      box.appendChild(add);
    }
    if (d.reference && d.reference.media) {
      const r = document.createElement('p');
      r.className = 'muted small';
      r.innerHTML = 'Reference master: ' + RR.escape(d.reference.media.name) + ' · ' + fmtDur(d.reference.media.duration) + ' (editor only, never exported or played over the stems) <button type="button" class="small-b">Remove</button>';
      r.querySelector('button').onclick = async () => { d.reference = null; $('s-ref').checked = false; saveDraft(); await rebuildAudio(); };
      box.appendChild(r);
    }
  }
  function renderMasterPanel(box) {
    const d = S.draft;
    const ex = document.createElement('div');
    ex.className = 'explain';
    const m = d.master.media;
    ex.innerHTML = '<b>Stereo master mode.</b> These four listening positions transform the <i>whole recording</i>; they do not separate instruments. The chair plays your original stereo mix at its original balance. Walking blends smoothly toward the window (heard from the next room), the amplifier (narrower, midrange-forward) and the worktable (a close, hard reflection), all on one continuous timeline. Each treatment is measured and level-matched to the original so a change is never just a change in volume. Tick <b>Bypass</b> to compare with the untouched original anywhere in the room.' +
      '<br><br>Song: ' + (m ? '<b>' + RR.escape(m.name) + '</b> · ' + fmtDur(m.duration) + ' · ' + RR.fmtBytes(m.size || 0) : '<span class="warn">choose one in the library (“Build around this song”)</span>');
    box.appendChild(ex);
    d.master.positions.forEach((p, i) => {
      const div = document.createElement('div');
      div.className = 'src' + (i === S.selected ? ' sel' : '');
      div.onclick = (e) => { if (S.selected !== i && !/INPUT|BUTTON/.test(e.target.tagName)) { S.selected = i; renderPanel(); } };
      const head = document.createElement('div');
      head.className = 'src-head';
      head.innerHTML = '<span class="swatch"></span><input type="text" aria-label="Position name"><span class="muted small">' + RR.escape(RR.TREATMENTS[p.id].blurb) + '</span>';
      const inp = head.querySelector('input');
      inp.value = p.label || '';
      inp.oninput = () => { p.label = inp.value; saveDraft(); };
      div.appendChild(head);
      const grid = document.createElement('div');
      grid.className = 'src-grid';
      if (p.id !== 'chair') {
        grid.appendChild(slider('Treatment amount', 0, 1, 0.05, p.amount != null ? p.amount : 0.7, (v) => Math.round(v * 100) + '%', async (v, done) => {
          p.amount = v;
          if (done) { delete p.match; engine.rebuildTreatment(p); saveDraft(); await rebuildAudio(); }
        }));
        grid.appendChild(slider('Trim after level match', -9, 9, 0.5, p.trimDb || 0, dbFmt, (v, done) => { p.trimDb = v; engine.setTrim(p.id, v); if (done) saveDraft(); }));
        const lm = document.createElement('label');
        lm.innerHTML = '<span>Automatic level match</span><output>' + (p.match ? dbFmt(RR.gainToDb(p.match)) : 'measuring…') + '</output>';
        grid.appendChild(lm);
      } else {
        const lm = document.createElement('label');
        lm.innerHTML = '<span>Untouched original</span><output>0.0 dB, full stereo width</output>';
        grid.appendChild(lm);
      }
      div.appendChild(grid);
      const acts = document.createElement('div');
      acts.className = 'acts';
      const b = (label, fn) => { const x = document.createElement('button'); x.type = 'button'; x.textContent = label; x.onclick = (e) => { e.stopPropagation(); fn(); }; acts.appendChild(x); };
      b('Audition here', () => { view.stopWalking(); view.setPos({ x: p.x, y: p.y }); setTool('listen'); if (!engine.playing) playToggle(); });
      b('Walk listener here', () => { view.walkTo({ x: p.x, y: p.y }); setTool('listen'); });
      b('Place on picture', () => { S.selected = i; setTool('place'); renderPanel(); });
      div.appendChild(acts);
      box.appendChild(div);
    });
  }

  /* ================= details ================= */
  function fillDetails() {
    const d = S.draft;
    $('d-title').value = d.title || '';
    $('d-artist').value = d.artist || '';
    $('d-release').value = d.release || '';
    $('d-credits').value = (d.credits || []).map((c) => (c.role ? c.role + ': ' : '') + c.name).join('\n');
    $('d-spotify').value = d.spotifyUrl || '';
    const x = d.excerpt;
    $('x-on').checked = !!x;
    $('x-start').value = RR.fmtTime(x ? x.start : 0);
    $('x-end').value = RR.fmtTime(x ? x.end : 60);
    $('x-fields').classList.toggle('off', !x);
    updateVersionInfo();
  }
  function bindDetails() {
    const d = () => S.draft;
    $('d-title').oninput = (e) => { d().title = e.target.value; saveDraft(); };
    $('d-artist').oninput = (e) => { d().artist = e.target.value; saveDraft(); };
    $('d-release').oninput = (e) => { d().release = e.target.value; saveDraft(); };
    $('d-credits').oninput = (e) => {
      d().credits = e.target.value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
        const k = l.indexOf(':');
        return k > 0 ? { role: l.slice(0, k).trim(), name: l.slice(k + 1).trim() } : { role: '', name: l };
      });
      saveDraft();
    };
    $('d-spotify').oninput = (e) => {
      const v = e.target.value.trim();
      const ok = !v || /^https:\/\/open\.spotify\.com\/(intl-[a-z-]+\/)?track\/[A-Za-z0-9]+/.test(v);
      $('d-spotify-warn').classList.toggle('hidden', ok);
      d().spotifyUrl = ok ? v : '';
      saveDraft();
    };
    const ex = () => {
      if (!$('x-on').checked) { d().excerpt = null; $('x-fields').classList.add('off'); saveDraft(); return; }
      $('x-fields').classList.remove('off');
      const a = parseTime($('x-start').value), b = parseTime($('x-end').value);
      if (!(a >= 0) || !(b > a)) { toast('The excerpt needs a start before its end, written as m:ss.'); return; }
      d().excerpt = { start: Math.round(a * 1000) / 1000, end: Math.round(Math.min(b, engine.duration || b) * 1000) / 1000 };
      saveDraft();
    };
    $('x-on').onchange = ex;
    $('x-start').onchange = ex;
    $('x-end').onchange = ex;
    $('x-here').onclick = () => {
      const len = d().excerpt ? d().excerpt.end - d().excerpt.start : 60;
      $('x-start').value = RR.fmtTime(engine.time);
      $('x-end').value = RR.fmtTime(Math.min(engine.duration, engine.time + len));
      $('x-on').checked = true;
      ex();
    };
  }

  /* ================= artwork ================= */
  async function applyArtwork() {
    const d = S.draft;
    d.artwork = d.artwork || {};
    let src;
    if (d.artwork.room && !d.artwork.room.demo && S.roomBlob) {
      if (S.roomURL) URL.revokeObjectURL(S.roomURL);
      S.roomURL = URL.createObjectURL(S.roomBlob);
      src = S.roomURL;
    } else {
      d.artwork.room = Object.assign({}, DEMO_ART);
      src = DEMO_ART.src;
    }
    const img = await new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
    if (img && !d.artwork.room.demo) { d.artwork.room.width = img.naturalWidth; d.artwork.room.height = img.naturalHeight; }
    document.documentElement.style.setProperty('--ar', (d.artwork.room.width / d.artwork.room.height).toFixed(4));
    view.setRoom(d, img);
    setTimeout(() => view.resize(), 0);
    $('t-room').style.backgroundImage = 'url("' + src + '")';
    $('t-room').textContent = d.artwork.room.demo ? '' : '';
    if (S.coverBlob && d.artwork.cover) {
      if (S.coverURL) URL.revokeObjectURL(S.coverURL);
      S.coverURL = URL.createObjectURL(S.coverBlob);
      $('t-cover').style.backgroundImage = 'url("' + S.coverURL + '")';
      $('t-cover').textContent = '';
    } else {
      $('t-cover').style.backgroundImage = '';
      $('t-cover').textContent = 'No cover';
    }
  }
  async function setRoomImage(file) {
    const d = S.draft;
    const before = d.artwork.room ? d.artwork.room.width / d.artwork.room.height : 1.6;
    S.roomBlob = file;
    d.artwork.room = { name: file.name, type: file.type, size: file.size, demo: false };
    await RR.idb.set('studio.img.room', file).catch(() => {});
    await applyArtwork();
    const after = d.artwork.room.width / d.artwork.room.height;
    saveDraft();
    toast('Room image replaced (' + d.artwork.room.width + '×' + d.artwork.room.height + '). ' + (Math.abs(after - before) > 0.05 ? 'Its proportions differ, so check the floor and the sound positions.' : 'Check the floor and sound positions match the picture.'), 6000);
    setTool('floor');
  }

  /* ================= versions ================= */
  function updateVersionInfo() {
    if (!S.draft) return;
    $('v-hash').textContent = RR.roomVersion(S.draft);
    $('v-rev').textContent = S.draft.revision || 1;
    const ul = $('v-list');
    ul.innerHTML = '';
    if (!S.versions.length) { ul.innerHTML = '<li class="muted">No saved versions yet.</li>'; return; }
    S.versions.slice().reverse().forEach((v) => {
      const li = document.createElement('li');
      li.innerHTML = '<span>Revision ' + v.revision + ' · <code>' + RR.escape(v.hash) + '</code><br><span class="muted">' + new Date(v.savedAt).toLocaleString() + ' · ' + RR.escape(v.title || '') + '</span></span>';
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'small-b'; b.textContent = 'Restore';
      b.onclick = async () => {
        S.draft = JSON.parse(v.snapshot);
        fillDetails(); await applyArtwork(); view.setPos(S.draft.start); saveDraft(); await rebuildAudio();
        toast('Restored revision ' + v.revision + '.');
      };
      li.appendChild(b);
      ul.appendChild(li);
    });
  }
  async function saveVersion() {
    const d = S.draft;
    const last = S.versions[S.versions.length - 1];
    const hash = RR.roomVersion(d);
    if (last && last.hash === hash && last.title === d.title && JSON.stringify(stripInternal(d)) === last.snapshot) return toast('Nothing has changed since revision ' + last.revision + '.');
    d.revision = Math.max(d.revision || 1, last ? last.revision + 1 : 1);
    const snap = { revision: d.revision, hash, savedAt: Date.now(), title: d.title, snapshot: JSON.stringify(stripInternal(d)) };
    S.versions.push(snap);
    await RR.idb.set('studio.versions', S.versions);
    saveDraft();
    updateVersionInfo();
    toast('Saved revision ' + d.revision + ' (room version ' + hash + '): artwork size, sound assignments, mix settings and starting position.');
  }

  /* ================= export ================= */
  const slug = (s) => String(s || 'room').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').slice(0, 48) || 'room';
  const extOf = (name, fallback) => { const m = /\.([A-Za-z0-9]+)$/.exec(name || ''); return m ? m[1].toLowerCase() : fallback; };
  const APP_FILES = ['index.html', 'css/room.css', 'js/core.js', 'js/demo-composition.js', 'js/audio-engine.js', 'js/room-view.js', 'js/walks.js', 'js/player.js'];
  async function fetchBytes(path) {
    const r = await fetch(path, { cache: 'no-cache' });
    if (!r.ok) throw new Error(path + ': ' + r.status);
    return new Uint8Array(await r.arrayBuffer());
  }
  async function planExport() {
    const d = stripInternal(S.draft);
    const files = [];
    const x = d.excerpt;
    for (const p of APP_FILES) files.push({ path: p, what: 'player', data: await fetchBytes(p) });
    // artwork
    if (d.artwork.room.demo) {
      files.push({ path: 'media/room.svg', what: 'room image (demo illustration)', data: await fetchBytes(DEMO_ART.src) });
      d.artwork.room = { src: 'media/room.svg', width: DEMO_ART.width, height: DEMO_ART.height, demo: true };
    } else {
      const p = 'media/room.' + extOf(d.artwork.room.name, 'jpg');
      files.push({ path: p, what: 'room image', data: S.roomBlob });
      d.artwork.room = { src: p, width: d.artwork.room.width, height: d.artwork.room.height };
    }
    if (d.artwork.cover && S.coverBlob) {
      const p = 'media/cover.' + extOf(d.artwork.cover.name, 'jpg');
      files.push({ path: p, what: 'cover image', data: S.coverBlob });
      d.artwork.cover = { src: p, width: d.artwork.cover.width || 0, height: d.artwork.cover.height || 0 };
    } else d.artwork.cover = null;
    // audio: only what this room uses
    const used = d.mode === 'master' ? [{ m: d.master.media, label: 'the song' }] : d.sources.map((s) => ({ m: s.media, label: s.name, s }));
    const names = new Set();
    for (const u of used) {
      if (!u.m) continue;
      if (u.m.demo && !x) continue; // demo layers are composed by the player itself
      const buf = await getBuffer(u.m);
      if (!buf) throw new Error('“' + (u.m.name || u.label) + '” is missing. Relink it before exporting.');
      let base = slug(u.m.demo ? 'demo-' + u.m.demo : (u.m.name || '').replace(/\.[^.]+$/, ''));
      while (names.has(base)) base += '-2';
      names.add(base);
      let entry;
      if (x) {
        const blob = RR.encodeWav(buf, x.start, Math.min(x.end, buf.duration));
        const p = 'audio/' + base + '-excerpt.wav';
        entry = { path: p, what: 'excerpt of ' + (u.m.name || 'demo ' + u.m.demo) + ' (' + RR.fmtTime(x.start) + '–' + RR.fmtTime(Math.min(x.end, buf.duration)) + ')', data: blob };
        const media = { src: p, name: base + '-excerpt.wav', size: blob.size, duration: Math.round((Math.min(x.end, buf.duration) - Math.min(x.start, buf.duration)) * 1000) / 1000 };
        if (u.s) u.s.media = media; else d.master.media = media;
      } else {
        const f = fileFor(u.m);
        const p = 'audio/' + base + '.' + extOf(u.m.name, 'mp3');
        entry = { path: p, what: 'audio for ' + u.label + ' (your original file, copied unchanged)', data: f };
        const media = { src: p, name: u.m.name, size: u.m.size, duration: u.m.duration };
        if (u.s) u.s.media = media; else d.master.media = media;
      }
      files.push(entry);
    }
    d.reference = null; // editor only
    if (x) d.excerpt = { start: x.start, end: x.end };
    d.demoComposition = d.mode !== 'master' && d.sources.some((s) => s.media && s.media.demo);
    d.composition = d.demoComposition ? RR.Demo.composition : null;
    d.exported = new Date().toISOString();
    d.version = RR.roomVersion(d);
    const json = JSON.stringify(d, null, 2);
    files.push({ path: 'room.json', what: 'room manifest (version ' + d.version + ', revision ' + d.revision + ')', data: new TextEncoder().encode(json + '\n') });
    files.push({ path: 'room.js', what: 'same manifest, so index.html also opens from disk', data: new TextEncoder().encode('window.RR_ROOM = ' + json + ';\n') });
    files.push({ path: 'Open room on this Mac.command', what: 'double-click to preview locally', executable: true, data: new TextEncoder().encode('#!/bin/sh\ncd "$(dirname "$0")"\necho "Opening the room at http://localhost:8090/  (Control-C to stop)"\n(sleep 1; open "http://localhost:8090/") &\npython3 -m http.server 8090\n') });
    files.push({ path: 'README-ROOM.txt', what: 'how to host this room', data: new TextEncoder().encode(readmeFor(d)) });
    for (const f of files) f.size = f.data instanceof Blob ? f.data.size : f.data.length;
    return { files, manifest: d };
  }
  function readmeFor(d) {
    return [
      (d.title || 'Room') + (d.artist ? ' — ' + d.artist : ''),
      'Room version ' + d.version + ', revision ' + d.revision + ', exported ' + d.exported,
      '',
      'This folder is a complete, static room. Upload the whole folder (unchanged) to any static web host,',
      'for example GitHub Pages, Netlify Drop, Cloudflare Pages, or your own web server. No server code,',
      'accounts or paid services are needed. Visitors open the folder\'s address, e.g. https://example.org/my-room/',
      '',
      'Preview on this Mac: double-click "Open room on this Mac.command" (allow it in System Settings > Privacy',
      '& Security if macOS asks), or run:  python3 -m http.server 8090  inside this folder.',
      '',
      'Walk links: once the room is at its public https address, the Share button produces links that',
      'replay a walk after the recipient taps Play. A walk only stores the route; the recipient needs this',
      'same room. If you change and re-export the room, its version changes and old walks are flagged.',
      ''
    ].join('\n');
  }
  async function openExport() {
    const body = $('export-body');
    body.innerHTML = '<p class="muted">Preparing the file list…</p>';
    $('export-go').disabled = true;
    $('dlg-export').showModal();
    let plan;
    try {
      plan = await planExport();
    } catch (e) {
      body.innerHTML = '<p class="warn">' + RR.escape(e.message) + '</p>' + (/^https?:/.test(location.protocol) ? '' : '<p>Open the Studio through the launcher (see README: <code>./run serve</code>) so it can copy the player files.</p>');
      return;
    }
    const total = plan.files.reduce((a, f) => a + f.size, 0);
    body.innerHTML = '<p>Exactly these files will be packed into one .zip. Nothing else from your library is included, and nothing is uploaded: publishing is up to you.</p>' +
      '<table class="ex-table"><thead><tr><th>File</th><th>What it is</th><th class="num">Size</th></tr></thead><tbody>' +
      plan.files.map((f) => '<tr><td>' + RR.escape(f.path) + '</td><td class="muted">' + RR.escape(f.what) + '</td><td class="num">' + RR.fmtBytes(f.size) + '</td></tr>').join('') +
      '</tbody><tfoot><tr><td>' + plan.files.length + ' files</td><td></td><td class="num">' + RR.fmtBytes(total) + '</td></tr></tfoot></table>' +
      (plan.manifest.excerpt ? '<p class="muted small">Publishing an excerpt: ' + RR.fmtTime(plan.manifest.excerpt.start) + '–' + RR.fmtTime(plan.manifest.excerpt.end) + ', cut from your audio as WAV.</p>' : '') +
      '<p class="muted small">Room version ' + plan.manifest.version + '. Walks recorded in the exported room will remember this version.</p>';
    $('export-go').disabled = false;
    $('dlg-export').onclose = async () => {
      if ($('dlg-export').returnValue !== 'ok') return;
      toast('Packing…');
      const zip = await RR.makeZip(plan.files);
      RR.download(slug(plan.manifest.title) + '-r' + plan.manifest.revision + '.zip', zip);
      toast('Exported ' + plan.files.length + ' files (' + RR.fmtBytes(zip.size) + ').');
    };
    $('dlg-export').returnValue = '';
  }
  RR.studio.planExport = planExport;

  /* ================= canvas editing ================= */
  const items = () => (S.draft.mode === 'master' ? S.draft.master.positions : S.draft.sources);
  view.editor = {
    down(p, e) {
      if (!p.inside && S.tool !== 'floor') return false;
      const px = (q) => view.toScreen(q);
      const near = (a, b) => { const A = px(a), B = px(b); return Math.hypot(A.x - B.x, A.y - B.y) < 16; };
      if (S.tool === 'floor') {
        const fl = S.draft.floor;
        const k = fl.findIndex((v) => near({ x: v[0], y: v[1] }, p));
        if (k < 0) return false;
        S.drag = { kind: 'floor', k };
        return true;
      }
      if (S.tool === 'place') {
        const list = items();
        let k = list.findIndex((it) => near(it, p));
        if (k < 0) k = S.selected;
        if (!list[k]) return false;
        S.selected = k;
        S.drag = { kind: 'item', k };
        list[k].x = RR.clamp(p.x, 0, 1); list[k].y = RR.clamp(p.y, 0, 1);
        if (S.draft.mode === 'master') list[k] = Object.assign(list[k], RR.clampToFloor(list[k], S.draft.floor));
        renderPanel();
        return true;
      }
      if (S.tool === 'listen' && e.shiftKey) { view.stopWalking(); view.setPos(p); return true; }
      return false;
    },
    move(p) {
      if (!S.drag) return;
      if (S.drag.kind === 'floor') { S.draft.floor[S.drag.k] = [RR.clamp(p.x, 0, 1), RR.clamp(p.y, 0, 1)]; view.setPos(view.pos); }
      if (S.drag.kind === 'item') {
        const it = items()[S.drag.k];
        it.x = RR.clamp(p.x, 0, 1); it.y = RR.clamp(p.y, 0, 1);
        if (S.draft.mode === 'master') Object.assign(it, RR.clampToFloor(it, S.draft.floor));
      }
    },
    up() { if (S.drag) { S.drag = null; saveDraft(); } },
    drawOver(g, v, sc) {
      const d = S.draft;
      g.save();
      // floor
      if (S.tool === 'floor' || S.tool === 'place') {
        g.strokeStyle = S.tool === 'floor' ? 'rgba(140,220,255,0.9)' : 'rgba(140,220,255,0.35)';
        g.setLineDash([5, 4]);
        g.lineWidth = 1.5;
        g.beginPath();
        d.floor.forEach((pt, i) => { const s = v.toScreen({ x: pt[0], y: pt[1] }); if (i) g.lineTo(s.x, s.y); else g.moveTo(s.x, s.y); });
        g.closePath(); g.stroke();
        g.setLineDash([]);
        if (S.tool === 'floor') d.floor.forEach((pt) => { const s = v.toScreen({ x: pt[0], y: pt[1] }); g.fillStyle = 'rgba(140,220,255,0.95)'; g.fillRect(s.x - 5, s.y - 5, 10, 10); });
      }
      // starting position
      const st = v.toScreen(d.start || { x: 0.5, y: 0.8 });
      g.strokeStyle = 'rgba(160,255,190,0.9)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(st.x, st.y); g.lineTo(st.x, st.y - 22); g.stroke();
      g.fillStyle = 'rgba(160,255,190,0.9)';
      g.beginPath(); g.moveTo(st.x, st.y - 22); g.lineTo(st.x + 11, st.y - 17); g.lineTo(st.x, st.y - 12); g.fill();
      g.font = '11px -apple-system, sans-serif'; g.fillText('start', st.x + 4, st.y - 2);
      // selection ring
      const sel = items()[S.selected];
      if (sel) {
        const s = v.toScreen(sel);
        g.strokeStyle = 'rgba(242,194,125,0.95)'; g.lineWidth = 2;
        g.beginPath(); g.arc(s.x, s.y, 12, 0, Math.PI * 2); g.stroke();
      }
      // audible ranges of the selected stem
      if (sel && d.mode !== 'master') {
        const ky = RR.metric(d).ky;
        const s = v.toScreen(sel);
        [sel.near != null ? sel.near : 0.07, sel.range != null ? sel.range : 0.5].forEach((r, k) => {
          g.strokeStyle = k ? 'rgba(242,194,125,0.35)' : 'rgba(242,194,125,0.6)';
          g.setLineDash(k ? [3, 5] : []);
          g.beginPath(); g.ellipse(s.x, s.y, r * v.rect.w, (r / ky) * v.rect.h, 0, 0, Math.PI * 2); g.stroke();
        });
      }
      g.restore();
    }
  };

  /* ================= transport and loop ================= */
  async function playToggle() {
    if (!engine.duration) return toast('Assign some audio first.');
    await engine.unlock();
    if (engine.playing) engine.pause();
    else engine.play(engine.time >= engine.duration - 0.05 ? 0 : engine.pausedAt);
  }
  engine.events.on('ended', () => engine.pause());
  engine.events.on('interrupted', () => toast('Playback paused by the browser. Press play to continue from the same moment.'));

  let lastT = performance.now();
  function frame(ms) {
    const dt = Math.max(0, (ms - lastT) / 1000);
    lastT = ms;
    if (S.draft && view.room) {
      view.step(dt);
      let mix = RR.computeMix(S.draft, view.pos);
      if (mix.mode === 'stems') {
        const n = mix.sources.length || 1;
        if (S.align) mix = { mode: 'stems', sources: mix.sources.map((s) => Object.assign({}, s, { gain: 0.9 / Math.sqrt(n), pan: 0, cutoff: 20000 })) };
        else if (S.solo) mix = { mode: 'stems', sources: mix.sources.map((s) => Object.assign({}, s, { gain: s.id === S.solo ? s.gain : 0 })) };
      }
      engine.applyMix(mix);
      engine.update();
      view.draw(mix, ms / 1000);
      $('s-now').textContent = RR.fmtTime(engine.time);
      const seek = $('s-seek');
      if (document.activeElement !== seek) seek.value = engine.duration ? Math.round((1000 * engine.time) / engine.duration) : 0;
      const pb = $('s-play');
      const want = engine.playing ? 'pause' : 'play';
      if (pb.dataset.state !== want) { pb.dataset.state = want; pb.innerHTML = '<span class="ico ' + want + '"></span>'; pb.setAttribute('aria-label', engine.playing ? 'Pause' : 'Play'); }
    }
    requestAnimationFrame(frame);
  }

  /* ================= wiring ================= */
  $('btn-folder').onclick = pickFolder;
  $('in-folder').onchange = async (e) => {
    const files = Array.from(e.target.files);
    const n = addFiles(files.map((file) => ({ file, path: file.webkitRelativePath || file.name })));
    toast('Indexed ' + files.filter((f) => AUDIO_RE.test(f.name)).length + ' audio files (' + n + ' new). Nothing was uploaded.');
    e.target.value = '';
    await afterLibraryChange();
  };
  $('in-files').onchange = async (e) => {
    const files = Array.from(e.target.files);
    addFiles(files.map((file) => ({ file, path: file.name })));
    e.target.value = '';
    await afterLibraryChange();
  };
  $('lib-search').oninput = (e) => { S.query = e.target.value; renderLibrary(); };
  document.querySelectorAll('[data-mode]').forEach((b) => {
    b.onclick = async () => {
      const want = b.dataset.mode;
      const d = S.draft;
      if ((d.mode === 'master') === (want === 'master')) return;
      if (want === 'master' && !(d.master && d.master.media)) { toast('Choose a song in the library and press “Build around this song”.'); return; }
      d.mode = want === 'master' ? 'master' : 'stems';
      if (d.mode === 'stems' && !d.sources.length) d.sources = clone(window.RR_ROOM.sources);
      S.selected = 0;
      saveDraft();
      await rebuildAudio();
    };
  });
  document.querySelectorAll('[data-tool]').forEach((b) => { b.onclick = () => setTool(b.dataset.tool); });
  $('s-play').onclick = playToggle;
  $('s-seek').oninput = (e) => { if (engine.duration) engine.seek((e.target.value / 1000) * engine.duration); };
  $('s-bypass').onchange = (e) => engine.setBypass(e.target.checked);
  $('s-align').onchange = (e) => { S.align = e.target.checked; if (S.align && !engine.playing) playToggle(); };
  $('s-ref').onchange = (e) => engine.setListenReference(e.target.checked);
  $('s-start-here').onclick = () => { S.draft.start = { x: Math.round(view.pos.x * 10000) / 10000, y: Math.round(view.pos.y * 10000) / 10000 }; saveDraft(); toast('Visitors will start here.'); };
  $('in-room-img').onchange = (e) => { if (e.target.files[0]) setRoomImage(e.target.files[0]); e.target.value = ''; };
  $('btn-room-demo').onclick = async () => { S.roomBlob = null; S.draft.artwork.room = Object.assign({}, DEMO_ART); RR.idb.del('studio.img.room').catch(() => {}); await applyArtwork(); saveDraft(); };
  $('in-cover-img').onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const img = await new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = URL.createObjectURL(f); });
    S.coverBlob = f;
    S.draft.artwork.cover = { name: f.name, type: f.type, size: f.size, width: img ? img.naturalWidth : 0, height: img ? img.naturalHeight : 0 };
    await RR.idb.set('studio.img.cover', f).catch(() => {});
    await applyArtwork();
    saveDraft();
  };
  $('btn-cover-clear').onclick = async () => { S.coverBlob = null; S.draft.artwork.cover = null; RR.idb.del('studio.img.cover').catch(() => {}); await applyArtwork(); saveDraft(); };
  $('btn-save-version').onclick = saveVersion;
  $('btn-export').onclick = openExport;
  $('btn-reset').onclick = async () => {
    if (!confirm('Start over from the demo room? Saved versions stay in the list, and your library is kept.')) return;
    S.draft = freshDraft();
    S.roomBlob = null; S.coverBlob = null;
    RR.idb.del('studio.img.room').catch(() => {}); RR.idb.del('studio.img.cover').catch(() => {});
    fillDetails(); await applyArtwork(); view.setPos(S.draft.start); saveDraft(); await rebuildAudio();
  };
  window.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
    const map = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
    if (map[e.key] && document.activeElement === view.canvas) { view.keys[map[e.key]] = true; e.preventDefault(); }
    if (e.key === ' ' && tag !== 'BUTTON') { e.preventDefault(); playToggle(); }
  });
  window.addEventListener('keyup', (e) => { const map = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }; if (map[e.key]) view.keys[map[e.key]] = false; });
  window.addEventListener('resize', () => view.resize());

  Object.assign(RR.studio, { addFiles, useAsMaster, assignStem, addStem, rebuildAudio, renderLibrary, planExport });
  bindDetails();
  if (/[?&]selftest/.test(location.search)) { const sc = document.createElement('script'); sc.src = 'js/studio-selftest.js'; document.body.appendChild(sc); }
  boot().catch((e) => { console.error(e); toast('The Studio could not start: ' + e.message, 10000); });
})();
