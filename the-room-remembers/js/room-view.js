/* THE ROOM REMEMBERS — the room on screen: artwork, the listener's position, walking.
   Coordinates are always normalised to the artwork (0..1), never to the screen. */
(function () {
  'use strict';
  const RR = (window.RR = window.RR || {});

  class RoomView {
    constructor(canvas, opts) {
      this.canvas = canvas;
      this.g = canvas.getContext('2d');
      this.opts = opts || {};
      this.room = null;
      this.image = null;
      this.pos = { x: 0.5, y: 0.8 };
      this.vel = { x: 0, y: 0 };   // in metric units per second
      this.target = null;
      this.keys = { left: false, right: false, up: false, down: false };
      this.inputEnabled = true;
      this.dragging = false;
      this.reducedMotion = false;
      this.showLabels = true;
      this.trace = null;          // [[t,x,y],...] route to draw
      this.traceUpTo = null;      // draw only up to this song time
      this.liveTrail = [];
      this.motes = [];
      this.editor = null;         // editor overlay hooks
      this.dpr = 1;
      this.rect = { x: 0, y: 0, w: 1, h: 1 };
      this.time = 0;
      this.moved = 0;             // distance walked (room widths), for hints and tests
      this._bind();
      this.resize();
    }
    setRoom(room, image) {
      this.room = room;
      this.image = image;
      this.resize();
    }
    setPos(p) {
      this.pos = RR.clampToFloor(p, this.room && this.room.floor);
    }
    resize() {
      const c = this.canvas;
      const target = this.opts.fitCanvas ? c : c.parentElement;
      const box = target ? target.getBoundingClientRect() : { width: 800, height: 500 };
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = Math.max(1, Math.round(box.width)), H = Math.max(1, Math.round(box.height));
      c.width = Math.round(W * this.dpr);
      c.height = Math.round(H * this.dpr);
      if (!this.opts.fitCanvas) {
        c.style.width = W + 'px';
        c.style.height = H + 'px';
      }
      const art = this.room && this.room.artwork && this.room.artwork.room;
      const ar = art && art.width ? art.width / art.height : 1.6;
      let w = W, h = W / ar;
      if (h > H) { h = H; w = H * ar; }
      this.rect = { x: (W - w) / 2, y: (H - h) / 2, w, h };
    }
    toRoom(cx, cy) {
      const b = this.canvas.getBoundingClientRect();
      const x = (cx - b.left - this.rect.x) / this.rect.w;
      const y = (cy - b.top - this.rect.y) / this.rect.h;
      return { x, y, inside: x >= 0 && x <= 1 && y >= 0 && y <= 1 };
    }
    toScreen(p) {
      return { x: this.rect.x + p.x * this.rect.w, y: this.rect.y + p.y * this.rect.h };
    }

    /* ---------- input ---------- */
    _bind() {
      const c = this.canvas;
      c.style.touchAction = 'none';
      c.addEventListener('pointerdown', (e) => {
        const p = this.toRoom(e.clientX, e.clientY);
        if (this.editor && this.editor.down && this.editor.down(p, e)) { this.dragging = 'editor'; c.setPointerCapture(e.pointerId); e.preventDefault(); return; }
        if (!this.inputEnabled || !p.inside) return;
        this.dragging = true;
        try { c.setPointerCapture(e.pointerId); } catch (err) { /* */ }
        this.walkTo(p);
        e.preventDefault();
      });
      c.addEventListener('pointermove', (e) => {
        const p = this.toRoom(e.clientX, e.clientY);
        if (this.dragging === 'editor') { this.editor.move && this.editor.move(p, e); return; }
        if (this.editor && this.editor.hover) this.editor.hover(p, e);
        if (!this.dragging || !this.inputEnabled) return;
        this.walkTo(p);
      });
      const up = (e) => {
        if (this.dragging === 'editor' && this.editor.up) this.editor.up(this.toRoom(e.clientX, e.clientY), e);
        this.dragging = false;
      };
      c.addEventListener('pointerup', up);
      c.addEventListener('pointercancel', up);
      // Review, sharing, and other controls change the space available for the floor.
      if (window.ResizeObserver && c.parentElement) {
        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(this.opts.fitCanvas ? c : c.parentElement);
      } else window.addEventListener('resize', () => this.resize());
    }
    walkTo(p) {
      if (!this.room) return;
      this.target = RR.clampToFloor({ x: RR.clamp(p.x, 0, 1), y: RR.clamp(p.y, 0, 1) }, this.room.floor);
      if (this.opts.onWalk) this.opts.onWalk(this.target);
    }
    stopWalking() {
      this.target = null;
      this.vel = { x: 0, y: 0 };
      this.keys = { left: false, right: false, up: false, down: false };
    }

    /* ---------- walking: smoothed, with acceleration and a soft arrival ---------- */
    step(dt) {
      if (!this.room) return;
      dt = Math.min(dt, 0.1);
      const M = RR.MECH;
      const ky = RR.metric(this.room).ky;
      let dx = 0, dy = 0;
      const k = this.keys;
      let desired = { x: 0, y: 0 };
      if (this.inputEnabled && (k.left || k.right || k.up || k.down)) {
        dx = (k.right ? 1 : 0) - (k.left ? 1 : 0);
        dy = (k.down ? 1 : 0) - (k.up ? 1 : 0);
        const l = Math.hypot(dx, dy) || 1;
        desired = { x: (dx / l) * M.walkSpeed * M.keySpeedFactor, y: (dy / l) * M.walkSpeed * M.keySpeedFactor };
        this.target = null;
      } else if (this.target) {
        const tx = this.target.x - this.pos.x;
        const ty = (this.target.y - this.pos.y) * ky;
        const d = Math.hypot(tx, ty);
        if (d < M.arriveRadius) {
          desired = { x: 0, y: 0 };
          if (Math.hypot(this.vel.x, this.vel.y) < 0.02) { this.target = null; this.vel = { x: 0, y: 0 }; }
        } else {
          const sp = Math.min(M.walkSpeed, Math.sqrt(2 * M.walkAccel * d) * 0.92);
          desired = { x: (tx / d) * sp, y: (ty / d) * sp };
        }
      }
      let ax = desired.x - this.vel.x, ay = desired.y - this.vel.y;
      const al = Math.hypot(ax, ay);
      const maxA = M.walkAccel * dt * 1.6;
      if (al > maxA) { ax = (ax / al) * maxA; ay = (ay / al) * maxA; }
      this.vel.x += ax; this.vel.y += ay;
      if (Math.hypot(this.vel.x, this.vel.y) < 1e-5) return;
      const np = { x: this.pos.x + this.vel.x * dt, y: this.pos.y + (this.vel.y * dt) / ky };
      const cp = RR.clampToFloor(np, this.room.floor);
      if (Math.abs(cp.x - np.x) > 1e-6) this.vel.x *= 0.3;
      if (Math.abs(cp.y - np.y) > 1e-6) this.vel.y *= 0.3;
      this.moved += Math.hypot(cp.x - this.pos.x, (cp.y - this.pos.y) * ky);
      this.pos = cp;
    }
    get walking() { return !!this.target || Math.hypot(this.vel.x, this.vel.y) > 0.01; }

    /* ---------- drawing ---------- */
    draw(mix, now) {
      const g = this.g, d = this.dpr;
      const W = this.canvas.width / d, H = this.canvas.height / d;
      g.setTransform(d, 0, 0, d, 0, 0);
      g.fillStyle = '#120d0a';
      g.fillRect(0, 0, W, H);
      const r = this.rect;
      if (this.image && this.image.complete && this.image.naturalWidth) {
        g.drawImage(this.image, r.x, r.y, r.w, r.h);
      } else {
        const gr = g.createLinearGradient(0, r.y, 0, r.y + r.h);
        gr.addColorStop(0, '#9d8a74'); gr.addColorStop(0.46, '#a9947b'); gr.addColorStop(0.47, '#5c4230'); gr.addColorStop(1, '#3d2a1d');
        g.fillStyle = gr; g.fillRect(r.x, r.y, r.w, r.h);
      }
      if (!this.room) return;
      const sc = r.w / 1000;
      if (this.room.artwork && this.room.artwork.room && this.room.artwork.room.demo && !this.reducedMotion) this._motes(now, sc);
      if (this.editor && this.editor.drawUnder) this.editor.drawUnder(g, this, sc);
      this._trace(sc);
      this._sources(mix, sc);
      if (this.target && this.inputEnabled) {
        const t = this.toScreen(this.target);
        g.strokeStyle = 'rgba(255,240,215,0.45)';
        g.lineWidth = 1.2;
        g.beginPath(); g.ellipse(t.x, t.y, 7 * sc + 3, 3 * sc + 1.5, 0, 0, Math.PI * 2); g.stroke();
      }
      this._visitor(now, sc);
      if (this.editor && this.editor.drawOver) this.editor.drawOver(g, this, sc);
    }
    _motes(now, sc) {
      const g = this.g, r = this.rect;
      if (!this.motes.length) {
        let s = 9;
        const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
        for (let i = 0; i < 26; i++) this.motes.push({ u: rnd(), v: rnd(), sp: 0.004 + rnd() * 0.008, ph: rnd() * 6.28, a: 0.2 + rnd() * 0.5 });
      }
      g.save();
      this.motes.forEach((m) => {
        const v = (m.v + now * m.sp) % 1;
        // inside the beam: from the window (0.6..0.73, 0.13..0.38) down to the floor patch (0.42..0.64, 0.6..0.76)
        const y = 0.16 + v * 0.58;
        const x0 = 0.6 + (0.4 - 0.6) * v, x1 = 0.73 + (0.64 - 0.73) * v;
        const x = x0 + (x1 - x0) * m.u + Math.sin(now * 0.4 + m.ph) * 0.004;
        const p = this.toScreen({ x, y });
        g.fillStyle = 'rgba(255,236,200,' + (m.a * Math.sin(v * Math.PI) * 0.6).toFixed(3) + ')';
        g.beginPath(); g.arc(p.x, p.y, Math.max(0.6, 1.4 * sc), 0, Math.PI * 2); g.fill();
      });
      g.restore();
    }
    _trace(sc) {
      const pts = this.trace;
      if (!pts || pts.length < 2) return;
      const g = this.g;
      g.save();
      g.lineCap = 'round'; g.lineJoin = 'round';
      g.setLineDash([2, 5]);
      g.strokeStyle = 'rgba(255,226,180,0.5)';
      g.lineWidth = Math.max(1.2, 2.2 * sc);
      g.beginPath();
      let started = false;
      for (let i = 0; i < pts.length; i++) {
        if (this.traceUpTo != null && pts[i][0] > this.traceUpTo) break;
        const p = this.toScreen({ x: pts[i][1], y: pts[i][2] });
        if (!started) { g.moveTo(p.x, p.y); started = true; } else g.lineTo(p.x, p.y);
      }
      g.stroke();
      g.restore();
    }
    _sources(mix, sc) {
      const g = this.g;
      const room = this.room;
      const items = [];
      if (room.mode === 'master') {
        (room.master.positions || []).forEach((p, i) => items.push({ p, label: p.label || p.id, focus: mix && mix.weights ? mix.weights[i] : 0 }));
      } else {
        (room.sources || []).forEach((s, i) => {
          const m = mix && mix.sources ? mix.sources[i] : null;
          items.push({ p: s, label: s.name, focus: m ? m.focus : 0, missing: s._missing });
        });
      }
      items.forEach((it) => {
        const c = this.toScreen(it.p);
        const f = RR.clamp(it.focus, 0, 1);
        const rad = (10 + 34 * f) * sc + 4;
        const gr = g.createRadialGradient(c.x, c.y, 0, c.x, c.y, rad);
        gr.addColorStop(0, 'rgba(255,226,170,' + (0.08 + 0.34 * f).toFixed(3) + ')');
        gr.addColorStop(1, 'rgba(255,226,170,0)');
        g.fillStyle = gr;
        g.beginPath(); g.arc(c.x, c.y, rad, 0, Math.PI * 2); g.fill();
        g.fillStyle = it.missing ? 'rgba(255,120,100,0.9)' : 'rgba(255,244,225,' + (0.5 + 0.5 * f).toFixed(3) + ')';
        g.beginPath(); g.arc(c.x, c.y, Math.max(2, 3 * sc), 0, Math.PI * 2); g.fill();
        if (this.showLabels) {
          const fs = Math.max(10, Math.min(14, 13 * sc + 3));
          g.font = '500 ' + fs + 'px ui-sans-serif, -apple-system, "Helvetica Neue", Arial, sans-serif';
          g.textAlign = 'center';
          g.textBaseline = 'top';
          const txt = it.missing ? it.label + ' (missing)' : it.label;
          const tw = g.measureText(txt).width;
          const ty = c.y + Math.max(7, 9 * sc);
          g.fillStyle = 'rgba(18,12,8,' + (0.35 + 0.2 * f).toFixed(3) + ')';
          roundRect(g, c.x - tw / 2 - 6, ty - 2, tw + 12, fs + 6, 6); g.fill();
          g.fillStyle = 'rgba(255,244,228,' + (0.62 + 0.38 * f).toFixed(3) + ')';
          g.fillText(txt, c.x, ty + 1);
        }
      });
    }
    _visitor(now, sc) {
      const g = this.g;
      const p = this.toScreen(this.pos);
      const rx = 14 * sc + 5, ry = 6 * sc + 2.5;
      g.save();
      // soft shadow
      g.fillStyle = 'rgba(10,6,3,0.35)';
      g.beginPath(); g.ellipse(p.x, p.y + 1.5, rx * 1.1, ry * 1.1, 0, 0, Math.PI * 2); g.fill();
      // listening ripple
      if (!this.reducedMotion) {
        const ph = (now % 2.4) / 2.4;
        g.strokeStyle = 'rgba(255,240,215,' + (0.35 * (1 - ph)).toFixed(3) + ')';
        g.lineWidth = 1;
        g.beginPath(); g.ellipse(p.x, p.y, rx * (1 + ph * 1.6), ry * (1 + ph * 1.6), 0, 0, Math.PI * 2); g.stroke();
      }
      g.strokeStyle = 'rgba(255,246,232,0.95)';
      g.lineWidth = Math.max(1.6, 2.2 * sc);
      g.beginPath(); g.ellipse(p.x, p.y, rx, ry, 0, 0, Math.PI * 2); g.stroke();
      g.fillStyle = 'rgba(255,214,150,0.95)';
      g.beginPath(); g.arc(p.x, p.y, Math.max(2.2, 3 * sc), 0, Math.PI * 2); g.fill();
      // heading tick
      const v = Math.hypot(this.vel.x, this.vel.y);
      if (v > 0.02) {
        const ky = RR.metric(this.room).ky;
        const hx = this.vel.x / v, hy = this.vel.y / v / ky;
        const hl = Math.hypot(hx, hy) || 1;
        g.strokeStyle = 'rgba(255,246,232,0.8)';
        g.beginPath();
        g.moveTo(p.x + (hx / hl) * rx * 0.9, p.y + (hy / hl) * ry * 0.9);
        g.lineTo(p.x + (hx / hl) * rx * 1.55, p.y + (hy / hl) * ry * 1.55);
        g.stroke();
      }
      g.restore();
    }
  }
  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }
  RR.RoomView = RoomView;
  RR.roundRect = roundRect;
})();
