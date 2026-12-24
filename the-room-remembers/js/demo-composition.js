/* THE ROOM REMEMBERS — "Demo composition".
   Four original, synchronized layers rendered in the browser (no files, no network):
     voice  — a wordless sung melody (the chair)
     guitar — plucked arpeggios and an eight-bar solo (the amplifier)
     rhythm — pencil ticks, a tin and a knuckle on the table (the worktable)
     tone   — a sustained chord drifting in from outside (the window)
   D major, 80 BPM, 34 bars, 105 seconds. Deterministic: every visitor hears identical audio,
   so a recorded walk always lines up. Replace any layer with your own recording in the Studio. */
(function () {
  'use strict';
  const RR = (window.RR = window.RR || {});

  const SR = 24000;
  const BPM = 80;
  const BEAT = 60 / BPM;
  const BAR = BEAT * 4;
  const BARS = 34;
  const DURATION = BARS * BAR + 3; // 105 s including the final ring-out
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

  // progression starts on bar 1; bar 0 is a pickup on A
  const PROG = [
    { name: 'D', guitar: [50, 57, 61, 66], tone: [57, 62, 66, 69, 73] },
    { name: 'Bm', guitar: [47, 54, 57, 62], tone: [59, 62, 66, 69] },
    { name: 'G', guitar: [43, 50, 54, 59], tone: [55, 59, 62, 66] },
    { name: 'A', guitar: [45, 52, 55, 61], tone: [57, 61, 64, 67] }
  ];
  const chordAt = (bar) => (bar >= BARS - 1 ? PROG[0] : PROG[(((bar - 1) % 4) + 4) % 4]);

  // deterministic noise
  function rng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }
  const TABLE = new Float32Array(4097);
  for (let i = 0; i <= 4096; i++) TABLE[i] = Math.sin((i / 4096) * Math.PI * 2);
  const tsin = (ph) => TABLE[((ph - Math.floor(ph)) * 4096) | 0]; // ph in cycles

  /* ---------------- voice ---------------- */
  const PHRASES = {
    A: [[0, 1, 66], [1, 1, 69], [2, 1.5, 71], [3.5, 0.5, 69], [4, 2, 66], [6, 1, 64], [7, 1, 62], [8, 1, 64], [9, 1, 66], [10, 2, 67], [12, 3.5, 64]],
    B: [[0, 1, 69], [1, 0.5, 71], [1.5, 0.5, 69], [2, 2, 66], [4, 1.5, 74], [5.5, 0.5, 73], [6, 2, 71], [8, 1, 71], [9, 1, 69], [10, 1, 67], [11, 1, 66], [12, 1, 64], [13, 2.5, 66]],
    C: [[0, 1, 66], [1, 1, 69], [2, 2, 74], [4, 1, 73], [5, 1, 71], [6, 2, 69], [8, 1, 67], [9, 1, 71], [10, 1, 69], [11, 1, 67], [12, 1, 66], [13, 0.5, 64], [13.5, 2.5, 62]]
  };
  const VOICE_PLAN = [[1, 'A'], [5, 'B'], [9, 'C'], [13, 'A'], [25, 'B'], [29, 'C']];
  const VOWELS = {
    a: [850, 1220, 2810], e: [610, 2330, 2990], i: [310, 2790, 3310], o: [590, 920, 2710], u: [370, 950, 2670]
  };
  const SYLL = 'aoeauoaieoauoa';

  function voiceNotes() {
    const notes = [];
    let k = 0;
    VOICE_PLAN.forEach(([bar, p]) => {
      PHRASES[p].forEach(([b, d, m]) => {
        notes.push({ t0: bar * BAR + b * BEAT, dur: d * BEAT - 0.04, f: mtof(m), v: SYLL[k++ % SYLL.length] });
      });
    });
    return notes;
  }

  function renderVoice(N) {
    const out = new Float32Array(N);
    const notes = voiceNotes();
    const rnd = rng(11);
    // three formant band-passes, coefficients refreshed every 64 samples
    const st = [0, 0, 0].map(() => ({ x1: 0, x2: 0, y1: 0, y2: 0, b0: 0, b2: 0, a1: 0, a2: 0 }));
    const fGain = [1, 0.55, 0.28];
    const fQ = [7, 9, 11];
    let ni = -1, phase = 0, prevF = 0, glideFrom = 0, amp = 0;
    let curForm = VOWELS.a.slice(), fromForm = VOWELS.a.slice();
    let lp = 0;
    for (let n = 0; n < N; n++) {
      const t = n / SR;
      while (ni + 1 < notes.length && t >= notes[ni + 1].t0) {
        ni++;
        const nn = notes[ni];
        const prevEnd = ni > 0 ? notes[ni - 1].t0 + notes[ni - 1].dur : -10;
        glideFrom = nn.t0 - prevEnd < 0.2 && prevF > 0 ? prevF : nn.f;
        fromForm = curForm.slice();
      }
      if (ni < 0) continue;
      const note = notes[ni];
      const age = t - note.t0;
      const rel = t - (note.t0 + note.dur);
      if (rel > 0.6) { amp = 0; out[n] = 0; continue; }
      // pitch with portamento and a vibrato that blooms on held notes
      let f = note.f;
      if (age < 0.08) f = glideFrom * Math.pow(note.f / glideFrom, age / 0.08);
      const vib = 0.011 * RR_smooth(0.22, 0.7, age);
      f *= 1 + vib * Math.sin(2 * Math.PI * 5.1 * t) + 0.002 * Math.sin(2 * Math.PI * 0.7 * t);
      prevF = f;
      // envelope
      let target = 0.8 + 0.2 * RR_smooth(0, 0.8, age);
      if (rel > 0) target = Math.exp(-rel / 0.11);
      amp += (target - amp) * (age < 0.07 ? 0.0028 : 0.0016);
      // band-limited sawtooth (polyBLEP)
      const dt = f / SR;
      phase += dt;
      if (phase >= 1) phase -= 1;
      let saw = 2 * phase - 1;
      if (phase < dt) { const x = phase / dt; saw -= x + x - x * x - 1; }
      else if (phase > 1 - dt) { const x = (phase - 1) / dt; saw -= x * x + x + x + 1; }
      const src = saw * amp + (rnd() - 0.5) * 0.06 * amp;
      // formants
      if ((n & 63) === 0) {
        const vt = RR_smooth(0, 0.09, age);
        const tgt = VOWELS[note.v];
        for (let k = 0; k < 3; k++) {
          curForm[k] = fromForm[k] + (tgt[k] - fromForm[k]) * vt;
          const w0 = (2 * Math.PI * Math.min(curForm[k], SR * 0.45)) / SR;
          const alpha = Math.sin(w0) / (2 * fQ[k]);
          const a0 = 1 + alpha;
          st[k].b0 = alpha / a0; st[k].b2 = -alpha / a0;
          st[k].a1 = (-2 * Math.cos(w0)) / a0; st[k].a2 = (1 - alpha) / a0;
        }
      }
      let y = 0;
      for (let k = 0; k < 3; k++) {
        const s = st[k];
        const o = s.b0 * src + s.b2 * s.x2 - s.a1 * s.y1 - s.a2 * s.y2;
        s.x2 = s.x1; s.x1 = src; s.y2 = s.y1; s.y1 = o;
        y += o * fGain[k];
      }
      lp += (src - lp) * 0.05; // a little chest
      out[n] = y * 1.6 + lp * 0.22;
    }
    return out;
  }
  function RR_smooth(a, b, x) {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }

  /* ---------------- guitar (Karplus-Strong) ---------------- */
  function pluck(out, t0, f, ring, vel, bright, t60, seed) {
    const rnd = rng(seed);
    const start = Math.round(t0 * SR);
    const len = Math.min(out.length - start, Math.round(ring * SR));
    if (len <= 0) return;
    const D = SR / f - 0.5;
    const size = Math.ceil(D) + 4;
    const hist = new Float32Array(size);
    const g = Math.pow(0.001, 1 / (t60 * f));
    const exciteLen = Math.max(2, Math.round(D));
    let w = 0, lpN = 0, prev = 0;
    const fadeN = Math.round(0.05 * SR);
    for (let n = 0; n < len; n++) {
      let x = 0;
      if (n < exciteLen) { lpN += ((rnd() * 2 - 1) - lpN) * bright; x = lpN * vel; }
      let rp = w - D;
      while (rp < 0) rp += size;
      const i0 = Math.floor(rp), fr = rp - i0;
      const a = hist[i0 % size], b = hist[(i0 + 1) % size];
      const delayed = a + (b - a) * fr;
      const y = x + g * 0.5 * (delayed + prev);
      prev = delayed;
      hist[w] = y;
      w = (w + 1) % size;
      let e = 1;
      if (n > len - fadeN) e = (len - n) / fadeN;
      out[start + n] += y * e;
    }
  }

  const SOLO = [
    [0, 0.5, 74], [0.5, 0.5, 76], [1, 1, 78], [2, 0.5, 81], [2.5, 0.5, 78], [3, 1, 76],
    [4, 1.5, 74], [5.5, 0.5, 73], [6, 1, 71], [7, 1, 74],
    [8, 0.5, 71], [8.5, 0.5, 74], [9, 1, 79], [10, 1, 78], [11, 1, 74],
    [12, 1.5, 76], [13.5, 0.5, 73], [14, 2, 69],
    [16, 0.5, 78], [16.5, 0.5, 81], [17, 1, 83], [18, 0.5, 81], [18.5, 0.5, 78], [19, 1, 81],
    [20, 1, 86], [21, 1, 83], [22, 1, 81], [23, 1, 78],
    [24, 0.5, 79], [24.5, 0.5, 78], [25, 1, 74], [26, 0.5, 76], [26.5, 0.5, 78], [27, 1, 79],
    [28, 2, 81], [30, 1, 76], [31, 1, 73]
  ];
  const ARP = [0, 2, 1, 3, 2, 1, 3, 2];

  function renderGuitar(N) {
    const out = new Float32Array(N);
    const rnd = rng(23);
    let seed = 100;
    for (let bar = 0; bar < BARS; bar++) {
      const ch = chordAt(bar).guitar;
      const t = bar * BAR;
      const solo = bar >= 17 && bar <= 24;
      if (bar === BARS - 1) {
        ch.concat([ch[0] + 12]).forEach((m, k) => pluck(out, t + k * 0.03, mtof(m), 3.2, 0.75, 0.55, 3.0, seed++));
        continue;
      }
      if (solo) {
        // soft strums under the solo
        [0, 2].forEach((beat) => ch.forEach((m, k) => pluck(out, t + beat * BEAT + k * 0.018, mtof(m), BEAT * 2, 0.32, 0.35, 1.6, seed++)));
        continue;
      }
      const vel = bar === 0 ? 0.7 : 0.55;
      for (let e = 0; e < 8; e++) {
        const m = ch[ARP[e]];
        const jitter = (rnd() - 0.5) * 0.008;
        const accent = e % 2 === 0 ? 1 : 0.78;
        pluck(out, t + e * (BEAT / 2) + jitter, mtof(m), 1.9, vel * accent * (0.9 + rnd() * 0.2), 0.5, 2.2, seed++);
      }
    }
    // the solo, an octave above the voice's range
    SOLO.forEach(([b, d, m]) => {
      pluck(out, 17 * BAR + b * BEAT, mtof(m), d * BEAT + 0.6, 1.0, 0.75, 1.6, seed++);
    });
    // small amplifier colour: soft clipping and a speaker roll-off
    let lp = 0, lp2 = 0;
    for (let n = 0; n < N; n++) {
      const x = Math.tanh(out[n] * 1.8) / 1.4;
      lp += (x - lp) * 0.55;
      lp2 += (lp - lp2) * 0.6;
      out[n] = lp2;
    }
    return out;
  }

  /* ---------------- rhythm on the table ---------------- */
  function addTick(out, t0, vel, rnd) {
    const s = Math.round(t0 * SR), len = Math.round(0.06 * SR);
    let bp1 = 0, bp2 = 0;
    const w = (2 * Math.PI * 3200) / SR, q = 0.45;
    for (let n = 0; n < len && s + n < out.length; n++) {
      const env = Math.exp(-n / (0.004 * SR));
      const x = (rnd() * 2 - 1) * env;
      // two-pole resonator for the noise
      const y = x + 2 * Math.cos(w) * (1 - q * 0.1) * bp1 - (1 - q * 0.2) * bp2;
      bp2 = bp1; bp1 = y * 0.5;
      const wood = Math.sin((2 * Math.PI * 1720 * n) / SR) * Math.exp(-n / (0.012 * SR));
      out[s + n] += (bp1 * 0.6 + wood * 0.5) * vel;
    }
  }
  const TIN_P = [1183, 2051, 2894, 3722, 4630, 5975];
  const TIN_A = [1, 0.7, 0.5, 0.36, 0.24, 0.14];
  const TIN_D = [0.42, 0.3, 0.22, 0.16, 0.12, 0.09];
  function addTin(out, t0, vel, rnd) {
    const s = Math.round(t0 * SR), len = Math.round(0.6 * SR);
    for (let n = 0; n < len && s + n < out.length; n++) {
      const tt = n / SR;
      let y = 0;
      for (let k = 0; k < 6; k++) y += TIN_A[k] * Math.exp(-tt / TIN_D[k]) * tsin(TIN_P[k] * tt);
      y += (rnd() * 2 - 1) * Math.exp(-tt / 0.03) * 0.5;
      out[s + n] += y * 0.32 * vel;
    }
  }
  function addKnock(out, t0, vel, rnd) {
    const s = Math.round(t0 * SR), len = Math.round(0.3 * SR);
    let ph = 0, lp = 0;
    for (let n = 0; n < len && s + n < out.length; n++) {
      const tt = n / SR;
      const f = 65 + 75 * Math.exp(-tt / 0.03);
      ph += f / SR;
      lp += ((rnd() * 2 - 1) - lp) * 0.08;
      out[s + n] += (tsin(ph) * Math.exp(-tt / 0.11) + lp * Math.exp(-tt / 0.02) * 0.8) * vel;
    }
  }
  function renderRhythm(N) {
    const out = new Float32Array(N);
    const rnd = rng(37);
    for (let bar = 0; bar < BARS; bar++) {
      const t = bar * BAR;
      const j = () => (rnd() - 0.5) * 0.01;
      if (bar === 0) { for (let b = 0; b < 4; b++) addTick(out, t + b * BEAT + j(), 0.45, rnd); continue; }
      if (bar === BARS - 1) { addKnock(out, t, 0.9, rnd); addTin(out, t + 0.01, 0.8, rnd); continue; }
      const full = bar >= 9;
      for (let e = 0; e < 8; e++) {
        const vel = (e % 2 === 0 ? 0.85 : 0.5) * (0.85 + rnd() * 0.3);
        addTick(out, t + e * (BEAT / 2) + j(), vel, rnd);
      }
      addTin(out, t + 1 * BEAT + j(), 0.8, rnd);
      addTin(out, t + 3 * BEAT + j(), 0.9, rnd);
      if (full) {
        addKnock(out, t + j(), 0.9, rnd);
        addKnock(out, t + 2.5 * BEAT + j(), 0.6, rnd);
      }
      if (bar % 2 === 0 && bar >= 16 && bar <= 24) {
        for (let k = 0; k < 4; k++) addTick(out, t + 3 * BEAT + k * (BEAT / 4) + j(), 0.4 + k * 0.12, rnd);
      }
    }
    return out;
  }

  /* ---------------- sustained tone through the window ---------------- */
  function renderTone(N) {
    const out = new Float32Array(N);
    const rnd = rng(53);
    const CR = 64; // control-rate block
    const pitches = {};
    for (let bar = 0; bar < BARS; bar++) chordAt(bar).tone.forEach((m) => { pitches[m] = true; });
    pitches[50] = true; // pedal D
    const list = Object.keys(pitches).map(Number);
    const fadeX = 0.7; // chord crossfade half-width in seconds
    function chordEnv(m, t) {
      if (m === 50) return 0.55;
      let a = 0;
      for (let bar = Math.max(0, Math.floor(t / BAR) - 1); bar <= Math.min(BARS - 1, Math.floor(t / BAR) + 1); bar++) {
        if (chordAt(bar).tone.indexOf(m) < 0) continue;
        const s = bar * BAR, e = bar === BARS - 1 ? DURATION + 5 : (bar + 1) * BAR;
        const up = RR_smooth(s - fadeX, s + fadeX, t), down = 1 - RR_smooth(e - fadeX, e + fadeX, t);
        a = Math.max(a, Math.min(up, down));
      }
      return a;
    }
    const states = list.map((m, i) => ({ m, f: mtof(m), p1: rnd(), p2: rnd(), p3: rnd(), trem: 0.09 + i * 0.013, a: 0, aT: 0 }));
    let air = 0, air2 = 0;
    for (let n0 = 0; n0 < N; n0 += CR) {
      const t = n0 / SR;
      const global = RR_smooth(0, 1.6, t) * (1 - RR_smooth(DURATION - 3.5, DURATION - 0.2, t)) * (1 + 0.25 * RR_smooth(16.5 * BAR, 17.5 * BAR, t) * (1 - RR_smooth(24.5 * BAR, 25.5 * BAR, t)));
      states.forEach((s) => {
        s.aT = chordEnv(s.m, t) * global * (0.82 + 0.18 * Math.sin(2 * Math.PI * s.trem * t + s.p3 * 6));
      });
      const end = Math.min(N, n0 + CR);
      for (let n = n0; n < end; n++) {
        let y = 0;
        for (let k = 0; k < states.length; k++) {
          const s = states[k];
          s.a += (s.aT - s.a) * 0.002;
          if (s.a < 0.0005) continue;
          s.p1 += (s.f * 1.0023) / SR;
          s.p2 += (s.f * 0.9977) / SR;
          if (s.p1 > 1) s.p1 -= 1;
          if (s.p2 > 1) s.p2 -= 1;
          y += s.a * (tsin(s.p1) + tsin(s.p2) + 0.22 * tsin(s.p1 * 2) + 0.07 * tsin(s.p2 * 3));
        }
        air += ((rnd() * 2 - 1) - air) * 0.02;
        air2 += (air - air2) * 0.05;
        out[n] = y * 0.2 + air2 * 0.35 * (global > 0 ? 1 : 0);
      }
    }
    return out;
  }

  function normalise(buf, targetRms, peakMax) {
    let sum = 0, peak = 0;
    for (let i = 0; i < buf.length; i++) { sum += buf[i] * buf[i]; const a = Math.abs(buf[i]); if (a > peak) peak = a; }
    const rms = Math.sqrt(sum / buf.length) || 1;
    let g = targetRms / rms;
    if (peak * g > peakMax) g = peakMax / peak;
    for (let i = 0; i < buf.length; i++) buf[i] *= g;
  }

  const yieldUI = () => new Promise((r) => setTimeout(r, 0));

  RR.Demo = {
    sampleRate: SR,
    duration: DURATION,
    bpm: BPM,
    bars: BARS,
    composition: 'demo-composition-1',
    layers: {
      voice: { label: 'Voice', role: 'a wordless sung melody' },
      guitar: { label: 'Guitar', role: 'plucked arpeggios and a solo in bars 17–24' },
      rhythm: { label: 'Pencil and tin', role: 'the rhythm, tapped on the table' },
      tone: { label: 'Window tone', role: 'a sustained chord from outside' }
    },
    _cache: null,
    async render(onProgress) {
      if (this._cache) return this._cache;
      const N = Math.ceil(DURATION * SR);
      const res = {};
      const jobs = [
        ['tone', renderTone, 0.07, 0.6],
        ['rhythm', renderRhythm, 0.05, 0.85],
        ['guitar', renderGuitar, 0.085, 0.8],
        ['voice', renderVoice, 0.1, 0.8]
      ];
      for (let i = 0; i < jobs.length; i++) {
        const [id, fn, rms, pk] = jobs[i];
        await yieldUI();
        const b = fn(N);
        normalise(b, rms, pk);
        res[id] = b;
        if (onProgress) onProgress((i + 1) / jobs.length);
      }
      this._cache = res;
      return res;
    }
  };
})();
