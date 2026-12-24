/* THE ROOM REMEMBERS — audio engine (Web Audio API).
   One AudioContext, one clock. Every layer is started at the same instant with the same offset,
   so a distant or silent stem keeps advancing in sync and walking toward it reveals the moment
   already in progress. Two modes:
     stems  — each file is a source in the room (gain, gentle pan, distance filter)
     master — one finished stereo mix, blended between four listening treatments */
(function () {
  'use strict';
  const RR = (window.RR = window.RR || {});
  const M = () => RR.MECH;

  /* ---------- building blocks shared by the live graph and the offline level-matcher ---------- */
  function stereoIn(ctx) {
    const g = ctx.createGain();
    g.channelCount = 2;
    g.channelCountMode = 'explicit';
    g.channelInterpretation = 'speakers'; // a mono file is heard in both ears
    return g;
  }
  function widthNode(ctx, k) {
    const input = stereoIn(ctx);
    const sp = ctx.createChannelSplitter(2);
    const mg = ctx.createChannelMerger(2);
    const ll = ctx.createGain(), rl = ctx.createGain(), rr = ctx.createGain(), lr = ctx.createGain();
    input.connect(sp);
    sp.connect(ll, 0); ll.connect(mg, 0, 0);
    sp.connect(rl, 1); rl.connect(mg, 0, 0);
    sp.connect(rr, 1); rr.connect(mg, 0, 1);
    sp.connect(lr, 0); lr.connect(mg, 0, 1);
    const set = (w) => {
      const a = (1 + w) / 2, b = (1 - w) / 2;
      ll.gain.value = a; rr.gain.value = a; rl.gain.value = b; lr.gain.value = b;
    };
    set(k);
    return { input, output: mg, set };
  }
  function biquad(ctx, type, f, q, g) {
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    if (q != null) b.Q.value = q;
    if (g != null) b.gain.value = g;
    return b;
  }
  function makeIR(ctx, seconds, opts) {
    const sr = ctx.sampleRate;
    const len = Math.max(1, Math.round(seconds * sr));
    const buf = ctx.createBuffer(2, len, sr);
    let seed = opts.seed || 7;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 * 2 - 1; };
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      if (opts.taps) {
        opts.taps.forEach(([ms, a], i) => {
          const at = Math.round((ms / 1000) * sr * (c ? 1.07 : 1));
          if (at < len) d[at] += a * (i % 2 ? -1 : 1);
        });
      }
      let lp = 0;
      const pre = Math.round((opts.predelay || 0) * sr);
      for (let i = pre; i < len; i++) {
        const t = (i - pre) / sr;
        const env = Math.exp(-t / (opts.decay || 0.4));
        const k = Math.max(0.04, (opts.bright || 0.6) * Math.exp(-t / (opts.darken || 0.5)));
        lp += (rnd() - lp) * k;
        d[i] += lp * env * (opts.noise != null ? opts.noise : 1);
      }
    }
    // normalise the IR's energy so wet level means the same thing for every treatment
    let e = 0;
    for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < len; i++) e += d[i] * d[i]; }
    const g = 1 / Math.sqrt(e / 2 || 1);
    for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < len; i++) d[i] *= g; }
    return buf;
  }
  function softClipCurve(drive) {
    const n = 2048, c = new Float32Array(n), norm = Math.tanh(drive);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * drive) / norm; }
    return c;
  }

  /* The four listening treatments for a stereo master. "amount" (0..1) scales each treatment. */
  RR.TREATMENTS = {
    chair: { label: 'Chair', blurb: 'The original stereo mix at its original balance.' },
    window: { label: 'Window', blurb: 'Heard from an adjacent space: duller, narrower, with the next room\'s air.' },
    amp: { label: 'Amplifier', blurb: 'A narrower, midrange-forward rendition, like a small speaker in the room.' },
    table: { label: 'Worktable', blurb: 'A close, hard reflection, as if leaning near a table top.' }
  };
  function buildTreatment(ctx, id, amount) {
    const a = amount == null ? 0.7 : amount;
    if (id === 'chair') { const g = stereoIn(ctx); return { input: g, output: g }; }
    if (id === 'window') {
      const w = widthNode(ctx, 1 - 0.75 * a);
      const hp = biquad(ctx, 'highpass', 85, 0.7);
      const body = biquad(ctx, 'peaking', 230, 0.9, 3.5 * a);
      const lp = biquad(ctx, 'lowpass', 6500 * Math.pow(1500 / 6500, a), 0.6);
      const conv = ctx.createConvolver();
      conv.normalize = false;
      conv.buffer = makeIR(ctx, 1.7, { decay: 0.42, predelay: 0.012, bright: 0.35, darken: 0.4, seed: 31 });
      const dry = ctx.createGain(); dry.gain.value = 1 - 0.55 * a;
      const wet = ctx.createGain(); wet.gain.value = 0.12 + 0.3 * a;
      const out = ctx.createGain();
      w.output.connect(hp); hp.connect(body); body.connect(lp);
      lp.connect(dry); dry.connect(out);
      lp.connect(conv); conv.connect(wet); wet.connect(out);
      return { input: w.input, output: out };
    }
    if (id === 'amp') {
      const w = widthNode(ctx, 1 - 0.85 * a);
      const hp = biquad(ctx, 'highpass', 90 + 210 * a, 0.7);
      const mid = biquad(ctx, 'peaking', 1150, 0.85, 7 * a);
      const lp = biquad(ctx, 'lowpass', 11000 - 6500 * a, 0.7);
      const sh = ctx.createWaveShaper();
      sh.curve = softClipCurve(1 + 1.6 * a);
      sh.oversample = '2x';
      w.output.connect(hp); hp.connect(mid); mid.connect(lp); lp.connect(sh);
      return { input: w.input, output: sh };
    }
    // table
    const w = widthNode(ctx, 1 - 0.2 * a);
    const hs = biquad(ctx, 'highshelf', 4200, null, 3.5 * a);
    const out = ctx.createGain();
    const d1 = ctx.createDelay(0.05); d1.delayTime.value = 0.0017;
    const d2 = ctx.createDelay(0.05); d2.delayTime.value = 0.0039;
    const g1 = ctx.createGain(); g1.gain.value = 0.55 * a;
    const g2 = ctx.createGain(); g2.gain.value = 0.3 * a;
    const conv = ctx.createConvolver();
    conv.normalize = false;
    conv.buffer = makeIR(ctx, 0.09, { taps: [[1.1, 0.9], [2.7, 0.7], [4.4, 0.55], [6.9, 0.42], [9.8, 0.3], [13.5, 0.2], [18, 0.12]], decay: 0.025, bright: 0.8, darken: 0.05, noise: 0.15, seed: 77 });
    const er = ctx.createGain(); er.gain.value = 0.35 * a;
    w.output.connect(hs);
    hs.connect(out);
    hs.connect(d1); d1.connect(g1); g1.connect(out);
    hs.connect(d2); d2.connect(g2); g2.connect(out);
    hs.connect(conv); conv.connect(er); er.connect(out);
    return { input: w.input, output: out };
  }
  RR.buildTreatment = buildTreatment;

  /* Measure each treatment's loudness offline so moving never fakes interest with volume. */
  RR.matchMasterLevels = async function (buffer, positions) {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const result = {};
    positions.forEach((p) => { result[p.id] = 1; });
    if (!OAC || !buffer) return result;
    const sr = 22050;
    const secs = Math.min(14, buffer.duration);
    const from = Math.max(0, Math.min(buffer.duration - secs, buffer.duration * 0.35));
    const rmsOf = async (id, amount) => {
      const ctx = new OAC(2, Math.ceil(secs * sr), sr);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const t = buildTreatment(ctx, id, amount);
      src.connect(t.input);
      // loudness-ish weighting: ignore deep lows and the extreme top
      const hp = biquad(ctx, 'highpass', 120, 0.7);
      const hs = biquad(ctx, 'highshelf', 2000, null, 3);
      t.output.connect(hp); hp.connect(hs); hs.connect(ctx.destination);
      src.start(0, from, secs);
      const out = await ctx.startRendering();
      let e = 0, n = 0;
      for (let c = 0; c < out.numberOfChannels; c++) {
        const d = out.getChannelData(c);
        for (let i = 0; i < d.length; i++) e += d[i] * d[i];
        n += d.length;
      }
      return Math.sqrt(e / (n || 1));
    };
    try {
      const ref = await rmsOf('chair', 0);
      for (const p of positions) {
        if (p.id === 'chair') continue;
        const r = await rmsOf(p.id, p.amount);
        result[p.id] = RR.clamp(r > 1e-6 ? ref / r : 1, 0.25, 4);
      }
    } catch (e) {
      console.warn('level match failed', e);
    }
    return result;
  };

  /* ---------- the engine ---------- */
  class Engine {
    constructor() {
      this.ctx = null;
      this.events = RR.emitter();
      this.mode = 'stems';
      this.tracks = [];          // {id, buffer, chain}
      this.master = null;        // {buffer, chains, match}
      this.reference = null;     // {buffer}
      this.duration = 0;
      this.playing = false;
      this.pausedAt = 0;
      this.startCtx = 0;
      this.playFrom = 0;
      this.live = [];
      this.bypass = false;
      this.listenReference = false;
      this.muted = false;
      this.lastMix = null;
      this.endedFired = false;
      this.wasInterrupted = false;
    }
    get ready() { return !!this.ctx; }
    ensure() {
      if (this.ctx) return this.ctx;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error('This browser has no Web Audio support.');
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* older Safari */ }
      const ctx = (this.ctx = new AC({ latencyHint: 'interactive' }));
      this.out = ctx.createGain();
      this.out.connect(ctx.destination);
      this.fade = ctx.createGain();
      this.fade.connect(this.out);
      // stems bus: headroom + safety limiter
      this.stemBus = ctx.createGain();
      this.stemBus.gain.value = RR.dbToGain(M().stemBusDb);
      this.limiter = ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -6; this.limiter.knee.value = 6; this.limiter.ratio.value = 12;
      this.limiter.attack.value = 0.004; this.limiter.release.value = 0.2;
      this.stemBus.connect(this.limiter); this.limiter.connect(this.fade);
      // master bus: the chair path is untouched; the treated paths get their own limiter
      this.masterBus = ctx.createGain();
      this.masterBus.connect(this.fade);
      this.treatedBus = ctx.createGain();
      this.treatLimiter = ctx.createDynamicsCompressor();
      this.treatLimiter.threshold.value = -2; this.treatLimiter.knee.value = 0; this.treatLimiter.ratio.value = 20;
      this.treatLimiter.attack.value = 0.002; this.treatLimiter.release.value = 0.12;
      this.treatedBus.connect(this.treatLimiter); this.treatLimiter.connect(this.masterBus);
      // the reference master bypasses the room completely
      this.refBus = ctx.createGain();
      this.refBus.gain.value = 0;
      this.refBus.connect(this.fade);
      ctx.onstatechange = () => this._onState();
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this.playing) this._interrupt('hidden');
      });
      this.setMuted(this.muted);
      return ctx;
    }
    /* call from a tap/click handler */
    async unlock() {
      const ctx = this.ensure();
      if (ctx.state !== 'running') { try { await ctx.resume(); } catch (e) { /* retried on next tap */ } }
      // iOS: a silent one-sample buffer fully unlocks output
      try {
        const b = ctx.createBuffer(1, 1, ctx.sampleRate);
        const s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.start();
      } catch (e) { /* ignore */ }
      return ctx.state === 'running';
    }
    _onState() {
      const st = this.ctx.state;
      this.events.emit('state', st);
      if (st !== 'running' && this.playing) this._interrupt(st);
    }
    _interrupt(reason) {
      // keep the song position; wait for a deliberate tap to continue
      const t = this.time;
      this._stopSources(true);
      this.playing = false;
      this.pausedAt = t;
      this.wasInterrupted = true;
      this.events.emit('interrupted', { reason, time: t });
    }
    setMuted(m) {
      this.muted = !!m;
      if (this.out) this.out.gain.value = this.muted ? 0 : 1;
    }

    /* ---------- loading ---------- */
    bufferFromFloat(data, sr) {
      const ctx = this.ensure();
      const b = ctx.createBuffer(1, data.length, sr);
      if (b.copyToChannel) b.copyToChannel(data, 0); else b.getChannelData(0).set(data);
      return b;
    }
    clear() {
      this.stop();
      this.tracks.forEach((t) => { try { t.chain.output.disconnect(); } catch (e) { /* */ } });
      if (this.master) Object.values(this.master.chains).forEach((c) => { try { c.gain.disconnect(); } catch (e) { /* */ } });
      this.tracks = [];
      this.master = null;
      this.reference = null;
      this.lastMix = null;
    }
    /* stems: [{id, buffer}] */
    setStems(list) {
      const ctx = this.ensure();
      this.clear();
      this.mode = 'stems';
      list.forEach((s) => {
        const input = stereoIn(ctx);
        const gain = ctx.createGain(); gain.gain.value = 0;
        const filter = biquad(ctx, 'lowpass', 18000, 0.5);
        const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
        input.connect(gain); gain.connect(filter);
        if (pan) { filter.connect(pan); pan.connect(this.stemBus); } else filter.connect(this.stemBus);
        this.tracks.push({ id: s.id, buffer: s.buffer, chain: { input, gain, filter, pan, output: pan || filter } });
      });
      this.duration = Math.max(0, ...list.map((s) => (s.buffer ? s.buffer.duration : 0)));
      this.stemBus.gain.value = RR.dbToGain(M().stemBusDb);
      this.masterBus.gain.value = 0;
    }
    setMaster(buffer, positions) {
      const ctx = this.ensure();
      this.clear();
      this.mode = 'master';
      const chains = {};
      positions.forEach((p) => {
        const t = buildTreatment(ctx, p.id, p.amount);
        const gain = ctx.createGain(); gain.gain.value = 0;
        t.output.connect(gain);
        gain.connect(p.id === 'chair' ? this.masterBus : this.treatedBus);
        chains[p.id] = { input: t.input, gain, amount: p.amount, trimDb: p.id === 'chair' ? 0 : p.trimDb || 0 };
      });
      this.master = { buffer, chains, match: {} };
      positions.forEach((p) => { this.master.match[p.id] = p.match || 1; });
      this.tracks = [{ id: '__master', buffer, chain: { input: { fanout: true } } }];
      this.duration = buffer.duration;
      this.masterBus.gain.value = 1;
      this.stemBus.gain.value = 0;
    }
    rebuildTreatment(p) {
      if (!this.master || !this.master.chains[p.id]) return;
      const old = this.master.chains[p.id];
      const t = buildTreatment(this.ctx, p.id, p.amount);
      t.output.connect(old.gain);
      old.input.disconnect && this.live.forEach((src) => { try { src.disconnect(old.input); } catch (e) { /* */ } });
      this.master.chains[p.id] = { input: t.input, gain: old.gain, amount: p.amount, trimDb: old.trimDb };
      this.live.forEach((src) => { if (src.__master) src.connect(t.input); });
    }
    setMatch(match) { if (this.master) this.master.match = Object.assign({}, match); }
    setReference(buffer) { this.reference = buffer ? { buffer } : null; }

    /* ---------- transport ---------- */
    get time() {
      if (!this.playing || !this.ctx) return this.pausedAt;
      let t = this.ctx.currentTime - this.startCtx;
      if (t < this.playFrom) t = this.playFrom;
      return Math.min(t, this.duration);
    }
    play(from) {
      const ctx = this.ensure();
      if (from == null) from = this.pausedAt;
      from = RR.clamp(from, 0, Math.max(0, this.duration - 0.01));
      this._stopSources(false);
      const when = ctx.currentTime + 0.04;
      const start = (buffer, dest, tag) => {
        if (!buffer || from >= buffer.duration) return; // a shorter file has simply finished
        const s = ctx.createBufferSource();
        s.buffer = buffer;
        if (Array.isArray(dest)) dest.forEach((d) => s.connect(d)); else s.connect(dest);
        if (tag) s[tag] = true;
        s.start(when, from);
        this.live.push(s);
      };
      if (this.mode === 'master' && this.master) {
        start(this.master.buffer, Object.values(this.master.chains).map((c) => c.input), '__master');
      } else {
        this.tracks.forEach((t) => start(t.buffer, t.chain.input));
      }
      if (this.reference) start(this.reference.buffer, this.refBus);
      this.fade.gain.cancelScheduledValues(0);
      this.fade.gain.setValueAtTime(0, when);
      this.fade.gain.linearRampToValueAtTime(1, when + 0.03);
      this.startCtx = when - from;
      this.playFrom = from;
      this.playing = true;
      this.endedFired = false;
      this.wasInterrupted = false;
      if (this.lastMix) this.applyMix(this.lastMix, true);
      this.events.emit('play', from);
    }
    pause() {
      if (!this.playing) return;
      this.pausedAt = this.time;
      this._stopSources(true);
      this.playing = false;
      this.events.emit('pause', this.pausedAt);
    }
    stop() {
      this._stopSources(true);
      this.playing = false;
      this.pausedAt = 0;
    }
    seek(t) {
      const was = this.playing;
      this.pausedAt = RR.clamp(t, 0, this.duration);
      if (was) this.play(this.pausedAt);
    }
    _stopSources(fade) {
      const ctx = this.ctx;
      if (!ctx) return;
      const now = ctx.currentTime;
      const at = fade ? now + 0.03 : now;
      if (fade && this.live.length) {
        this.fade.gain.cancelScheduledValues(0);
        this.fade.gain.setValueAtTime(this.fade.gain.value, now);
        this.fade.gain.linearRampToValueAtTime(0, at);
      }
      this.live.forEach((s) => { try { s.stop(at); } catch (e) { /* already stopped */ } setTimeout(() => { try { s.disconnect(); } catch (e) { /* */ } }, 200); });
      this.live = [];
    }
    update() {
      if (this.playing && this.duration > 0 && this.time >= this.duration - 0.005 && !this.endedFired) {
        this.endedFired = true;
        this.events.emit('ended', this.duration);
      }
    }

    /* ---------- mix ---------- */
    setBypass(b) { this.bypass = !!b; if (this.lastMix) this.applyMix(this.lastMix, false); }
    setListenReference(b) {
      this.listenReference = !!b;
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const roomBus = this.mode === 'master' ? [this.masterBus, this.treatedBus] : [this.stemBus];
      roomBus.forEach((bus, i) => {
        const v = this.listenReference ? 0 : this.mode === 'master' ? 1 : RR.dbToGain(M().stemBusDb);
        bus.gain.setTargetAtTime(v, now, 0.02);
      });
      this.refBus.gain.setTargetAtTime(this.listenReference ? 1 : 0, now, 0.02);
    }
    applyMix(mix, instant) {
      this.lastMix = mix;
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const set = (param, v, tc) => {
        if (instant) { param.cancelScheduledValues(0); param.setValueAtTime(v, now); return; }
        if (param.__last != null && Math.abs(param.__last - v) <= Math.max(0.0005, Math.abs(v) * 0.002)) return;
        param.setTargetAtTime(v, now, tc);
        param.__last = v;
      };
      const tm = M();
      if (mix.mode === 'master' && this.master) {
        mix.positions.forEach((id, i) => {
          const ch = this.master.chains[id];
          if (!ch) return;
          let g = mix.weights[i] * (this.master.match[id] || 1) * RR.dbToGain(ch.trimDb || 0);
          if (this.bypass) g = id === 'chair' ? 1 : 0;
          set(ch.gain.gain, g, tm.smoothGain);
          if (instant) ch.gain.gain.__last = g;
        });
        return;
      }
      if (mix.mode === 'stems') {
        const byId = {};
        mix.sources.forEach((s) => { byId[s.id] = s; });
        this.tracks.forEach((t) => {
          const s = byId[t.id];
          if (!s) return;
          set(t.chain.gain.gain, s.gain, tm.smoothGain);
          set(t.chain.filter.frequency, s.cutoff, tm.smoothFilter);
          if (t.chain.pan) set(t.chain.pan.pan, s.pan, tm.smoothPan);
          if (instant) { t.chain.gain.gain.__last = s.gain; t.chain.filter.frequency.__last = s.cutoff; if (t.chain.pan) t.chain.pan.pan.__last = s.pan; }
        });
      }
    }
    setTrim(id, db) { if (this.master && this.master.chains[id]) this.master.chains[id].trimDb = db; }
  }
  RR.Engine = Engine;

  /* decode a File/Blob/ArrayBuffer (keeps leading silence and natural decays exactly as recorded) */
  RR.decodeAudio = async function (engine, data) {
    const ctx = engine.ensure();
    const ab = data instanceof ArrayBuffer ? data : await data.arrayBuffer();
    return await new Promise((resolve, reject) => {
      const p = ctx.decodeAudioData(ab.slice(0), resolve, reject);
      if (p && p.then) p.then(resolve, reject);
    });
  };
})();
