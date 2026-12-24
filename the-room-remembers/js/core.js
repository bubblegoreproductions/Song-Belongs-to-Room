/* THE ROOM REMEMBERS — shared helpers: geometry, the mix law, versions, storage.
   Everything here is used identically by the live room, by replays and by the Studio. */
(function () {
  'use strict';
  const RR = (window.RR = window.RR || {});

  RR.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  RR.lerp = (a, b, t) => a + (b - a) * t;
  RR.smoothstep = (a, b, x) => {
    const t = RR.clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  RR.dbToGain = (db) => Math.pow(10, db / 20);
  RR.gainToDb = (g) => (g <= 0.000001 ? -120 : 20 * Math.log10(g));
  RR.fmtTime = (s) => {
    if (!isFinite(s) || s < 0) s = 0;
    const m = Math.floor(s / 60);
    const r = Math.floor(s % 60);
    return m + ':' + String(r).padStart(2, '0');
  };
  RR.fmtBytes = (n) => {
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(2) + ' MB';
  };
  RR.uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  RR.escape = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- the numbers that shape how the room plays (mirrored in MECHANICS.md) ---------- */
  RR.MECH = {
    walkSpeed: 0.30,        // room-widths per second, top walking speed
    walkAccel: 1.1,         // room-widths per second^2
    arriveRadius: 0.004,    // stop when this close to a target
    keySpeedFactor: 0.85,   // arrow keys walk slightly slower than a click-walk
    smoothGain: 0.06,       // seconds, time constant for gain changes
    smoothPan: 0.08,        // seconds, time constant for pan changes
    smoothFilter: 0.09,     // seconds, time constant for the distance filter
    panLimit: 0.35,         // restrained stereo placement (±35%)
    panScale: 2.2,          // how quickly a source moves sideways as you pass it
    airNear: 18000,         // Hz, filter cutoff right next to a source
    airFar: 1500,           // Hz, cutoff at the edge of a source's range
    stemBusDb: -4.5,        // headroom for the stem mix before the safety limiter
    recordLimit: 90,        // seconds, longest take
    countdown: 3,           // countdown beats before a take
    countdownBeat: 0.8,     // seconds per countdown beat
    recordRate: 20,         // stored route samples per second
    linkRate: 10,           // route samples per second inside a share link
    linkMaxChars: 1800,     // beyond this a walk is offered as a file instead of a link
    masterPower: 3          // sharpness of the stereo-master blend between positions
  };

  /* ---------- geometry in room space ----------
     Positions are stored normalised to the room image (0..1 across, 0..1 down) so a path recorded
     on a wide monitor follows the same floor on an iPhone. Distances are measured in "room widths",
     with vertical image distance stretched by the image aspect and the floor's depth factor. */
  RR.metric = (room) => {
    const art = room.artwork && room.artwork.room;
    const aspect = art && art.width ? art.height / art.width : 0.625;
    return { ky: aspect * (room.depthScale || 1.6) };
  };
  RR.dist = (a, b, m) => {
    const dx = a.x - b.x;
    const dy = (a.y - b.y) * m.ky;
    return Math.sqrt(dx * dx + dy * dy);
  };
  RR.pointInPoly = (p, poly) => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if (yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  RR.clampToFloor = (p, poly) => {
    if (!poly || poly.length < 3 || RR.pointInPoly(p, poly)) return { x: p.x, y: p.y };
    let best = null, bd = Infinity;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const ax = poly[j][0], ay = poly[j][1], bx = poly[i][0], by = poly[i][1];
      const vx = bx - ax, vy = by - ay;
      const len = vx * vx + vy * vy || 1e-9;
      const t = RR.clamp(((p.x - ax) * vx + (p.y - ay) * vy) / len, 0, 1);
      const qx = ax + vx * t, qy = ay + vy * t;
      const d = (qx - p.x) * (qx - p.x) + (qy - p.y) * (qy - p.y);
      if (d < bd) { bd = d; best = { x: qx, y: qy }; }
    }
    // nudge a hair inside so the point counts as on the floor
    const c = RR.polyCentroid(poly);
    return { x: best.x + (c.x - best.x) * 0.002, y: best.y + (c.y - best.y) * 0.002 };
  };
  RR.polyCentroid = (poly) => {
    let x = 0, y = 0;
    poly.forEach((p) => { x += p[0]; y += p[1]; });
    return { x: x / poly.length, y: y / poly.length };
  };
  RR.standSpot = (room, src) => {
    if (src.stand) return RR.clampToFloor(src.stand, room.floor);
    return RR.clampToFloor({ x: src.x, y: src.y + 0.06 }, room.floor);
  };

  /* ---------- the mix law ----------
     One pure function of (room, listener position). The live room, a replay and the Studio audition
     all call it, so a replayed walk reproduces the same mix at the same moment. */
  RR.sourceCurve = (src, d) => {
    const near = src.near != null ? src.near : 0.05;
    const range = Math.max(near + 0.02, src.range != null ? src.range : 0.6);
    const t = RR.clamp((d - near) / (range - near), 0, 1);
    const shape = 0.5 * (1 + Math.cos(Math.PI * t)); // raised cosine: broad, no cliff edge
    const floorG = RR.dbToGain(src.farDb != null ? src.farDb : -60);
    const far = src.farDb != null && src.farDb <= -60 ? 0 : floorG;
    return { t, gain: far + (1 - far) * shape };
  };
  RR.computeMix = (room, pos) => {
    const m = RR.metric(room);
    const M = RR.MECH;
    if (room.mode === 'master') {
      const ps = (room.master && room.master.positions) || [];
      const w = ps.map((p) => 1 / (Math.pow(RR.dist(pos, p, m), M.masterPower) + 0.0001));
      const sum = w.reduce((a, b) => a + b, 0) || 1;
      return { mode: 'master', weights: w.map((v) => v / sum), positions: ps.map((p) => p.id) };
    }
    const out = [];
    let power = 0;
    (room.sources || []).forEach((s) => {
      const d = RR.dist(pos, s, m);
      const c = RR.sourceCurve(s, d);
      const level = RR.dbToGain(s.levelDb || 0) * (s.muted ? 0 : 1);
      const g = c.gain * level;
      power += g * g;
      let pan = RR.clamp((s.x - pos.x) * M.panScale, -1, 1) * M.panLimit * (s.panWidth != null ? s.panWidth : 1);
      pan *= RR.smoothstep(0.0, 0.12, d); // no sudden swap when walking straight through a source
      const cutoff = M.airNear * Math.pow(M.airFar / M.airNear, Math.pow(c.t, 1.1));
      out.push({ id: s.id, gain: g, pan, cutoff, focus: c.gain });
    });
    // gentle overlap compensation: keep headroom when several parts stack up
    const norm = 1 / Math.sqrt(Math.max(1, power / 1.2));
    out.forEach((o) => { o.gain *= norm; });
    return { mode: 'stems', sources: out, norm };
  };

  /* ---------- room versions ----------
     The version is a fingerprint of everything that changes what a walk sounds like. */
  RR.canonical = (v) => {
    if (Array.isArray(v)) return '[' + v.map(RR.canonical).join(',') + ']';
    if (v && typeof v === 'object') {
      return '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + RR.canonical(v[k])).join(',') + '}';
    }
    if (typeof v === 'number') return String(Math.round(v * 10000) / 10000);
    return JSON.stringify(v);
  };
  RR.hash = (str) => {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  };
  RR.roomVersion = (room) => {
    const art = (room.artwork && room.artwork.room) || {};
    const pick = {
      mode: room.mode,
      composition: room.composition || null,
      floor: room.floor,
      depthScale: room.depthScale || 1.6,
      start: room.start,
      art: [art.width || 0, art.height || 0],
      excerpt: room.excerpt || null,
      sources: room.mode === 'master' ? null : (room.sources || []).map((s) => ({ id: s.id, x: s.x, y: s.y, levelDb: s.levelDb || 0, range: s.range, near: s.near, farDb: s.farDb, panWidth: s.panWidth, media: RR.mediaKey(s.media) })),
      master: room.mode === 'master' && room.master ? { media: RR.mediaKey(room.master.media), positions: room.master.positions.map((p) => ({ id: p.id, x: p.x, y: p.y, trimDb: p.trimDb || 0, amount: p.amount })) } : null
    };
    return RR.hash(RR.canonical(pick));
  };
  RR.mediaKey = (media) => {
    if (!media) return null;
    if (media.demo) return 'demo:' + media.demo;
    return [media.name || media.src || '', media.size || 0, Math.round((media.duration || 0) * 100)].join('|');
  };

  /* ---------- public address detection ----------
     A link only counts as shareable when the page is served from a real public address. */
  RR.isPublicLocation = (loc) => {
    loc = loc || window.location;
    if (!/^https?:$/.test(loc.protocol)) return false;
    const h = loc.hostname;
    if (!h || h === 'localhost' || h.endsWith('.local') || h.endsWith('.localhost')) return false;
    if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) return false;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return false;
    if (h === '[::1]' || h === '::1' || /^\[?f[cd]/i.test(h) || /^\[?fe80/i.test(h)) return false;
    if (h === '0.0.0.0') return false;
    return true;
  };

  /* ---------- tiny IndexedDB key/value store (Studio drafts, artwork, folder handles, walks) ---------- */
  RR.idb = (function () {
    let dbp = null;
    const open = () => {
      if (dbp) return dbp;
      dbp = new Promise((resolve, reject) => {
        if (!window.indexedDB) return reject(new Error('no indexedDB'));
        const r = indexedDB.open('the-room-remembers', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      return dbp;
    };
    const tx = (mode, fn) => open().then((db) => new Promise((resolve, reject) => {
      const t = db.transaction('kv', mode);
      const st = t.objectStore('kv');
      const req = fn(st);
      t.oncomplete = () => resolve(req && req.result);
      t.onerror = () => reject(t.error);
    }));
    return {
      get: (k) => tx('readonly', (s) => s.get(k)),
      set: (k, v) => tx('readwrite', (s) => s.put(v, k)),
      del: (k) => tx('readwrite', (s) => s.delete(k)),
      keys: () => tx('readonly', (s) => s.getAllKeys())
    };
  })();

  /* local walk storage (private to this browser) */
  RR.walkStore = {
    key: (roomId) => 'rr.walks.' + roomId,
    list(roomId) {
      try { return JSON.parse(localStorage.getItem(this.key(roomId)) || '[]'); } catch (e) { return []; }
    },
    save(roomId, walk) {
      const all = this.list(roomId).filter((w) => w.id !== walk.id);
      all.unshift(walk);
      localStorage.setItem(this.key(roomId), JSON.stringify(all.slice(0, 40)));
    },
    remove(roomId, id) {
      localStorage.setItem(this.key(roomId), JSON.stringify(this.list(roomId).filter((w) => w.id !== id)));
    }
  };

  RR.download = (name, data, type) => {
    const blob = data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  };

  RR.emitter = () => {
    const h = {};
    return {
      on(n, f) { (h[n] = h[n] || []).push(f); },
      emit(n, a) { (h[n] || []).forEach((f) => { try { f(a); } catch (e) { console.error(e); } }); }
    };
  };
})();
