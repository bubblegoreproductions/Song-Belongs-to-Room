/* THE ROOM REMEMBERS — recorded walks.
   A walk is the listener's smoothed path against elapsed song time, in normalised room
   coordinates, tagged with the room version it was made in. No microphone is involved. */
(function () {
  'use strict';
  const RR = (window.RR = window.RR || {});
  const round = (v, d) => Math.round(v * d) / d;

  class Recorder {
    constructor() { this.raw = []; this.active = false; }
    begin(pos) {
      this.raw = [[0, pos.x, pos.y]];
      this.active = true;
    }
    /* called every frame while the music is playing; nothing is added while paused */
    sample(t, pos) {
      if (!this.active) return;
      const last = this.raw[this.raw.length - 1];
      if (t > last[0] + 1 / 90) this.raw.push([t, pos.x, pos.y]);
    }
    finish(endT, pos) {
      this.active = false;
      const last = this.raw[this.raw.length - 1];
      if (pos && endT > last[0]) this.raw.push([endT, pos.x, pos.y]);
      const dur = Math.max(0, endT);
      const rate = RR.MECH.recordRate;
      const pts = [];
      const n = Math.floor(dur * rate + 1e-6);
      for (let i = 0; i <= n; i++) {
        const t = i / rate;
        const p = interp(this.raw, t);
        pts.push([round(t, 1000), round(p.x, 10000), round(p.y, 10000)]);
      }
      if (pts.length === 0 || pts[pts.length - 1][0] < dur - 1e-3) {
        const p = interp(this.raw, dur);
        pts.push([round(dur, 1000), round(p.x, 10000), round(p.y, 10000)]);
      }
      return { duration: round(dur, 1000), rate, points: pts };
    }
  }

  function interp(pts, t) {
    if (!pts || !pts.length) return { x: 0.5, y: 0.8 };
    if (t <= pts[0][0]) return { x: pts[0][1], y: pts[0][2] };
    const L = pts.length - 1;
    if (t >= pts[L][0]) return { x: pts[L][1], y: pts[L][2] };
    let lo = 0, hi = L;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pts[mid][0] <= t) lo = mid; else hi = mid; }
    const a = pts[lo], b = pts[hi];
    const f = (t - a[0]) / (b[0] - a[0] || 1);
    return { x: a[1] + (b[1] - a[1]) * f, y: a[2] + (b[2] - a[2]) * f };
  }

  function makeWalk(take, room, name) {
    return {
      format: 'room-remembers/walk',
      formatVersion: 1,
      id: RR.uid(),
      name: name || 'Walk',
      created: new Date().toISOString(),
      room: { id: room.id, version: RR.roomVersion(room), revision: room.revision || 1, title: room.title || '' },
      duration: take.duration,
      rate: take.rate,
      start: { x: take.points[0][1], y: take.points[0][2] },
      points: take.points
    };
  }

  function validate(w) {
    if (!w || w.format !== 'room-remembers/walk' || !Array.isArray(w.points) || !w.points.length) throw new Error('This is not a walk file from The Room Remembers.');
    if (!w.room || !w.room.version) throw new Error('This walk does not say which room it belongs to.');
    w.points = w.points.filter((p) => Array.isArray(p) && p.length >= 3 && p.every((v) => typeof v === 'number' && isFinite(v)));
    w.points.forEach((p) => { p[1] = RR.clamp(p[1], 0, 1); p[2] = RR.clamp(p[2], 0, 1); });
    if (!w.points.length) throw new Error('This walk has no route in it.');
    w.duration = Math.min(RR.MECH.recordLimit + 0.5, Number(w.duration) || w.points[w.points.length - 1][0]);
    return w;
  }

  /* ---------- compact link encoding ----------
     header: format byte, room version (4 bytes), name, duration, sample count, then the route
     as zig-zag varint deltas on a 4096-step grid at 10 samples per second; deflated when the
     browser can, then base64url. */
  function varint(arr, v) { v = Math.max(0, Math.round(v)); while (v > 127) { arr.push((v & 127) | 128); v = Math.floor(v / 128); } arr.push(v); }
  const zz = (v) => (v < 0 ? -2 * v - 1 : 2 * v);
  const unzz = (v) => (v & 1 ? -(v + 1) / 2 : v / 2);
  function readVar(bytes, st) { let v = 0, mul = 1, b; do { b = bytes[st.i++]; if (b === undefined) throw new Error('This walk link is incomplete.'); v += (b & 127) * mul; mul *= 128; } while (b & 128); return v; }
  function b64url(bytes) { let s = ''; for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function unb64url(str) { str = str.replace(/-/g, '+').replace(/_/g, '/'); while (str.length % 4) str += '='; const s = atob(str); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; }
  async function pipe(bytes, Stream, kind) {
    const s = new Blob([bytes]).stream().pipeThrough(new Stream(kind));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  async function encodeLink(walk) {
    const rate = RR.MECH.linkRate;
    const out = [1];
    const ver = walk.room.version;
    for (let i = 0; i < 4; i++) out.push(parseInt(ver.substr(i * 2, 2), 16) || 0);
    const name = new TextEncoder().encode((walk.name || '').slice(0, 60));
    varint(out, name.length); name.forEach((b) => out.push(b));
    varint(out, walk.duration * 100);
    const n = Math.floor(walk.duration * rate) + 1;
    varint(out, n);
    let px = 0, py = 0;
    for (let i = 0; i < n; i++) {
      const p = interp(walk.points, Math.min(walk.duration, i / rate));
      const qx = Math.round(p.x * 4095), qy = Math.round(p.y * 4095);
      varint(out, zz(qx - px)); varint(out, zz(qy - py));
      px = qx; py = qy;
    }
    let bytes = new Uint8Array(out);
    let tag = 'r';
    if (window.CompressionStream) {
      try { const z = await pipe(bytes, CompressionStream, 'deflate-raw'); if (z.length < bytes.length) { bytes = z; tag = 'z'; } } catch (e) { /* keep raw */ }
    }
    return tag + '.' + b64url(bytes);
  }
  async function decodeLink(code) {
    const dot = code.indexOf('.');
    if (dot < 0) throw new Error('This walk link is not recognised.');
    const tag = code.slice(0, dot);
    let bytes = unb64url(code.slice(dot + 1));
    if (tag === 'z') {
      if (!window.DecompressionStream) throw new Error('This browser cannot open compressed walk links. Ask for the walk file instead.');
      bytes = await pipe(bytes, DecompressionStream, 'deflate-raw');
    }
    const st = { i: 0 };
    if (bytes[st.i++] !== 1) throw new Error('This walk link was made by a newer version.');
    let ver = '';
    for (let i = 0; i < 4; i++) ver += bytes[st.i++].toString(16).padStart(2, '0');
    const nl = readVar(bytes, st);
    const name = new TextDecoder().decode(bytes.slice(st.i, st.i + nl)); st.i += nl;
    const duration = readVar(bytes, st) / 100;
    const n = readVar(bytes, st);
    const rate = RR.MECH.linkRate;
    const pts = [];
    let qx = 0, qy = 0;
    for (let i = 0; i < n; i++) {
      qx += unzz(readVar(bytes, st)); qy += unzz(readVar(bytes, st));
      pts.push([round(Math.min(duration, i / rate), 1000), round(qx / 4095, 10000), round(qy / 4095, 10000)]);
    }
    return validate({ format: 'room-remembers/walk', formatVersion: 1, id: 'link-' + ver + '-' + n, name: name || 'Shared walk', room: { version: ver }, duration, rate, points: pts, start: { x: pts[0][1], y: pts[0][2] }, fromLink: true });
  }

  RR.Walks = { Recorder, interp, makeWalk, validate, encodeLink, decodeLink,
    positionAt: (walk, t) => interp(walk.points, t),
    toFile: (walk) => JSON.stringify(walk, null, 0).replace(/\],\[/g, '],\n['),
    fileName: (walk) => (walk.name || 'walk').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() + '.walk.json'
  };
})();
