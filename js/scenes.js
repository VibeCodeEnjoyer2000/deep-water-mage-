/* ---------------------------------------------------------------------------
   TIDEBOUND · UI scenes  (port of scenes.py)
--------------------------------------------------------------------------- */
(function (TB) {
  'use strict';
  const C = TB.C, V = TB.V;
  const W = C.WIDTH, H = C.HEIGHT, TAU = Math.PI * 2;
  const WHITE = C.WHITE, INK = C.INK, HUD_INK = C.HUD_INK;
  const clamp = V.clamp, rgb = V.rgb, rgba = V.rgba;
  const FRAME = { x: 8, y: 10, w: W - 16, h: H - 20 };

  function hit(r, p) { return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h; }
  function rect(x, y, w, h) { return { x: x, y: y, w: w, h: h }; }

  class TextCache {
    constructor() {
      this.map = new Map();
      this.res = 1;
      this.m = document.createElement('canvas').getContext('2d');
    }
    setRes(r) { if (Math.abs(r - this.res) > 0.01) { this.res = r; this.map.clear(); } }
    font(px, weight) {
      return weight + ' ' + px + 'px "Segoe UI","DejaVu Sans",system-ui,-apple-system,Roboto,Helvetica,Arial,sans-serif';
    }
    get(text, size, color, outline, opx, tracking, weight) {
      const key = text + '|' + size + '|' + color.join(',') + '|' + outline.join(',') + '|' + opx + '|' + tracking + '|' + weight;
      let e = this.map.get(key);
      if (e) return e;
      const res = this.res, m = this.m;
      m.font = this.font(size * res, weight);
      const chars = tracking > 0 ? Array.from(text) : null;
      let widths = null, tw;
      if (chars) {
        widths = chars.map(function (ch) { return m.measureText(ch).width; });
        tw = widths.reduce(function (a, b) { return a + b; }, 0) + tracking * res * Math.max(0, chars.length - 1);
      } else tw = m.measureText(text).width;

      const pad = (opx + 2) * res;
      const cw = Math.ceil(tw + pad * 2), ch = Math.ceil(size * res * 1.42 + pad * 2);
      const cv = V.makeCanvas(cw, ch), g = cv.getContext('2d');
      g.font = this.font(size * res, weight);
      g.textBaseline = 'top'; g.textAlign = 'left';
      g.lineJoin = 'round'; g.miterLimit = 2;

      const paint = function (stroke) {
        if (chars) {
          let x = pad;
          for (let i = 0; i < chars.length; i++) {
            if (stroke) g.strokeText(chars[i], x, pad); else g.fillText(chars[i], x, pad);
            x += widths[i] + tracking * res;
          }
        } else {
          if (stroke) g.strokeText(text, pad, pad); else g.fillText(text, pad, pad);
        }
      };
      if (opx > 0) { g.strokeStyle = rgb(outline); g.lineWidth = opx * 2 * res; paint(true); }
      g.fillStyle = rgb(color); paint(false);

      e = { cv: cv, w: cw / res, h: ch / res, pad: pad / res, tw: tw / res, cy: pad / res + size * 0.52 };
      if (this.map.size > 300) this.map.delete(this.map.keys().next().value);
      this.map.set(key, e);
      return e;
    }
  }

  class SceneManager {
    constructor() {
      this.text = new TextCache();
      this.pauseRect = rect(W - 44, 6, 38, 34);
      this.muteRect = rect(W - 88, 6, 38, 34);
      this.menuBtnRect = rect(145, 274, 160, 48);
      this.menuTutorialRect = rect(85, 276, 280, 48);
      this.menuSettingsRect = rect(85, 340, 280, 48);
      this.menuRestartRect = rect(85, 404, 280, 48);
      this.menuQuitRect = rect(85, 468, 280, 48);
      this.menuBackRect = rect(85, 548, 280, 52);
      this.settingsSliderRect = rect(76, 160, 298, 40);
      this.settingsMuteRect = rect(90, 212, 270, 40);
      this.settingsBlinkRect = rect(60, 266, 330, 40);
      this.settingsGuardRect = rect(50, 316, 350, 82);
      this.settingsPresetRects = [rect(50, 432, 110, 38), rect(170, 432, 110, 38), rect(290, 432, 110, 38)];
      this.settingsBackRect = rect(145, 504, 160, 48);
      this.gameoverQuitRect = rect(135, 504, 180, 44);
    }

    setRes(r) { this.text.setRes(r); }

    T(ctx, str, x, y, o) {
      o = o || {};
      const size = o.size || 16;
      const color = o.color || WHITE;
      const outline = o.outline || INK;
      const opx = o.opx === undefined ? 2 : o.opx;
      const tracking = o.tracking || 0;
      const weight = o.weight || '700';
      const alpha = o.alpha === undefined ? 1 : o.alpha;
      if (alpha <= 0.004) return;
      const e = this.text.get(str, size, color, outline, opx, tracking, weight);
      const align = o.align || 'left';
      const baseline = o.baseline || 'top';
      let dx = x - e.pad;
      if (align === 'center') dx = x - e.pad - e.tw * 0.5;
      else if (align === 'right') dx = x - e.pad - e.tw;
      let dy = y - e.pad;
      if (baseline === 'middle') dy = y - e.cy;
      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.drawImage(e.cv, dx, dy, e.w, e.h);
      ctx.restore();
    }

    _scrim(ctx, a) {
      ctx.save();
      ctx.fillStyle = 'rgba(3,6,16,' + a + ')';
      ctx.fillRect(FRAME.x, FRAME.y, FRAME.w, FRAME.h);
      ctx.restore();
    }
    _ticks(ctx) {
      const t = 18, x0 = FRAME.x, y0 = FRAME.y, x1 = FRAME.x + FRAME.w - 1, y1 = FRAME.y + FRAME.h - 1;
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.70)'; ctx.lineWidth = 2;
      const corners = [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]];
      for (let i = 0; i < 4; i++) {
        const c = corners[i];
        ctx.beginPath();
        ctx.moveTo(c[0], c[1]); ctx.lineTo(c[0] + c[2] * t, c[1]);
        ctx.moveTo(c[0], c[1]); ctx.lineTo(c[0], c[1] + c[3] * t);
        ctx.stroke();
      }
      ctx.restore();
    }
    _panel(ctx, r, fillA, strokeA, radius) {
      V.roundRectPath(ctx, r.x, r.y, r.w, r.h, radius || 12);
      ctx.fillStyle = 'rgba(6,10,24,' + fillA + ')'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,' + strokeA + ')'; ctx.lineWidth = 2; ctx.stroke();
    }
    _button(ctx, label, cx, cy, r, opts) {
      opts = opts || {};
      const alpha = opts.alpha === undefined ? 1 : opts.alpha;
      const active = !!opts.active;
      const accent = opts.accent || [120, 210, 255];
      if (opts.boxed) {
        V.roundRectPath(ctx, r.x, r.y, r.w, r.h, 12);
        ctx.fillStyle = active ? rgba(accent, 0.20) : 'rgba(14,22,46,0.72)';
        ctx.fill();
        ctx.strokeStyle = active ? rgba(accent, 0.9) : 'rgba(255,255,255,0.34)';
        ctx.lineWidth = 2; ctx.stroke();
      }
      this.T(ctx, label, cx, cy, {
        size: opts.size || 30, align: 'center', baseline: 'middle',
        color: opts.color || WHITE, outline: INK, opx: 3,
        tracking: opts.tracking === undefined ? 1.4 : opts.tracking, alpha: alpha
      });
    }

    drawBootSplash(ctx, ocean, progress, label) {
      ocean.drawBackground(ctx, 0);
      ocean.drawVignette(ctx);
      this.T(ctx, 'TIDEBOUND', W / 2, H / 2 - 74, {
        size: 11, align: 'center', baseline: 'middle', color: [168, 232, 255],
        opx: 1, tracking: 5.5, alpha: 0.75
      });
      this.T(ctx, 'DEEP WATER MAGE', W / 2, H / 2 - 34, {
        size: 32, align: 'center', baseline: 'middle', opx: 3, tracking: 1.6
      });
      const bw = 240, bx = (W - bw) / 2, by = H / 2 + 12;
      V.roundRectPath(ctx, bx, by, bw, 4, 2);
      ctx.fillStyle = 'rgba(168,232,255,0.14)'; ctx.fill();
      const g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      g.addColorStop(0, '#1e5fa5'); g.addColorStop(0.55, '#a8e8ff'); g.addColorStop(1, '#a541ff');
      V.roundRectPath(ctx, bx, by, Math.max(4, bw * clamp(progress, 0, 1)), 4, 2);
      ctx.fillStyle = g; ctx.fill();
      this.T(ctx, label || 'loading the tide…', W / 2, H / 2 + 40, {
        size: 12, align: 'center', baseline: 'middle', color: [156, 162, 172],
        opx: 1, tracking: 1.2, weight: '400'
      });
    }

    drawHud(ctx, g) {
      const q = Math.round(clamp(g.hudFlash, 0, 1) * 4) / 4;
      const countColor = q > 0 ? V.lerpColor(C.STAR_CORE_COLOR, C.GREEN_STAR_CORE, q) : C.STAR_CORE_COLOR;
      this.T(ctx, 'STARS: ' + g.collectedCount + '/' + g.waveStarCount, 10, 10, {
        size: 19, color: countColor, outline: HUD_INK, opx: 2
      });

      if (g.state === 'START' || g.state === 'GAME_OVER') return;

      const px = 177, py = 8, pw = 96, ph = 32;
      const collecting = g.state === 'COLLECT';
      const rem = Math.max(0, g.roundTimer);
      const frac = clamp(rem / Math.max(0.001, g.roundTimeLimit), 0, 1);
      let accent = [168, 232, 255];
      if (collecting) {
        if (rem <= 3) accent = C.STAR_EXPLODE_COLOR;
        else if (rem <= 6) accent = C.STAR_COLOR;
        else accent = C.STAR_COLLECTED_COLOR;
      }
      V.roundRectPath(ctx, px, py, pw, ph, 10);
      ctx.fillStyle = 'rgba(6,10,24,0.62)'; ctx.fill();
      ctx.strokeStyle = rgba(accent, collecting ? 0.62 : 0.34); ctx.lineWidth = 1.5; ctx.stroke();

      if (collecting) {
        this.T(ctx, rem.toFixed(1), px + pw / 2, py + 13, {
          size: 18, align: 'center', baseline: 'middle', color: accent, outline: HUD_INK, opx: 2
        });
        const bx = px + 10, bw = pw - 20, by = py + ph - 8;
        V.roundRectPath(ctx, bx, by, bw, 3, 1.5);
        ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fill();
        if (frac > 0.002) {
          V.roundRectPath(ctx, bx, by, Math.max(2, bw * frac), 3, 1.5);
          ctx.fillStyle = rgba(accent, 0.92); ctx.fill();
        }
      } else {
        this.T(ctx, 'WAVE', px + pw / 2, py + 10, {
          size: 9, align: 'center', baseline: 'middle', color: [156, 162, 172],
          opx: 1, tracking: 2.4
        });
        this.T(ctx, String(g.currentWave), px + pw / 2, py + 22, {
          size: 15, align: 'center', baseline: 'middle', color: WHITE, outline: HUD_INK, opx: 2
        });
      }

      const specials = g.specialRemaining || { green: 0, blue: 0, red: 0 };
      const t = g.totalTime;
      let sx = 12;
      const cy = 47;
      const chip = function (drawIcon, n, color) {
        if (n <= 0) return;
        drawIcon(sx + 8, cy);
        this.T(ctx, '×' + n, sx + 19, cy, {
          size: 11, baseline: 'middle', color: color, outline: HUD_INK, opx: 1, tracking: 0.6
        });
        sx += 44;
      }.bind(this);

      chip(function (x, y) {
        TB.drawGreenPair(ctx, x, y, 8, t * (TAU / C.GREEN_SPIN_PERIOD), 1);
      }, specials.green, C.GREEN_STAR_RING);

      chip(function (x, y) {
        V.drawOrb(ctx, x, y, 7.5, C.BLUE_STAR_CORE, C.BLUE_STAR_COLOR, 1, false);
      }, specials.blue, C.BLUE_STAR_RING);

      chip(function (x, y) {
        TB.drawRedQuad(ctx, x, y, 8, t * (TAU / C.RED_SPIN_PERIOD), 1);
      }, specials.red, C.RED_STAR_RING);

      if (g.mirror) {
        const mf = clamp(g.mirror.life / g.mirror.max, 0, 1);
        const mx = sx + 8;
        V.drawOrb(ctx, mx, cy, 7, C.MIRROR_CORE_COLOR, C.MIRROR_COLOR, 0.9, true);
        ctx.save();
        ctx.strokeStyle = rgba(C.MIRROR_CORE_COLOR, 0.85);
        ctx.lineWidth = 1.6; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(mx, cy, 10, -Math.PI / 2, -Math.PI / 2 + TAU * mf); ctx.stroke();
        ctx.restore();
        this.T(ctx, g.mirror.life.toFixed(1), sx + 21, cy, {
          size: 11, baseline: 'middle', color: C.MIRROR_CORE_COLOR, outline: HUD_INK, opx: 1
        });
      }
    }

    drawToasts(ctx, g) {
      let y = 748;
      for (let i = g.toasts.length - 1; i >= 0; i--) {
        const t = g.toasts[i];
        const a = clamp(t.life / 0.5, 0, 1) * clamp((t.max - t.life) / 0.18, 0, 1);
        if (a > 0.01) {
          const label = t.text;
          const e = this.text.get(label, 12, WHITE, INK, 1, 1.4, '700');
          const pw = Math.min(392, e.tw + 34), px = (W - pw) / 2;
          ctx.save();
          ctx.globalAlpha = a;
          V.roundRectPath(ctx, px, y - 13, pw, 26, 13);
          ctx.fillStyle = 'rgba(6,14,26,0.82)'; ctx.fill();
          ctx.strokeStyle = rgba(t.color || C.GREEN_STAR_RING, 0.75); ctx.lineWidth = 1.4; ctx.stroke();
          ctx.restore();
          this.T(ctx, label, W / 2, y, {
            size: 12, align: 'center', baseline: 'middle',
            color: t.color || C.GREEN_STAR_RING, outline: INK, opx: 1, tracking: 1.4, alpha: a
          });
        }
        y -= 30;
      }
    }

    drawTopButtons(ctx, g) {
      const drawBox = function (r) {
        V.roundRectPath(ctx, r.x, r.y, r.w, r.h, 9);
        ctx.fillStyle = 'rgba(6,10,24,0.42)'; ctx.fill();
        ctx.strokeStyle = 'rgba(168,232,255,0.18)'; ctx.lineWidth = 1; ctx.stroke();
      };

      const m = this.muteRect;
      drawBox(m);
      ctx.save();
      ctx.translate(m.x + 11, m.y + 9);
      const on = !g.sounds.muted && g.sounds.masterVolume > 0.001;
      const col = on ? 'rgba(168,232,255,0.94)' : 'rgba(156,162,172,0.85)';
      ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(0, 5); ctx.lineTo(4, 5); ctx.lineTo(9, 1);
      ctx.lineTo(9, 15); ctx.lineTo(4, 11); ctx.lineTo(0, 11);
      ctx.closePath(); ctx.fill();
      if (on) {
        ctx.beginPath(); ctx.arc(10, 8, 4.4, -0.9, 0.9); ctx.stroke();
        ctx.beginPath(); ctx.arc(10, 8, 7.6, -0.9, 0.9); ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(255,65,80,0.95)'; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(12, 3); ctx.lineTo(19, 13); ctx.stroke();
      }
      ctx.restore();

      if (!g.canPause()) return;
      const p = this.pauseRect;
      drawBox(p);
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      if (g.paused) {
        ctx.beginPath();
        ctx.moveTo(p.x + 14, p.y + 9); ctx.lineTo(p.x + 28, p.y + 17); ctx.lineTo(p.x + 14, p.y + 25);
        ctx.closePath(); ctx.fill();
      } else {
        V.roundRectPath(ctx, p.x + 12, p.y + 9, 5, 16, 1.6); ctx.fill();
        V.roundRectPath(ctx, p.x + 21, p.y + 9, 5, 16, 1.6); ctx.fill();
      }
      ctx.restore();
    }

    _diagramDrag(ctx, cx, cy, t) {
      const p0 = [cx - 36, cy + 24], p1 = [cx + 36, cy - 22], ct = [cx - 4, cy - 38];
      const pts = [];
      for (let k = 0; k < 25; k++) {
        const u = k / 24, iu = 1 - u;
        pts.push([iu * iu * p0[0] + 2 * iu * u * ct[0] + u * u * p1[0],
                  iu * iu * p0[1] + 2 * iu * u * ct[1] + u * u * p1[1]]);
      }
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.47)'; ctx.lineWidth = 2;
      for (let k = 0; k < 23; k += 2) {
        ctx.beginPath(); ctx.moveTo(pts[k][0], pts[k][1]); ctx.lineTo(pts[k + 1][0], pts[k + 1][1]); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.90)';
      ctx.beginPath(); ctx.arc(p0[0], p0[1], 9, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.arc(p1[0], p1[1], 10, 0, TAU); ctx.stroke();
      const cross = [[-15, -6], [6, 15]];
      for (let i = 0; i < 2; i++) {
        ctx.beginPath(); ctx.moveTo(p1[0] + cross[i][0], p1[1]); ctx.lineTo(p1[0] + cross[i][1], p1[1]); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(p1[0], p1[1] + cross[i][0]); ctx.lineTo(p1[0], p1[1] + cross[i][1]); ctx.stroke();
      }
      const u = V.smootherstep((t % 2.4) / 2.4);
      const idx = Math.min(24, Math.floor(u * 24));
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath(); ctx.arc(pts[idx][0], pts[idx][1], 5, 0, TAU); ctx.fill();
      ctx.restore();
    }

    _lineStar(ctx, cx, cy, outerR, innerR, width, rot) {
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const r = (k % 2 === 0) ? outerR : innerR;
        const a = rot + k * Math.PI / 5;
        const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
        if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath(); ctx.lineWidth = width; ctx.stroke();
    }

    _diagramBlink(ctx, cx, cy, t) {
      const mage = [cx - 36, cy + 18], star = [cx + 34, cy - 16];
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255,255,255,0.43)';
      ctx.beginPath(); ctx.moveTo(mage[0], mage[1]); ctx.lineTo(star[0], star[1]); ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath(); ctx.arc(mage[0], mage[1], 8, 0, TAU); ctx.stroke();
      const pulse = 1 + 0.12 * Math.sin(t * 4);
      this._lineStar(ctx, star[0], star[1], 15 * pulse, 6.2 * pulse, 2, -Math.PI / 2);

      const p = (t % 2.0) / 2.0;
      if (p < 0.4) {
        const q = p / 0.4;
        for (let ring = 0; ring < 2; ring++) {
          const u = clamp(q - ring * 0.18, 0, 1);
          const a = 200 * (1 - u) / 255;
          if (a > 0.02) {
            ctx.strokeStyle = 'rgba(255,255,255,' + a.toFixed(3) + ')';
            ctx.beginPath(); ctx.arc(mage[0], mage[1], 10 + 20 * u, 0, TAU); ctx.stroke();
          }
        }
      }
      const travel = V.smootherstep(clamp((p - 0.4) / 0.3, 0, 1));
      const dx = mage[0] + (star[0] - mage[0]) * travel;
      const dy = mage[1] + (star[1] - mage[1]) * travel;
      if (travel > 0 && travel < 1) {
        ctx.strokeStyle = 'rgba(255,255,255,0.63)'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(mage[0], mage[1]); ctx.lineTo(dx, dy); ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        ctx.beginPath(); ctx.arc(dx, dy, 5, 0, TAU); ctx.fill();
      }
      if (travel >= 1) {
        const a = 200 * (1 - (p - 0.7) / 0.3) / 255;
        if (a > 0.02) {
          ctx.strokeStyle = 'rgba(255,255,255,' + clamp(a, 0, 1).toFixed(3) + ')';
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(star[0], star[1], 20, 0, TAU); ctx.stroke();
        }
      }
      ctx.restore();
    }

    _diagramTimeout(ctx, cx, cy, t) {
      const dc = [cx - 4, cy - 16], r = 24;
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.47)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(dc[0], dc[1], r, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.59)';
      for (let k = 0; k < 12; k++) {
        const a = k * Math.PI / 6;
        ctx.beginPath();
        ctx.moveTo(dc[0] + Math.cos(a) * (r - 4), dc[1] + Math.sin(a) * (r - 4));
        ctx.lineTo(dc[0] + Math.cos(a) * r, dc[1] + Math.sin(a) * r);
        ctx.stroke();
      }
      const frac = 1 - ((t % 4) / 4);
      if (frac > 0.02) {
        ctx.strokeStyle = 'rgba(255,255,255,0.92)'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(dc[0], dc[1], r - 5, -Math.PI / 2, -Math.PI / 2 + TAU * frac); ctx.stroke();
      }
      if (frac < 0.08) {
        this.T(ctx, '0.0', dc[0], dc[1], { size: 12, align: 'center', baseline: 'middle', opx: 1 });
      }
      const wy = cy + 30;
      ctx.strokeStyle = 'rgba(255,255,255,0.78)'; ctx.lineWidth = 2;
      ctx.beginPath();
      for (let k = 0; k < 23; k++) {
        const x = cx - 44 + k * 4, y = wy + Math.sin(k * 0.7 + t * 3) * 3;
        if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      const sp = (t % 4) / 4, sy = wy + 4 + sp * 16, a = 230 * (1 - sp) / 255;
      if (a > 0.02) {
        ctx.strokeStyle = 'rgba(255,255,255,' + a.toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(cx - 4, sy, 5, 0, TAU); ctx.stroke();
      }
      ctx.restore();
    }

    drawStartScreen(ctx, g) {
      const t = g.overlayTime;
      this._scrim(ctx, 150 / 255);
      this._ticks(ctx);
      const cx = W / 2;

      this.T(ctx, 'DEEP WATER MAGE', cx, 62, { size: 32, align: 'center', baseline: 'middle', opx: 3, tracking: 1.4 });
      this.T(ctx, 'Memorize the stars. The tide hides them.', cx, 100, {
        size: 13, align: 'center', baseline: 'middle', weight: '400', opx: 1
      });
      this.T(ctx, 'PERSONAL BEST  ·  ' + g.bestStars + ' STARS  ·  WAVE ' + g.bestWave, cx, 119, {
        size: 10, align: 'center', baseline: 'middle', color: C.STAR_COLOR, opx: 1, tracking: 1.6
      });
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(60, 132); ctx.lineTo(W - 60, 132); ctx.stroke();
      ctx.restore();

      const isDouble = g.blinkMode === 'double_tap';
      const panels = [
        { head: 'HOLD & DRAG',
          body: ['Steer the Mage through the dark.', 'Release to let it drift and stop.'],
          diagram: this._diagramDrag },
        { head: isDouble ? 'DOUBLE-TAP = BLINK' : 'ONE TAP = BLINK',
          body: [isDouble ? 'When the ring closes in, double-tap' : 'When the ring closes in, one tap',
                 'blinks you to the nearest star.'],
          diagram: this._diagramBlink },
        { head: 'WHEN TIME RUNS OUT',
          body: ["It's game over — the Mage drowns.", 'Grab every star before 0.0s.'],
          diagram: this._diagramTimeout }
      ];

      for (let i = 0; i < panels.length; i++) {
        const p = panels[i];
        const r = rect(28, 152 + i * 158, 394, 142);
        this._panel(ctx, rect(r.x + 2, r.y + 2, r.w - 4, r.h - 4), 120 / 255, 205 / 255, 14);
        p.diagram.call(this, ctx, r.x + 66, r.y + r.h / 2, t);
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.27)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(r.x + 122, r.y + 16); ctx.lineTo(r.x + 122, r.y + r.h - 16); ctx.stroke();
        ctx.restore();
        this.T(ctx, p.head, r.x + 136, r.y + 20, { size: 16, opx: 2, tracking: 0.6 });
        for (let j = 0; j < p.body.length; j++) {
          this.T(ctx, p.body[j], r.x + 136, r.y + 54 + j * 22, { size: 13, weight: '400', opx: 1 });
        }
      }

      const pulse = 0.6 + 0.4 * Math.sin(t * (3.2 / 3));
      this.T(ctx, 'TAP TO BEGIN', cx, 684, { size: 18, align: 'center', baseline: 'middle', opx: 2, tracking: 2.2, alpha: pulse });
      this.T(ctx, 'P PAUSE   ·   M MUTE   ·   R RESTART', cx, 716, {
        size: 10, align: 'center', baseline: 'middle', color: [156, 162, 172], opx: 1, tracking: 1.4
      });
    }

    drawPauseScreen(ctx, g) {
      this._scrim(ctx, 150 / 255);
      this._ticks(ctx);
      const cx = W / 2;
      this._button(ctx, 'MENU', cx, 298, this.menuBtnRect, { size: 32, boxed: true, accent: [120, 210, 255] });
      this.T(ctx, 'PAUSE', cx, 356, { size: 34, align: 'center', baseline: 'middle', opx: 3, tracking: 3 });
      const pulse = 0.6 + 0.4 * Math.sin(g.overlayTime * (3.2 / 3));
      this.T(ctx, 'PRESS TO CONTINUE', cx, 408, {
        size: 17, align: 'center', baseline: 'middle', opx: 2, tracking: 1.6, alpha: pulse
      });
      this.T(ctx, 'WAVE ' + g.currentWave + '  ·  ' + g.totalCollected + ' STARS  ·  ' + g.seededCount + ' SEEDED', cx, 448, {
        size: 11, align: 'center', baseline: 'middle', color: [156, 162, 172], opx: 1, tracking: 1.2
      });
    }

    drawMenuScreen(ctx, g) {
      this._scrim(ctx, 150 / 255);
      this._ticks(ctx);
      const cx = W / 2;
      this.T(ctx, 'MENU', cx, 214, { size: 12, align: 'center', baseline: 'middle', color: [168, 232, 255], opx: 1, tracking: 5 });
      const items = [
        ['TUTORIAL', 300, this.menuTutorialRect],
        ['SETTINGS', 364, this.menuSettingsRect],
        ['RESTART RUN', 428, this.menuRestartRect],
        ['QUIT TO TITLE', 492, this.menuQuitRect]
      ];
      for (let i = 0; i < items.length; i++) {
        this._button(ctx, items[i][0], cx, items[i][1], items[i][2], { size: 28, boxed: true });
      }
      const pulse = 0.65 + 0.35 * Math.sin(g.overlayTime * (3.2 / 3));
      this._button(ctx, 'BACK', cx, 574, this.menuBackRect, { size: 32, alpha: pulse, tracking: 3 });
    }

    drawSettingsScreen(ctx, g) {
      this._scrim(ctx, 172 / 255);
      this._ticks(ctx);
      const cx = W / 2;
      const snd = g.sounds;
      const muted = snd.muted || snd.masterVolume <= 0.001 || !snd.enabled;
      const vol = snd.masterVolume;

      this.T(ctx, 'SETTINGS', cx, 92, { size: 32, align: 'center', baseline: 'middle', opx: 3, tracking: 2.4 });

      const pct = muted ? 0 : Math.round(vol * 100);
      this.T(ctx, 'SOUND VOLUME: ' + pct + '%', cx, 148, { size: 16, align: 'center', baseline: 'middle', opx: 2 });

      const tw = 270, tx = cx - tw / 2, ty = 176, th = 8;
      V.roundRectPath(ctx, tx, ty, tw, th, 4);
      ctx.fillStyle = 'rgba(255,255,255,0.27)'; ctx.fill();
      const dv = muted ? 0 : clamp(vol, 0, 1);
      const fw = Math.round(tw * dv);
      if (fw > 0) {
        const grad = ctx.createLinearGradient(tx, 0, tx + tw, 0);
        if (muted) { grad.addColorStop(0, 'rgba(150,155,165,0.7)'); grad.addColorStop(1, 'rgba(150,155,165,0.7)'); }
        else { grad.addColorStop(0, '#1e5fa5'); grad.addColorStop(1, '#a8e8ff'); }
        V.roundRectPath(ctx, tx, ty, fw, th, 4);
        ctx.fillStyle = grad; ctx.fill();
      }
      V.roundRectPath(ctx, tx, ty, tw, th, 4);
      ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1; ctx.stroke();
      const kx = tx + fw, ky = ty + th / 2;
      ctx.fillStyle = 'rgb(6,10,24)'; ctx.beginPath(); ctx.arc(kx, ky, 12, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(kx, ky, 10, 0, TAU); ctx.fill();

      const mr = this.settingsMuteRect;
      V.roundRectPath(ctx, mr.x, mr.y, mr.w, mr.h, 12);
      ctx.fillStyle = muted ? 'rgba(120,36,48,0.69)' : 'rgba(28,86,138,0.69)'; ctx.fill();
      ctx.strokeStyle = muted ? 'rgba(255,120,130,0.90)' : 'rgba(160,230,255,0.90)'; ctx.lineWidth = 2; ctx.stroke();
      this.T(ctx, muted ? 'SOUND: MUTED' : 'SOUND: ON', cx, mr.y + mr.h / 2, {
        size: 16, align: 'center', baseline: 'middle', opx: 2, tracking: 1.2
      });

      const isDouble = g.blinkMode === 'double_tap';
      const rowCy = 286, btw = 56, btx = cx - btw / 2 - 22, bty = rowCy - 4;
      this.T(ctx, 'TAP TO BLINK', btx - 14, rowCy, {
        size: 11, align: 'right', baseline: 'middle', opx: 1,
        color: isDouble ? [150, 160, 180] : WHITE
      });
      this.T(ctx, 'DOUBLE-TAP TO BLINK', btx + btw + 14, rowCy, {
        size: 11, align: 'left', baseline: 'middle', opx: 1,
        color: isDouble ? WHITE : [150, 160, 180]
      });
      V.roundRectPath(ctx, btx, bty, btw, 8, 4);
      ctx.fillStyle = isDouble ? 'rgba(205,165,255,0.92)' : 'rgba(255,255,255,0.27)'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1; ctx.stroke();
      const bkx = isDouble ? btx + btw : btx;
      ctx.fillStyle = 'rgb(6,10,24)'; ctx.beginPath(); ctx.arc(bkx, rowCy, 12, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(bkx, rowCy, 10, 0, TAU); ctx.fill();

      const gr = this.settingsGuardRect;
      V.roundRectPath(ctx, gr.x, gr.y, gr.w, gr.h, 12);
      ctx.fillStyle = 'rgba(14,22,46,0.67)'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1; ctx.stroke();
      const box = rect(gr.x + 16, gr.y + 14, 22, 22);
      V.roundRectPath(ctx, box.x, box.y, box.w, box.h, 5);
      ctx.strokeStyle = 'rgba(255,255,255,0.86)'; ctx.lineWidth = 2; ctx.stroke();
      if (g.blinkTapGuard) {
        V.roundRectPath(ctx, box.x + 3, box.y + 3, box.w - 6, box.h - 6, 3);
        ctx.fillStyle = 'rgba(120,225,175,0.94)'; ctx.fill();
      }
      this.T(ctx, 'ANTI-MISCLICK GUARD', box.x + box.w + 12, box.y + 1, { size: 15, opx: 2 });
      this.T(ctx, 'Requires release within 0.18s to blink,', gr.x + 16, box.y + box.h + 8, { size: 11, weight: '400', opx: 1 });
      this.T(ctx, 'preventing accidental blinks while steering.', gr.x + 16, box.y + box.h + 24, { size: 11, weight: '400', opx: 1 });

      this.T(ctx, 'STARTING DEPTH', gr.x, 410, { size: 11, opx: 1, color: [168, 232, 255], tracking: 2.2 });
      for (let i = 0; i < C.PRESET_ORDER.length; i++) {
        const key = C.PRESET_ORDER[i], pr = C.PRESETS[key], r = this.settingsPresetRects[i];
        const active = g.preset === key;
        V.roundRectPath(ctx, r.x, r.y, r.w, r.h, 10);
        ctx.fillStyle = active ? 'rgba(165,65,255,0.26)' : 'rgba(14,22,46,0.7)'; ctx.fill();
        ctx.strokeStyle = active ? 'rgba(205,165,255,0.95)' : 'rgba(255,255,255,0.28)';
        ctx.lineWidth = 2; ctx.stroke();
        this.T(ctx, pr.label, r.x + r.w / 2, r.y + 14, {
          size: 13, align: 'center', baseline: 'middle', opx: 2,
          color: active ? WHITE : [176, 186, 200]
        });
        this.T(ctx, pr.base.toFixed(0) + 's', r.x + r.w / 2, r.y + 28, {
          size: 10, align: 'center', baseline: 'middle', opx: 1, weight: '400',
          color: active ? C.STAR_COLOR : [130, 140, 156]
        });
      }
      this.T(ctx, 'Depth applies to your next dive.', cx, 484, {
        size: 10, align: 'center', baseline: 'middle', weight: '400', opx: 1, color: [156, 162, 172]
      });

      const pulse = 0.65 + 0.35 * Math.sin(g.overlayTime * (3.2 / 3));
      this._button(ctx, 'BACK', cx, 528, this.settingsBackRect, { size: 32, alpha: pulse, tracking: 3 });
    }

    drawGameOverScreen(ctx, g) {
      const fade = V.smootherstep(g.phaseTimer / C.GAME_OVER_FADE_DURATION);
      if (fade <= 0.004) return;
      ctx.save();
      ctx.fillStyle = 'rgba(3,6,16,' + (135 / 255 * fade).toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      const cx = W / 2;
      this.T(ctx, 'GAME OVER', cx, 330, { size: 34, align: 'center', baseline: 'middle', color: C.STAR_EXPLODE_COLOR, outline: HUD_INK, opx: 3, tracking: 2.4, alpha: fade });
      this.T(ctx, 'TOTAL STARS: ' + g.totalCollected, cx, 380, { size: 18, align: 'center', baseline: 'middle', color: C.STAR_COLOR, outline: HUD_INK, opx: 2, alpha: fade });
      this.T(ctx, g.newBest ? 'NEW BEST: ' + g.bestStars : 'PERSONAL BEST: ' + g.bestStars, cx, 408, {
        size: 13, align: 'center', baseline: 'middle', weight: '400', outline: HUD_INK, opx: 1,
        color: g.newBest ? C.STAR_COLLECTED_COLOR : WHITE, alpha: fade
      });
      this.T(ctx, 'WAVE ' + g.currentWave + '  ·  BEST WAVE ' + g.bestWave + '  ·  ' + g.seededCount + ' SEEDED', cx, 432, {
        size: 11, align: 'center', baseline: 'middle', weight: '400', outline: HUD_INK, opx: 1,
        color: [176, 186, 200], alpha: fade
      });
      const pulse = 0.72 + 0.28 * Math.sin(g.overlayTime * 3.2);
      this.T(ctx, 'TAP TO RETRY', cx, 474, { size: 18, align: 'center', baseline: 'middle', color: C.STAR_CORE_COLOR, outline: HUD_INK, opx: 2, tracking: 1.8, alpha: fade * pulse });
      const q = this.gameoverQuitRect;
      V.roundRectPath(ctx, q.x, q.y, q.w, q.h, 10);
      ctx.fillStyle = 'rgba(14,22,46,' + (0.6 * fade).toFixed(3) + ')'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.3 * fade).toFixed(3) + ')'; ctx.lineWidth = 1.5; ctx.stroke();
      this.T(ctx, 'QUIT TO TITLE', cx, q.y + q.h / 2, { size: 15, align: 'center', baseline: 'middle', opx: 2, alpha: fade });
    }
  }

  TB.SceneManager = SceneManager;
  TB.hitRect = hit;
})(window.TB);
