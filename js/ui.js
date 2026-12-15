/**
 * ui.js — Komplette DOM-Steuerung, Event-Delegation, Inspektor & Waffen-Filter
 */

import { fmtNum, fmtDuration, sortByName, isPlaceholderName } from './store.js';
import { renderEntityMedia } from './media.js';

const STAT_LABELS = {
  speedMms: 'QT-Speed (Mm/s)',
  spoolSec: 'Spoolzeit (s)',
  fuelEfficiency: 'Treibstoff-Effizienz',
  hp: 'Schild-HP',
  regen: 'Regen / s',
  delaySec: 'Verzögerung (s)',
  powerOutput: 'Leistung',
  drawTime: 'Hochlauf (s)',
  damage: 'Damage',
  alpha: 'Damage',
  dps: 'DPS',
  rangeM: 'Range (m)',
  effectiveRangeM: 'Range (m)',
  muzzleVelocityMs: 'Muzzle Velocity (m/s)',
  speedMs: 'Muzzle Velocity (m/s)',
  rpm: 'Feuerrate (RPM)',
  fireRateRpm: 'Feuerrate (RPM)',
  magSize: 'Magazin',
  tracking: 'Zielsuche',
  maxMassScu: 'Max. Fracht (SCU)'
};

export class StarmapUI {
  constructor(store, engine) {
    this.store = store;
    this.engine = engine;
    this.toastTimer = null;
    this.finderLimit = 250;
    this.editingImageId = null;

    this.el = {
      statPatch: document.getElementById('statPatch'),
      statLocations: document.getElementById('statLocations'),
      statItems: document.getElementById('statItems'),
      statWeapons: document.getElementById('statWeapons'),
      statShips: document.getElementById('statShips'),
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
      sizeFilterSection: document.getElementById('sizeFilterSection'),
      hlBanner: document.getElementById('activeHighlightBanner'),
      hlTitle: document.getElementById('highlightTitle'),
      hlSub: document.getElementById('highlightSub'),
      inspectorContent: document.getElementById('inspectorContent'),
      routeStart: document.getElementById('routeStart'),
      routeEnd: document.getElementById('routeEnd'),
      routeShip: document.getElementById('routeShip'),
      routeCommodity: document.getElementById('routeCommodity'),
      routeOutput: document.getElementById('routeOutput'),
      dataSourceCallout: document.getElementById('dataSourceCallout'),
      schemaStats: document.getElementById('schemaStats'),
      jsonDropzone: document.getElementById('jsonDropzone'),
      jsonFileInput: document.getElementById('jsonFileInput'),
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

    this._bindEvents();
    this.store.subscribe((_, reason) => this.syncFromStore(reason));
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

    document.addEventListener('click', e => {
      const target = e.target.closest('[data-action]');
      if (!target) return;
      const act = target.dataset.action;

      if (act === 'view') {
        this.store.setViewMode(target.dataset.view);
        this.engine.syncCameraForView(target.dataset.view);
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
      } else if (act === 'inspect-ore') {
        this.store.highlightItem('ore', target.dataset.id);
        this.switchTab('tabInspector');
        this.openRightPanel();
      } else if (act === 'reset-filters') {
        this.el.searchInput.value = '';
        this.store.resetFilters();
        this.showToast('Alle Filter zurückgesetzt');
      } else if (act === 'clear-highlight') {
        this.store.clearHighlight();
      } else if (act === 'finder-pick') {
        this._handleFinderPick(target.dataset.kind, target.dataset.id);
      } else if (act === 'inspect-commodity') {
        this.store.highlightItem('commodity', target.dataset.id);
        this.switchTab('tabInspector');
      } else if (act === 'focus-location') {
        this.focusLocation(target.dataset.id);
      } else if (act === 'set-route-start') {
        this.store.setRoute({ startLocId: target.dataset.id });
        this.switchTab('tabRoute');
        this.showToast('Als Startpunkt (A) gesetzt');
      } else if (act === 'set-route-end') {
        this.store.setRoute({ endLocId: target.dataset.id });
        this.switchTab('tabRoute');
        this.showToast('Als Zielpunkt (B) gesetzt');
      } else if (act === 'swap-route') {
        this.store.swapRoute();
      } else if (act === 'export-json') {
        this._downloadWorldJson();
      } else if (act === 'clear-cache') {
        this.store.clearCachedSnapshot().then(() => this.showToast('Browser-Cache geleert'));
      } else if (act === 'export-custom-images') {
        this._downloadCustomImagesJson();
      } else if (act === 'edit-image') {
        this._openImageModal(target.dataset.id, target.dataset.name);
      } else if (act === 'close-img-modal') {
        this._closeImageModal();
      } else if (act === 'save-img-override') {
        if (this.editingImageId) {
          this.store.setCustomImage(this.editingImageId, this.el.imgUrlInput.value);
          this._closeImageModal();
          this.showToast('Vorschaubild aktualisiert');
        }
      } else if (act === 'reset-img-override') {
        if (this.editingImageId) {
          this.store.removeCustomImage(this.editingImageId);
          this._closeImageModal();
          this.showToast('Standard-Grafik wiederhergestellt');
        }
      } else if (act === 'copy-sync-cmd') {
        navigator.clipboard?.writeText('python sync_world.py').then(
          () => this.showToast('Befehl kopiert: python sync_world.py'),
          () => this.showToast('Befehl: python sync_world.py')
        );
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

    this.el.jsonDropzone.addEventListener('click', () => this.el.jsonFileInput.click());
    this.el.jsonFileInput.addEventListener('change', e => this._loadJsonFile(e.target.files[0]));
    this.el.jsonDropzone.addEventListener('dragover', e => {
      e.preventDefault();
      this.el.jsonDropzone.classList.add('dragover');
    });
    this.el.jsonDropzone.addEventListener('dragleave', () => this.el.jsonDropzone.classList.remove('dragover'));
    this.el.jsonDropzone.addEventListener('drop', e => {
      e.preventDefault();
      this.el.jsonDropzone.classList.remove('dragover');
      if (e.dataTransfer.files[0]) this._loadJsonFile(e.dataTransfer.files[0]);
    });

    // Custom Image Modal file upload & resize
    this.el.imgFileDrop.addEventListener('click', () => this.el.imgFileInput.click());
    this.el.imgFileInput.addEventListener('change', e => this._handleLocalImageUpload(e.target.files[0]));
    this.el.imageModal.addEventListener('click', e => {
      if (e.target === this.el.imageModal) this._closeImageModal();
    });
  }

  syncFromStore(reason) {
    if (!this.store.world) return;
    if (reason === 'world') {
      this._renderTopStats();
      this._renderDataPanel();
      this._populateRouteSelects();
    }
    this._syncNavAndFilterControls();
    this._renderFinderList();
    this._renderInspector();
    this._renderRoutePanel();
  }

  switchTab(tabId) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tabId));
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.toggle('active', p.id === tabId));
  }

  openLeftPanel() {
    this.el.panelLeft.classList.remove('collapsed');
    this.el.toggleLeft.classList.remove('collapsed');
    this.el.toggleLeft.textContent = '◀';
    if (window.innerWidth <= 760) this.closeRightPanel();
  }

  closeLeftPanel() {
    this.el.panelLeft.classList.add('collapsed');
    this.el.toggleLeft.classList.add('collapsed');
    this.el.toggleLeft.textContent = '▶';
  }

  openRightPanel() {
    this.el.panelRight.classList.remove('collapsed');
    this.el.toggleRight.classList.remove('collapsed');
    this.el.toggleRight.textContent = '▶';
    if (window.innerWidth <= 760) this.closeLeftPanel();
  }

  closeRightPanel() {
    this.el.panelRight.classList.add('collapsed');
    this.el.toggleRight.classList.add('collapsed');
    this.el.toggleRight.textContent = '◀';
  }

  updateTooltip(hit, mx, my) {
    const tt = this.el.tooltip;
    if (!hit) { tt.style.display = 'none'; return; }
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

  _handleFinderPick(kind, id) {
    if (kind === 'location') {
      this.focusLocation(id);
    } else {
      this.store.highlightItem(kind, id);
      this.switchTab('tabInspector');
      this.openRightPanel();
    }
  }

  focusLocation(locId) {
    const loc = this.store.getLocation(locId);
    if (!loc) return;
    if (loc.bodyId && loc.surface) {
      this.store.enterGlobeMode(loc.bodyId);
      this.engine.focusGlobeLatLon(loc.surface.lat, loc.surface.lon);
    } else {
      this.store.setViewMode(loc.systemId);
      if (Array.isArray(loc.orbitPos)) {
        this.engine.flyTo(loc.orbitPos[0], loc.orbitPos[1], loc.orbitPos[2], 36, 0.64);
      } else {
        this.engine.syncCameraForView(loc.systemId);
      }
    }
    this.store.select('location', loc.id);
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
      this.el.globeBannerTitle.textContent = `${body?.name || ''} // 3D-Globus`;
      this.el.globeBannerSub.textContent = `Radius ${fmtNum(body?.radiusKm || 0)} km • ${body?.jurisdiction || ''} • OM-1 bis OM-6`;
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
    this.el.sizeFilterSection.classList.toggle('hidden', m !== 'components' && m !== 'shipWeapons');

    // Placeholder hint matching current mode
    const placeholders = {
      locations: 'z. B. Lorville, Centermass, Bunker, Cave, Checkmate…',
      components: 'z. B. XL-1, FR-76, Atlas, JS-400, Military…',
      shipWeapons: 'z. B. Panther, Attrition-3, Revenant, NDB-30, Rattler…',
      fpsWeapons: 'z. B. P4-AR, FS-9, Karna, P6-LR, Coda, MaxLift…',
      ships: 'z. B. Cutlass Black, C2 Hercules, Prospector, Zeus…',
      commodities: 'z. B. Gold, Beryl, RMC, Stileron, Laranite…',
      mining: 'z. B. Quantainium, Hadanite, Janalite, Stileron…',
      blueprints: 'z. B. P4-AR, Morozov, XL-1, Stileron, Quantainium…'
    };
    this.el.searchInput.placeholder = placeholders[m] || 'Suchen…';

    document.querySelectorAll('[data-action="sys-filter"]').forEach(c => c.classList.toggle('active', c.dataset.sys === s.systemFilter));
    document.querySelectorAll('[data-action="amenity"]').forEach(c => c.classList.toggle('active', s.amenities.has(c.dataset.am)));
    document.querySelectorAll('[data-action="cave-filter"]').forEach(c => c.classList.toggle('active', c.dataset.cave === s.caveFilter));
    document.querySelectorAll('[data-action="comp-cat"]').forEach(c => c.classList.toggle('active', c.dataset.val === s.compCatFilter));
    document.querySelectorAll('[data-action="size-filter"]').forEach(c => c.classList.toggle('active', c.dataset.val === s.sizeFilter));
    document.querySelectorAll('[data-action="sw-damage"]').forEach(c => c.classList.toggle('active', c.dataset.val === s.swDamageFilter));
    document.querySelectorAll('[data-action="fps-class"]').forEach(c => c.classList.toggle('active', c.dataset.val === s.fpsClassFilter));
    document.querySelectorAll('[data-action="bp-cat"]').forEach(c => c.classList.toggle('active', c.dataset.val === s.bpCatFilter));
    document.querySelectorAll('[data-action="bp-unlock"]').forEach(c => c.classList.toggle('active', c.dataset.val === s.bpUnlockFilter));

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
    this.el.finderCount.textContent = `${fmtNum(items.length)} Treffer`;

    if (!items.length) {
      this.el.resultList.innerHTML = `<div class="text-muted" style="padding:12px; text-align:center;">Keine Treffer für diese Filter.</div>`;
      return;
    }

    const visible = items.slice(0, this.finderLimit);
    const moreBtn = items.length > visible.length
      ? `<button class="list-more-btn" data-action="show-more-finder">Mehr anzeigen (${fmtNum(visible.length)} / ${fmtNum(items.length)})</button>`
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

  _renderInspector() {
    const sel = this.store.state.selected;
    const box = this.el.inspectorContent;
    if (!sel) {
      box.innerHTML = `<div class="callout-box">Klicke auf einen Planeten, eine Station oder suche links nach Komponenten, Schiffswaffen oder FPS-Waffen.</div>`;
      return;
    }

    if (sel.kind === 'body') this._renderBodyInspector(box, this.store.getBody(sel.id));
    else if (sel.kind === 'location') this._renderLocationInspector(box, this.store.getLocation(sel.id));
    else if (sel.kind === 'system') this._renderSystemInspector(box, this.store.getSystem(sel.id));
    else if (sel.kind === 'component') this._renderItemInspector(box, this.store.getComponent(sel.id), 'Schiffskomponente', 'component');
    else if (sel.kind === 'shipWeapon') this._renderItemInspector(box, this.store.getShipWeapon(sel.id), 'Schiffswaffe', 'shipWeapon');
    else if (sel.kind === 'fpsWeapon') this._renderItemInspector(box, this.store.getFpsWeapon(sel.id), 'FPS-Spielerwaffe', 'fpsWeapon');
    else if (sel.kind === 'ship') this._renderItemInspector(box, this.store.getShip(sel.id), 'Raumschiff', 'ship');
    else if (sel.kind === 'commodity') this._renderCommodityInspector(box, this.store.getCommodity(sel.id));
    else if (sel.kind === 'ore') this._renderOreInspector(box, this.store.getOre(sel.id));
    else if (sel.kind === 'blueprint') this._renderBlueprintInspector(box, this.store.getBlueprint(sel.id));
  }

  _renderBodyInspector(box, b) {
    if (!b) return;
    const pois = this.store.getBodyLocations(b.id);
    const miningHtml = (b.mining || []).map(m => {
      const ore = this.store.getOre(m.oreId);
      return `<div class="info-card">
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
            <span class="badge badge-muted">${b.atmosphere ? 'Atmosphäre' : 'Vakuum'}</span>
          </div>
        </div>
      </div>
      <div class="action-row">
        <button class="btn-primary" data-action="enter-globe" data-id="${esc(b.id)}">🌍 3D-Globus öffnen</button>
        <button class="btn-secondary" data-action="view" data-view="${esc(b.systemId)}">System</button>
      </div>
      <div class="kv-grid">
        <div class="kv-box"><div class="kv-label">Radius</div><div class="kv-val">${fmtNum(b.radiusKm)} km</div></div>
        <div class="kv-box"><div class="kv-label">Gravitation</div><div class="kv-val">${b.gravityG} G</div></div>
        <div class="kv-box"><div class="kv-label">Orbit</div><div class="kv-val">${b.orbitRadiusMkm} Mkm</div></div>
        <div class="kv-box"><div class="kv-label">Kartierte POIs</div><div class="kv-val accent">${pois.length}</div></div>
      </div>
      <div class="callout-box">${esc(b.description)}</div>
      ${miningHtml ? `<div class="section-title"><span>Rohstoffe &amp; Mining</span></div>${miningHtml}` : ''}
      <div class="section-title" style="margin-top:10px;"><span>Orte auf/bei ${esc(b.name)} (${pois.length})</span></div>
      ${pois.map(l => `
        <div class="info-card" style="cursor:pointer" data-action="focus-location" data-id="${esc(l.id)}">
          <div class="info-card-head">
            <span class="info-card-title">${esc(l.name)}</span>
            <span class="badge badge-deep">${esc(l.category)}</span>
          </div>
          <div class="info-card-meta">${(l.amenities || []).join(' · ') || 'Keine öffentlichen Terminals'}</div>
        </div>`).join('') || '<div class="text-muted">Noch keine POIs hinterlegt.</div>'}
    `;
  }

  _renderLocationInspector(box, l) {
    if (!l) return;
    const shops = this.store.getLocationShops(l.id);
    const commodities = this.store.getLocationCommodities(l.id);
    const nearestOm = l.surface ? this.store.getNearestOM(l.surface.lat, l.surface.lon) : 'Orbital';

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
        ? `<table class="data-table"><thead><tr><th>Artikel (A–Z)</th><th class="num">Preis</th></tr></thead><tbody>${rows}</tbody></table>`
        : `<div class="text-muted" style="padding:9px 10px; font-size:11px;">Keine Artikel in diesem Snapshot zugeordnet (${esc(s.type)}).</div>`;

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
            <span class="badge badge-sky">${inv.all.length} Artikel</span>
          </summary>
          <div class="shop-acc-body">${bodyHtml}</div>
        </details>`;
    }).join('');

    const commoditiesHtml = commodities.length
      ? `<table class="data-table">
           <thead><tr><th>Ware (A–Z)</th><th class="num">Kauf</th><th class="num">Verkauf</th></tr></thead>
           <tbody>
             ${commodities.map(c => `
               <tr style="cursor:pointer" data-action="inspect-commodity" data-id="${esc(c.id)}">
                 <td>${esc(c.name)}${c.illegal ? ' <span class="badge badge-muted">Illegal</span>' : ''}</td>
                 <td class="num">${c.buy ? fmtNum(c.buy) : '–'}</td>
                 <td class="num price-tag">${c.sell ? fmtNum(c.sell) : '–'}</td>
               </tr>`).join('')}
           </tbody>
         </table>`
      : `<div class="text-muted" style="font-size:11.5px; margin-bottom:10px;">Keine Handelswaren (Commodities) für diesen Ort im aktuellen Snapshot hinterlegt.</div>`;

    box.innerHTML = `
      <div class="entity-hero">
        ${this._mediaHtml('location', l)}
        <div style="min-width:0; flex:1;">
          <div class="entity-title">${esc(l.name)}</div>
          <div class="entity-breadcrumb">${l.systemId.toUpperCase()} / ${l.category.toUpperCase()}</div>
          <span class="entity-id-tag">ID: ${esc(l.id)}</span>
          <div class="badge-row">
            ${(l.amenities || []).map(a => `<span class="badge badge-sky">${esc(a)}</span>`).join('')}
            ${l.caveType ? `<span class="badge badge-deep">Höhle: ${esc(l.caveType)}</span>` : ''}
          </div>
        </div>
      </div>
      <div class="action-row">
        <button class="btn-secondary" style="flex:1" data-action="set-route-start" data-id="${esc(l.id)}">Start (A)</button>
        <button class="btn-secondary" style="flex:1" data-action="set-route-end" data-id="${esc(l.id)}">Ziel (B)</button>
        ${l.bodyId ? `<button class="btn-primary" data-action="enter-globe" data-id="${esc(l.bodyId)}">Globus</button>` : ''}
      </div>
      <div class="kv-grid">
        <div class="kv-box"><div class="kv-label">Landepads</div><div class="kv-val">${(l.padSizes || []).join(', ') || 'Keine'}</div></div>
        <div class="kv-box"><div class="kv-label">Nächster OM</div><div class="kv-val accent">${esc(nearestOm)}</div></div>
        ${l.surface ? `<div class="kv-box span-2"><div class="kv-label">Oberflächen-Koordinaten</div><div class="kv-val">${l.surface.lat}° Lat, ${l.surface.lon}° Lon (${esc(l.surface.coordSource || 'grid')})</div></div>` : ''}
      </div>
      <div class="callout-box">${esc(l.description)}</div>

      <div class="section-title"><span>Händler vor Ort (${shops.length})</span><span class="section-meta">Klick zum Aufklappen</span></div>
      <div style="margin-bottom:12px;">
        ${shopsHtml || '<div class="text-muted" style="font-size:11.5px;">Keine gelisteten Shops.</div>'}
      </div>

      <div class="section-title"><span>Waren / Commodities (${commodities.length})</span><span class="section-meta">aUEC / SCU</span></div>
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
      <div class="action-row"><button class="btn-primary" data-action="view" data-view="${esc(sys.id)}">System öffnen</button></div>
      <div class="callout-box">${esc(sys.description)}</div>
      <div class="section-title"><span>Planeten &amp; Monde (${bodies.length})</span></div>
      ${bodies.map(b => `
        <div class="info-card" style="cursor:pointer" data-action="enter-globe" data-id="${esc(b.id)}">
          <div class="info-card-head"><span class="info-card-title">${esc(b.name)}</span><span class="badge badge-deep">${esc(b.type)}</span></div>
          <div class="info-card-meta">${esc(b.jurisdiction)} • Radius ${fmtNum(b.radiusKm)} km</div>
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

      // Live fallback derivation for older snapshots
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
        <div class="section-title"><span>Waffen-Telemetrie</span></div>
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
        ? `<div class="kv-grid">${extraEntries.map(([k, v]) => `<div class="kv-box"><div class="kv-label">${esc(STAT_LABELS[k] || k)}</div><div class="kv-val">${typeof v === 'number' ? fmtNum(v) : esc(v)}</div></div>`).join('')}</div>`
        : '';
      statsHtml = primaryBoxes + extraBoxes;
    } else {
      const statsEntries = Object.entries(rawStats);
      if (statsEntries.length) {
        statsHtml = `<div class="kv-grid">${statsEntries.map(([k, v]) => `<div class="kv-box"><div class="kv-label">${esc(STAT_LABELS[k] || k)}</div><div class="kv-val">${typeof v === 'number' ? fmtNum(v) : esc(v)}</div></div>`).join('')}</div>`;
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
            ${item.classLabel ? `<span class="badge badge-sky">${esc(item.classLabel)}</span>` : ''}
            ${item.damageType ? `<span class="badge badge-muted">${esc(item.damageType)}</span>` : ''}
            ${item.cargoScu != null ? `<span class="badge badge-sky">${item.cargoScu} SCU</span>` : ''}
          </div>
        </div>
      </div>
      ${statsHtml}
      <div class="section-title"><span>Kaufmöglichkeiten (${sortedOffers.length})</span><span class="section-meta">günstigste zuerst</span></div>
      <table class="data-table"><thead><tr><th>Shop / Ort</th><th class="num">Preis</th></tr></thead><tbody>${rows || '<tr><td colspan="2" class="text-muted">Kein Händler gelistet (z. B. Loot-only / noch nicht gesynct)</td></tr>'}</tbody></table>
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
            <span class="badge badge-sky">Ø Kauf: ${fmtNum(cmd.avgBuy)}</span>
            <span class="badge badge-deep">Ø Verkauf: ${fmtNum(cmd.avgSell)}</span>
          </div>
        </div>
      </div>
      <div class="section-title"><span>Handelsmärkte (aUEC / SCU)</span></div>
      <table class="data-table"><thead><tr><th>Standort</th><th class="num">Kauf</th><th class="num">Verkauf</th></tr></thead><tbody>${rows}</tbody></table>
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
        <td><strong>${esc(ing.name)}</strong>${ore ? ' <span class="badge badge-sky">Mining</span>' : (cmd ? ' <span class="badge badge-deep">Handel</span>' : '')}</td>
        <td class="num price-tag">${qtyText}</td>
        <td class="num">${ing.minQuality ? `≥ ${fmtNum(ing.minQuality)}` : '–'}</td>
      </tr>`;
    }).join('');

    // Gather best mining planets/moons for all matched ore ingredients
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
      ? `<div class="section-title" style="margin-top:12px;"><span>Rohstoff-Fundorte (${bestPlanets.length})</span><span class="section-meta">Klick = 3D-Globus</span></div>
         ${bestPlanets.map(p => `
           <div class="info-card" style="cursor:pointer" data-action="enter-globe" data-id="${esc(p.body.id)}">
             <div class="info-card-head">
               <span class="info-card-title">${esc(p.body.name)} (${p.body.systemId.toUpperCase()})</span>
               <span class="price-tag">${p.ores.length} Erz${p.ores.length > 1 ? 'e' : ''}</span>
             </div>
             <div class="info-card-meta">${esc(p.ores.join(' • '))}</div>
           </div>`).join('')}`
      : '';

    box.innerHTML = `
      <div class="entity-hero">
        ${this._mediaHtml('blueprint', bp)}
        <div style="min-width:0; flex:1;">
          <div class="entity-title">${esc(bp.name)}</div>
          <div class="entity-breadcrumb">BLUEPRINT • ${(bp.categoryLabel || 'Crafting').toUpperCase()}${bp.manufacturer ? ' • ' + esc(bp.manufacturer) : ''}</div>
          <span class="entity-id-tag">ID: ${esc(bp.id)}</span>
          <div class="badge-row">
            <span class="badge ${bp.isDefault ? 'badge-sky' : 'badge-deep'}">${bp.isDefault ? 'Standard-Blueprint' : 'Freischaltbar'}</span>
            ${bp.tiers ? `<span class="badge badge-muted">Tier 1–${bp.tiers}</span>` : ''}
            ${bp.craftTimeSec ? `<span class="badge badge-muted">⏱ ${fmtDuration(bp.craftTimeSec)}</span>` : ''}
          </div>
        </div>
      </div>

      <div class="kv-grid">
        <div class="kv-box span-2">
          <div class="kv-label">Freischaltung / Herkunft</div>
          <div class="kv-val accent" style="font-size:11.5px; line-height:1.4;">${esc(bp.unlockSource || 'Standard / Missionen')}</div>
        </div>
      </div>

      ${bp.description ? `<div class="callout-box">${esc(bp.description)}</div>` : ''}

      <div class="section-title"><span>Benötigte Materialien (${ings.length})</span><span class="section-meta">Klick für Fundorte</span></div>
      <table class="data-table">
        <thead><tr><th>Material</th><th class="num">Menge</th><th class="num">Qualität</th></tr></thead>
        <tbody>${ingRows || '<tr><td colspan="3" class="text-muted">Keine Zutaten in diesem Snapshot hinterlegt.</td></tr>'}</tbody>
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
          <div class="entity-breadcrumb">MINING-ROHSTOFF • ${esc(ore.method)}</div>
          <span class="entity-id-tag">ID: ${esc(ore.id)}</span>
          <div class="badge-row">
            <span class="badge badge-sky">~${fmtNum(ore.valuePerScu)} aUEC/SCU</span>
            <span class="badge badge-muted">Instabilität: ${esc(ore.instability)}</span>
          </div>
        </div>
      </div>
      <div class="section-title"><span>Beste Fundorte (${spots.length})</span></div>
      ${spots.map(sp => `
        <div class="info-card" style="cursor:pointer" data-action="enter-globe" data-id="${esc(sp.body.id)}">
          <div class="info-card-head"><span class="info-card-title">${esc(sp.body.name)} (${sp.body.systemId.toUpperCase()})</span><span class="price-tag">${sp.density}%</span></div>
          <div class="progress-track"><div class="progress-fill" style="width:${sp.density}%"></div></div>
        </div>`).join('') || '<div class="text-muted">Keine Vorkommen im Snapshot.</div>'}
    `;
  }

  _populateRouteSelects() {
    const vis = arr => (arr || []).filter(x => !isPlaceholderName(x?.name));
    const locs = sortByName(vis(this.store.world.locations), l => l.name);
    const opts = locs.map(l => `<option value="${esc(l.id)}">${esc(l.name)} (${l.systemId.toUpperCase()})</option>`).join('');
    this.el.routeStart.innerHTML = opts;
    this.el.routeEnd.innerHTML = opts;

    const ships = sortByName(vis(this.store.world.ships), s => s.name);
    this.el.routeShip.innerHTML = ships.map(s => `<option value="${esc(s.id)}">${esc(s.name)} (${s.cargoScu} SCU · QD S${s.qdSize})</option>`).join('');

    const commodities = sortByName(vis(this.store.world.commodities), c => c.name);
    this.el.routeCommodity.innerHTML =
      `<option value="">— Alle profitablen Waren (Auto) —</option>` +
      commodities.map(c => `<option value="${esc(c.id)}">${esc(c.name)} (${esc(c.category || 'Ware')})</option>`).join('');
  }

  _renderRoutePanel() {
    const r = this.store.state.route;
    if (r.startLocId) this.el.routeStart.value = r.startLocId;
    if (r.endLocId) this.el.routeEnd.value = r.endLocId;
    if (r.shipId) this.el.routeShip.value = r.shipId;
    this.el.routeCommodity.value = r.commodityId || '';

    const summary = this.store.computeRouteSummary();
    if (!summary) {
      this.el.routeOutput.innerHTML = `<div class="callout-box">Wähle Start (A) und Ziel (B).</div>`;
      return;
    }

    const headMetric = summary.isSameSurface
      ? `${fmtNum(summary.surfaceNav.distKm, 1)} km`
      : `${fmtNum(summary.distMkm, 1)} Mkm`;

    const subMetric = summary.isSameSurface
      ? `Oberflächenflug (${summary.surfaceNav.bodyName}) • Kurs ${summary.surfaceNav.headingDeg}° • NAV ${fmtDuration(summary.surfaceNav.navSec)} / SCM ${fmtDuration(summary.surfaceNav.scmSec)}`
      : `${summary.sameSystem ? 'Direkter Quantum-Sprung' : `Interstellar via ${summary.jumpGate?.name || 'Jump Gate'}`} • Flugzeit ~${fmtDuration(summary.travelSec)}`;

    const omBlock = summary.isSameSurface
      ? `<div class="kv-grid" style="margin-top:10px; margin-bottom:0;">
          <div class="kv-box"><div class="kv-label">OM über Start</div><div class="kv-val accent">${esc(summary.surfaceNav.omStart)}</div></div>
          <div class="kv-box"><div class="kv-label">OM über Ziel</div><div class="kv-val accent">${esc(summary.surfaceNav.omEnd)}</div></div>
         </div>`
      : '';

    // Optional selected commodity check & best markets across the verse
    let cmdBlock = '';
    if (summary.selectedCommodity) {
      const sc = summary.selectedCommodity;
      const statusHtml = sc.canTrade
        ? `<div class="kv-grid" style="margin-bottom:8px;">
             <div class="kv-box"><div class="kv-label">Kauf an (A)</div><div class="kv-val">${fmtNum(sc.atStart.buy)} aUEC</div></div>
             <div class="kv-box"><div class="kv-label">Verkauf an (B)</div><div class="kv-val accent">${fmtNum(sc.atEnd.sell)} aUEC</div></div>
             <div class="kv-box"><div class="kv-label">Gewinn / SCU</div><div class="kv-val ${sc.profitScu > 0 ? 'accent' : ''}">${sc.profitScu > 0 ? '+' : ''}${fmtNum(sc.profitScu)} aUEC</div></div>
             <div class="kv-box"><div class="kv-label">Gesamt (${summary.ship.cargoScu} SCU)</div><div class="kv-val ${sc.totalProfit > 0 ? 'accent' : ''}">${sc.totalProfit > 0 ? '+' : ''}${fmtNum(sc.totalProfit)} aUEC</div></div>
           </div>`
        : `<div class="text-muted" style="font-size:11px; margin-bottom:8px;">
             ${sc.atStart?.buy ? `✓ Kaufbar an (A): ${fmtNum(sc.atStart.buy)} aUEC/SCU` : '✕ Nicht an Start (A) kaufbar'}<br>
             ${sc.atEnd?.sell ? `✓ Verkaufbar an (B): ${fmtNum(sc.atEnd.sell)} aUEC/SCU` : '✕ Nicht an Ziel (B) verkaufbar'}
           </div>`;

      const buysList = sc.bestBuys.map(x => `
        <div class="info-card" style="padding:5px 8px; margin-bottom:4px; cursor:pointer;" data-action="set-route-start" data-id="${esc(x.locationId)}">
          <div class="info-card-head">
            <span style="font-size:11px;">${esc(x.location.name)} <span class="text-muted">(${x.location.systemId.toUpperCase()})</span></span>
            <span class="price-tag" style="font-size:11px;">${fmtNum(x.price)}</span>
          </div>
        </div>`).join('') || '<div class="text-muted" style="font-size:10.5px;">Keine Kaufmärkte im Snapshot.</div>';

      const sellsList = sc.bestSells.map(x => `
        <div class="info-card" style="padding:5px 8px; margin-bottom:4px; cursor:pointer;" data-action="set-route-end" data-id="${esc(x.locationId)}">
          <div class="info-card-head">
            <span style="font-size:11px;">${esc(x.location.name)} <span class="text-muted">(${x.location.systemId.toUpperCase()})</span></span>
            <span class="price-tag" style="font-size:11px;">${fmtNum(x.price)}</span>
          </div>
        </div>`).join('') || '<div class="text-muted" style="font-size:10.5px;">Keine Verkaufsmärkte im Snapshot.</div>';

      cmdBlock = `
        <hr class="route-divider">
        <div class="section-title" style="margin-bottom:6px;">
          <span>Waren-Check: ${esc(sc.commodity.name)}</span>
          <span class="section-meta">${sc.roiPct != null ? `ROI ${fmtNum(sc.roiPct, 1)}%` : esc(sc.commodity.category || '')}</span>
        </div>
        ${statusHtml}
        <div class="kv-label" style="margin-bottom:4px;">Günstigster Einkauf (Klick = Start A)</div>
        ${buysList}
        <div class="kv-label" style="margin:7px 0 4px;">Bester Verkauf (Klick = Ziel B)</div>
        ${sellsList}
      `;
    }

    const tradesHtml = summary.trades.length
      ? `<table class="data-table"><thead><tr><th>Ware</th><th class="num">+aUEC/SCU</th><th class="num">Gesamt</th></tr></thead><tbody>
          ${summary.trades.map(t => `<tr>
            <td>${esc(t.name)}<br><span class="text-muted">ROI ${fmtNum(t.roiPct, 1)}%</span></td>
            <td class="num">+${fmtNum(t.profitScu)}</td>
            <td class="num price-tag">+${fmtNum(t.totalProfit)}</td>
          </tr>`).join('')}
        </tbody></table>`
      : `<div class="text-muted" style="font-size:11.5px;">Keine direkten Arbitrage-Waren zwischen A und B im aktuellen Snapshot.</div>`;

    this.el.routeOutput.innerHTML = `
      <div class="route-card">
        <div class="kv-label">${esc(summary.start.name)} → ${esc(summary.end.name)}</div>
        <div class="route-metric-lg">${headMetric}</div>
        <div class="route-metric-sub">${esc(subMetric)}</div>
        ${omBlock}
        ${cmdBlock}
        <hr class="route-divider">
        <div class="section-title" style="margin-bottom:6px;"><span>Profitable Waren (${summary.ship.cargoScu} SCU)</span></div>
        ${tradesHtml}
      </div>
    `;
  }

  _renderDataPanel() {
    const w = this.store.world;
    const syncDate = w.meta?.generatedAt && !Number.isNaN(Date.parse(w.meta.generatedAt))
      ? new Date(w.meta.generatedAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })
      : (w.meta?.generatedAt || '–');
    this.el.dataSourceCallout.innerHTML =
      `<strong>Datenquelle:</strong> ${esc(this.store.dataSource)}<br>
       <span class="text-muted mono">Live-Patch: <strong class="text-sky">${esc(w.meta?.gameVersion || '–')}</strong> • Stand: ${esc(syncDate)}</span>`;

    const visCnt = arr => (arr || []).filter(x => !isPlaceholderName(x?.name)).length;
    this.el.schemaStats.innerHTML = `
      <div class="kv-box"><div class="kv-label">Planeten &amp; Monde</div><div class="kv-val accent">${(w.bodies || []).length}</div></div>
      <div class="kv-box"><div class="kv-label">Orte &amp; POIs</div><div class="kv-val accent">${visCnt(w.locations)}</div></div>
      <div class="kv-box"><div class="kv-label">Shops</div><div class="kv-val">${(w.shops || []).length}</div></div>
      <div class="kv-box"><div class="kv-label">Komponenten</div><div class="kv-val">${visCnt(w.components)}</div></div>
      <div class="kv-box"><div class="kv-label">Schiffswaffen</div><div class="kv-val accent">${visCnt(w.shipWeapons)}</div></div>
      <div class="kv-box"><div class="kv-label">FPS-Waffen</div><div class="kv-val accent">${visCnt(w.fpsWeapons)}</div></div>
      <div class="kv-box"><div class="kv-label">Schiffe</div><div class="kv-val">${visCnt(w.ships)}</div></div>
      <div class="kv-box"><div class="kv-label">Waren</div><div class="kv-val">${visCnt(w.commodities)}</div></div>
      <div class="kv-box span-2"><div class="kv-label">Crafting-Blueprints</div><div class="kv-val accent">${visCnt(w.blueprints)}</div></div>
    `;
  }

  _loadJsonFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const parsed = JSON.parse(e.target.result);
        this.store.setWorldData(parsed, `Import: ${file.name}`, true);
        this.showToast(`Snapshot geladen & gecacht (${parsed.locations.length} Orte)`);
      } catch (err) {
        this.showToast('JSON-Fehler: ' + err.message);
      }
    };
    reader.readAsText(file);
  }

  _mediaHtml(kind, entity) {
    const url = this.store.getEntityImage(entity);
    const hasCustom = this.store.hasCustomImage(entity?.id);
    return renderEntityMedia(kind, entity, url, hasCustom);
  }

  _openImageModal(id, name) {
    this.editingImageId = id;
    this.el.imgModalTitle.textContent = `Bild anpassen: ${name || id}`;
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
        this.showToast('SVG geladen – auf „Speichern“ klicken');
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
      this.showToast(`Bild auf ${c.width}×${c.height} px skaliert – auf „Speichern“ klicken`);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      this.showToast('Bilddatei konnte nicht gelesen werden');
    };
    img.src = objUrl;
  }

  _downloadCustomImagesJson() {
    const blob = new Blob([this.store.exportCustomImagesJson()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'custom-images.json';
    a.click();
    this.showToast('custom-images.json exportiert');
  }

  _downloadWorldJson() {
    const blob = new Blob([this.store.exportCleanWorldJson()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'world.json';
    a.click();
    this.showToast('world.json exportiert');
  }
}

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
