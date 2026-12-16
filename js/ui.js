/**
 * ui.js — DOM-Steuerung, Event-Delegation, Inspektor (+ Zurück-Navigation),
 *         Route & SCU-Rechner, Schiff-Suche, Audio & DE/EN-Lokalisierung
 */

import { fmtNum, fmtDuration, sortByName, isPlaceholderName } from './store.js';
import { renderEntityMedia } from './media.js';
import { t, getLocale, toggleLang, onLangChange, applyDomTranslations, translateStatLabel, translateValue } from './i18n.js';

const SKIN_STORAGE_KEY = 'starmap_skin';
const SKIN_NAMES = {
  rsi: 'Roberts Space Industries',
  drake: 'Drake Interplanetary',
  anvil: 'Anvil Aerospace',
  aegis: 'Aegis Dynamics',
  crusader: 'Crusader Industries'
};

export class StarmapUI {
  constructor(store, engine, audio) {
    this.store = store;
    this.engine = engine;
    this.audio = audio;
    this.toastTimer = null;
    this.finderLimit = 250;
    this.editingImageId = null;
    this.shipFilterQuery = '';

    this.el = {
      statPatch: document.getElementById('statPatch'),
      statLocations: document.getElementById('statLocations'),
      statItems: document.getElementById('statItems'),
      statWeapons: document.getElementById('statWeapons'),
      statShips: document.getElementById('statShips'),
      btnMusicToggle: document.getElementById('btnMusicToggle'),
      musicVolume: document.getElementById('musicVolume'),
      btnLangToggle: document.getElementById('btnLangToggle'),
      globeBanner: document.getElementById('globeBanner'),
      globeBannerTitle: document.getElementById('globeBannerTitle'),
      globeBannerSub: document.getElementById('globeBannerSub'),
      panelLeft: document.getElementById('panelLeft'),
      panelRight: document.getElementById('panelRight'),
      toggleLeft: document.getElementById('toggleLeft'),
      toggleRight: document.getElementById('toggleRight'),
      searchInput: document.getElementById('searchInput'),
      finderCount: document.getElementById('finderCount'),
      resultList: document.getElementById('resultList'),
      amenitySection: document.getElementById('amenityFilterSection'),
      caveSection: document.getElementById('caveFilterSection'),
      compFilterSection: document.getElementById('compFilterSection'),
      swFilterSection: document.getElementById('swFilterSection'),
      fpsFilterSection: document.getElementById('fpsFilterSection'),
      bpFilterSection: document.getElementById('bpFilterSection'),
      gearFilterSection: document.getElementById('gearFilterSection'),
      sizeFilterSection: document.getElementById('sizeFilterSection'),
      hlBanner: document.getElementById('activeHighlightBanner'),
      hlTitle: document.getElementById('highlightTitle'),
      hlSub: document.getElementById('highlightSub'),
      inspectorContent: document.getElementById('inspectorContent'),
      routeStart: document.getElementById('routeStart'),
      routeEnd: document.getElementById('routeEnd'),
      routeShipSearch: document.getElementById('routeShipSearch'),
      routeShip: document.getElementById('routeShip'),
      routeCommodity: document.getElementById('routeCommodity'),
      calcScu: document.getElementById('calcScu'),
      calcMaxBuy: document.getElementById('calcMaxBuy'),
      calcTargetProfit: document.getElementById('calcTargetProfit'),
      tradeCalcOutput: document.getElementById('tradeCalcOutput'),
      routeOutput: document.getElementById('routeOutput'),
      activeSkinLabel: document.getElementById('activeSkinLabel'),
      settingsMetaInfo: document.getElementById('settingsMetaInfo'),
      tooltip: document.getElementById('mapTooltip'),
      ttTitle: document.getElementById('ttTitle'),
      ttMeta: document.getElementById('ttMeta'),
      ttAccent: document.getElementById('ttAccent'),
      toast: document.getElementById('toast'),
      telemetry: document.getElementById('camTelemetry'),
      imageModal: document.getElementById('imageModal'),
      imgModalTitle: document.getElementById('imgModalTitle'),
      imgModalId: document.getElementById('imgModalId'),
      imgUrlInput: document.getElementById('imgUrlInput'),
      imgFileDrop: document.getElementById('imgFileDrop'),
      imgFileInput: document.getElementById('imgFileInput')
    };

    if (this.el.musicVolume && this.audio) {
      this.el.musicVolume.value = String(Math.round(this.audio.getVolume() * 100));
    }

    this._bindEvents();
    this.store.subscribe((_, reason) => this.syncFromStore(reason));
    onLangChange(() => {
      if (this.store.world) {
        this._renderTopStats();
        this._populateRouteSelects();
        this._syncNavAndFilterControls();
        this._renderFinderList();
        this._renderInspector();
        this._renderRoutePanel();
        this._renderTradeCalcPanel();
        this._renderSettingsInfo();
      }
      this._syncMusicUi();
    });
    this._initSkin();
    applyDomTranslations();
    this._syncMusicUi();
    this._syncResponsiveOverlayState();
    window.addEventListener('resize', () => this._syncResponsiveOverlayState());
  }

  _bindEvents() {
    this.el.toggleLeft.addEventListener('click', () => {
      if (this.el.panelLeft.classList.contains('collapsed')) this.openLeftPanel();
      else this.closeLeftPanel();
    });
    this.el.toggleRight.addEventListener('click', () => {
      if (this.el.panelRight.classList.contains('collapsed')) this.openRightPanel();
      else this.closeRightPanel();
    });

    if (this.el.musicVolume && this.audio) {
      this.el.musicVolume.addEventListener('input', e => {
        this.audio.setVolume(Number(e.target.value) / 100);
      });
    }

    document.addEventListener('click', async e => {
      const target = e.target.closest('[data-action]');
      if (!target) return;
      const act = target.dataset.action;

      if (act === 'set-skin') {
        this._applySkin(target.dataset.skin, true);
      } else if (act === 'toggle-lang') {
        toggleLang();
        this.showToast(t('langSwitchedToast'));
      } else if (act === 'toggle-music') {
        if (!this.audio) return;
        const res = await this.audio.toggle();
        this._syncMusicUi();
        if (res.playing) {
          const srcLabel = res.mode === 'file' ? (res.label || t('musicFileSource')) : t('musicSynthSource');
          this.showToast(t('musicOnToast', { source: srcLabel }));
        } else {
          this.showToast(t('musicOffToast'));
        }
      } else if (act === 'inspector-back-step') {
        const dest = this.store.goBackStep();
        if (dest) this._syncCameraAfterBack(dest);
      } else if (act === 'view') {
        const v = target.dataset.view;
        this.store.setViewMode(v);
        this.engine.syncCameraForView(v);
        if (v !== 'galaxy' && v !== 'globe') {
          this.switchTab('tabInspector');
          if (window.innerWidth > 960) this.openRightPanel();
        }
      } else if (act === 'exit-globe') {
        this.store.exitGlobeMode();
        this.engine.syncCameraForView(this.store.state.viewMode);
      } else if (act === 'enter-globe') {
        this.store.enterGlobeMode(target.dataset.id);
        this.engine.syncCameraForView('globe');
      } else if (act === 'tab') {
        this.switchTab(target.dataset.tab);
        this.openRightPanel();
      } else if (act === 'finder-mode') {
        this.finderLimit = 250;
        this.editingImageId = null;
        this.store.setFinderMode(target.dataset.mode);
      } else if (act === 'show-more-finder') {
        this.finderLimit += 500;
        this._renderFinderList();
      } else if (act === 'sys-filter') {
        this.store.setSystemFilter(target.dataset.sys);
      } else if (act === 'amenity') {
        this.store.toggleAmenity(target.dataset.am);
      } else if (act === 'cave-filter') {
        this.store.setCaveFilter(target.dataset.cave);
      } else if (act === 'comp-cat') {
        this.store.setCompCatFilter(target.dataset.val);
      } else if (act === 'size-filter') {
        this.store.setSizeFilter(target.dataset.val);
      } else if (act === 'sw-damage') {
        this.store.setSwDamageFilter(target.dataset.val);
      } else if (act === 'fps-class') {
        this.store.setFpsClassFilter(target.dataset.val);
      } else if (act === 'bp-cat') {
        this.store.setBpCatFilter(target.dataset.val);
      } else if (act === 'bp-unlock') {
        this.store.setBpUnlockFilter(target.dataset.val);
      } else if (act === 'gear-cat') {
        this.store.setGearCatFilter(target.dataset.val);
      } else if (act === 'inspect-ore') {
        const keepExistingOrigin = Boolean(this.store.inspectorOrigin);
        this.store.highlightItem('ore', target.dataset.id, { setOrigin: !keepExistingOrigin });
        this.switchTab('tabInspector');
        this.openRightPanel();
      } else if (act === 'reset-filters') {
        this.el.searchInput.value = '';
        this.store.resetFilters();
        this.showToast(t('toastFiltersReset'));
      } else if (act === 'clear-highlight') {
        this.store.clearHighlight();
      } else if (act === 'finder-pick') {
        this._handleFinderPick(target.dataset.kind, target.dataset.id, Boolean(target.closest('#resultList')));
      } else if (act === 'inspect-commodity') {
        const keepExistingOrigin = Boolean(this.store.inspectorOrigin);
        this.store.highlightItem('commodity', target.dataset.id, { setOrigin: !keepExistingOrigin });
        this.switchTab('tabInspector');
        this.openRightPanel();
      } else if (act === 'focus-location') {
        this.focusLocation(target.dataset.id);
      } else if (act === 'set-route-start') {
        this.store.setRoute({ startLocId: target.dataset.id });
        this.switchTab('tabRoute');
        this.openRightPanel();
        this.showToast(t('toastStartSet'));
      } else if (act === 'set-route-end') {
        this.store.setRoute({ endLocId: target.dataset.id });
        this.switchTab('tabRoute');
        this.openRightPanel();
        this.showToast(t('toastEndSet'));
      } else if (act === 'swap-route') {
        this.store.swapRoute();
      } else if (act === 'calc-max-ship') {
        const ship = this.store.getShip(this.store.state.route.shipId);
        const cap = ship?.cargoScu || 0;
        if (cap > 0) {
          this.el.calcScu.value = String(cap);
          this.store.setTradeCalc({ scu: String(cap) });
        }
      } else if (act === 'reset-trade-calc') {
        this.el.calcScu.value = '';
        this.el.calcMaxBuy.value = '';
        this.el.calcTargetProfit.value = '';
        this.store.resetTradeCalc();
      } else if (act === 'apply-trade-suggestion') {
        this.store.setRoute({
          startLocId: target.dataset.start,
          endLocId: target.dataset.end,
          commodityId: target.dataset.cmd
        });
        this.showToast(t('calcAppliedToast', { name: target.dataset.name || '' }));
      } else if (act === 'edit-image') {
        this._openImageModal(target.dataset.id, target.dataset.name);
      } else if (act === 'close-img-modal') {
        this._closeImageModal();
      } else if (act === 'save-img-override') {
        if (this.editingImageId) {
          this.store.setCustomImage(this.editingImageId, this.el.imgUrlInput.value);
          this._closeImageModal();
          this.showToast(t('toastImgUpdated'));
        }
      } else if (act === 'reset-img-override') {
        if (this.editingImageId) {
          this.store.removeCustomImage(this.editingImageId);
          this._closeImageModal();
          this.showToast(t('toastImgReset'));
        }
      }
    });

    this.el.searchInput.addEventListener('input', e => { this.finderLimit = 250; this.store.setQuery(e.target.value); });
    document.querySelectorAll('[data-layer]').forEach(chk => {
      chk.addEventListener('change', e => this.store.setLayer(e.target.dataset.layer, e.target.checked));
    });

    this.el.routeStart.addEventListener('change', () => this.store.setRoute({ startLocId: this.el.routeStart.value }));
    this.el.routeEnd.addEventListener('change', () => this.store.setRoute({ endLocId: this.el.routeEnd.value }));
    this.el.routeShip.addEventListener('change', () => this.store.setRoute({ shipId: this.el.routeShip.value }));
    this.el.routeCommodity.addEventListener('change', () => this.store.setRoute({ commodityId: this.el.routeCommodity.value }));

    if (this.el.routeShipSearch) {
      this.el.routeShipSearch.addEventListener('input', e => {
        this.shipFilterQuery = String(e.target.value || '').trim().toLowerCase();
        this._populateShipSelect(true);
      });
    }

    if (this.el.calcScu) {
      this.el.calcScu.addEventListener('input', e => this.store.setTradeCalc({ scu: e.target.value }));
    }
    if (this.el.calcMaxBuy) {
      this.el.calcMaxBuy.addEventListener('input', e => this.store.setTradeCalc({ maxBuy: e.target.value }));
    }
    if (this.el.calcTargetProfit) {
      this.el.calcTargetProfit.addEventListener('input', e => this.store.setTradeCalc({ targetProfit: e.target.value }));
    }

    // Custom Image Modal file upload & resize
    this.el.imgFileDrop.addEventListener('click', () => this.el.imgFileInput.click());
    this.el.imgFileInput.addEventListener('change', e => this._handleLocalImageUpload(e.target.files[0]));
    this.el.imageModal.addEventListener('click', e => {
      if (e.target === this.el.imageModal) this._closeImageModal();
    });
  }

  _syncCameraAfterBack(dest) {
    if (!dest) return;
    if (this.store.isOriginItemKind(dest.kind)) {
      // Returning to an item overview from a planet globe -> jump smoothly back to system overview
      if (this.store.state.viewMode === 'globe') {
        this.store.setViewMode(this.store.state.activeSystemId || 'stanton', { selectSystem: false });
        this.engine.syncCameraForView(this.store.state.viewMode);
      }
    } else if (dest.kind === 'location') {
      const loc = this.store.getLocation(dest.id);
      if (loc?.bodyId && loc.surface) {
        this.engine.focusGlobeLatLon(loc.surface.lat, loc.surface.lon);
      } else if (Array.isArray(loc?.orbitPos)) {
        this.engine.flyTo(loc.orbitPos[0], loc.orbitPos[1], loc.orbitPos[2], 36, 0.64);
      } else {
        this.engine.syncCameraForView(this.store.state.viewMode);
      }
    } else {
      this.engine.syncCameraForView(this.store.state.viewMode);
    }
    this.switchTab('tabInspector');
    this.openRightPanel();
  }

  _initSkin() {
    let saved = 'rsi';
    try {
      const s = localStorage.getItem(SKIN_STORAGE_KEY);
      if (s && SKIN_NAMES[s]) saved = s;
    } catch (_) {}
    this._applySkin(saved, false);
  }

  _applySkin(skinId, announce = false) {
    const id = SKIN_NAMES[skinId] ? skinId : 'rsi';
    document.documentElement.dataset.skin = id;
    try { localStorage.setItem(SKIN_STORAGE_KEY, id); } catch (_) {}

    document.querySelectorAll('[data-action="set-skin"]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.skin === id);
    });
    if (this.el.activeSkinLabel) {
      this.el.activeSkinLabel.textContent = id.toUpperCase();
    }
    // Sync 3D canvas theme colors immediately to match the selected manufacturer skin
    this.engine?.refreshTheme();
    if (announce) {
      this.showToast(t('skinChangedToast', { name: SKIN_NAMES[id] }));
    }
  }

  _renderSettingsInfo() {
    if (!this.el.settingsMetaInfo || !this.store.world) return;
    const m = this.store.world.meta || {};
    const syncDate = m.generatedAt && !Number.isNaN(Date.parse(m.generatedAt))
      ? new Date(m.generatedAt).toLocaleString(getLocale(), { dateStyle: 'short', timeStyle: 'short' })
      : (m.generatedAt || '–');
    this.el.settingsMetaInfo.textContent = t('infoMetaLine', {
      patch: m.gameVersion || '4.x LIVE',
      date: syncDate
    });
  }

  _syncMusicUi() {
    if (!this.el.btnMusicToggle || !this.audio) return;
    const on = this.audio.isPlaying;
    this.el.btnMusicToggle.classList.toggle('is-playing', on);
    this.el.btnMusicToggle.textContent = on ? '♫ ON' : '♫ OFF';
  }

  syncFromStore(reason) {
    if (!this.store.world) return;
    if (reason === 'world') {
      this._renderTopStats();
      this._populateRouteSelects();
      this._renderSettingsInfo();
    }
    this._syncNavAndFilterControls();
    this._renderFinderList();
    this._renderInspector();
    this._renderTradeCalcPanel();
    this._renderRoutePanel();
  }

  switchTab(tabId) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tabId));
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.toggle('active', p.id === tabId));
  }

  _isAnyPanelOpen() {
    return (
      !this.el.panelLeft.classList.contains('collapsed') ||
      !this.el.panelRight.classList.contains('collapsed')
    );
  }

  _syncResponsiveOverlayState() {
    const anyOpen = this._isAnyPanelOpen();
    document.body.classList.toggle('panel-open-responsive', anyOpen);
    if (window.innerWidth <= 960 && anyOpen && this.el.tooltip) {
      this.el.tooltip.style.display = 'none';
    }
  }

  openLeftPanel() {
    this.el.panelLeft.classList.remove('collapsed');
    this.el.toggleLeft.classList.remove('collapsed');
    this.el.toggleLeft.textContent = '◀';
    if (window.innerWidth <= 760) this.closeRightPanel();
    this._syncResponsiveOverlayState();
  }

  closeLeftPanel() {
    this.el.panelLeft.classList.add('collapsed');
    this.el.toggleLeft.classList.add('collapsed');
    this.el.toggleLeft.textContent = '▶';
    this._syncResponsiveOverlayState();
  }

  openRightPanel() {
    this.el.panelRight.classList.remove('collapsed');
    this.el.toggleRight.classList.remove('collapsed');
    this.el.toggleRight.textContent = '▶';
    if (window.innerWidth <= 760) this.closeLeftPanel();
    this._syncResponsiveOverlayState();
  }

  closeRightPanel() {
    this.el.panelRight.classList.add('collapsed');
    this.el.toggleRight.classList.add('collapsed');
    this.el.toggleRight.textContent = '◀';
    this._syncResponsiveOverlayState();
  }

  updateTooltip(hit, mx, my) {
    const tt = this.el.tooltip;
    if (!hit || (window.innerWidth <= 960 && this._isAnyPanelOpen())) {
      tt.style.display = 'none';
      return;
    }
    this.el.ttTitle.textContent = hit.label;
    this.el.ttMeta.textContent = hit.meta || '';
    this.el.ttAccent.textContent = hit.accent || '';
    this.el.ttAccent.style.display = hit.accent ? 'block' : 'none';
    tt.style.display = 'block';
    tt.style.left = Math.min(window.innerWidth - 280, mx + 14) + 'px';
    tt.style.top = Math.min(window.innerHeight - 90, my + 14) + 'px';
  }

  updateTelemetry(text) {
    this.el.telemetry.textContent = text;
  }

  showToast(msg) {
    this.el.toast.textContent = msg;
    this.el.toast.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.el.toast.classList.remove('show'), 2800);
  }

  _handleFinderPick(kind, id, fromLeftFinder = false) {
    if (kind === 'location') {
      this.focusLocation(id);
    } else {
      this.store.highlightItem(kind, id, {
        resetNav: false,
        setOrigin: false
      });
      this.switchTab('tabInspector');
      this.openRightPanel();
    }
  }

  focusLocation(locId) {
    const loc = this.store.getLocation(locId);
    if (!loc) return;
    // Record current item/body in history once before switching view & selecting location
    this.store._pushInspectorHistory('location', loc.id);
    if (loc.bodyId && loc.surface) {
      this.store.enterGlobeMode(loc.bodyId, { recordHistory: false });
      this.engine.focusGlobeLatLon(loc.surface.lat, loc.surface.lon);
    } else {
      this.store.setViewMode(loc.systemId, { selectSystem: false });
      if (Array.isArray(loc.orbitPos)) {
        this.engine.flyTo(loc.orbitPos[0], loc.orbitPos[1], loc.orbitPos[2], 36, 0.64);
      } else {
        this.engine.syncCameraForView(loc.systemId);
      }
    }
    this.store.select('location', loc.id, { recordHistory: false });
    this.switchTab('tabInspector');
    this.openRightPanel();
  }

  _renderTopStats() {
    const w = this.store.world;
    const vis = arr => (arr || []).filter(x => !isPlaceholderName(x?.name));
    const weaponTotal = vis(w.shipWeapons).length + vis(w.fpsWeapons).length;
    this.el.statPatch.textContent = w.meta?.gameVersion || '4.x';
    this.el.statLocations.textContent = fmtNum(vis(w.locations).length);
    this.el.statItems.textContent = fmtNum(vis(w.components).length);
    if (this.el.statWeapons) this.el.statWeapons.textContent = fmtNum(weaponTotal);
    this.el.statShips.textContent = fmtNum(vis(w.ships).length);
  }

  _syncNavAndFilterControls() {
    const s = this.store.state;

    document.querySelectorAll('[data-action="view"]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.view === s.viewMode);
    });

    if (s.viewMode === 'globe' && s.globeBodyId) {
      const body = this.store.getBody(s.globeBodyId);
      this.el.globeBannerTitle.textContent = t('globeBannerTitleFmt', { name: body?.name || '' });
      this.el.globeBannerSub.textContent = t('globeBannerSubFmt', {
        radius: fmtNum(body?.radiusKm || 0),
        jurisdiction: body?.jurisdiction || ''
      });
      this.el.globeBanner.classList.remove('hidden');
    } else {
      this.el.globeBanner.classList.add('hidden');
    }

    document.querySelectorAll('[data-action="finder-mode"]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mode === s.finderMode);
    });

    const m = s.finderMode;
    this.el.amenitySection.classList.toggle('hidden', m !== 'locations');
    this.el.caveSection.classList.toggle('hidden', m !== 'locations' && s.viewMode !== 'globe');
    this.el.compFilterSection.classList.toggle('hidden', m !== 'components');
    this.el.swFilterSection.classList.toggle('hidden', m !== 'shipWeapons');
    this.el.fpsFilterSection.classList.toggle('hidden', m !== 'fpsWeapons');
    this.el.bpFilterSection.classList.toggle('hidden', m !== 'blueprints');
    this.el.gearFilterSection.classList.toggle('hidden', m !== 'gear');
    this.el.sizeFilterSection.classList.toggle('hidden', m !== 'components' && m !== 'shipWeapons');

    const phMap = {
      locations: 'phLocations',
      components: 'phComponents',
      shipWeapons: 'phShipWeapons',
      fpsWeapons: 'phFpsWeapons',
      ships: 'phShips',
      commodities: 'phCommodities',
      mining: 'phMining',
      blueprints: 'phBlueprints',
      gear: 'phGear'
    };
    this.el.searchInput.placeholder = t(phMap[m] || 'phGeneric');

    document.querySelectorAll('[data-action="sys-filter"]').forEach(c => c.classList.toggle('active', c.dataset.sys === s.systemFilter));
    document.querySelectorAll('[data-action="amenity"]').forEach(c => c.classList.toggle('active', s.amenities.has(c.dataset.am)));
    document.querySelectorAll('[data-action="cave-filter"]').forEach(c => c.classList.toggle('active', c.dataset.cave === s.caveFilter));
    document.querySelectorAll('[data-action="comp-cat"]').forEach(c => c.classList.toggle('active', c.dataset.val === s.compCatFilter));
    document.querySelectorAll('[data-action="size-filter"]').forEach(c => c.classList.toggle('active', c.dataset.val === s.sizeFilter));
    document.querySelectorAll('[data-action="sw-damage"]').forEach(c => c.classList.toggle('active', c.dataset.val === s.swDamageFilter));
    document.querySelectorAll('[data-action="fps-class"]').forEach(c => c.classList.toggle('active', c.dataset.val === s.fpsClassFilter));
    document.querySelectorAll('[data-action="bp-cat"]').forEach(c => c.classList.toggle('active', c.dataset.val === s.bpCatFilter));
    document.querySelectorAll('[data-action="bp-unlock"]').forEach(c => c.classList.toggle('active', c.dataset.val === s.bpUnlockFilter));
    document.querySelectorAll('[data-action="gear-cat"]').forEach(c => c.classList.toggle('active', c.dataset.val === s.gearCatFilter));

    if (s.highlight) {
      this.el.hlTitle.textContent = s.highlight.title;
      this.el.hlSub.textContent = s.highlight.subtitle;
      this.el.hlBanner.classList.remove('hidden');
    } else {
      this.el.hlBanner.classList.add('hidden');
    }
  }

  _renderFinderList() {
    const items = this.store.getFinderResults();
    const sel = this.store.state.selected;
    this.el.finderCount.textContent = t('hitsCount', { n: fmtNum(items.length) });

    if (!items.length) {
      this.el.resultList.innerHTML = `<div class="text-muted" style="padding:12px; text-align:center;">${esc(t('noFilterMatches'))}</div>`;
      return;
    }

    const visible = items.slice(0, this.finderLimit);
    const moreBtn = items.length > visible.length
      ? `<button class="list-more-btn" data-action="show-more-finder">${esc(t('showMore', { shown: fmtNum(visible.length), total: fmtNum(items.length) }))}</button>`
      : '';

    this.el.resultList.innerHTML = visible.map(it => {
      const isSel = sel && sel.kind === it.kind && sel.id === it.id;
      return `
        <div class="result-item ${isSel ? 'selected' : ''}" data-action="finder-pick" data-kind="${esc(it.kind)}" data-id="${esc(it.id)}">
          <span class="status-dot"></span>
          <div class="result-main">
            <div class="result-name">${esc(it.title)}</div>
            <div class="result-sub">${esc(it.sub)}</div>
          </div>
        </div>`;
    }).join('') + moreBtn;
  }

  _buildInspectorNavHtml() {
    const { prev } = this.store.getInspectorBackState();
    if (!prev) return '';
    return `
      <div class="inspector-nav">
        <button type="button" class="inspector-nav-btn primary" data-action="inspector-back-step" title="${esc(t('backStepTitle', { name: prev.label }))}">
          <span>←</span>
          <span class="inspector-nav-label">${esc(t('btnBackTo', { name: prev.label }))}</span>
        </button>
      </div>`;
  }

  _renderInspector() {
    const sel = this.store.state.selected;
    const box = this.el.inspectorContent;
    if (!sel) {
      box.innerHTML = `<div class="callout-box">${esc(t('inspectorEmpty'))}</div>`;
      return;
    }

    if (sel.kind === 'body') this._renderBodyInspector(box, this.store.getBody(sel.id));
    else if (sel.kind === 'location') this._renderLocationInspector(box, this.store.getLocation(sel.id));
    else if (sel.kind === 'system') this._renderSystemInspector(box, this.store.getSystem(sel.id));
    else if (sel.kind === 'component') this._renderItemInspector(box, this.store.getComponent(sel.id), t('kindComponent'), 'component');
    else if (sel.kind === 'shipWeapon') this._renderItemInspector(box, this.store.getShipWeapon(sel.id), t('kindShipWeapon'), 'shipWeapon');
    else if (sel.kind === 'fpsWeapon') this._renderItemInspector(box, this.store.getFpsWeapon(sel.id), t('kindFpsWeapon'), 'fpsWeapon');
    else if (sel.kind === 'ship') this._renderItemInspector(box, this.store.getShip(sel.id), t('kindShip'), 'ship');
    else if (sel.kind === 'commodity') this._renderCommodityInspector(box, this.store.getCommodity(sel.id));
    else if (sel.kind === 'ore') this._renderOreInspector(box, this.store.getOre(sel.id));
    else if (sel.kind === 'blueprint') this._renderBlueprintInspector(box, this.store.getBlueprint(sel.id));
    else if (sel.kind === 'gear') this._renderItemInspector(box, this.store.getGear(sel.id), t('kindGear'), 'gear');

    const navHtml = this._buildInspectorNavHtml();
    if (navHtml) box.insertAdjacentHTML('afterbegin', navHtml);
  }

  _renderBodyInspector(box, b) {
    if (!b) return;
    const pois = this.store.getBodyLocations(b.id);
    const miningHtml = (b.mining || []).map(m => {
      const ore = this.store.getOre(m.oreId);
      return `<div class="info-card" style="cursor:pointer" data-action="inspect-ore" data-id="${esc(m.oreId)}">
        <div class="info-card-head"><span class="info-card-title">${esc(ore?.name || m.oreId)}</span><span class="price-tag">${m.density}%</span></div>
        <div class="progress-track"><div class="progress-fill" style="width:${m.density}%"></div></div>
      </div>`;
    }).join('');

    box.innerHTML = `
      <div class="entity-hero">
        ${this._mediaHtml('body', b)}
        <div style="min-width:0; flex:1;">
          <div class="entity-title">${esc(b.name)}</div>
          <div class="entity-breadcrumb">${b.systemId.toUpperCase()} / ${b.type.toUpperCase()}</div>
          <span class="entity-id-tag">ID: ${esc(b.id)}</span>
          <div class="badge-row">
            <span class="badge badge-sky">${esc(b.jurisdiction)}</span>
            <span class="badge badge-muted">${esc(b.atmosphere ? t('atmosphere') : t('vacuum'))}</span>
          </div>
        </div>
      </div>
      <div class="action-row">
        <button class="btn-primary" data-action="enter-globe" data-id="${esc(b.id)}">${esc(t('btnOpenGlobe'))}</button>
        <button class="btn-secondary" data-action="view" data-view="${esc(b.systemId)}">${esc(t('btnSystem'))}</button>
      </div>
      <div class="kv-grid">
        <div class="kv-box"><div class="kv-label">${esc(t('lblRadius'))}</div><div class="kv-val">${fmtNum(b.radiusKm)} km</div></div>
        <div class="kv-box"><div class="kv-label">${esc(t('lblGravity'))}</div><div class="kv-val">${b.gravityG} G</div></div>
        <div class="kv-box"><div class="kv-label">${esc(t('lblOrbit'))}</div><div class="kv-val">${b.orbitRadiusMkm} Mkm</div></div>
        <div class="kv-box"><div class="kv-label">${esc(t('lblMappedPois'))}</div><div class="kv-val accent">${pois.length}</div></div>
      </div>
      <div class="callout-box">${esc(b.description)}</div>
      ${miningHtml ? `<div class="section-title"><span>${esc(t('secResourcesMining'))}</span></div>${miningHtml}` : ''}
      <div class="section-title" style="margin-top:10px;"><span>${esc(t('secLocationsOn', { name: b.name, count: pois.length }))}</span></div>
      ${pois.map(l => `
        <div class="info-card" style="cursor:pointer" data-action="focus-location" data-id="${esc(l.id)}">
          <div class="info-card-head">
            <span class="info-card-title">${esc(l.name)}</span>
            <span class="badge badge-deep">${esc(l.category)}</span>
          </div>
          <div class="info-card-meta">${(l.amenities || []).join(' · ') || esc(t('noPublicTerminals'))}</div>
        </div>`).join('') || `<div class="text-muted">${esc(t('noPoisYet'))}</div>`}
    `;
  }

  _renderLocationInspector(box, l) {
    if (!l) return;
    const shops = this.store.getLocationShops(l.id);
    const commodities = this.store.getLocationCommodities(l.id);
    const nearestOm = l.surface ? this.store.getNearestOM(l.surface.lat, l.surface.lon) : t('lblOrbital');

    const shopsHtml = shops.map(s => {
      const inv = this.store.getShopInventory(s.id);
      const rows = inv.all.map(x => `
        <tr style="cursor:pointer" data-action="finder-pick" data-kind="${esc(x._kind)}" data-id="${esc(x.id)}">
          <td>
            <strong>${esc(x.name)}</strong><br>
            <span class="text-muted">${esc(x._kindLabel)}${x.size ? ' · S' + esc(x.size) : ''}</span>
          </td>
          <td class="num price-tag">${fmtNum(x.price)} aUEC</td>
        </tr>`).join('');

      const bodyHtml = inv.all.length
        ? `<table class="data-table"><thead><tr><th>${esc(t('thItemAZ'))}</th><th class="num">${esc(t('thPrice'))}</th></tr></thead><tbody>${rows}</tbody></table>`
        : `<div class="text-muted" style="padding:9px 10px; font-size:11px;">${esc(t('noShopItems', { type: s.type }))}</div>`;

      return `
        <details class="shop-accordion">
          <summary>
            <div class="shop-acc-left">
              <span class="shop-acc-arrow">▶</span>
              <div style="min-width:0;">
                <div class="info-card-title" style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(s.name)}</div>
                <div class="text-muted mono" style="font-size:9.5px;">${esc(s.type)}</div>
              </div>
            </div>
            <span class="badge badge-sky">${esc(t('badgeArticles', { count: inv.all.length }))}</span>
          </summary>
          <div class="shop-acc-body">${bodyHtml}</div>
        </details>`;
    }).join('');

    const commoditiesHtml = commodities.length
      ? `<table class="data-table">
           <thead><tr><th>${esc(t('thCommodityAZ'))}</th><th class="num">${esc(t('thBuy'))}</th><th class="num">${esc(t('thSell'))}</th></tr></thead>
           <tbody>
             ${commodities.map(c => `
               <tr style="cursor:pointer" data-action="inspect-commodity" data-id="${esc(c.id)}">
                 <td>${esc(c.name)}${c.illegal ? ` <span class="badge badge-muted">${esc(t('badgeIllegal'))}</span>` : ''}</td>
                 <td class="num">${c.buy ? fmtNum(c.buy) : '–'}</td>
                 <td class="num price-tag">${c.sell ? fmtNum(c.sell) : '–'}</td>
               </tr>`).join('')}
           </tbody>
         </table>`
      : `<div class="text-muted" style="font-size:11.5px; margin-bottom:10px;">${esc(t('noCommoditiesHere'))}</div>`;

    box.innerHTML = `
      <div class="entity-hero">
        ${this._mediaHtml('location', l)}
        <div style="min-width:0; flex:1;">
          <div class="entity-title">${esc(l.name)}</div>
          <div class="entity-breadcrumb">${l.systemId.toUpperCase()} / ${l.category.toUpperCase()}</div>
          <span class="entity-id-tag">ID: ${esc(l.id)}</span>
          <div class="badge-row">
            ${(l.amenities || []).map(a => `<span class="badge badge-sky">${esc(a)}</span>`).join('')}
            ${l.caveType ? `<span class="badge badge-deep">${esc(t('caveBadge', { type: l.caveType }))}</span>` : ''}
          </div>
        </div>
      </div>
      <div class="action-row">
        <button class="btn-secondary" style="flex:1" data-action="set-route-start" data-id="${esc(l.id)}">${esc(t('btnStartA'))}</button>
        <button class="btn-secondary" style="flex:1" data-action="set-route-end" data-id="${esc(l.id)}">${esc(t('btnEndB'))}</button>
        ${l.bodyId ? `<button class="btn-primary" data-action="enter-globe" data-id="${esc(l.bodyId)}">${esc(t('btnGlobeShort'))}</button>` : ''}
      </div>
      <div class="kv-grid">
        <div class="kv-box"><div class="kv-label">${esc(t('lblLandingPads'))}</div><div class="kv-val">${(l.padSizes || []).join(', ') || esc(t('lblNone'))}</div></div>
        <div class="kv-box"><div class="kv-label">${esc(t('lblNearestOm'))}</div><div class="kv-val accent">${esc(nearestOm)}</div></div>
        ${l.surface ? `<div class="kv-box span-2"><div class="kv-label">${esc(t('lblSurfaceCoords'))}</div><div class="kv-val">${l.surface.lat}° Lat, ${l.surface.lon}° Lon (${esc(l.surface.coordSource || 'grid')})</div></div>` : ''}
      </div>
      <div class="callout-box">${esc(l.description)}</div>

      <div class="section-title"><span>${esc(t('secShopsHere', { count: shops.length }))}</span><span class="section-meta">${esc(t('hintClickExpand'))}</span></div>
      <div style="margin-bottom:12px;">
        ${shopsHtml || `<div class="text-muted" style="font-size:11.5px;">${esc(t('noShopsListed'))}</div>`}
      </div>

      <div class="section-title"><span>${esc(t('secCommoditiesHere', { count: commodities.length }))}</span><span class="section-meta">aUEC / SCU</span></div>
      ${commoditiesHtml}
    `;
  }

  _renderSystemInspector(box, sys) {
    if (!sys) return;
    const bodies = (this.store.world.bodies || []).filter(b => b.systemId === sys.id);
    box.innerHTML = `
      <div class="entity-hero">
        ${this._mediaHtml('system', sys)}
        <div style="min-width:0; flex:1;">
          <div class="entity-title">${esc(sys.name)}</div>
          <div class="entity-breadcrumb">${esc(sys.affiliation)}</div>
          <span class="entity-id-tag">ID: ${esc(sys.id)}</span>
          <div class="badge-row">
            <span class="badge badge-sky">Security: ${esc(sys.security)}</span>
            <span class="badge badge-muted">${esc(sys.starClass)}</span>
          </div>
        </div>
      </div>
      ${this.store.state.viewMode !== sys.id ? `<div class="action-row"><button class="btn-primary" data-action="view" data-view="${esc(sys.id)}">${esc(t('btnOpenSystem'))}</button></div>` : ''}
      <div class="callout-box">${esc(sys.description)}</div>
      <div class="section-title"><span>${esc(t('secPlanetsMoons', { count: bodies.length }))}</span></div>
      ${bodies.map(b => `
        <div class="info-card" style="cursor:pointer" data-action="enter-globe" data-id="${esc(b.id)}">
          <div class="info-card-head"><span class="info-card-title">${esc(b.name)}</span><span class="badge badge-deep">${esc(b.type)}</span></div>
          <div class="info-card-meta">${esc(b.jurisdiction)} • ${esc(t('metaRadius', { radius: fmtNum(b.radiusKm) }))}</div>
        </div>`).join('')}
    `;
  }

  _renderItemInspector(box, item, kindLabel, kindKey = '') {
    if (!item) return;
    const sortedOffers = [...(item.soldAt || [])].sort((a, b) => a.price - b.price);
    const rows = sortedOffers.map(o => {
      const shop = this.store.getShop(o.shopId);
      const loc = shop ? this.store.getLocation(shop.locationId) : null;
      return `<tr style="cursor:pointer" data-action="focus-location" data-id="${esc(loc?.id || '')}">
        <td><strong>${esc(shop?.name || o.shopId)}</strong><br><span class="text-muted">${esc(loc?.name || '')} (${(loc?.systemId || '').toUpperCase()})</span></td>
        <td class="num price-tag">${fmtNum(o.price)} aUEC</td>
      </tr>`;
    }).join('');

    const isWeapon = kindKey === 'shipWeapon' || kindKey === 'fpsWeapon';
    const rawStats = item.stats || {};
    let statsHtml = '';

    if (isWeapon) {
      const rpmVal = rawStats.rpm ?? rawStats.fireRateRpm ?? null;
      let dmgVal = rawStats.damage ?? rawStats.alpha ?? null;
      let dpsVal = rawStats.dps ?? null;
      const rangeVal = rawStats.rangeM ?? rawStats.effectiveRangeM ?? null;
      const velVal = rawStats.muzzleVelocityMs ?? rawStats.speedMs ?? null;

      if ((dpsVal == null || dpsVal <= 0) && dmgVal > 0 && rpmVal > 0) {
        dpsVal = Math.round(dmgVal * (rpmVal / 60));
      } else if ((dmgVal == null || dmgVal <= 0) && dpsVal > 0 && rpmVal > 0) {
        dmgVal = Math.round((dpsVal / (rpmVal / 60)) * 10) / 10;
      }

      const fmtStat = v => {
        if (v == null || Number.isNaN(Number(v))) return '–';
        const n = Number(v);
        return fmtNum(n, Math.abs(n - Math.round(n)) >= 0.05 ? 1 : 0);
      };

      const primaryBoxes = `
        <div class="section-title"><span>${esc(t('secWeaponTelemetry'))}</span></div>
        <div class="kv-grid" style="margin-bottom:8px;">
          <div class="kv-box">
            <div class="kv-label">Damage</div>
            <div class="kv-val ${dmgVal != null ? 'accent' : ''}">${dmgVal != null ? fmtStat(dmgVal) : '–'}</div>
          </div>
          <div class="kv-box">
            <div class="kv-label">DPS</div>
            <div class="kv-val ${dpsVal != null ? 'accent' : ''}">${dpsVal != null ? `${fmtStat(dpsVal)} /s` : '–'}</div>
          </div>
          <div class="kv-box">
            <div class="kv-label">Range</div>
            <div class="kv-val">${rangeVal != null ? `${fmtNum(rangeVal)} m` : '–'}</div>
          </div>
          <div class="kv-box">
            <div class="kv-label">Muzzle Velocity</div>
            <div class="kv-val">${velVal != null ? `${fmtNum(velVal)} m/s` : '–'}</div>
          </div>
        </div>
      `;

      const primaryKeys = new Set(['damage', 'alpha', 'dps', 'rangeM', 'effectiveRangeM', 'muzzleVelocityMs', 'speedMs']);
      const extraEntries = Object.entries(rawStats).filter(([k, v]) => !primaryKeys.has(k) && v != null && v !== '');
      const extraBoxes = extraEntries.length
        ? `<div class="kv-grid">${extraEntries.map(([k, v]) => `<div class="kv-box"><div class="kv-label">${esc(translateStatLabel(k))}</div><div class="kv-val">${typeof v === 'number' ? fmtNum(v) : esc(translateValue(v))}</div></div>`).join('')}</div>`
        : '';
      statsHtml = primaryBoxes + extraBoxes;
    } else {
      const statsEntries = Object.entries(rawStats);
      if (statsEntries.length) {
        statsHtml = `<div class="kv-grid">${statsEntries.map(([k, v]) => `<div class="kv-box"><div class="kv-label">${esc(translateStatLabel(k))}</div><div class="kv-val">${typeof v === 'number' ? fmtNum(v) : esc(translateValue(v))}</div></div>`).join('')}</div>`;
      }
    }

    box.innerHTML = `
      <div class="entity-hero">
        ${this._mediaHtml(kindKey || 'component', item)}
        <div style="min-width:0; flex:1;">
          <div class="entity-title">${esc(item.name)}</div>
          <div class="entity-breadcrumb">${kindLabel.toUpperCase()} • ${esc(item.manufacturer || '')}</div>
          <span class="entity-id-tag">ID: ${esc(item.id)}</span>
          <div class="badge-row">
            ${item.size ? `<span class="badge badge-sky">Size ${esc(item.size)}</span>` : ''}
            ${item.grade ? `<span class="badge badge-deep">Grade ${esc(item.grade)}</span>` : ''}
            ${item.class ? `<span class="badge badge-muted">${esc(item.class)}</span>` : ''}
            ${item.weaponType ? `<span class="badge badge-deep">${esc(item.weaponType)}</span>` : ''}
            ${item.classLabel ? `<span class="badge badge-sky">${esc(translateValue(item.classLabel))}</span>` : ''}
            ${item.damageType ? `<span class="badge badge-muted">${esc(item.damageType)}</span>` : ''}
            ${item.categoryLabel ? `<span class="badge badge-sky">${esc(translateValue(item.categoryLabel))}</span>` : ''}
            ${item.subType ? `<span class="badge badge-muted">${esc(item.subType)}</span>` : ''}
            ${item.cargoScu != null ? `<span class="badge badge-sky">${item.cargoScu} SCU</span>` : ''}
          </div>
        </div>
      </div>
      ${statsHtml}
      <div class="section-title"><span>${esc(t('secBuyLocations', { count: sortedOffers.length }))}</span><span class="section-meta">${esc(t('hintCheapestFirst'))}</span></div>
      <table class="data-table"><thead><tr><th>${esc(t('thShopLocation'))}</th><th class="num">${esc(t('thPrice'))}</th></tr></thead><tbody>${rows || `<tr><td colspan="2" class="text-muted">${esc(t('noVendorsListed'))}</td></tr>`}</tbody></table>
    `;
  }

  _renderCommodityInspector(box, cmd) {
    if (!cmd) return;
    const rows = (cmd.markets || []).map(m => {
      const loc = this.store.getLocation(m.locationId);
      return `<tr style="cursor:pointer" data-action="focus-location" data-id="${esc(loc?.id || '')}">
        <td>${esc(loc?.name || m.locationId)}<br><span class="text-muted">${(loc?.systemId || '').toUpperCase()}</span></td>
        <td class="num">${m.buy ? fmtNum(m.buy) : '–'}</td>
        <td class="num price-tag">${m.sell ? fmtNum(m.sell) : '–'}</td>
      </tr>`;
    }).join('');

    box.innerHTML = `
      <div class="entity-hero">
        ${this._mediaHtml('commodity', cmd)}
        <div style="min-width:0; flex:1;">
          <div class="entity-title">${esc(cmd.name)}</div>
          <div class="entity-breadcrumb">COMMODITY • ${esc(cmd.category)}</div>
          <span class="entity-id-tag">ID: ${esc(cmd.id)}</span>
          <div class="badge-row">
            <span class="badge badge-sky">${esc(t('avgBuy', { val: fmtNum(cmd.avgBuy) }))}</span>
            <span class="badge badge-deep">${esc(t('avgSell', { val: fmtNum(cmd.avgSell) }))}</span>
          </div>
        </div>
      </div>
      <div class="section-title"><span>${esc(t('secTradeMarkets'))}</span></div>
      <table class="data-table"><thead><tr><th>${esc(t('thLocation'))}</th><th class="num">${esc(t('thBuy'))}</th><th class="num">${esc(t('thSell'))}</th></tr></thead><tbody>${rows}</tbody></table>
    `;
  }

  _renderBlueprintInspector(box, bp) {
    if (!bp) return;
    const ings = bp.ingredients || [];

    const ingRows = ings.map(ing => {
      const normName = String(ing.name || '').toLowerCase();
      const ore = (ing.resourceKind === 'ore' && ing.resourceId)
        ? this.store.getOre(ing.resourceId)
        : (this.store.world?.miningOres || []).find(o => o.name.toLowerCase() === normName);
      const cmd = (ing.resourceKind === 'commodity' && ing.resourceId)
        ? this.store.getCommodity(ing.resourceId)
        : (this.store.world?.commodities || []).find(c => c.name.toLowerCase() === normName);

      const clickAttr = ore
        ? `style="cursor:pointer" data-action="inspect-ore" data-id="${esc(ore.id)}"`
        : (cmd ? `style="cursor:pointer" data-action="inspect-commodity" data-id="${esc(cmd.id)}"` : '');

      const qtyText = ing.quantityScu != null
        ? `${fmtNum(ing.quantityScu, ing.quantityScu < 1 ? 2 : 1)} SCU`
        : (ing.quantityUnits != null ? `${fmtNum(ing.quantityUnits)}×` : '–');

      return `<tr ${clickAttr}>
        <td><strong>${esc(ing.name)}</strong>${ore ? ` <span class="badge badge-sky">${esc(t('badgeMining'))}</span>` : (cmd ? ` <span class="badge badge-deep">${esc(t('badgeTrade'))}</span>` : '')}</td>
        <td class="num price-tag">${qtyText}</td>
        <td class="num">${ing.minQuality ? `≥ ${fmtNum(ing.minQuality)}` : '–'}</td>
      </tr>`;
    }).join('');

    const planetMap = new Map();
    ings.forEach(ing => {
      const normName = String(ing.name || '').toLowerCase();
      const ore = (ing.resourceKind === 'ore' && ing.resourceId)
        ? this.store.getOre(ing.resourceId)
        : (this.store.world?.miningOres || []).find(o => o.name.toLowerCase() === normName);
      if (!ore) return;
      (this.store.world?.bodies || []).forEach(b => {
        const hit = (b.mining || []).find(m => m.oreId === ore.id);
        if (hit) {
          if (!planetMap.has(b.id)) planetMap.set(b.id, { body: b, ores: [], maxDensity: 0 });
          const rec = planetMap.get(b.id);
          rec.ores.push(`${ore.name} ${hit.density}%`);
          rec.maxDensity = Math.max(rec.maxDensity, hit.density);
        }
      });
    });
    const bestPlanets = [...planetMap.values()]
      .sort((a, b) => (b.ores.length - a.ores.length) || (b.maxDensity - a.maxDensity))
      .slice(0, 6);

    const planetsHtml = bestPlanets.length
      ? `<div class="section-title" style="margin-top:12px;"><span>${esc(t('secResourceLocations', { count: bestPlanets.length }))}</span><span class="section-meta">${esc(t('hintClickGlobe'))}</span></div>
         ${bestPlanets.map(p => `
           <div class="info-card" style="cursor:pointer" data-action="enter-globe" data-id="${esc(p.body.id)}">
             <div class="info-card-head">
               <span class="info-card-title">${esc(p.body.name)} (${p.body.systemId.toUpperCase()})</span>
               <span class="price-tag">${esc(p.ores.length === 1 ? t('oreCountSingular') : t('oreCountPlural', { n: p.ores.length }))}</span>
             </div>
             <div class="info-card-meta">${esc(p.ores.join(' • '))}</div>
           </div>`).join('')}`
      : '';

    box.innerHTML = `
      <div class="entity-hero">
        ${this._mediaHtml('blueprint', bp)}
        <div style="min-width:0; flex:1;">
          <div class="entity-title">${esc(bp.name)}</div>
          <div class="entity-breadcrumb">BLUEPRINT • ${esc(translateValue(bp.categoryLabel || 'Crafting')).toUpperCase()}${bp.manufacturer ? ' • ' + esc(bp.manufacturer) : ''}</div>
          <span class="entity-id-tag">ID: ${esc(bp.id)}</span>
          <div class="badge-row">
            <span class="badge ${bp.isDefault ? 'badge-sky' : 'badge-deep'}">${esc(bp.isDefault ? t('badgeDefaultBp') : t('badgeUnlockableBp'))}</span>
            ${bp.tiers ? `<span class="badge badge-muted">Tier 1–${bp.tiers}</span>` : ''}
            ${bp.craftTimeSec ? `<span class="badge badge-muted">⏱ ${fmtDuration(bp.craftTimeSec)}</span>` : ''}
          </div>
        </div>
      </div>

      <div class="kv-grid">
        <div class="kv-box span-2">
          <div class="kv-label">${esc(t('lblUnlockSource'))}</div>
          <div class="kv-val accent" style="font-size:11.5px; line-height:1.4;">${esc(translateValue(bp.unlockSource || t('lblUnlockFallback')))}</div>
        </div>
      </div>

      ${bp.description ? `<div class="callout-box">${esc(bp.description)}</div>` : ''}

      <div class="section-title"><span>${esc(t('secRequiredMaterials', { count: ings.length }))}</span><span class="section-meta">${esc(t('hintClickSpots'))}</span></div>
      <table class="data-table">
        <thead><tr><th>${esc(t('thMaterial'))}</th><th class="num">${esc(t('thAmount'))}</th><th class="num">${esc(t('thQuality'))}</th></tr></thead>
        <tbody>${ingRows || `<tr><td colspan="3" class="text-muted">${esc(t('noBpIngredients'))}</td></tr>`}</tbody>
      </table>
      ${planetsHtml}
    `;
  }

  _renderOreInspector(box, ore) {
    if (!ore) return;
    const spots = (this.store.world.bodies || [])
      .map(b => {
        const hit = (b.mining || []).find(m => m.oreId === ore.id);
        return hit ? { body: b, density: hit.density } : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.density - a.density);

    box.innerHTML = `
      <div class="entity-hero">
        ${this._mediaHtml('ore', ore)}
        <div style="min-width:0; flex:1;">
          <div class="entity-title">${esc(ore.name)}</div>
          <div class="entity-breadcrumb">${esc(t('lblMiningResource'))} • ${esc(translateValue(ore.method))}</div>
          <span class="entity-id-tag">ID: ${esc(ore.id)}</span>
          <div class="badge-row">
            <span class="badge badge-sky">~${fmtNum(ore.valuePerScu)} aUEC/SCU</span>
            <span class="badge badge-muted">${esc(t('lblInstability', { val: translateValue(ore.instability) }))}</span>
          </div>
        </div>
      </div>
      <div class="section-title"><span>${esc(t('secBestSpots', { count: spots.length }))}</span></div>
      ${spots.map(sp => `
        <div class="info-card" style="cursor:pointer" data-action="enter-globe" data-id="${esc(sp.body.id)}">
          <div class="info-card-head"><span class="info-card-title">${esc(sp.body.name)} (${sp.body.systemId.toUpperCase()})</span><span class="price-tag">${sp.density}%</span></div>
          <div class="progress-track"><div class="progress-fill" style="width:${sp.density}%"></div></div>
        </div>`).join('') || `<div class="text-muted">${esc(t('noOreSpots'))}</div>`}
    `;
  }

  _populateShipSelect(autoSelectMatch = false) {
    const vis = arr => (arr || []).filter(x => !isPlaceholderName(x?.name));
    const q = this.shipFilterQuery;
    const allShips = sortByName(vis(this.store.world?.ships), s => s.name);
    const filtered = q
      ? allShips.filter(s => `${s.name} ${s.manufacturer || ''} ${s.role || ''} ${s.size || ''} ${s.cargoScu} scu`.toLowerCase().includes(q))
      : allShips;

    if (!filtered.length) {
      this.el.routeShip.innerHTML = `<option value="" disabled selected>${esc(t('shipNoMatch'))}</option>`;
      return;
    }

    this.el.routeShip.innerHTML = filtered
      .map(s => `<option value="${esc(s.id)}">${esc(s.name)} (${s.cargoScu} SCU · QD S${s.qdSize})</option>`)
      .join('');

    const curId = this.store.state.route.shipId;
    if (filtered.some(s => s.id === curId)) {
      this.el.routeShip.value = curId;
    } else if (autoSelectMatch && filtered[0]) {
      this.el.routeShip.value = filtered[0].id;
      this.store.setRoute({ shipId: filtered[0].id });
    }
  }

  _populateRouteSelects() {
    const vis = arr => (arr || []).filter(x => !isPlaceholderName(x?.name));
    const locs = sortByName(vis(this.store.world.locations), l => l.name);
    const opts = locs.map(l => `<option value="${esc(l.id)}">${esc(l.name)} (${l.systemId.toUpperCase()})</option>`).join('');
    this.el.routeStart.innerHTML = opts;
    this.el.routeEnd.innerHTML = opts;

    this._populateShipSelect(false);

    const commodities = sortByName(vis(this.store.world.commodities), c => c.name);
    this.el.routeCommodity.innerHTML =
      `<option value="">${esc(t('optAllProfitable'))}</option>` +
      commodities.map(c => `<option value="${esc(c.id)}">${esc(c.name)} (${esc(c.category || 'Commodity')})</option>`).join('');
  }

  _renderTradeCalcPanel() {
    if (!this.el.tradeCalcOutput) return;
    const c = this.store.computeTradeCalculator();
    if (!c) {
      this.el.tradeCalcOutput.innerHTML = '';
      return;
    }

    if (!c.hasAnyInput) {
      this.el.tradeCalcOutput.innerHTML = `<div class="text-muted" style="font-size:11px; line-height:1.45;">${esc(t('calcEnterHint'))}</div>`;
      return;
    }

    const warnHtml = c.exceedsShip
      ? `<div class="calc-warn">${esc(t('calcShipCapWarn', { scu: fmtNum(c.scu), ship: c.ship.name, cap: fmtNum(c.shipCap) }))}</div>`
      : '';

    const basisLabel = c.refBuySource === 'manual'
      ? t('calcBasisManual')
      : (c.refBuySource === 'startA' ? t('calcBasisStartA') : t('calcBasisAvg'));

    const basisHtml = c.refBuyPrice != null
      ? `<div class="text-muted mono" style="font-size:10px; margin-bottom:7px;">${esc(t('calcBasisPrice', { price: fmtNum(c.refBuyPrice), src: basisLabel }))}</div>`
      : '';

    const kvs = [];
    if (c.investment != null) {
      kvs.push(`<div class="kv-box"><div class="kv-label">${esc(t('calcInvestment', { scu: fmtNum(c.scu) }))}</div><div class="kv-val">${fmtNum(c.investment)} aUEC</div></div>`);
    }
    if (c.minSellPerScu != null) {
      kvs.push(`<div class="kv-box"><div class="kv-label">${esc(t('calcMinSellScu'))}</div><div class="kv-val accent">${fmtNum(c.minSellPerScu)} aUEC</div></div>`);
    } else if (c.profitPerScuNeeded != null) {
      kvs.push(`<div class="kv-box"><div class="kv-label">${esc(t('calcProfitPerScu'))}</div><div class="kv-val accent">+${fmtNum(Math.ceil(c.profitPerScuNeeded))} aUEC</div></div>`);
    }
    if (c.targetRevenue != null) {
      kvs.push(`<div class="kv-box"><div class="kv-label">${esc(t('calcTargetRevenue'))}</div><div class="kv-val">${fmtNum(c.targetRevenue)} aUEC</div></div>`);
    }
    if (c.targetRoiPct != null) {
      kvs.push(`<div class="kv-box"><div class="kv-label">${esc(t('calcTargetRoi'))}</div><div class="kv-val accent">${fmtNum(c.targetRoiPct, 1)}%</div></div>`);
    }

    let routeStatusHtml = '';
    if (c.routeCheck && c.targetProfit != null) {
      routeStatusHtml = c.routeCheck.hitsTarget
        ? `<div class="callout-box" style="margin:6px 0 8px; padding:6px 9px; font-size:11px;">${esc(t('calcRouteTargetOk', { profit: fmtNum(c.routeCheck.actualProfit) }))}</div>`
        : `<div class="calc-warn" style="margin:6px 0 8px;">${esc(t('calcRouteTargetMiss', { profit: fmtNum(c.routeCheck.actualProfit), diff: fmtNum(c.routeCheck.diff) }))}</div>`;
    }

    let extraListsHtml = '';
    if (c.cmd) {
      if (c.maxBuy != null) {
        const bList = c.buyMatches.length
          ? c.buyMatches.map(m => `
              <div class="info-card" style="padding:5px 8px; margin-bottom:4px; cursor:pointer;" data-action="set-route-start" data-id="${esc(m.locationId)}">
                <div class="info-card-head">
                  <span style="font-size:11px;">${esc(m.location.name)} <span class="text-muted">(${m.location.systemId.toUpperCase()})</span></span>
                  <span class="price-tag" style="font-size:11px;">${fmtNum(m.price)}</span>
                </div>
              </div>`).join('')
          : `<div class="text-muted" style="font-size:10.5px; margin-bottom:6px;">${esc(t('calcNoBuyUnderMax', { max: fmtNum(c.maxBuy) }))}</div>`;
        extraListsHtml += `<div class="kv-label" style="margin:6px 0 4px;">${esc(t('calcBuyMatches', { max: fmtNum(c.maxBuy) }))}</div>${bList}`;
      }
      if (c.minSellPerScu != null) {
        const sList = c.sellMatches.length
          ? c.sellMatches.map(m => `
              <div class="info-card" style="padding:5px 8px; margin-bottom:4px; cursor:pointer;" data-action="set-route-end" data-id="${esc(m.locationId)}">
                <div class="info-card-head">
                  <span style="font-size:11px;">${esc(m.location.name)} <span class="text-muted">(${m.location.systemId.toUpperCase()})</span></span>
                  <span class="price-tag" style="font-size:11px;">${fmtNum(m.price)} (+${fmtNum(m.profit)})</span>
                </div>
              </div>`).join('')
          : `<div class="text-muted" style="font-size:10.5px;">${esc(t('calcNoSellOverMin', { min: fmtNum(c.minSellPerScu) }))}</div>`;
        extraListsHtml += `<div class="kv-label" style="margin:6px 0 4px;">${esc(t('calcSellMatches', { min: fmtNum(c.minSellPerScu) }))}</div>${sList}`;
      }
    } else if (c.maxBuy != null || c.targetProfit != null) {
      const sugList = c.suggestions.length
        ? c.suggestions.map(sg => `
            <div class="info-card" style="padding:6px 8px; margin-bottom:4px; cursor:pointer;"
                 data-action="apply-trade-suggestion"
                 data-start="${esc(sg.startLoc.id)}"
                 data-end="${esc(sg.endLoc.id)}"
                 data-cmd="${esc(sg.commodityId)}"
                 data-name="${esc(sg.name)}">
              <div class="info-card-head">
                <span class="info-card-title" style="font-size:11.5px;">${esc(sg.name)}</span>
                <span class="price-tag" style="font-size:11px;">+${fmtNum(sg.totalProfit)} aUEC</span>
              </div>
              <div class="info-card-meta" style="font-size:10px;">
                ${esc(sg.startLoc.name)} (${fmtNum(sg.buy)}) → ${esc(sg.endLoc.name)} (${fmtNum(sg.sell)})
              </div>
            </div>`).join('')
        : `<div class="text-muted" style="font-size:10.5px;">${esc(t('calcNoSuggestions'))}</div>`;
      extraListsHtml += `<div class="kv-label" style="margin:6px 0 4px;">${esc(t('calcTradeSuggestions'))}</div>${sugList}`;
    }

    this.el.tradeCalcOutput.innerHTML = `
      <div class="calc-card">
        ${basisHtml}
        ${kvs.length ? `<div class="kv-grid" style="margin-bottom:4px;">${kvs.join('')}</div>` : ''}
        ${warnHtml}
        ${routeStatusHtml}
        ${extraListsHtml}
      </div>
    `;
  }

  _renderRoutePanel() {
    const r = this.store.state.route;
    if (r.startLocId) this.el.routeStart.value = r.startLocId;
    if (r.endLocId) this.el.routeEnd.value = r.endLocId;
    if (r.shipId && [...this.el.routeShip.options].some(o => o.value === r.shipId)) {
      this.el.routeShip.value = r.shipId;
    }
    this.el.routeCommodity.value = r.commodityId || '';

    const summary = this.store.computeRouteSummary();
    if (!summary) {
      this.el.routeOutput.innerHTML = `<div class="callout-box">${esc(t('routeSelectPrompt'))}</div>`;
      return;
    }

    const activeScu = summary.effectiveScu ?? summary.ship.cargoScu;

    const headMetric = summary.isSameSurface
      ? `${fmtNum(summary.surfaceNav.distKm, 1)} km`
      : `${fmtNum(summary.distMkm, 1)} Mkm`;

    const subMetric = summary.isSameSurface
      ? t('routeSurfaceSub', {
          body: summary.surfaceNav.bodyName,
          hdg: summary.surfaceNav.headingDeg,
          nav: fmtDuration(summary.surfaceNav.navSec),
          scm: fmtDuration(summary.surfaceNav.scmSec)
        })
      : `${summary.sameSystem ? t('routeDirectQt') : t('routeInterstellar', { gate: summary.jumpGate?.name || 'Jump Gate' })} • ${t('routeTravelTime', { time: fmtDuration(summary.travelSec) })}`;

    const omBlock = summary.isSameSurface
      ? `<div class="kv-grid" style="margin-top:10px; margin-bottom:0;">
          <div class="kv-box"><div class="kv-label">${esc(t('lblOmStart'))}</div><div class="kv-val accent">${esc(summary.surfaceNav.omStart)}</div></div>
          <div class="kv-box"><div class="kv-label">${esc(t('lblOmEnd'))}</div><div class="kv-val accent">${esc(summary.surfaceNav.omEnd)}</div></div>
         </div>`
      : '';

    let cmdBlock = '';
    if (summary.selectedCommodity) {
      const sc = summary.selectedCommodity;
      const statusHtml = sc.canTrade
        ? `<div class="kv-grid" style="margin-bottom:8px;">
             <div class="kv-box"><div class="kv-label">${esc(t('lblBuyAtA'))}</div><div class="kv-val">${fmtNum(sc.atStart.buy)} aUEC</div></div>
             <div class="kv-box"><div class="kv-label">${esc(t('lblSellAtB'))}</div><div class="kv-val accent">${fmtNum(sc.atEnd.sell)} aUEC</div></div>
             <div class="kv-box"><div class="kv-label">${esc(t('lblProfitScu'))}</div><div class="kv-val ${sc.profitScu > 0 ? 'accent' : ''}">${sc.profitScu > 0 ? '+' : ''}${fmtNum(sc.profitScu)} aUEC</div></div>
             <div class="kv-box"><div class="kv-label">${esc(t('lblTotalScu', { scu: fmtNum(activeScu) }))}</div><div class="kv-val ${sc.totalProfit > 0 ? 'accent' : ''}">${sc.totalProfit > 0 ? '+' : ''}${fmtNum(sc.totalProfit)} aUEC</div></div>
           </div>`
        : `<div class="text-muted" style="font-size:11px; margin-bottom:8px;">
             ${sc.atStart?.buy ? esc(t('canBuyAtA', { price: fmtNum(sc.atStart.buy) })) : esc(t('cannotBuyAtA'))}<br>
             ${sc.atEnd?.sell ? esc(t('canSellAtB', { price: fmtNum(sc.atEnd.sell) })) : esc(t('cannotSellAtB'))}
           </div>`;

      const buysList = sc.bestBuys.map(x => `
        <div class="info-card" style="padding:5px 8px; margin-bottom:4px; cursor:pointer;" data-action="set-route-start" data-id="${esc(x.locationId)}">
          <div class="info-card-head">
            <span style="font-size:11px;">${esc(x.location.name)} <span class="text-muted">(${x.location.systemId.toUpperCase()})</span></span>
            <span class="price-tag" style="font-size:11px;">${fmtNum(x.price)}</span>
          </div>
        </div>`).join('') || `<div class="text-muted" style="font-size:10.5px;">${esc(t('noBuyMarkets'))}</div>`;

      const sellsList = sc.bestSells.map(x => `
        <div class="info-card" style="padding:5px 8px; margin-bottom:4px; cursor:pointer;" data-action="set-route-end" data-id="${esc(x.locationId)}">
          <div class="info-card-head">
            <span style="font-size:11px;">${esc(x.location.name)} <span class="text-muted">(${x.location.systemId.toUpperCase()})</span></span>
            <span class="price-tag" style="font-size:11px;">${fmtNum(x.price)}</span>
          </div>
        </div>`).join('') || `<div class="text-muted" style="font-size:10.5px;">${esc(t('noSellMarkets'))}</div>`;

      cmdBlock = `
        <hr class="route-divider">
        <div class="section-title" style="margin-bottom:6px;">
          <span>${esc(t('secCommodityCheck', { name: sc.commodity.name }))}</span>
          <span class="section-meta">${sc.roiPct != null ? `ROI ${fmtNum(sc.roiPct, 1)}%` : esc(sc.commodity.category || '')}</span>
        </div>
        ${statusHtml}
        <div class="kv-label" style="margin-bottom:4px;">${esc(t('lblBestBuyHint'))}</div>
        ${buysList}
        <div class="kv-label" style="margin:7px 0 4px;">${esc(t('lblBestSellHint'))}</div>
        ${sellsList}
      `;
    }

    const tradesHtml = summary.trades.length
      ? `<table class="data-table"><thead><tr><th>${esc(t('thCommodity'))}</th><th class="num">+aUEC/SCU</th><th class="num">${esc(t('thTotal'))}</th></tr></thead><tbody>
          ${summary.trades.map(tRow => `<tr>
            <td>${esc(tRow.name)}<br><span class="text-muted">ROI ${fmtNum(tRow.roiPct, 1)}%</span></td>
            <td class="num">+${fmtNum(tRow.profitScu)}</td>
            <td class="num price-tag">+${fmtNum(tRow.totalProfit)}</td>
          </tr>`).join('')}
        </tbody></table>`
      : `<div class="text-muted" style="font-size:11.5px;">${esc(t('noArbitrage'))}</div>`;

    this.el.routeOutput.innerHTML = `
      <div class="route-card">
        <div class="kv-label">${esc(summary.start.name)} → ${esc(summary.end.name)}</div>
        <div class="route-metric-lg">${headMetric}</div>
        <div class="route-metric-sub">${esc(subMetric)}</div>
        ${omBlock}
        ${cmdBlock}
        <hr class="route-divider">
        <div class="section-title" style="margin-bottom:6px;"><span>${esc(t('secProfitableGoods', { scu: fmtNum(activeScu) }))}</span></div>
        ${tradesHtml}
      </div>
    `;
  }

  _mediaHtml(kind, entity) {
    const url = this.store.getEntityImage(entity);
    const hasCustom = this.store.hasCustomImage(entity?.id);
    return renderEntityMedia(kind, entity, url, hasCustom);
  }

  _openImageModal(id, name) {
    this.editingImageId = id;
    this.el.imgModalTitle.textContent = t('imgModalEditTitle', { name: name || id });
    this.el.imgModalId.textContent = id;
    this.el.imgUrlInput.value = this.store.customImages[id] || '';
    this.el.imgFileInput.value = '';
    this.el.imageModal.classList.remove('hidden');
  }

  _closeImageModal() {
    this.editingImageId = null;
    this.el.imageModal.classList.add('hidden');
  }

  _handleLocalImageUpload(file) {
    if (!file || !this.editingImageId) return;
    if (file.type === 'image/svg+xml') {
      const reader = new FileReader();
      reader.onload = e => {
        this.el.imgUrlInput.value = e.target.result;
        this.showToast(t('toastSvgLoaded'));
      };
      reader.readAsDataURL(file);
      return;
    }
    const img = new Image();
    const objUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objUrl);
      const maxDim = 320;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      const cctx = c.getContext('2d');
      cctx.drawImage(img, 0, 0, c.width, c.height);
      let dataUrl = '';
      try {
        dataUrl = c.toDataURL('image/webp', 0.84);
      } catch (_) {}
      if (!dataUrl || !dataUrl.startsWith('data:image/webp')) {
        dataUrl = c.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.85);
      }
      this.el.imgUrlInput.value = dataUrl;
      this.showToast(t('toastImgScaled', { w: c.width, h: c.height }));
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      this.showToast(t('toastImgError'));
    };
    img.src = objUrl;
  }
}

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
