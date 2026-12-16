/**
 * media.js — Bild-Auflösung & maßgeschneiderte Holo-SVG-Grafiken (Offline-Fallback)
 * Ersetzt die blaue Standard-Kugel für alle Planeten, Monde, Systeme, Orte,
 * Schiffe, Komponenten, Schiffs- & FPS-Waffen, Waren und Mining-Erze.
 *
 * Bild-Priorität:
 *   1. Eigene Zuordnung (IndexedDB / data/custom-images.json -> assets/...)
 *   2. Synchronisierte Thumbnail-URL aus data/world.json (entity.image)
 *   3. Maßgeschneiderte Offline-Holo-SVG-Grafik passend zum Objekt
 */

// Individuelle Biom-Farbprofile für alle 23 Planeten & Monde (Stanton, Pyro, Nyx)
const BODY_THEMES = {
  // Stanton
  hurston:        { c1: '#d99b66', c2: '#8a5229', c3: '#2c180c', atmo: '#e0a96d', bands: true },
  aberdeen:       { c1: '#d4cf6e', c2: '#7a7d2c', c3: '#262b10', atmo: '#cfd962', haze: true },
  arial:          { c1: '#e0a04f', c2: '#9c561e', c3: '#361a09', atmo: '#f0b35e', haze: true },
  magda:          { c1: '#c98878', c2: '#7d463c', c3: '#2d1614', atmo: '#d6998a' },
  ita:            { c1: '#9aa8b8', c2: '#566475', c3: '#1e252e', atmo: '#a9bfd6' },
  crusader:       { c1: '#f0b7a4', c2: '#b35c5c', c3: '#3c1e28', atmo: '#f2b8a2', gasGiant: true },
  daymar:         { c1: '#e3bd8a', c2: '#9e6d3d', c3: '#382210', atmo: '#e8c79b', bands: true },
  yela:           { c1: '#e8f4fc', c2: '#8cb3cc', c3: '#233b4d', atmo: '#a8dcfa', ring: true },
  cellin:         { c1: '#a8b0b8', c2: '#555d66', c3: '#1c2026', atmo: '#8b99a8', craters: true },
  arccorp:        { c1: '#7d8a96', c2: '#394652', c3: '#141a21', atmo: '#e88a54', cityLights: true },
  wala:           { c1: '#b8d4d1', c2: '#5d7c7a', c3: '#1d2d2e', atmo: '#99ccc8' },
  lyria:          { c1: '#d7ebf5', c2: '#769cb0', c3: '#213642', atmo: '#9fd8f5' },
  microtech:      { c1: '#f5fbff', c2: '#92c3db', c3: '#1e3c4f', atmo: '#bfeaff', bands: true },
  calliope:       { c1: '#b9d4e3', c2: '#557b91', c3: '#1a2d38', atmo: '#8cc4e0' },
  clio:           { c1: '#8fd9d5', c2: '#36787a', c3: '#122c30', atmo: '#7ee6df' },
  euterpe:        { c1: '#c8dfeb', c2: '#63899e', c3: '#1c2f3b', atmo: '#9ecde6' },
  // Pyro
  pyro_i:         { c1: '#d46a3b', c2: '#6b2714', c3: '#210b06', atmo: '#ff7a3d', lava: true },
  monox:          { c1: '#c4814b', c2: '#6e3d1d', c3: '#261409', atmo: '#d69054', haze: true },
  pyro_iii_bloom: { c1: '#d9b978', c2: '#6b7d48', c3: '#1f2b1c', atmo: '#e0c682', bands: true },
  pyro_iv:        { c1: '#9e8b82', c2: '#54433d', c3: '#1f1816', atmo: '#a68c82', craters: true },
  pyro_v:         { c1: '#e0a963', c2: '#8a5228', c3: '#2e190c', atmo: '#ebba78', gasGiant: true },
  terminus:       { c1: '#7e9bb0', c2: '#374d5e', c3: '#101b24', atmo: '#6ba4c7' },
  // Nyx
  delamar:        { c1: '#949ca3', c2: '#4d545c', c3: '#1b1f24', atmo: '#6c8599', asteroid: true }
};

function escAttr(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function hashId(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h).toString(36).slice(0, 6);
}

// --- 1. Planeten & Monde (realistische Miniatur-Vorschau) ---
function buildBodySvg(body) {
  const id = body?.id || 'body';
  const uid = 'bd_' + hashId(id);
  const t = BODY_THEMES[id] || { c1: '#9bc3d1', c2: '#1c4d6e', c3: '#111f29', atmo: '#35b6ec' };

  const shape = t.asteroid
    ? `<path d="M32 9 L47 14 L54 27 L51 44 L38 54 L21 53 L11 41 L12 22 L21 12 Z" fill="url(#${uid}_g)" stroke="${t.atmo}" stroke-width="1" stroke-opacity="0.55"/>`
    : `<circle cx="32" cy="32" r="21" fill="url(#${uid}_g)"/>`;

  const details = [];
  if (t.gasGiant || t.bands) {
    details.push(
      `<g clip-path="url(#${uid}_clip)" opacity="${t.gasGiant ? '0.45' : '0.26'}">
         <path d="M8 22 Q32 17 56 23" stroke="#ffffff" stroke-width="${t.gasGiant ? 3.5 : 2}" fill="none"/>
         <path d="M8 31 Q32 36 56 30" stroke="${t.c3}" stroke-width="${t.gasGiant ? 3 : 1.8}" fill="none"/>
         <path d="M8 40 Q32 37 56 42" stroke="#ffffff" stroke-width="${t.gasGiant ? 2.5 : 1.4}" fill="none"/>
       </g>`
    );
  }
  if (t.cityLights) {
    details.push(
      `<g clip-path="url(#${uid}_clip)" fill="#ffb36b" opacity="0.85">
         <rect x="20" y="24" width="6" height="1.4" rx="0.5"/>
         <rect x="30" y="28" width="9" height="1.4" rx="0.5"/>
         <rect x="24" y="35" width="7" height="1.4" rx="0.5"/>
         <rect x="35" y="38" width="8" height="1.4" rx="0.5"/>
         <circle cx="28" cy="21" r="1"/><circle cx="40" cy="32" r="1.2"/><circle cx="22" cy="42" r="1"/>
       </g>`
    );
  }
  if (t.lava) {
    details.push(
      `<g clip-path="url(#${uid}_clip)" stroke="#ffae42" stroke-width="1.3" fill="none" opacity="0.85">
         <path d="M18 24 L27 29 L24 38 L34 44"/>
         <path d="M35 19 L39 28 L46 31"/>
       </g>`
    );
  }
  if (t.craters || t.asteroid) {
    details.push(
      `<g fill="rgba(11,21,28,0.38)" stroke="rgba(235,235,235,0.22)" stroke-width="0.7">
         <circle cx="24" cy="25" r="4"/>
         <circle cx="39" cy="36" r="5"/>
         <circle cx="29" cy="42" r="2.5"/>
       </g>`
    );
  }
  if (t.ring) {
    details.push(
      `<ellipse cx="32" cy="32" rx="30" ry="8" transform="rotate(-18 32 32)" fill="none" stroke="${t.atmo}" stroke-width="2.2" stroke-opacity="0.65" stroke-dasharray="60 12"/>`
    );
  }

  return `<svg viewBox="0 0 64 64" class="holo-svg" aria-hidden="true">
    <defs>
      <radialGradient id="${uid}_g" cx="34%" cy="30%" r="72%">
        <stop offset="0%" stop-color="${t.c1}"/>
        <stop offset="56%" stop-color="${t.c2}"/>
        <stop offset="100%" stop-color="${t.c3}"/>
      </radialGradient>
      <radialGradient id="${uid}_atmo" cx="50%" cy="50%" r="50%">
        <stop offset="72%" stop-color="${t.atmo}" stop-opacity="0"/>
        <stop offset="92%" stop-color="${t.atmo}" stop-opacity="0.35"/>
        <stop offset="100%" stop-color="${t.atmo}" stop-opacity="0"/>
      </radialGradient>
      <clipPath id="${uid}_clip"><circle cx="32" cy="32" r="21"/></clipPath>
    </defs>
    ${!t.asteroid ? `<circle cx="32" cy="32" r="26" fill="url(#${uid}_atmo)"/>` : ''}
    ${shape}
    ${details.join('')}
    ${!t.asteroid ? `<circle cx="32" cy="32" r="21" fill="none" stroke="${t.atmo}" stroke-width="0.9" stroke-opacity="0.45"/>` : ''}
  </svg>`;
}

// --- 2. Sternensysteme ---
function buildSystemSvg(sys) {
  const id = sys?.id || 'stanton';
  const uid = 'sys_' + hashId(id);
  const starCol = id === 'pyro' ? '#ff8b4d' : (id === 'nyx' ? '#c9e8ff' : '#ffe49e');
  return `<svg viewBox="0 0 64 64" class="holo-svg" aria-hidden="true">
    <defs>
      <radialGradient id="${uid}_s" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#ffffff"/>
        <stop offset="32%" stop-color="${starCol}"/>
        <stop offset="100%" stop-color="${starCol}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <ellipse cx="32" cy="32" rx="26" ry="11" transform="rotate(-14 32 32)" fill="none" stroke="#35b6ec" stroke-opacity="0.45" stroke-width="1"/>
    <ellipse cx="32" cy="32" rx="18" ry="7.5" transform="rotate(-14 32 32)" fill="none" stroke="#9bc3d1" stroke-opacity="0.45" stroke-width="0.9"/>
    <circle cx="32" cy="32" r="18" fill="url(#${uid}_s)"/>
    <circle cx="32" cy="32" r="6" fill="#ffffff"/>
    <circle cx="51" cy="26" r="2.2" fill="#35b6ec"/>
    <circle cx="17" cy="35" r="1.8" fill="#ebebeb"/>
  </svg>`;
}

// --- 3. Orte / POIs ---
function buildLocationSvg(loc) {
  const cat = loc?.category || 'outpost';
  let glyph = '';
  if (cat === 'city') {
    glyph = `
      <path d="M12 48 H72 M18 48 V28 H26 V48 M28 48 V18 L34 14 L40 18 V48 M43 48 V24 H52 V48 M55 48 V32 H64 V48" fill="rgba(53,182,236,0.16)" stroke="#35b6ec" stroke-width="1.6"/>
      <path d="M34 14 V9 M31 22 H37 M31 27 H37 M31 32 H37 M46 29 H49 M46 34 H49" stroke="#ebebeb" stroke-width="1.3"/>`;
  } else if (cat === 'station' || cat === 'lagrange') {
    glyph = `
      <ellipse cx="42" cy="31" rx="24" ry="8" fill="none" stroke="#35b6ec" stroke-width="1.8"/>
      <line x1="42" y1="11" x2="42" y2="51" stroke="#ebebeb" stroke-width="2"/>
      <rect x="36" y="25" width="12" height="12" rx="2" fill="#1c4d6e" stroke="#35b6ec" stroke-width="1.5"/>
      <circle cx="19" cy="31" r="2.5" fill="#ebebeb"/><circle cx="65" cy="31" r="2.5" fill="#ebebeb"/>`;
  } else if (cat === 'bunker') {
    glyph = `
      <path d="M14 44 L24 24 H60 L70 44 Z" fill="rgba(28,77,110,0.55)" stroke="#35b6ec" stroke-width="1.7"/>
      <rect x="33" y="31" width="18" height="13" fill="#111f29" stroke="#ebebeb" stroke-width="1.4"/>
      <path d="M42 14 L47 20 H37 Z" fill="#35b6ec"/>
      <line x1="12" y1="44" x2="72" y2="44" stroke="#9bc3d1" stroke-width="1.5"/>`;
  } else if (cat === 'mining') {
    glyph = `
      <path d="M22 47 L36 16 H48 L62 47" fill="none" stroke="#35b6ec" stroke-width="1.8"/>
      <line x1="42" y1="16" x2="42" y2="44" stroke="#ebebeb" stroke-width="2"/>
      <polygon points="37,43 47,43 42,51" fill="#35b6ec"/>
      <line x1="27" y1="34" x2="57" y2="34" stroke="#9bc3d1" stroke-width="1.3"/>`;
  } else if (cat === 'cave') {
    glyph = `
      <path d="M12 48 L24 22 L38 15 L56 21 L72 48 Z" fill="rgba(28,77,110,0.45)" stroke="#9bc3d1" stroke-width="1.5"/>
      <path d="M29 48 C29 31 55 31 55 48 Z" fill="#0b151c" stroke="#35b6ec" stroke-width="1.8"/>`;
  } else if (cat === 'distribution') {
    glyph = `
      <rect x="16" y="24" width="52" height="22" fill="rgba(28,77,110,0.45)" stroke="#35b6ec" stroke-width="1.6"/>
      <path d="M16 24 L26 16 H58 L68 24" fill="none" stroke="#9bc3d1" stroke-width="1.4"/>
      <rect x="23" y="31" width="10" height="15" fill="#111f29" stroke="#ebebeb" stroke-width="1.2"/>
      <rect x="37" y="31" width="10" height="15" fill="#111f29" stroke="#ebebeb" stroke-width="1.2"/>
      <rect x="51" y="31" width="10" height="15" fill="#111f29" stroke="#ebebeb" stroke-width="1.2"/>`;
  } else if (cat === 'scrapyard') {
    glyph = `
      <path d="M18 46 L28 28 L42 36 L58 22 L68 46 Z" fill="rgba(28,77,110,0.4)" stroke="#9bc3d1" stroke-width="1.5"/>
      <path d="M36 14 L42 22 L48 14" fill="none" stroke="#35b6ec" stroke-width="1.8"/>
      <line x1="42" y1="8" x2="42" y2="21" stroke="#35b6ec" stroke-width="1.5"/>`;
  } else if (cat === 'prison') {
    glyph = `
      <rect x="20" y="16" width="44" height="30" rx="3" fill="rgba(28,77,110,0.4)" stroke="#35b6ec" stroke-width="1.7"/>
      <line x1="31" y1="16" x2="31" y2="46" stroke="#ebebeb" stroke-width="1.5"/>
      <line x1="42" y1="16" x2="42" y2="46" stroke="#ebebeb" stroke-width="1.5"/>
      <line x1="53" y1="16" x2="53" y2="46" stroke="#ebebeb" stroke-width="1.5"/>`;
  } else {
    glyph = `
      <circle cx="42" cy="30" r="14" fill="none" stroke="#35b6ec" stroke-width="1.5" stroke-dasharray="4 3"/>
      <circle cx="42" cy="30" r="5" fill="#35b6ec"/>
      <line x1="42" y1="10" x2="42" y2="18" stroke="#ebebeb" stroke-width="1.4"/>
      <line x1="42" y1="42" x2="42" y2="50" stroke="#ebebeb" stroke-width="1.4"/>`;
  }
  return wrapWideHoloSvg(glyph, cat.toUpperCase());
}

// --- 4. Raumschiffe ---
function buildShipSvg(ship) {
  const role = String(ship?.role || '').toLowerCase();
  const sz = String(ship?.size || '').toLowerCase();
  let glyph = '';
  if (role.includes('freight') || role.includes('cargo') || sz === 'large') {
    glyph = `
      <path d="M16 33 L28 22 H58 L70 30 L68 38 L54 42 H26 Z" fill="rgba(53,182,236,0.18)" stroke="#35b6ec" stroke-width="1.7"/>
      <path d="M28 22 L20 14 H30 L38 22 M28 42 L20 49 H32 L40 42" fill="rgba(28,77,110,0.5)" stroke="#9bc3d1" stroke-width="1.3"/>
      <path d="M56 26 L65 30 L56 34 Z" fill="#ebebeb"/>`;
  } else if (role.includes('mining') || role.includes('salvage')) {
    glyph = `
      <rect x="24" y="22" width="32" height="18" rx="4" fill="rgba(53,182,236,0.18)" stroke="#35b6ec" stroke-width="1.7"/>
      <circle cx="62" cy="31" r="6" fill="rgba(28,77,110,0.65)" stroke="#ebebeb" stroke-width="1.5"/>
      <line x1="68" y1="31" x2="77" y2="31" stroke="#35b6ec" stroke-width="2" stroke-dasharray="3 2"/>
      <rect x="14" y="25" width="8" height="12" rx="1" fill="#1c4d6e" stroke="#9bc3d1" stroke-width="1.2"/>`;
  } else {
    glyph = `
      <path d="M14 31 L30 25 L56 27 L72 31 L56 35 L30 37 Z" fill="rgba(53,182,236,0.20)" stroke="#35b6ec" stroke-width="1.7"/>
      <path d="M28 25 L16 14 L38 25 M28 37 L16 48 L38 37" fill="rgba(28,77,110,0.55)" stroke="#9bc3d1" stroke-width="1.3"/>
      <ellipse cx="49" cy="31" rx="6" ry="2.3" fill="#ebebeb"/>`;
  }
  return wrapWideHoloSvg(glyph, ship?.cargoScu ? `${ship.cargoScu} SCU` : 'SHIP');
}

// --- 5. Schiffswaffen ---
function buildShipWeaponSvg(w) {
  const dc = w?.damageClass || 'laser';
  let glyph = '';
  if (dc === 'missile') {
    glyph = `
      <path d="M16 31 L24 25 H56 L70 31 L56 37 H24 Z" fill="rgba(53,182,236,0.22)" stroke="#35b6ec" stroke-width="1.7"/>
      <path d="M18 25 L12 18 H22 L26 25 M18 37 L12 44 H22 L26 37" fill="#1c4d6e" stroke="#9bc3d1" stroke-width="1.3"/>
      <circle cx="58" cy="31" r="2.2" fill="#ebebeb"/>`;
  } else if (dc === 'ballistic') {
    glyph = `
      <rect x="14" y="23" width="24" height="16" rx="2" fill="rgba(28,77,110,0.65)" stroke="#35b6ec" stroke-width="1.6"/>
      <line x1="38" y1="26" x2="72" y2="26" stroke="#ebebeb" stroke-width="2.2"/>
      <line x1="38" y1="31" x2="74" y2="31" stroke="#35b6ec" stroke-width="2.2"/>
      <line x1="38" y1="36" x2="72" y2="36" stroke="#ebebeb" stroke-width="2.2"/>
      <rect x="56" y="24" width="4" height="14" fill="#1c4d6e" stroke="#9bc3d1" stroke-width="1"/>`;
  } else if (dc === 'distortion') {
    glyph = `
      <rect x="14" y="24" width="28" height="14" rx="2" fill="rgba(28,77,110,0.65)" stroke="#35b6ec" stroke-width="1.6"/>
      <path d="M42 27 H64 L68 31 L64 35 H42" fill="rgba(53,182,236,0.22)" stroke="#35b6ec" stroke-width="1.5"/>
      <path d="M48 22 Q54 31 48 40 M56 22 Q62 31 56 40" fill="none" stroke="#ebebeb" stroke-width="1.4"/>`;
  } else {
    glyph = `
      <path d="M14 25 H44 L48 27 H72 V35 H48 L44 37 H14 Z" fill="rgba(53,182,236,0.18)" stroke="#35b6ec" stroke-width="1.6"/>
      <line x1="48" y1="31" x2="75" y2="31" stroke="#ebebeb" stroke-width="1.8"/>
      <rect x="20" y="28" width="18" height="6" fill="#1c4d6e" stroke="#9bc3d1" stroke-width="1"/>`;
  }
  return wrapWideHoloSvg(glyph, `S${w?.size || 1}`);
}

// --- 6. FPS-Spielerwaffen ---
function buildFpsWeaponSvg(w) {
  const cls = w?.weaponClass || 'assault_rifle';
  let glyph = '';
  if (cls === 'pistol') {
    glyph = `
      <path d="M24 22 H58 V30 H40 L35 45 H26 L30 30 H24 Z" fill="rgba(53,182,236,0.2)" stroke="#35b6ec" stroke-width="1.7"/>
      <line x1="30" y1="25" x2="54" y2="25" stroke="#ebebeb" stroke-width="1.3"/>`;
  } else if (cls === 'sniper') {
    glyph = `
      <path d="M10 31 L20 27 H48 V32 H34 L30 40 H24 L26 33 H10 Z" fill="rgba(53,182,236,0.2)" stroke="#35b6ec" stroke-width="1.6"/>
      <line x1="48" y1="29" x2="76" y2="29" stroke="#ebebeb" stroke-width="2.2"/>
      <rect x="30" y="20" width="16" height="5" rx="1" fill="#1c4d6e" stroke="#35b6ec" stroke-width="1.3"/>`;
  } else if (cls === 'shotgun') {
    glyph = `
      <path d="M12 34 L24 27 H68 V33 H44 L38 36 H26 L18 42 H12 Z" fill="rgba(53,182,236,0.2)" stroke="#35b6ec" stroke-width="1.7"/>
      <rect x="44" y="33" width="16" height="4" fill="#1c4d6e" stroke="#ebebeb" stroke-width="1.2"/>`;
  } else if (cls === 'lmg') {
    glyph = `
      <path d="M12 29 H58 V35 H12 Z" fill="rgba(53,182,236,0.2)" stroke="#35b6ec" stroke-width="1.6"/>
      <line x1="58" y1="31" x2="74" y2="31" stroke="#ebebeb" stroke-width="2.4"/>
      <rect x="33" y="35" width="14" height="11" rx="1.5" fill="#1c4d6e" stroke="#ebebeb" stroke-width="1.4"/>
      <path d="M22 29 L18 39 H25" fill="none" stroke="#9bc3d1" stroke-width="1.5"/>`;
  } else if (cls === 'smg') {
    glyph = `
      <path d="M20 24 H56 V33 H46 L43 44 H37 L39 33 H29 L26 42 H20 Z" fill="rgba(53,182,236,0.2)" stroke="#35b6ec" stroke-width="1.7"/>
      <line x1="56" y1="28" x2="66" y2="28" stroke="#ebebeb" stroke-width="2"/>`;
  } else if (cls === 'heavy') {
    glyph = `
      <rect x="14" y="21" width="52" height="16" rx="3" fill="rgba(28,77,110,0.65)" stroke="#35b6ec" stroke-width="1.8"/>
      <circle cx="66" cy="29" r="5" fill="#111f29" stroke="#ebebeb" stroke-width="1.5"/>
      <line x1="22" y1="29" x2="54" y2="29" stroke="#35b6ec" stroke-width="2" stroke-dasharray="4 3"/>`;
  } else {
    glyph = `
      <path d="M12 31 L22 26 H54 V33 H43 L45 43 H39 L37 33 H28 L25 41 H19 L21 33 H12 Z" fill="rgba(53,182,236,0.2)" stroke="#35b6ec" stroke-width="1.6"/>
      <line x1="54" y1="29" x2="72" y2="29" stroke="#ebebeb" stroke-width="2"/>
      <rect x="30" y="21" width="12" height="4" fill="#1c4d6e" stroke="#9bc3d1" stroke-width="1.1"/>`;
  }
  return wrapWideHoloSvg(glyph, 'FPS');
}

// --- 7. Schiffskomponenten ---
function buildComponentSvg(c) {
  const cat = c?.category || 'component';
  let glyph = '';
  if (cat === 'quantum_drive') {
    glyph = `
      <circle cx="42" cy="31" r="16" fill="none" stroke="#35b6ec" stroke-width="1.6"/>
      <circle cx="42" cy="31" r="10" fill="rgba(53,182,236,0.18)" stroke="#ebebeb" stroke-width="1.4" stroke-dasharray="5 3"/>
      <circle cx="42" cy="31" r="4" fill="#35b6ec"/>
      <line x1="16" y1="31" x2="26" y2="31" stroke="#9bc3d1" stroke-width="1.8"/>
      <line x1="58" y1="31" x2="68" y2="31" stroke="#9bc3d1" stroke-width="1.8"/>`;
  } else if (cat === 'shield') {
    glyph = `
      <path d="M42 12 L58 19 V33 C58 43 49 49 42 52 C35 49 26 43 26 33 V19 Z" fill="rgba(53,182,236,0.2)" stroke="#35b6ec" stroke-width="1.8"/>
      <path d="M42 18 L52 22 V32 C52 39 46 43 42 46 C38 43 32 39 32 32 V22 Z" fill="none" stroke="#ebebeb" stroke-width="1.1"/>`;
  } else if (cat === 'power_plant') {
    glyph = `
      <rect x="22" y="15" width="40" height="32" rx="4" fill="rgba(28,77,110,0.55)" stroke="#35b6ec" stroke-width="1.6"/>
      <polygon points="44,19 34,33 42,33 39,44 50,29 42,29" fill="#ebebeb"/>`;
  } else {
    glyph = `
      <rect x="20" y="16" width="44" height="30" rx="3" fill="rgba(28,77,110,0.5)" stroke="#35b6ec" stroke-width="1.6"/>
      <line x1="28" y1="16" x2="28" y2="46" stroke="#9bc3d1" stroke-width="1.5"/>
      <line x1="37" y1="16" x2="37" y2="46" stroke="#9bc3d1" stroke-width="1.5"/>
      <line x1="47" y1="16" x2="47" y2="46" stroke="#9bc3d1" stroke-width="1.5"/>
      <line x1="56" y1="16" x2="56" y2="46" stroke="#9bc3d1" stroke-width="1.5"/>`;
  }
  return wrapWideHoloSvg(glyph, `S${c?.size || 1}·${c?.grade || ''}`);
}

// --- 8. Waren (Commodities) & Mining-Erze ---
function buildCommoditySvg(cmd) {
  const glyph = `
    <polygon points="42,12 62,22 42,32 22,22" fill="rgba(53,182,236,0.26)" stroke="#35b6ec" stroke-width="1.5"/>
    <polygon points="22,22 42,32 42,50 22,40" fill="rgba(28,77,110,0.55)" stroke="#35b6ec" stroke-width="1.5"/>
    <polygon points="62,22 42,32 42,50 62,40" fill="rgba(17,31,41,0.85)" stroke="#9bc3d1" stroke-width="1.5"/>
    <line x1="32" y1="17" x2="52" y2="27" stroke="#ebebeb" stroke-width="1.2"/>`;
  return wrapWideHoloSvg(glyph, cmd?.illegal ? 'ILL.' : 'SCU');
}

function buildOreSvg(ore) {
  const glyph = `
    <polygon points="42,11 54,25 48,47 36,47 30,25" fill="rgba(53,182,236,0.24)" stroke="#35b6ec" stroke-width="1.7"/>
    <polygon points="26,22 34,30 31,47 21,45 19,31" fill="rgba(28,77,110,0.65)" stroke="#9bc3d1" stroke-width="1.4"/>
    <polygon points="58,24 64,33 60,46 51,46 50,32" fill="rgba(28,77,110,0.65)" stroke="#9bc3d1" stroke-width="1.4"/>
    <line x1="42" y1="11" x2="42" y2="47" stroke="#ebebeb" stroke-width="1" stroke-opacity="0.7"/>`;
  return wrapWideHoloSvg(glyph, 'ORE');
}


// --- 9. Crafting Blueprints ---
function buildBlueprintSvg(bp) {
  const glyph = `
    <rect x="14" y="10" width="56" height="42" rx="2" fill="rgba(28,77,110,0.45)" stroke="#35b6ec" stroke-width="1.5"/>
    <path d="M14 21 H70 M14 31 H70 M14 41 H70 M28 10 V52 M42 10 V52 M56 10 V52" stroke="#35b6ec" stroke-opacity="0.22" stroke-width="0.8"/>
    <polygon points="42,16 55,24 55,38 42,46 29,38 29,24" fill="rgba(53,182,236,0.16)" stroke="#ebebeb" stroke-width="1.4"/>
    <circle cx="42" cy="31" r="5" fill="none" stroke="#35b6ec" stroke-width="1.4"/>
    <line x1="22" y1="31" x2="29" y2="31" stroke="#9bc3d1" stroke-width="1.1"/>
    <line x1="55" y1="31" x2="62" y2="31" stroke="#9bc3d1" stroke-width="1.1"/>`;
  return wrapWideHoloSvg(glyph, bp?.tiers ? `BP·T${bp.tiers}` : 'BP');
}


// --- 10. Kaufbare Gegenstände (Medizin, Tools, Essen, Getränke, Behälter) ---
function buildGearSvg(g) {
  const cat = g?.category || 'tool';
  let glyph = '';
  let tag = 'ITEM';
  if (cat === 'medical') {
    tag = 'MED';
    glyph = `
      <rect x="26" y="14" width="32" height="34" rx="4" fill="rgba(53,182,236,0.18)" stroke="#35b6ec" stroke-width="1.6"/>
      <rect x="38" y="21" width="8" height="20" rx="1" fill="#ebebeb"/>
      <rect x="32" y="27" width="20" height="8" rx="1" fill="#ebebeb"/>`;
  } else if (cat === 'drink') {
    tag = 'DRINK';
    glyph = `
      <path d="M36 11 H48 V17 L53 23 V48 C53 50 51 51 49 51 H35 C33 51 31 50 31 48 V23 L36 17 Z" fill="rgba(53,182,236,0.22)" stroke="#35b6ec" stroke-width="1.6"/>
      <rect x="35" y="9" width="14" height="3" rx="1" fill="#ebebeb"/>
      <line x1="33" y1="31" x2="51" y2="31" stroke="#ebebeb" stroke-width="1.3"/>
      <line x1="33" y1="38" x2="51" y2="38" stroke="#9bc3d1" stroke-width="1.1"/>`;
  } else if (cat === 'food') {
    tag = 'FOOD';
    glyph = `
      <path d="M22 33 C22 21 62 21 62 33 Z" fill="rgba(53,182,236,0.22)" stroke="#35b6ec" stroke-width="1.6"/>
      <rect x="20" y="34" width="44" height="5" rx="2" fill="#ebebeb"/>
      <path d="M23 41 H61 C61 46 57 48 53 48 H31 C27 48 23 46 23 41 Z" fill="rgba(28,77,110,0.65)" stroke="#9bc3d1" stroke-width="1.5"/>`;
  } else if (cat === 'storage') {
    tag = g?.stats?.capacityScu ? `${g.stats.capacityScu} SCU` : 'BOX';
    glyph = `
      <rect x="20" y="15" width="44" height="32" rx="3" fill="rgba(28,77,110,0.55)" stroke="#35b6ec" stroke-width="1.7"/>
      <line x1="20" y1="24" x2="64" y2="24" stroke="#9bc3d1" stroke-width="1.3"/>
      <rect x="36" y="21" width="12" height="6" rx="1" fill="#111f29" stroke="#ebebeb" stroke-width="1.3"/>
      <line x1="27" y1="31" x2="57" y2="31" stroke="#35b6ec" stroke-opacity="0.5" stroke-width="1.2"/>
      <line x1="27" y1="38" x2="57" y2="38" stroke="#35b6ec" stroke-opacity="0.5" stroke-width="1.2"/>`;
  } else {
    tag = 'TOOL';
    glyph = `
      <path d="M18 25 H52 L60 29 V35 L52 37 H38 L34 46 H26 L29 37 H18 Z" fill="rgba(53,182,236,0.22)" stroke="#35b6ec" stroke-width="1.6"/>
      <line x1="60" y1="32" x2="72" y2="32" stroke="#ebebeb" stroke-width="2" stroke-dasharray="3 2"/>
      <circle cx="46" cy="31" r="2.4" fill="#ebebeb"/>`;
  }
  return wrapWideHoloSvg(glyph, tag);
}

function wrapWideHoloSvg(inner, cornerTag = '') {
  return `<svg viewBox="0 0 84 62" class="holo-svg" aria-hidden="true">
    <path d="M4 12 V4 H12 M72 4 H80 V12 M80 50 V58 H72 M12 58 H4 V50" fill="none" stroke="#35b6ec" stroke-width="1.2" stroke-opacity="0.55"/>
    <line x1="8" y1="31" x2="76" y2="31" stroke="#9bc3d1" stroke-opacity="0.12" stroke-width="1"/>
    <line x1="42" y1="8" x2="42" y2="54" stroke="#9bc3d1" stroke-opacity="0.12" stroke-width="1"/>
    ${inner}
    ${cornerTag ? `<text x="77" y="55" text-anchor="end" fill="#9bc3d1" font-family="Consolas, monospace" font-size="7.5" font-weight="700" opacity="0.85">${escAttr(cornerTag)}</text>` : ''}
  </svg>`;
}

export function getFallbackSvg(kind, entity) {
  if (kind === 'body') return buildBodySvg(entity);
  if (kind === 'system') return buildSystemSvg(entity);
  if (kind === 'location') return buildLocationSvg(entity);
  if (kind === 'ship') return buildShipSvg(entity);
  if (kind === 'shipWeapon') return buildShipWeaponSvg(entity);
  if (kind === 'fpsWeapon') return buildFpsWeaponSvg(entity);
  if (kind === 'component') return buildComponentSvg(entity);
  if (kind === 'commodity') return buildCommoditySvg(entity);
  if (kind === 'ore') return buildOreSvg(entity);
  if (kind === 'blueprint') return buildBlueprintSvg(entity);
  if (kind === 'gear') return buildGearSvg(entity);
  return buildSystemSvg(entity);
}

/**
 * Erzeugt den HTML-Container für das Inspektor-Vorschaubild.
 * Zeigt das echte Bild (falls in custom-images.json / world.json vorhanden)
 * mit nahtlosem Fallback auf die maßgeschneiderte Offline-Holo-SVG.
 */
export function renderEntityMedia(kind, entity, resolvedImageUrl, hasCustomOverride = false) {
  const isRound = kind === 'body' || kind === 'system';
  const fitMode = (kind === 'shipWeapon' || kind === 'fpsWeapon' || kind === 'component' || kind === 'blueprint' || kind === 'gear') ? 'contain' : 'cover';
  const svgHtml = getFallbackSvg(kind, entity);
  const id = entity?.id || '';
  const alt = entity?.name || kind;

  const imgHtml = resolvedImageUrl
    ? `<img class="entity-media-img fit-${fitMode}" src="${escAttr(resolvedImageUrl)}" alt="${escAttr(alt)}" loading="lazy" decoding="async" onerror="this.classList.add('img-failed')">`
    : '';

  return `
    <div class="entity-media ${isRound ? 'is-round' : 'is-wide'} ${hasCustomOverride ? 'has-custom' : ''}" title="Bild-ID: ${escAttr(id)}">
      <div class="entity-media-fallback">${svgHtml}</div>
      ${imgHtml}
      <button type="button" class="entity-media-edit" data-action="edit-image" data-id="${escAttr(id)}" data-name="${escAttr(alt)}" title="Eigenes Bild für „${escAttr(alt)}“ festlegen (ID: ${escAttr(id)})">✎</button>
    </div>`;
}
