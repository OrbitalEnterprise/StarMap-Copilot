/**
 * map-engine.js — 3D-Perspektiv- & Planeten-Globus-Renderer (HTML5 Canvas)
 * Liest alle Farben direkt aus starmap-design.css (:root CSS-Variablen).
 * Später 1:1 durch einen Three.js/WebGPU-Renderer austauschbar.
 */

import { fmtNum } from './store.js';
import { t } from './i18n.js';

// Authentische Ingame-Sonnenfarben pro System (Stanton G2V, Pyro M-Flare, Nyx F-Type)
const STAR_STYLES = {
  stanton: { core: '#fffef4', inner: '#ffe082', mid: '#f5a623', rgb: '245, 166, 35', flare: false },
  pyro:    { core: '#fff1d6', inner: '#ff6b2b', mid: '#c92214', rgb: '255, 78, 28',  flare: true  },
  nyx:     { core: '#ffffff', inner: '#d4eeff', mid: '#5bb4ff', rgb: '125, 204, 255', flare: false }
};

export class StarmapEngine {
  constructor(canvas, store, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.store = store;
    this.cb = callbacks;

    this.W = 0;
    this.H = 0;
    this.DPR = Math.min(window.devicePixelRatio || 1, 2);
    this.theme = this.readThemeTokens();

    this.screenNodes = [];
    this.pulse = 0;
    this.rafId = null;

    this.cam = {
      tx: 0, ty: 0, tz: 0,
      yaw: 0.65, pitch: 0.64, dist: 72,
      goalTx: 0, goalTy: 0, goalTz: 0,
      goalYaw: 0.65, goalPitch: 0.64, goalDist: 72,
      animating: false
    };

    this.dragging = false;
    this.dragMode = 'orbit';
    this.lx = 0; this.ly = 0;
    this.dx0 = 0; this.dy0 = 0;
    this.keys = new Set();

    this._onResize = () => this.resize();
    this._bindInput();
    this.resize();
  }

  readThemeTokens() {
    const cs = getComputedStyle(document.documentElement);
    const get = (k, fb) => cs.getPropertyValue(k).trim() || fb;
    return {
      sky: get('--sc-sky', '#35b6ec'),
      skyRgb: get('--sc-sky-rgb', '53, 182, 236'),
      deep: get('--sc-deep', '#1c4d6e'),
      deepRgb: get('--sc-deep-rgb', '28, 77, 110'),
      light: get('--sc-light', '#ebebeb'),
      navy: get('--sc-navy', '#111f29'),
      navyRgb: get('--sc-navy-rgb', '17, 31, 41'),
      muted: get('--sc-muted', '#9bc3d1'),
      mutedRgb: get('--sc-muted-rgb', '155, 195, 209'),
      bgCenter: get('--canvas-bg-center', '#142633'),
      bgEdge: get('--canvas-bg-edge', '#0b151c'),
      grid: get('--canvas-grid', 'rgba(155,195,209,0.14)'),
      orbit: get('--canvas-orbit', 'rgba(28,77,110,0.65)'),
      route: get('--canvas-route', '#ff8c2b')
    };
  }

  refreshTheme() {
    this.theme = this.readThemeTokens();
  }

  start() {
    if (this.rafId) return;
    const loop = () => {
      this._tick();
      this._render();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null;
  }

  resize() {
    this.W = window.innerWidth;
    this.H = window.innerHeight;
    this.DPR = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.W * this.DPR);
    this.canvas.height = Math.floor(this.H * this.DPR);
    this.ctx.setTransform(this.DPR, 0, 0, this.DPR, 0, 0);
    if (this.store?.state?.viewMode === 'galaxy' && !this.dragging) {
      const fit = this.getGalaxyFitDist();
      if (this.cam.dist < fit * 0.92) this.cam.dist = fit;
    }
  }

  flyTo(x, y, z, dist = null, pitch = null, yaw = null) {
    this.cam.goalTx = x;
    this.cam.goalTy = y;
    this.cam.goalTz = z;
    if (dist != null) this.cam.goalDist = dist;
    // Always keep a clean top-down ("Draufsicht") pitch when focusing unless explicitly overridden
    if (pitch != null) {
      this.cam.goalPitch = pitch;
    } else if (this.cam.pitch < 0.32) {
      this.cam.goalPitch = 0.64;
    } else {
      this.cam.goalPitch = this.cam.pitch;
    }
    this.cam.goalYaw = yaw != null ? yaw : this.cam.yaw;
    this.cam.animating = true;
  }

  focusGlobeLatLon(latDeg, lonDeg) {
    const latRad = Math.max(-1.15, Math.min(1.15, (latDeg * Math.PI) / 180));
    const lonRad = (lonDeg * Math.PI) / 180;
    this.flyTo(0, 0, 0, 40, Math.max(0.18, latRad + 0.15), lonRad);
  }

  getGalaxyFitDist() {
    const w = this.W || window.innerWidth || 1280;
    const h = this.H || window.innerHeight || 720;
    const fScale = (h * 0.52) / Math.tan((52 * Math.PI / 180) * 0.5);
    // Reserve horizontal clearance for sidebars on desktop/tablet or screen edges on mobile
    const availW = Math.max(240, w - (w > 1120 ? 740 : (w > 760 ? 630 : 76)));
    const availH = Math.max(220, h - 180);
    // Stanton(0,0,0), Pyro(95,18,-28), Nyx(-88,-14,34) -> max radius ~104 Mkm
    const distByW = (108 * fScale) / (availW * 0.34);
    const distByH = (58 * fScale) / (availH * 0.36);
    return Math.max(275, Math.min(820, Math.max(distByW, distByH)));
  }

  syncCameraForView(viewMode) {
    if (viewMode === 'galaxy') this.flyTo(0, 0, 0, this.getGalaxyFitDist(), 0.58, 1.18);
    else if (viewMode === 'globe') this.flyTo(0, 0, 0, 42, 0.40);
    else this.flyTo(0, 0, 0, 74, 0.64);
  }

  // --- Camera Math ---
  _getBasis() {
    const c = this.cam;
    const cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
    const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw);
    const ex = c.tx + c.dist * cp * cy;
    const ey = c.ty + c.dist * sp;
    const ez = c.tz + c.dist * cp * sy;
    const fx = -cp * cy, fy = -sp, fz = -cp * sy;
    let rx = -fz, ry = 0, rz = fx;
    const rl = Math.hypot(rx, rz) || 1;
    rx /= rl; rz /= rl;
    // Right x Forward -> points cleanly upward (+Y) so positive pitch is true top-down Draufsicht
    const ux = ry * fz - rz * fy;
    const uy = rz * fx - rx * fz;
    const uz = rx * fy - ry * fx;
    const fScale = (this.H * 0.52) / Math.tan((52 * Math.PI / 180) * 0.5);
    return { ex, ey, ez, fx, fy, fz, rx, ry, rz, ux, uy, uz, fScale };
  }

  _project(x, y, z, b) {
    const dx = x - b.ex, dy = y - b.ey, dz = z - b.ez;
    const depth = dx * b.fx + dy * b.fy + dz * b.fz;
    if (depth <= 0.1) return null;
    const cx = dx * b.rx + dy * b.ry + dz * b.rz;
    const cy = dx * b.ux + dy * b.uy + dz * b.uz;
    const s = b.fScale / depth;
    return { sx: this.W * 0.5 + cx * s, sy: this.H * 0.5 - cy * s, depth, scale: s };
  }

  _latLonToVec(latDeg, lonDeg, r) {
    const lat = (latDeg * Math.PI) / 180;
    const lon = (lonDeg * Math.PI) / 180;
    return [
      r * Math.cos(lat) * Math.cos(lon),
      r * Math.sin(lat),
      r * Math.cos(lat) * Math.sin(lon)
    ];
  }

  // --- Frame Update ---
  _tick() {
    this.pulse += 0.035;

    // WASD + Q/E Free-Flight (disabled in Globe mode so globe stays centered)
    if (this.keys.size > 0 && this.store.state.viewMode !== 'globe') {
      const b = this._getBasis();
      const spd = this.cam.dist * 0.018;
      if (this.keys.has('w')) { this.cam.tx += b.fx * spd; this.cam.ty += b.fy * spd; this.cam.tz += b.fz * spd; }
      if (this.keys.has('s')) { this.cam.tx -= b.fx * spd; this.cam.ty -= b.fy * spd; this.cam.tz -= b.fz * spd; }
      if (this.keys.has('d')) { this.cam.tx += b.rx * spd; this.cam.ty += b.ry * spd; this.cam.tz += b.rz * spd; }
      if (this.keys.has('a')) { this.cam.tx -= b.rx * spd; this.cam.ty -= b.ry * spd; this.cam.tz -= b.rz * spd; }
      if (this.keys.has('e')) this.cam.ty += spd * 0.7;
      if (this.keys.has('q')) this.cam.ty -= spd * 0.7;
    }

    if (this.cam.animating) {
      const k = 0.11;
      const c = this.cam;
      c.tx += (c.goalTx - c.tx) * k;
      c.ty += (c.goalTy - c.ty) * k;
      c.tz += (c.goalTz - c.tz) * k;
      c.dist += (c.goalDist - c.dist) * k;
      c.pitch += (c.goalPitch - c.pitch) * k;
      // Shortest angular path for yaw
      let dyaw = ((c.goalYaw - c.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      c.yaw += dyaw * k;
      const err =
        Math.hypot(c.goalTx - c.tx, c.goalTy - c.ty, c.goalTz - c.tz) +
        Math.abs(c.goalDist - c.dist) * 0.1 +
        Math.abs(c.goalPitch - c.pitch) * 4 +
        Math.abs(dyaw) * 4;
      if (err < 0.04) {
        c.tx = c.goalTx; c.ty = c.goalTy; c.tz = c.goalTz;
        c.dist = c.goalDist; c.pitch = c.goalPitch; c.yaw = c.goalYaw;
        c.animating = false;
      }
    }
  }

  // --- Main Render ---
  _render() {
    const ctx = this.ctx;
    const T = this.theme;

    const bg = ctx.createRadialGradient(this.W * 0.5, this.H * 0.48, 30, this.W * 0.5, this.H * 0.48, Math.max(this.W, this.H) * 0.72);
    bg.addColorStop(0, T.bgCenter);
    bg.addColorStop(1, T.bgEdge);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, this.W, this.H);

    if (!this.store.world) return;

    const b = this._getBasis();
    this.screenNodes = [];

    const mode = this.store.state.viewMode;
    if (mode === 'globe') this._renderGlobe(b);
    else if (mode === 'galaxy') this._renderGalaxy(b);
    else this._renderSystem(b);

    if (this.cb.onTelemetry) {
      if (mode === 'globe') {
        const body = this.store.getBody(this.store.state.globeBodyId);
        this.cb.onTelemetry(t('telemetryGlobe', { name: (body?.name || '').toUpperCase(), radius: fmtNum(body?.radiusKm || 0), zoom: fmtNum(this.cam.dist, 1) }));
      } else {
        this.cb.onTelemetry(t('telemetryView', { view: mode.toUpperCase(), zoom: fmtNum(this.cam.dist, 1), unit: mode === 'galaxy' ? t('unitScale') : 'Mkm' }));
      }
    }
  }

  _drawHoloGrid(b, radius, step) {
    if (!this.store.state.layers.grid) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = this.theme.grid;
    ctx.lineWidth = 1;
    for (let v = -radius; v <= radius; v += step) {
      const a = this._project(-radius, 0, v, b), c = this._project(radius, 0, v, b);
      if (a && c) { ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(c.sx, c.sy); ctx.stroke(); }
      const d = this._project(v, 0, -radius, b), e = this._project(v, 0, radius, b);
      if (d && e) { ctx.beginPath(); ctx.moveTo(d.sx, d.sy); ctx.lineTo(e.sx, e.sy); ctx.stroke(); }
    }
    ctx.restore();
  }

  _drawCircle3D(b, cx, cy, cz, r, stroke, dash = []) {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.setLineDash(dash);
    ctx.beginPath();
    let started = false;
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const p = this._project(cx + Math.cos(a) * r, cy, cz + Math.sin(a) * r, b);
      if (p) {
        if (!started) { ctx.moveTo(p.sx, p.sy); started = true; }
        else ctx.lineTo(p.sx, p.sy);
      } else {
        started = false;
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  _drawBadgePill(x, y, text) {
    const ctx = this.ctx;
    const T = this.theme;
    ctx.save();
    ctx.font = 'bold 10px "Cascadia Code", Consolas, monospace';
    const w = ctx.measureText(text).width + 10;
    ctx.fillStyle = T.navy;
    ctx.strokeStyle = T.sky;
    ctx.lineWidth = 1;
    ctx.fillRect(x, y - 9, w, 16);
    ctx.strokeRect(x, y - 9, w, 16);
    ctx.fillStyle = T.sky;
    ctx.fillText(text, x + 5, y + 2.5);
    ctx.restore();
  }

  _drawStar(sx, sy, radius, sysId, isSelected = false) {
    const ctx = this.ctx;
    const st = STAR_STYLES[sysId] || STAR_STYLES.stanton;
    const pulseBoost = st.flare ? (1 + Math.sin(this.pulse * 2.4) * 0.14) : (1 + Math.sin(this.pulse * 0.9) * 0.04);
    const outerR = radius * pulseBoost;

    ctx.save();
    // Outer corona glow
    const g = ctx.createRadialGradient(sx, sy, Math.max(1, radius * 0.06), sx, sy, outerR);
    g.addColorStop(0, st.core);
    g.addColorStop(0.24, st.inner);
    g.addColorStop(0.54, `rgba(${st.rgb}, ${st.flare ? 0.48 : 0.34})`);
    g.addColorStop(1, `rgba(${st.rgb}, 0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(sx, sy, outerR, 0, Math.PI * 2);
    ctx.fill();

    // Solar flare ring for Pyro's unstable M-Class flare star
    if (st.flare) {
      ctx.strokeStyle = `rgba(${st.rgb}, ${0.32 + Math.sin(this.pulse * 3) * 0.14})`;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.arc(sx, sy, radius * (0.48 + Math.sin(this.pulse * 2.4) * 0.06), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Crisp luminous core
    ctx.fillStyle = st.core;
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(3, radius * 0.15), 0, Math.PI * 2);
    ctx.fill();

    if (isSelected) {
      ctx.strokeStyle = this.theme.light;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(sx, sy, radius * 0.48, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  _renderGalaxy(b) {
    const ctx = this.ctx;
    const T = this.theme;
    const w = this.store.world;
    this._drawHoloGrid(b, 140, 20);

    // Jump Gate Lanes
    (w.jumpGates || []).forEach(jg => {
      const s1 = this.store.getSystem(jg.fromSystemId);
      const s2 = this.store.getSystem(jg.toSystemId);
      if (!s1 || !s2) return;
      const p1 = this._project(...s1.pos, b), p2 = this._project(...s2.pos, b);
      if (!p1 || !p2) return;
      ctx.save();
      ctx.strokeStyle = T.sky;
      ctx.globalAlpha = 0.45;
      ctx.setLineDash([6, 5]);
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(p1.sx, p1.sy); ctx.lineTo(p2.sx, p2.sy); ctx.stroke();
      ctx.restore();
    });

    // Systems
    (w.systems || []).forEach(sys => {
      const p = this._project(...sys.pos, b);
      if (!p) return;
      const isSel = this.store.state.selected?.kind === 'system' && this.store.state.selected.id === sys.id;
      const st = STAR_STYLES[sys.id] || STAR_STYLES.stanton;
      const r = 11;
      this._drawStar(p.sx, p.sy, r * 3.6, sys.id, isSel);

      ctx.strokeStyle = isSel ? T.light : st.mid;
      ctx.lineWidth = isSel ? 2 : 1.2;
      ctx.beginPath(); ctx.arc(p.sx, p.sy, r + 6, 0, Math.PI * 2); ctx.stroke();

      if (this.store.state.layers.labels) {
        ctx.font = 'bold 12px "Cascadia Code", Consolas, monospace';
        ctx.fillStyle = T.light;
        ctx.fillText(sys.name.toUpperCase(), p.sx + 20, p.sy + 4);
      }

      const locCount = (w.locations || []).filter(l => l.systemId === sys.id).length;
      this.screenNodes.push({
        kind: 'system', id: sys.id, label: sys.name,
        meta: t('ttSystemMeta', { affil: sys.affiliation, locs: locCount }),
        accent: t('ttSecurity', { sec: sys.security.toUpperCase() }),
        sx: p.sx, sy: p.sy, r: 18
      });
    });
  }

  _renderSystem(b) {
    const ctx = this.ctx;
    const T = this.theme;
    const w = this.store.world;
    const sysId = this.store.state.activeSystemId;
    const { layers, highlight, selected } = this.store.state;

    this._drawHoloGrid(b, 60, 10);

    // Central Star (authentic per-system ingame color: Stanton gold-white, Pyro red-orange flare, Nyx icy blue-white)
    const sp = this._project(0, 0, 0, b);
    if (sp) {
      this._drawStar(sp.sx, sp.sy, 44, sysId, false);
    }

    const bodies = (w.bodies || []).filter(x => x.systemId === sysId);
    const matchCounts = this.store.getBodyMatchCounts();

    // Orbits
    if (layers.orbits) {
      bodies.forEach(body => {
        if (!body.parentBodyId) {
          this._drawCircle3D(b, 0, 0, 0, body.orbitRadiusMkm, T.orbit);
        } else {
          const parent = this.store.getBody(body.parentBodyId);
          if (parent?._pos) this._drawCircle3D(b, parent._pos[0], 0, parent._pos[2], body.orbitRadiusMkm, `rgba(${T.mutedRgb}, 0.22)`, [3, 4]);
        }
      });
    }

    // Active Route Vector (same-system or leg to Jump Gate)
    this._drawSystemRoute(b, sysId);

    // Bodies (Planets & Moons)
    bodies.forEach(body => {
      const p = this._project(...body._pos, b);
      if (!p) return;
      const isPlanet = body.type === 'planet';
      const r = isPlanet ? 7.5 : 4.4;
      const isSel = selected?.kind === 'body' && selected.id === body.id;
      const hlBadge = highlight?.targetBodyIds.get(body.id);
      const matchCnt = matchCounts.get(body.id) || 0;
      const badge = hlBadge || (matchCnt > 0 ? `${matchCnt} POI${matchCnt > 1 ? 's' : ''}` : '');

      if (badge) {
        ctx.save();
        ctx.strokeStyle = T.sky;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r + 7 + Math.sin(this.pulse * 2) * 2.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      const grad = ctx.createRadialGradient(p.sx - r * 0.3, p.sy - r * 0.3, 1, p.sx, p.sy, r);
      grad.addColorStop(0, T.light);
      grad.addColorStop(0.5, isPlanet ? T.sky : T.muted);
      grad.addColorStop(1, T.deep);
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2); ctx.fill();

      if (isSel) {
        ctx.strokeStyle = T.light;
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(p.sx, p.sy, r + 5, 0, Math.PI * 2); ctx.stroke();
      }

      if (layers.labels && (isPlanet || isSel || badge || this.cam.dist < 42)) {
        ctx.font = isPlanet ? '600 11.5px "Segoe UI", sans-serif' : '10.5px "Segoe UI", sans-serif';
        ctx.fillStyle = isSel || badge ? T.sky : T.light;
        ctx.fillText(body.name, p.sx + r + 7, p.sy + 4);
      }
      if (badge) this._drawBadgePill(p.sx + r + 7, p.sy - 12, badge);

      const poiCount = this.store.getBodyLocations(body.id).length;
      this.screenNodes.push({
        kind: 'body', id: body.id, label: body.name,
        meta: t('ttBodyMeta', { type: isPlanet ? t('ttPlanet') : t('ttMoon'), pois: poiCount }),
        accent: badge, sx: p.sx, sy: p.sy, r: Math.max(10, r + 4)
      });
    });

    // Orbital Stations & Lagrange Points
    (w.locations || []).filter(l => l.systemId === sysId && Array.isArray(l.orbitPos)).forEach(loc => {
      const p = this._project(...loc.orbitPos, b);
      if (!p) return;
      const isSel = selected?.kind === 'location' && selected.id === loc.id;
      const badge = highlight?.targetLocIds.get(loc.id) || '';

      ctx.save();
      ctx.translate(p.sx, p.sy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = badge || isSel ? T.sky : T.deep;
      ctx.strokeStyle = T.sky;
      ctx.lineWidth = 1.4;
      ctx.fillRect(-4, -4, 8, 8);
      ctx.strokeRect(-4, -4, 8, 8);
      ctx.restore();

      if (layers.labels && (isSel || badge || this.cam.dist < 78)) {
        ctx.font = '10.5px "Cascadia Code", Consolas, monospace';
        ctx.fillStyle = badge || isSel ? T.sky : T.muted;
        ctx.fillText(loc.name, p.sx + 9, p.sy + 3.5);
      }
      if (badge) this._drawBadgePill(p.sx + 9, p.sy - 11, badge);

      this.screenNodes.push({
        kind: 'location', id: loc.id, label: loc.name,
        meta: `${loc.category.toUpperCase()} • ${(loc.amenities || []).join(', ') || 'Station'}`,
        accent: badge, sx: p.sx, sy: p.sy, r: 10
      });
    });

    // Jump Gates
    (w.jumpGates || []).forEach(jg => {
      const pos = jg.fromSystemId === sysId ? jg.fromPos : (jg.toSystemId === sysId ? jg.toPos : null);
      if (!pos) return;
      const p = this._project(...pos, b);
      if (!p) return;
      const targetSys = jg.fromSystemId === sysId ? jg.toSystemId : jg.fromSystemId;

      ctx.save();
      ctx.strokeStyle = T.sky;
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(p.sx, p.sy, 7, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([2, 2]);
      ctx.beginPath(); ctx.arc(p.sx, p.sy, 11, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();

      if (layers.labels) {
        ctx.font = '600 10px "Cascadia Code", Consolas, monospace';
        ctx.fillStyle = T.sky;
        ctx.fillText('◎ ' + jg.name, p.sx + 14, p.sy + 3);
      }
      this.screenNodes.push({
        kind: 'system', id: targetSys, label: jg.name,
        meta: t('ttJumpGateMeta', { target: targetSys.toUpperCase() }),
        accent: t('ttSize', { size: jg.size }), sx: p.sx, sy: p.sy, r: 12
      });
    });
  }

  _renderGlobe(b) {
    const ctx = this.ctx;
    const T = this.theme;
    const body = this.store.getBody(this.store.state.globeBodyId);
    if (!body) return;
    const R = 16;
    const { layers, highlight, selected } = this.store.state;

    // Holographic Planet Sphere
    const c = this._project(0, 0, 0, b);
    if (c) {
      const pr = R * c.scale;
      const g = ctx.createRadialGradient(c.sx - pr * 0.28, c.sy - pr * 0.28, pr * 0.08, c.sx, c.sy, pr);
      g.addColorStop(0, `rgba(${T.skyRgb}, 0.24)`);
      g.addColorStop(0.65, `rgba(${T.deepRgb}, 0.52)`);
      g.addColorStop(1, `rgba(${T.navyRgb}, 0.92)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(c.sx, c.sy, pr, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = T.sky;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(c.sx, c.sy, pr, 0, Math.PI * 2); ctx.stroke();
    }

    // Lat/Lon Grid
    if (layers.grid) {
      for (let lat = -60; lat <= 60; lat += 30) {
        const rr = R * Math.cos((lat * Math.PI) / 180);
        const yy = R * Math.sin((lat * Math.PI) / 180);
        this._drawCircle3D(b, 0, yy, 0, rr, lat === 0 ? `rgba(${T.skyRgb}, 0.34)` : `rgba(${T.mutedRgb}, 0.14)`);
      }
    }

    // OM-1..OM-6
    if (layers.om && body.omMarkers) {
      const oms = [
        ['OM-1', [0, R * 1.48, 0]], ['OM-2', [0, -R * 1.48, 0]],
        ['OM-3', [R * 1.48, 0, 0]], ['OM-4', [-R * 1.48, 0, 0]],
        ['OM-5', [0, 0, R * 1.48]], ['OM-6', [0, 0, -R * 1.48]]
      ];
      oms.forEach(([name, pos]) => {
        const p = this._project(...pos, b);
        if (!p) return;
        ctx.fillStyle = T.muted;
        ctx.beginPath(); ctx.arc(p.sx, p.sy, 2.6, 0, Math.PI * 2); ctx.fill();
        ctx.font = '600 9.5px "Cascadia Code", Consolas, monospace';
        ctx.fillStyle = T.muted;
        ctx.fillText(name, p.sx + 6, p.sy + 3);
      });
    }

    // Great-Circle Surface Route Arc if Start & End are on this body
    this._drawGlobeSurfaceRoute(b, body.id, R);

    // Surface POIs
    const pois = this.store.getGlobeVisibleLocations(body.id);
    pois.forEach(loc => {
      const vec = this._latLonToVec(loc.surface.lat, loc.surface.lon, R);
      const dot = vec[0] * b.ex + vec[1] * b.ey + vec[2] * b.ez;
      const front = dot > -R * 2.2;
      const p = this._project(...vec, b);
      if (!p) return;
      const isSel = selected?.kind === 'location' && selected.id === loc.id;
      const badge = highlight?.targetLocIds.get(loc.id) || '';

      ctx.save();
      ctx.globalAlpha = front ? 1.0 : 0.22;
      ctx.fillStyle = isSel || badge ? T.sky : T.light;
      ctx.beginPath(); ctx.arc(p.sx, p.sy, isSel || badge ? 5 : 3.6, 0, Math.PI * 2); ctx.fill();
      if (isSel || badge) {
        ctx.strokeStyle = T.sky;
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(p.sx, p.sy, 9 + Math.sin(this.pulse * 2) * 1.5, 0, Math.PI * 2); ctx.stroke();
      }
      if (front && layers.labels) {
        ctx.font = isSel ? 'bold 11px "Segoe UI", sans-serif' : '10.5px "Segoe UI", sans-serif';
        ctx.fillStyle = isSel || badge ? T.sky : T.light;
        ctx.fillText(loc.name, p.sx + 9, p.sy + 3.5);
      }
      if (front && badge) this._drawBadgePill(p.sx + 9, p.sy - 11, badge);
      ctx.restore();

      if (front) {
        this.screenNodes.push({
          kind: 'location', id: loc.id, label: loc.name,
          meta: `${loc.category.toUpperCase()} • ${loc.surface.lat}°, ${loc.surface.lon}°`,
          accent: badge || this.store.getNearestOM(loc.surface.lat, loc.surface.lon),
          sx: p.sx, sy: p.sy, r: 10
        });
      }
    });
  }

  _drawSystemRoute(b, sysId) {
    const summary = this.store.computeRouteSummary();
    if (!summary || summary.start.id === summary.end.id) return;
    let p1 = null, p2 = null;

    if (summary.sameSystem && summary.start.systemId === sysId) {
      p1 = this.store.getLocationSystemPos(summary.start);
      p2 = this.store.getLocationSystemPos(summary.end);
    } else if (!summary.sameSystem && summary.jumpGate) {
      const jg = summary.jumpGate;
      if (summary.start.systemId === sysId) {
        p1 = this.store.getLocationSystemPos(summary.start);
        p2 = jg.fromSystemId === sysId ? jg.fromPos : jg.toPos;
      } else if (summary.end.systemId === sysId) {
        p1 = jg.fromSystemId === sysId ? jg.fromPos : jg.toPos;
        p2 = this.store.getLocationSystemPos(summary.end);
      }
    }
    if (!p1 || !p2) return;
    const s1 = this._project(...p1, b), s2 = this._project(...p2, b);
    if (!s1 || !s2) return;

    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = this.theme.route;
    ctx.shadowColor = 'rgba(255, 140, 43, 0.72)';
    ctx.shadowBlur = 9;
    ctx.lineWidth = 2.4;
    ctx.setLineDash([8, 5]);
    ctx.lineDashOffset = -this.pulse * 8;
    ctx.beginPath(); ctx.moveTo(s1.sx, s1.sy); ctx.lineTo(s2.sx, s2.sy); ctx.stroke();
    ctx.restore();
  }

  _drawGlobeSurfaceRoute(b, bodyId, R) {
    const summary = this.store.computeRouteSummary();
    if (!summary || !summary.isSameSurface || summary.start.bodyId !== bodyId || summary.start.id === summary.end.id) return;

    const vA = this._latLonToVec(summary.start.surface.lat, summary.start.surface.lon, 1);
    const vB = this._latLonToVec(summary.end.surface.lat, summary.end.surface.lon, 1);
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = this.theme.route;
    ctx.shadowColor = 'rgba(255, 140, 43, 0.72)';
    ctx.shadowBlur = 9;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([7, 4]);
    ctx.lineDashOffset = -this.pulse * 8;
    ctx.beginPath();
    let started = false;
    const steps = 36;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = vA[0] * (1 - t) + vB[0] * t;
      const y = vA[1] * (1 - t) + vB[1] * t;
      const z = vA[2] * (1 - t) + vB[2] * t;
      const len = Math.hypot(x, y, z) || 1;
      const lift = R * (1.015 + Math.sin(t * Math.PI) * 0.05);
      const p = this._project((x / len) * lift, (y / len) * lift, (z / len) * lift, b);
      if (p) {
        if (!started) { ctx.moveTo(p.sx, p.sy); started = true; }
        else ctx.lineTo(p.sx, p.sy);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  // --- Input Handling ---
  _findHit(mx, my) {
    let best = null, bestD = (window.innerWidth <= 760 ? 28 : 18);
    for (const n of this.screenNodes) {
      const d = Math.hypot(n.sx - mx, n.sy - my);
      if (d < Math.max(10, n.r) && d < bestD) { best = n; bestD = d; }
    }
    return best;
  }

  _bindInput() {
    window.addEventListener('resize', this._onResize);
    this.canvas.addEventListener('contextmenu', e => e.preventDefault());

    this.canvas.addEventListener('mousedown', e => {
      this.dragging = true;
      this.dragMode = (e.button === 2 || e.shiftKey) ? 'pan' : 'orbit';
      this.lx = this.dx0 = e.clientX;
      this.ly = this.dy0 = e.clientY;
      this.cam.animating = false;
    });

    window.addEventListener('mousemove', e => {
      if (this.dragging) {
        const dx = e.clientX - this.lx;
        const dy = e.clientY - this.ly;
        this.lx = e.clientX; this.ly = e.clientY;
        if (this.dragMode === 'orbit' || this.store.state.viewMode === 'globe') {
          this.cam.yaw += dx * 0.006;
          this.cam.pitch = Math.max(-1.42, Math.min(1.48, this.cam.pitch + dy * 0.006));
        } else {
          const b = this._getBasis();
          const f = this.cam.dist * 0.0014;
          this.cam.tx += (-dx * b.rx + dy * b.ux) * f;
          this.cam.ty += (-dx * b.ry + dy * b.uy) * f;
          this.cam.tz += (-dx * b.rz + dy * b.uz) * f;
        }
        return;
      }
      const hit = this._findHit(e.clientX, e.clientY);
      this.canvas.style.cursor = hit ? 'pointer' : 'grab';
      if (this.cb.onHover) this.cb.onHover(hit, e.clientX, e.clientY);
    });

    window.addEventListener('mouseup', e => {
      if (!this.dragging) return;
      this.dragging = false;
      if (Math.hypot(e.clientX - this.dx0, e.clientY - this.dy0) < 5) {
        const hit = this._findHit(e.clientX, e.clientY);
        if (hit && this.cb.onSelect) this.cb.onSelect(hit.kind, hit.id);
      }
    });

    this.canvas.addEventListener('dblclick', e => {
      const hit = this._findHit(e.clientX, e.clientY);
      if (!hit) return;
      if (hit.kind === 'system' && this.cb.onEnterSystem) this.cb.onEnterSystem(hit.id);
      else if (hit.kind === 'body' && this.cb.onEnterGlobe) this.cb.onEnterGlobe(hit.id);
    });

    this.canvas.addEventListener('wheel', e => {
      e.preventDefault();
      this.cam.animating = false;
      const minD = this.store.state.viewMode === 'globe' ? 24 : 10;
      this.cam.dist = Math.max(minD, Math.min(920, this.cam.dist * Math.exp(e.deltaY * 0.0012)));
    }, { passive: false });

    window.addEventListener('keydown', e => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      if (e.key === 'Escape' && this.store.state.viewMode === 'globe' && this.cb.onExitGlobe) {
        this.cb.onExitGlobe();
        return;
      }
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'q', 'e'].includes(k)) {
        this.keys.add(k);
        this.cam.animating = false;
      }
    });
    window.addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));

    // --- Touch-Steuerung (1 Finger: Drehen / Tap / Doppel-Tap | 2 Finger: Pinch-Zoom & Pan) ---
    let touchState = {
      mode: 'none', // 'orbit' | 'pinch'
      x0: 0, y0: 0, lx: 0, ly: 0,
      moved: 0,
      pinchDist: 0,
      midX: 0, midY: 0,
      lastTapTime: 0,
      lastTapX: 0, lastTapY: 0
    };

    const getTouchDist = (t1, t2) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
    const getTouchMid = (t1, t2) => ({ x: (t1.clientX + t2.clientX) * 0.5, y: (t1.clientY + t2.clientY) * 0.5 });

    this.canvas.addEventListener('touchstart', e => {
      if (this.cb.onHover) this.cb.onHover(null, 0, 0);
      if (e.touches.length === 1) {
        const t = e.touches[0];
        touchState.mode = 'orbit';
        touchState.x0 = touchState.lx = t.clientX;
        touchState.y0 = touchState.ly = t.clientY;
        touchState.moved = 0;
        this.cam.animating = false;
      } else if (e.touches.length === 2) {
        e.preventDefault();
        touchState.mode = 'pinch';
        touchState.pinchDist = Math.max(10, getTouchDist(e.touches[0], e.touches[1]));
        const m = getTouchMid(e.touches[0], e.touches[1]);
        touchState.midX = m.x;
        touchState.midY = m.y;
        touchState.moved = 999;
        this.cam.animating = false;
      }
    }, { passive: false });

    this.canvas.addEventListener('touchmove', e => {
      if (e.touches.length === 1 && touchState.mode === 'orbit') {
        e.preventDefault();
        const t = e.touches[0];
        const dx = t.clientX - touchState.lx;
        const dy = t.clientY - touchState.ly;
        touchState.lx = t.clientX;
        touchState.ly = t.clientY;
        touchState.moved += Math.hypot(dx, dy);
        this.cam.yaw += dx * 0.0075;
        this.cam.pitch = Math.max(-1.42, Math.min(1.48, this.cam.pitch + dy * 0.0075));
      } else if (e.touches.length === 2) {
        e.preventDefault();
        const newDist = Math.max(10, getTouchDist(e.touches[0], e.touches[1]));
        const m = getTouchMid(e.touches[0], e.touches[1]);
        if (touchState.mode !== 'pinch') {
          touchState.mode = 'pinch';
          touchState.pinchDist = newDist;
          touchState.midX = m.x;
          touchState.midY = m.y;
          return;
        }
        // Pinch-to-Zoom
        const ratio = touchState.pinchDist / newDist;
        const minD = this.store.state.viewMode === 'globe' ? 24 : 10;
        this.cam.dist = Math.max(minD, Math.min(920, this.cam.dist * ratio));
        touchState.pinchDist = newDist;

        // 2-Finger Pan (in System- & Galaxie-Ansicht)
        const dx = m.x - touchState.midX;
        const dy = m.y - touchState.midY;
        touchState.midX = m.x;
        touchState.midY = m.y;
        if (this.store.state.viewMode !== 'globe') {
          const b = this._getBasis();
          const f = this.cam.dist * 0.0016;
          this.cam.tx += (-dx * b.rx + dy * b.ux) * f;
          this.cam.ty += (-dx * b.ry + dy * b.uy) * f;
          this.cam.tz += (-dx * b.rz + dy * b.uz) * f;
        }
      }
    }, { passive: false });

    this.canvas.addEventListener('touchend', e => {
      if (touchState.mode === 'orbit' && e.touches.length === 0 && touchState.moved < 12) {
        const now = Date.now();
        const tx = touchState.x0;
        const ty = touchState.y0;
        const hit = this._findHit(tx, ty);
        const isDoubleTap = (now - touchState.lastTapTime) < 340 && Math.hypot(tx - touchState.lastTapX, ty - touchState.lastTapY) < 28;
        touchState.lastTapTime = now;
        touchState.lastTapX = tx;
        touchState.lastTapY = ty;

        if (hit) {
          if (isDoubleTap) {
            if (hit.kind === 'system' && this.cb.onEnterSystem) this.cb.onEnterSystem(hit.id);
            else if (hit.kind === 'body' && this.cb.onEnterGlobe) this.cb.onEnterGlobe(hit.id);
          } else if (this.cb.onSelect) {
            this.cb.onSelect(hit.kind, hit.id);
          }
        }
      }
      if (e.touches.length === 0) {
        touchState.mode = 'none';
      } else if (e.touches.length === 1) {
        touchState.mode = 'orbit';
        touchState.lx = e.touches[0].clientX;
        touchState.ly = e.touches[0].clientY;
        touchState.moved = 999; // avoid accidental tap after releasing 2nd finger
      }
    }, { passive: true });

    this.canvas.addEventListener('touchcancel', () => {
      touchState.mode = 'none';
    }, { passive: true });
  }
}
