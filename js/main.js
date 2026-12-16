/**
 * main.js — App-Bootstrap
 * Verbindet StarmapStore, StarmapEngine, StarmapAudio und StarmapUI,
 * registriert den PWA Service Worker und optimiert den Mobile-Start.
 */

import { StarmapStore } from './store.js';
import { StarmapEngine } from './map-engine.js';
import { StarmapUI } from './ui.js';
import { StarmapAudio } from './audio.js';

const store = new StarmapStore();
const audio = new StarmapAudio();
const canvas = document.getElementById('starmapCanvas');

let ui = null;

const engine = new StarmapEngine(canvas, store, {
  onSelect: (kind, id) => {
    store.select(kind, id);
    ui?.switchTab('tabInspector');
    ui?.openRightPanel();
  },
  onEnterSystem: sysId => {
    store.setViewMode(sysId);
    engine.syncCameraForView(sysId);
    ui?.switchTab('tabInspector');
    if (window.innerWidth > 960) ui?.openRightPanel();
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

ui = new StarmapUI(store, engine, audio);

// Auf schmalen Smartphones Panels beim Start einklappen, damit die 3D-Karte sofort frei sichtbar ist
if (window.innerWidth <= 760) {
  ui.closeLeftPanel();
  ui.closeRightPanel();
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
