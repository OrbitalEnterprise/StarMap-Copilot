/**
 * main.js — App-Bootstrap
 * Verbindet StarmapStore, StarmapEngine und StarmapUI,
 * registriert den PWA Service Worker und optimiert den Mobile-Start.
 */

import { StarmapStore } from './store.js';
import { StarmapEngine } from './map-engine.js';
import { StarmapUI } from './ui.js';

const store = new StarmapStore();
const canvas = document.getElementById('starmapCanvas');

let ui = null;

const engine = new StarmapEngine(canvas, store, {
  onSelect: (kind, id) => {
    store.select(kind, id);
    ui?.switchTab('tabInspector');
  },
  onEnterSystem: sysId => {
    store.setViewMode(sysId);
    engine.syncCameraForView(sysId);
  },
  onEnterGlobe: bodyId => {
    store.enterGlobeMode(bodyId);
    engine.syncCameraForView('globe');
  },
  onExitGlobe: () => {
    store.exitGlobeMode();
    engine.syncCameraForView(store.state.viewMode);
  },
  onHover: (hit, mx, my) => ui?.updateTooltip(hit, mx, my),
  onTelemetry: text => ui?.updateTelemetry(text)
});

ui = new StarmapUI(store, engine);

// Auf schmalen Smartphones Panels beim Start einklappen, damit die 3D-Karte sofort frei sichtbar ist
if (window.innerWidth <= 760) {
  const pl = document.getElementById('panelLeft');
  const pr = document.getElementById('panelRight');
  const tl = document.getElementById('toggleLeft');
  const tr = document.getElementById('toggleRight');
  if (pl && tl) { pl.classList.add('collapsed'); tl.classList.add('collapsed'); tl.textContent = '▶'; }
  if (pr && tr) { pr.classList.add('collapsed'); tr.classList.add('collapsed'); tr.textContent = '◀'; }
}

// PWA Service Worker registrieren (nur ueber http/https, nicht bei lokalem file://)
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// Start
store.loadInitialData().then(() => {
  engine.syncCameraForView(store.state.viewMode);
  engine.start();
});
