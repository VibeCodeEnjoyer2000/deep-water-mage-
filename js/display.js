/* ---------------------------------------------------------------------------
   TIDEBOUND · Display manager  (port of display.py)
   Letterboxed 450x800 virtual stage, DPR-aware, multi-touch primary pointer,
   plus the ambient abyss backdrop that surrounds the play frame.

   Every gesture — not just the first — pings the audio unlock hook so a
   browser-suspended AudioContext is resumed before any voice is scheduled.
--------------------------------------------------------------------------- */
(function (TB) {
  'use strict';
  const C = TB.C;
  const W = C.WIDTH, H = C.HEIGHT;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  class DisplayManager {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: false });
      this.events = [];
      this.pointers = new Map();
      this.primary = null;
      this.lastPos = { x: W * 0.5, y: H * 0.5 };
      this.winW = 1; this.winH = 1; this.dpr = 1;
      this.fit = 1; this.offX = 0; this.offY = 0; this.res = 1;
      this._bgGrad = null;
      this.onGesture = null;
      this._bind();
      this.resize();
    }

    /* ---------------- input ---------------- */
    _gesture() { if (this.onGesture) this.onGesture(); }

    _bind() {
      const cv = this.canvas;
      const down = (e) => {
        if (e.cancelable) e.preventDefault();
        this._gesture();
        try { cv.setPointerCapture(e.pointerId); } catch (err) {}
        const p = this.toVirtual(e.clientX, e.clientY);
        this.pointers.set(e.pointerId, p);
        if (this.primary === null) {
          this.primary = e.pointerId;
          this.lastPos = p;
          this.events.push({ type: 'down', pos: p });
        }
      };
      const move = (e) => {
        const p = this.toVirtual(e.clientX, e.clientY);
        if (this.pointers.has(e.pointerId)) {
          this.pointers.set(e.pointerId, p);
          if (e.pointerId === this.primary) {
            this.lastPos = p;
            this.events.push({ type: 'move', pos: p });
          }
        } else if (e.pointerType === 'mouse') {
          this.lastPos = p;
          this.events.push({ type: 'move', pos: p });
        }
      };
      const up = (e) => {
        if (!this.pointers.has(e.pointerId)) return;
        const p = this.toVirtual(e.clientX, e.clientY);
        this.pointers.delete(e.pointerId);
        try { cv.releasePointerCapture(e.pointerId); } catch (err) {}
        if (e.pointerId === this.primary) {
          this.primary = this.pointers.size ? this.pointers.keys().next().value : null;
          this.lastPos = p;
          this.events.push({ type: 'up', pos: p });
        }
      };

      cv.addEventListener('pointerdown', down, { passive: false });
      window.addEventListener('pointermove', move, { passive: true });
      window.addEventListener('pointerup', up, { passive: true });
      window.addEventListener('pointercancel', up, { passive: true });
      cv.addEventListener('contextmenu', (e) => e.preventDefault());
      cv.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
      cv.addEventListener('touchmove', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
      cv.addEventListener('gesturestart', (e) => e.preventDefault());
      window.addEventListener('keydown', () => this._gesture(), { passive: true });
      window.addEventListener('blur', () => { this.pointers.clear(); this.primary = null; });
    }

    pointerHeld() { return this.pointers.size > 0; }
    pointerPos() {
      if (this.primary !== null) {
        const p = this.pointers.get(this.primary);
        if (p) return p;
      }
      return this.lastPos;
    }
    pollEvents() { const e = this.events; this.events = []; return e; }

    /* ---------------- geometry ---------------- */
    resize() {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.winW = w; this.winH = h; this.dpr = dpr;
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.canvas.style.width = w + 'px';
      this.canvas.style.height = h + 'px';
      this.fit = Math.min(w / W, h / H);
      this.offX = (w - W * this.fit) * 0.5;
      this.offY = (h - H * this.fit) * 0.5;
      this.res = clamp(Math.round(this.fit * dpr * 4) / 4, 1, 2.5);

      const g = this.ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#081428');
      g.addColorStop(0.42, '#040a18');
      g.addColorStop(1, '#01030a');
      this._bgGrad = g;
    }

    toVirtual(cx, cy) {
      const r = this.canvas.getBoundingClientRect();
      const x = (cx - r.left - this.offX) / this.fit;
      const y = (cy - r.top - this.offY) / this.fit;
      return { x: clamp(x, 0, W - 1), y: clamp(y, 0, H - 1) };
    }

    /* ---------------- frame ---------------- */
    beginFrame(t) {
      const ctx = this.ctx;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      this._backdrop(ctx, t);
      ctx.save();
      ctx.translate(this.offX, this.offY);
      ctx.scale(this.fit, this.fit);
      ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      return ctx;
    }

    endFrame() {
      const ctx = this.ctx;
      ctx.restore();
      const x = this.offX, y = this.offY, w = W * this.fit, h = H * this.fit;
      ctx.save();
      ctx.strokeStyle = 'rgba(92,164,232,0.05)'; ctx.lineWidth = 8;
      ctx.strokeRect(x - 4, y - 4, w + 8, h + 8);
      ctx.strokeStyle = 'rgba(120,196,255,0.10)'; ctx.lineWidth = 3;
      ctx.strokeRect(x - 1.5, y - 1.5, w + 3, h + 3);
      ctx.strokeStyle = 'rgba(168,232,255,0.26)'; ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      ctx.restore();
      this._marginalia(ctx, x, y, w, h);
    }

    _backdrop(ctx, t) {
      const w = this.winW, h = this.winH;
      ctx.fillStyle = this._bgGrad;
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 2; i++) {
        const ph = t * 0.06 + i * 2.4;
        const cx = w * (0.5 + 0.34 * Math.sin(ph));
        const cy = h * (0.34 + 0.26 * Math.cos(ph * 0.73 + i));
        const rad = Math.max(w, h) * (0.42 + 0.06 * Math.sin(ph * 1.3));
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        const col = i === 0 ? '30,95,165' : '105,45,180';
        g.addColorStop(0, 'rgba(' + col + ',0.16)');
        g.addColorStop(0.55, 'rgba(' + col + ',0.05)');
        g.addColorStop(1, 'rgba(' + col + ',0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      ctx.restore();
    }

    _marginalia(ctx, x, y, w, h) {
      const roomSide = x, roomBottom = this.winH - (y + h);
      ctx.save();
      ctx.textBaseline = 'middle';
      if (roomSide > 118) {
        ctx.font = '700 11px "Segoe UI",system-ui,Helvetica,Arial,sans-serif';
        ctx.fillStyle = 'rgba(168,232,255,0.34)';
        ctx.textAlign = 'center';
        ctx.save();
        ctx.translate(x * 0.5, y + h * 0.5);
        ctx.rotate(-Math.PI / 2);
        this._tracked(ctx, 'TIDEBOUND  ·  DEEP WATER MAGE', 0, 0, 3.4);
        ctx.restore();
        ctx.save();
        ctx.translate(this.winW - x * 0.5, y + h * 0.5);
        ctx.rotate(Math.PI / 2);
        ctx.fillStyle = 'rgba(156,162,172,0.30)';
        this._tracked(ctx, 'DRAG STEER   ·   TAP BLINK   ·   P PAUSE   ·   M MUTE', 0, 0, 2.6);
        ctx.restore();
      } else if (roomBottom > 46) {
        ctx.font = '700 10px "Segoe UI",system-ui,Helvetica,Arial,sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(168,232,255,0.28)';
        this._tracked(ctx, 'TIDEBOUND · DEEP WATER MAGE', this.winW * 0.5, y + h + roomBottom * 0.5, 2.8);
      }
      ctx.restore();
    }

    _tracked(ctx, text, cx, cy, tracking) {
      const chars = Array.from(text);
      let total = 0;
      const widths = chars.map(ch => { const m = ctx.measureText(ch).width; total += m; return m; });
      total += tracking * Math.max(0, chars.length - 1);
      let px = cx - total * 0.5;
      ctx.textAlign = 'left';
      for (let i = 0; i < chars.length; i++) { ctx.fillText(chars[i], px, cy); px += widths[i] + tracking; }
    }
  }

  TB.DisplayManager = DisplayManager;
})(window.TB);
