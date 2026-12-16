/**
 * store.js — Zentraler Zustand, Daten-Index, Filter- & Routenlogik (Schema v1.1)
 * Unterstützt Systeme, Planeten/Monde, POIs, Shops, Komponenten, Schiffswaffen,
 * FPS-Spielerwaffen, Schiffe, Waren und Mining-Rohstoffe.
 */

import { t, getLocale, translateValue } from './i18n.js';

const IDB_NAME = 'starmap_citizen_db';
const IDB_STORE = 'snapshots';
const IDB_KEY = 'active_world';
const IDB_IMG_KEY = 'custom_images';

const FALLBACK_WORLD = {
  meta: { schemaVersion: '1.1.0', gameVersion: 'Fallback (offline)', generatedAt: 'lokal' },
  systems: [
    { id: 'stanton', name: 'Stanton', affiliation: 'UEE / Megacorporations', security: 'high', starClass: 'G2V', pos: [0, 0, 0], description: 'Fallback-Datensatz aktiv. Lade data/world.json über den lokalen Server oder im Tab „Daten“.' },
    { id: 'pyro', name: 'Pyro', affiliation: 'Unclaimed / Outlaw Gangs', security: 'lawless', starClass: 'M-Flare', pos: [95, 18, -28], description: 'Gesetzloses Nachbarsystem.' },
    { id: 'nyx', name: 'Nyx', affiliation: "People's Alliance", security: 'frontier', starClass: 'F-Type', pos: [-88, -14, 34], description: 'Grenzsystem rund um Delamar & Levski.' }
  ],
  jumpGates: [
    { id: 'jg_stanton_pyro', name: 'Stanton ↔ Pyro Jump Point', fromSystemId: 'stanton', toSystemId: 'pyro', fromPos: [48, 0, -14], toPos: [-46, 0, 14], size: 'L' },
    { id: 'jg_stanton_nyx', name: 'Stanton ↔ Nyx Jump Point', fromSystemId: 'stanton', toSystemId: 'nyx', fromPos: [-44, 0, 22], toPos: [38, 0, 16], size: 'L' }
  ],
  bodies: [
    { id: 'hurston', systemId: 'stanton', parentBodyId: null, type: 'planet', name: 'Hurston', orbitRadiusMkm: 12.85, orbitAngleDeg: 28, radiusKm: 1000, atmosphere: true, gravityG: 1.0, jurisdiction: 'Hurston Dynamics', omMarkers: true, mining: [{ oreId: 'beryl', density: 70 }], description: 'Industrieplanet (Fallback).' },
    { id: 'crusader', systemId: 'stanton', parentBodyId: null, type: 'planet', name: 'Crusader', orbitRadiusMkm: 19.14, orbitAngleDeg: 152, radiusKm: 7450, atmosphere: true, gravityG: 0.9, jurisdiction: 'Crusader Industries', omMarkers: true, mining: [], description: 'Gasriese mit Orison (Fallback).' },
    { id: 'arccorp', systemId: 'stanton', parentBodyId: null, type: 'planet', name: 'ArcCorp', orbitRadiusMkm: 28.91, orbitAngleDeg: 255, radiusKm: 800, atmosphere: true, gravityG: 1.0, jurisdiction: 'ArcCorp', omMarkers: true, mining: [], description: 'Stadtplanet mit Area18 (Fallback).' }
  ],
  locations: [
    { id: 'loc_orison', systemId: 'stanton', bodyId: 'crusader', name: 'Orison', category: 'city', surface: { lat: 4, lon: 15, altKm: 82, coordSource: 'verified' }, amenities: ['trade', 'components', 'weapons', 'ship_dealer', 'medbay'], padSizes: ['S', 'M', 'L', 'XL'], description: 'Wolkenstadt auf Crusader.' },
    { id: 'loc_area18', systemId: 'stanton', bodyId: 'arccorp', name: 'Area18', category: 'city', surface: { lat: -12, lon: 96, altKm: 0.3, coordSource: 'verified' }, amenities: ['trade', 'components', 'weapons', 'ship_dealer', 'medbay'], padSizes: ['S', 'M', 'L', 'XL'], description: 'Landezone auf ArcCorp.' }
  ],
  shops: [
    { id: 'shop_cousin_crows', locationId: 'loc_orison', name: 'Cousin Crows Custom Craft', type: 'components' },
    { id: 'shop_centermass_a18', locationId: 'loc_area18', name: 'Centermass (Area18)', type: 'ship_weapons' },
    { id: 'shop_cubby_blast', locationId: 'loc_area18', name: 'Cubby Blast (Area18)', type: 'fps_weapons' }
  ],
  components: [{ id: 'qd_xl1', name: 'XL-1', category: 'quantum_drive', size: 2, grade: 'A', class: 'Military', manufacturer: 'Wei-Tek', stats: { speedMms: 260, spoolSec: 4.0 }, soldAt: [{ shopId: 'shop_cousin_crows', price: 94900 }] }],
  shipWeapons: [{ id: 'sw_cf337_panther', name: 'CF-337 Panther Repeater', weaponType: 'Laser Repeater', damageClass: 'laser', size: 3, manufacturer: 'Klaus & Werner', stats: { damage: 72, dps: 580, rangeM: 2400, muzzleVelocityMs: 1800, rpm: 480 }, soldAt: [{ shopId: 'shop_centermass_a18', price: 25800 }] }],
  fpsWeapons: [{ id: 'fps_p4ar', name: 'P4-AR Rifle', weaponClass: 'assault_rifle', classLabel: 'Sturmgewehr', damageType: 'Ballistic', manufacturer: 'Behring', stats: { damage: 14.5, dps: 157, rangeM: 50, muzzleVelocityMs: 720, rpm: 650, magSize: 30 }, soldAt: [{ shopId: 'shop_cubby_blast', price: 4650 }] }],
  ships: [{ id: 'ship_cutlass_black', name: 'Cutlass Black', manufacturer: 'Drake Interplanetary', role: 'Medium Freight', size: 'Medium', crew: '1–2', cargoScu: 46, qdSize: 2, soldAt: [] }],
  commodities: [{ id: 'cmd_gold', name: 'Gold', category: 'Metals', illegal: false, avgBuy: 6120, avgSell: 7480, markets: [{ locationId: 'loc_orison', buy: 6100, sell: null }, { locationId: 'loc_area18', buy: null, sell: 7490 }] }],
  miningOres: [{ id: 'beryl', name: 'Beryl', method: 'Ship', valuePerScu: 2840, instability: 'Niedrig' }],
  blueprints: [{ id: 'bp_p4ar_rifle', name: 'P4-AR Rifle', category: 'fps_weapon', categoryLabel: 'FPS-Waffe', manufacturer: 'Behring', isDefault: true, tiers: 3, craftTimeSec: 45, unlockSource: 'Standard (ab Start verfügbar)', ingredients: [{ name: 'Beryl', resourceId: 'beryl', resourceKind: 'ore', quantityScu: 0.25, minQuality: 300 }], description: 'Standard-Blueprint (Fallback).' }],
  gear: [{ id: 'gear_medpen_hemozal', name: 'MedPen (Hemozal)', category: 'medical', categoryLabel: 'Medizin', subType: 'MedPen', manufacturer: 'CureLife', stats: { effect: 'Heilung & Blutstillung', uses: 1 }, soldAt: [{ shopId: 'shop_cubby_blast', price: 100 }] }]
};


const DEFAULT_GEAR_SHOPS = [{"id": "shop_pharmacy_lorville", "locationId": "loc_lorville", "name": "Maria Pure of Heart (Pharmacy)", "type": "medical"}, {"id": "shop_pharmacy_orison", "locationId": "loc_orison", "name": "Orison General (Pharmacy)", "type": "medical"}, {"id": "shop_pharmacy_a18", "locationId": "loc_area18", "name": "Empire Health Services (Pharmacy)", "type": "medical"}, {"id": "shop_pharmacy_nb", "locationId": "loc_new_babbage", "name": "Brentworth Care Center (Pharmacy)", "type": "medical"}, {"id": "shop_pharmacy_everus", "locationId": "loc_everus", "name": "Everus Harbor Clinic", "type": "medical"}, {"id": "shop_pharmacy_seraphim", "locationId": "loc_seraphim", "name": "Seraphim Medical Clinic", "type": "medical"}, {"id": "shop_pharmacy_tressler", "locationId": "loc_tressler", "name": "Port Tressler Clinic", "type": "medical"}, {"id": "shop_pharmacy_checkmate", "locationId": "loc_checkmate", "name": "Checkmate Medical Bay", "type": "medical"}, {"id": "shop_cargo_everus", "locationId": "loc_everus", "name": "Cargo Center (Everus Harbor)", "type": "cargo"}, {"id": "shop_cargo_seraphim", "locationId": "loc_seraphim", "name": "Cargo Center (Seraphim)", "type": "cargo"}, {"id": "shop_cargo_baijini", "locationId": "loc_baijini", "name": "Cargo Center (Baijini Point)", "type": "cargo"}, {"id": "shop_cargo_tressler", "locationId": "loc_tressler", "name": "Cargo Center (Port Tressler)", "type": "cargo"}, {"id": "shop_cargo_checkmate", "locationId": "loc_checkmate", "name": "Checkmate Cargo Services", "type": "cargo"}, {"id": "shop_kelto_everus", "locationId": "loc_everus", "name": "Kel-To Rx & Convenience (Everus)", "type": "supplies"}, {"id": "shop_kelto_seraphim", "locationId": "loc_seraphim", "name": "Kel-To Convenience (Seraphim)", "type": "supplies"}, {"id": "shop_kelto_nb", "locationId": "loc_new_babbage", "name": "Kel-To / Wally's Bar (New Babbage)", "type": "supplies"}, {"id": "shop_casaba_a18", "locationId": "loc_area18", "name": "Cubby / Plaza Food Court (Area18)", "type": "supplies"}, {"id": "shop_kelto_tressler", "locationId": "loc_tressler", "name": "Kel-To & Food Court (Port Tressler)", "type": "supplies"}, {"id": "shop_kelto_checkmate", "locationId": "loc_checkmate", "name": "Checkmate Cantina & Supplies", "type": "supplies"}, {"id": "shop_levski_supplies", "locationId": "loc_levski", "name": "Grand Barter Market (Levski)", "type": "supplies"}];
const DEFAULT_GEAR_ITEMS = [{"id": "gear_medpen_hemozal", "name": "MedPen (Hemozal)", "category": "medical", "categoryLabel": "Medizin", "subType": "MedPen", "manufacturer": "CureLife", "stats": {"effect": "Heilung & Blutstillung", "uses": 1}, "soldAt": [{"shopId": "shop_pharmacy_lorville", "price": 100}, {"shopId": "shop_pharmacy_orison", "price": 100}, {"shopId": "shop_pharmacy_a18", "price": 100}, {"shopId": "shop_pharmacy_nb", "price": 100}, {"shopId": "shop_pharmacy_everus", "price": 100}, {"shopId": "shop_pharmacy_seraphim", "price": 100}, {"shopId": "shop_pharmacy_tressler", "price": 100}, {"shopId": "shop_pharmacy_checkmate", "price": 115}, {"shopId": "shop_kelto_everus", "price": 105}]}, {"id": "gear_medpen_roxaphen", "name": "AdrenaPen (Demexatrine)", "category": "medical", "categoryLabel": "Medizin", "subType": "MedPen", "manufacturer": "CureLife", "stats": {"effect": "Ausdauer & Schock-Schutz", "uses": 1}, "soldAt": [{"shopId": "shop_pharmacy_lorville", "price": 100}, {"shopId": "shop_pharmacy_orison", "price": 100}, {"shopId": "shop_pharmacy_a18", "price": 100}, {"shopId": "shop_pharmacy_nb", "price": 100}, {"shopId": "shop_pharmacy_tressler", "price": 100}]}, {"id": "gear_medpen_opio", "name": "OpioPen (Roxaphen)", "category": "medical", "categoryLabel": "Medizin", "subType": "MedPen", "manufacturer": "CureLife", "stats": {"effect": "Schmerzmittel (Verletzungen)", "uses": 1}, "soldAt": [{"shopId": "shop_pharmacy_lorville", "price": 100}, {"shopId": "shop_pharmacy_a18", "price": 100}, {"shopId": "shop_pharmacy_nb", "price": 100}, {"shopId": "shop_pharmacy_everus", "price": 100}, {"shopId": "shop_pharmacy_checkmate", "price": 115}]}, {"id": "gear_medpen_cortico", "name": "CorticoPen (Sterogen)", "category": "medical", "categoryLabel": "Medizin", "subType": "MedPen", "manufacturer": "CureLife", "stats": {"effect": "Kopf-/Sicht-Verletzungen", "uses": 1}, "soldAt": [{"shopId": "shop_pharmacy_orison", "price": 100}, {"shopId": "shop_pharmacy_nb", "price": 100}, {"shopId": "shop_pharmacy_seraphim", "price": 100}]}, {"id": "gear_medpen_detox", "name": "DetoxPen (Resurgera)", "category": "medical", "categoryLabel": "Medizin", "subType": "MedPen", "manufacturer": "CureLife", "stats": {"effect": "Baut BDL / Überdosis ab", "uses": 1}, "soldAt": [{"shopId": "shop_pharmacy_lorville", "price": 100}, {"shopId": "shop_pharmacy_orison", "price": 100}, {"shopId": "shop_pharmacy_a18", "price": 100}, {"shopId": "shop_pharmacy_nb", "price": 100}]}, {"id": "gear_paramed", "name": "ParaMed Medical Device", "category": "medical", "categoryLabel": "Medizin", "subType": "Medical Tool", "manufacturer": "CureLife", "stats": {"effect": "Heilen, Scannen & Medikamente", "rangeM": 10}, "soldAt": [{"shopId": "shop_pharmacy_lorville", "price": 2360}, {"shopId": "shop_pharmacy_orison", "price": 2360}, {"shopId": "shop_pharmacy_a18", "price": 2360}, {"shopId": "shop_pharmacy_nb", "price": 2360}, {"shopId": "shop_pharmacy_everus", "price": 2360}, {"shopId": "shop_pharmacy_seraphim", "price": 2360}, {"shopId": "shop_pharmacy_tressler", "price": 2360}, {"shopId": "shop_pharmacy_checkmate", "price": 2550}]}, {"id": "gear_medgel_refill", "name": "MedGel Refill (ParaMed)", "category": "medical", "categoryLabel": "Medizin", "subType": "Refill", "manufacturer": "CureLife", "stats": {"effect": "Nachfüllkartusche für ParaMed"}, "soldAt": [{"shopId": "shop_pharmacy_lorville", "price": 160}, {"shopId": "shop_pharmacy_orison", "price": 160}, {"shopId": "shop_pharmacy_a18", "price": 160}, {"shopId": "shop_pharmacy_nb", "price": 160}, {"shopId": "shop_pharmacy_everus", "price": 160}, {"shopId": "shop_pharmacy_checkmate", "price": 180}]}, {"id": "gear_pyro_multitool", "name": "Pyro RYT Multi-Tool", "category": "tool", "categoryLabel": "Tools", "subType": "Multi-Tool", "manufacturer": "Greycat Industrial", "stats": {"effect": "Modular (Tractor, Mining, Salvage, Med)"}, "soldAt": [{"shopId": "shop_cargo_everus", "price": 460}, {"shopId": "shop_cargo_seraphim", "price": 460}, {"shopId": "shop_cargo_baijini", "price": 460}, {"shopId": "shop_cargo_tressler", "price": 460}, {"shopId": "shop_cargo_checkmate", "price": 510}, {"shopId": "shop_tammany", "price": 460}, {"shopId": "shop_platbay_hurl1", "price": 460}, {"shopId": "shop_kelto_orison", "price": 460}]}, {"id": "gear_truhold_tractor", "name": "TruHold Tractor Beam Attachment", "category": "tool", "categoryLabel": "Tools", "subType": "Multi-Tool Attachment", "manufacturer": "Greycat Industrial", "stats": {"rangeM": 15, "maxMassScu": 8}, "soldAt": [{"shopId": "shop_cargo_everus", "price": 440}, {"shopId": "shop_cargo_seraphim", "price": 440}, {"shopId": "shop_cargo_baijini", "price": 440}, {"shopId": "shop_cargo_tressler", "price": 440}, {"shopId": "shop_cargo_checkmate", "price": 490}, {"shopId": "shop_platbay_hurl1", "price": 440}, {"shopId": "shop_tammany", "price": 440}]}, {"id": "gear_maxlift_tractor", "name": "MaxLift Tractor Beam", "category": "tool", "categoryLabel": "Tools", "subType": "Heavy Tractor Beam", "manufacturer": "Greycat Industrial", "stats": {"rangeM": 25, "maxMassScu": 32}, "soldAt": [{"shopId": "shop_cargo_everus", "price": 19500}, {"shopId": "shop_cargo_seraphim", "price": 19500}, {"shopId": "shop_cargo_baijini", "price": 19500}, {"shopId": "shop_cargo_tressler", "price": 19500}, {"shopId": "shop_platbay_hurl1", "price": 19500}, {"shopId": "shop_tammany", "price": 19500}, {"shopId": "shop_kelto_orison", "price": 19500}, {"shopId": "shop_orbituary_armory", "price": 20400}]}, {"id": "gear_orebit_mining", "name": "OreBit Mining Attachment", "category": "tool", "categoryLabel": "Tools", "subType": "Multi-Tool Attachment", "manufacturer": "Greycat Industrial", "stats": {"effect": "Hand-Mining (Hadanite, Janalite)"}, "soldAt": [{"shopId": "shop_cargo_everus", "price": 465}, {"shopId": "shop_cargo_tressler", "price": 465}, {"shopId": "shop_platbay_hurl1", "price": 465}, {"shopId": "shop_tammany", "price": 465}]}, {"id": "gear_cambio_lite_srt", "name": "Cambio-Lite SRT Salvage Attachment", "category": "tool", "categoryLabel": "Tools", "subType": "Multi-Tool Attachment", "manufacturer": "Greycat Industrial", "stats": {"effect": "RMC-Reparatur & Hand-Salvage"}, "soldAt": [{"shopId": "shop_cargo_everus", "price": 520}, {"shopId": "shop_cargo_seraphim", "price": 520}, {"shopId": "shop_cargo_tressler", "price": 520}, {"shopId": "shop_cargo_checkmate", "price": 560}, {"shopId": "shop_platbay_hurl1", "price": 520}]}, {"id": "gear_lifeguard_med", "name": "LifeGuard Medical Attachment", "category": "tool", "categoryLabel": "Tools", "subType": "Multi-Tool Attachment", "manufacturer": "Greycat Industrial", "stats": {"effect": "Heilstrahl für Pyro Multi-Tool"}, "soldAt": [{"shopId": "shop_pharmacy_lorville", "price": 490}, {"shopId": "shop_pharmacy_orison", "price": 490}, {"shopId": "shop_pharmacy_nb", "price": 490}, {"shopId": "shop_pharmacy_everus", "price": 490}]}, {"id": "gear_oxytorch", "name": "OxyTorch Cutter Attachment", "category": "tool", "categoryLabel": "Tools", "subType": "Multi-Tool Attachment", "manufacturer": "Greycat Industrial", "stats": {"effect": "Schneidbrenner für Türen/Wracks"}, "soldAt": [{"shopId": "shop_cargo_everus", "price": 430}, {"shopId": "shop_cargo_baijini", "price": 430}, {"shopId": "shop_tammany", "price": 430}]}, {"id": "gear_storall_1scu", "name": "Stor*All Box (1 SCU)", "category": "storage", "categoryLabel": "Behälter", "subType": "Personal Storage Crate", "manufacturer": "Stor*All", "stats": {"capacityScu": 1}, "soldAt": [{"shopId": "shop_cargo_everus", "price": 3250}, {"shopId": "shop_cargo_seraphim", "price": 3250}, {"shopId": "shop_cargo_baijini", "price": 3250}, {"shopId": "shop_cargo_tressler", "price": 3250}, {"shopId": "shop_cargo_checkmate", "price": 3600}, {"shopId": "shop_levski_supplies", "price": 3400}]}, {"id": "gear_storall_2scu", "name": "Stor*All Box (2 SCU)", "category": "storage", "categoryLabel": "Behälter", "subType": "Personal Storage Crate", "manufacturer": "Stor*All", "stats": {"capacityScu": 2}, "soldAt": [{"shopId": "shop_cargo_everus", "price": 5750}, {"shopId": "shop_cargo_seraphim", "price": 5750}, {"shopId": "shop_cargo_baijini", "price": 5750}, {"shopId": "shop_cargo_tressler", "price": 5750}, {"shopId": "shop_cargo_checkmate", "price": 6200}]}, {"id": "gear_storall_4scu", "name": "Stor*All Box (4 SCU)", "category": "storage", "categoryLabel": "Behälter", "subType": "Personal Storage Crate", "manufacturer": "Stor*All", "stats": {"capacityScu": 4}, "soldAt": [{"shopId": "shop_cargo_everus", "price": 10900}, {"shopId": "shop_cargo_seraphim", "price": 10900}, {"shopId": "shop_cargo_baijini", "price": 10900}, {"shopId": "shop_cargo_tressler", "price": 10900}, {"shopId": "shop_cargo_checkmate", "price": 11800}]}, {"id": "gear_storall_8scu", "name": "Stor*All Box (8 SCU)", "category": "storage", "categoryLabel": "Behälter", "subType": "Personal Storage Crate", "manufacturer": "Stor*All", "stats": {"capacityScu": 8}, "soldAt": [{"shopId": "shop_cargo_everus", "price": 21500}, {"shopId": "shop_cargo_seraphim", "price": 21500}, {"shopId": "shop_cargo_baijini", "price": 21500}, {"shopId": "shop_cargo_tressler", "price": 21500}]}, {"id": "gear_cruz_lux", "name": "Cruz Lux", "category": "drink", "categoryLabel": "Getränke", "subType": "Sports Drink (Hydration + Food)", "manufacturer": "Cruz", "stats": {"hydration": "+100%", "nutrition": "+100%"}, "soldAt": [{"shopId": "shop_kelto_everus", "price": 5}, {"shopId": "shop_kelto_seraphim", "price": 5}, {"shopId": "shop_kelto_nb", "price": 5}, {"shopId": "shop_kelto_tressler", "price": 5}, {"shopId": "shop_casaba_a18", "price": 5}, {"shopId": "shop_kelto_checkmate", "price": 7}, {"shopId": "shop_levski_supplies", "price": 6}]}, {"id": "gear_cruz_dark", "name": "Cruz Dark", "category": "drink", "categoryLabel": "Getränke", "subType": "Sports Drink (Hydration + Food)", "manufacturer": "Cruz", "stats": {"hydration": "+100%", "nutrition": "+100%"}, "soldAt": [{"shopId": "shop_kelto_everus", "price": 5}, {"shopId": "shop_kelto_seraphim", "price": 5}, {"shopId": "shop_kelto_tressler", "price": 5}, {"shopId": "shop_kelto_checkmate", "price": 7}]}, {"id": "gear_cruz_pulse", "name": "Cruz Pulse", "category": "drink", "categoryLabel": "Getränke", "subType": "Sports Drink (Hydration + Food)", "manufacturer": "Cruz", "stats": {"hydration": "+100%", "nutrition": "+100%"}, "soldAt": [{"shopId": "shop_kelto_nb", "price": 5}, {"shopId": "shop_kelto_seraphim", "price": 5}, {"shopId": "shop_casaba_a18", "price": 5}]}, {"id": "gear_vestal_water", "name": "Vestal Water", "category": "drink", "categoryLabel": "Getränke", "subType": "Water", "manufacturer": "Vestal", "stats": {"hydration": "+50%"}, "soldAt": [{"shopId": "shop_kelto_everus", "price": 3}, {"shopId": "shop_kelto_seraphim", "price": 3}, {"shopId": "shop_kelto_nb", "price": 3}, {"shopId": "shop_kelto_tressler", "price": 3}, {"shopId": "shop_casaba_a18", "price": 3}, {"shopId": "shop_kelto_checkmate", "price": 4}, {"shopId": "shop_levski_supplies", "price": 4}]}, {"id": "gear_fizz_cola", "name": "FizzZ Soda (Original)", "category": "drink", "categoryLabel": "Getränke", "subType": "Soft Drink", "manufacturer": "FizzZ", "stats": {"hydration": "+35%"}, "soldAt": [{"shopId": "shop_casaba_a18", "price": 4}, {"shopId": "shop_kelto_everus", "price": 4}, {"shopId": "shop_kelto_tressler", "price": 4}]}, {"id": "gear_pips_sparkling", "name": "Pips Sparkling", "category": "drink", "categoryLabel": "Getränke", "subType": "Sparkling Drink", "manufacturer": "Pips", "stats": {"hydration": "+40%"}, "soldAt": [{"shopId": "shop_kelto_nb", "price": 5}, {"shopId": "shop_kelto_seraphim", "price": 5}, {"shopId": "shop_casaba_a18", "price": 5}]}, {"id": "gear_double_dog", "name": "Double Dog", "category": "food", "categoryLabel": "Essen", "subType": "Hot Dog", "manufacturer": "Hot Dog Stand", "stats": {"nutrition": "+45%"}, "soldAt": [{"shopId": "shop_kelto_everus", "price": 8}, {"shopId": "shop_kelto_seraphim", "price": 8}, {"shopId": "shop_kelto_tressler", "price": 8}, {"shopId": "shop_casaba_a18", "price": 8}, {"shopId": "shop_kelto_checkmate", "price": 10}]}, {"id": "gear_torpedo_burrito", "name": "Torpedo Burrito", "category": "food", "categoryLabel": "Essen", "subType": "Burrito", "manufacturer": "Torpedo Burrito", "stats": {"nutrition": "+60%"}, "soldAt": [{"shopId": "shop_casaba_a18", "price": 9}, {"shopId": "shop_kelto_everus", "price": 9}, {"shopId": "shop_kelto_nb", "price": 9}, {"shopId": "shop_kelto_tressler", "price": 9}]}, {"id": "gear_mre_ration", "name": "MRE Military Ration Pack", "category": "food", "categoryLabel": "Essen", "subType": "Ration", "manufacturer": "UEE Supply", "stats": {"nutrition": "+80%", "hydration": "+25%"}, "soldAt": [{"shopId": "shop_kelto_everus", "price": 15}, {"shopId": "shop_kelto_tressler", "price": 15}, {"shopId": "shop_kelto_checkmate", "price": 18}, {"shopId": "shop_levski_supplies", "price": 16}]}, {"id": "gear_whammers_burger", "name": "Whammers Classic Burger", "category": "food", "categoryLabel": "Essen", "subType": "Burger", "manufacturer": "Whammers", "stats": {"nutrition": "+65%"}, "soldAt": [{"shopId": "shop_kelto_nb", "price": 12}, {"shopId": "shop_kelto_seraphim", "price": 12}, {"shopId": "shop_kelto_tressler", "price": 12}]}, {"id": "gear_nutrition_bar", "name": "Protein Nutrition Bar", "category": "food", "categoryLabel": "Essen", "subType": "Snack / Bar", "manufacturer": "Kel-To", "stats": {"nutrition": "+30%"}, "soldAt": [{"shopId": "shop_kelto_everus", "price": 4}, {"shopId": "shop_kelto_seraphim", "price": 4}, {"shopId": "shop_kelto_nb", "price": 4}, {"shopId": "shop_kelto_tressler", "price": 4}, {"shopId": "shop_casaba_a18", "price": 4}, {"shopId": "shop_kelto_checkmate", "price": 5}]}];

const OM_DIRS = [
  { key: 'omNorth', vec: [0, 1, 0] },
  { key: 'omSouth', vec: [0, -1, 0] },
  { key: 'omEq0', vec: [1, 0, 0] },
  { key: 'omEq180', vec: [-1, 0, 0] },
  { key: 'omEqP90', vec: [0, 0, 1] },
  { key: 'omEqM90', vec: [0, 0, -1] }
];

const DE_COLLATOR = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
export function isPlaceholderName(name) {
  const s = String(name || '').trim();
  if (!s) return true;
  return /\b(placeholder|uninitialized|unintitialized)\b|<\s*placeholder\s*>|\[\s*placeholder\s*\]/i.test(s);
}

export function sortByName(arr, getter = x => x?.name || x?.title || '') {
  return [...(arr || [])].sort((a, b) => DE_COLLATOR.compare(String(getter(a) || ''), String(getter(b) || '')));
}

export class StarmapStore {
  constructor() {
    this.listeners = new Set();
    this.world = null;
    this.dataSource = 'Initialisiere…';
    this.customImages = {};
    this.index = {
      systems: new Map(),
      bodies: new Map(),
      locations: new Map(),
      shops: new Map(),
      components: new Map(),
      shipWeapons: new Map(),
      fpsWeapons: new Map(),
      ships: new Map(),
      commodities: new Map(),
      ores: new Map(),
      blueprints: new Map(),
      gear: new Map(),
      locationsByBody: new Map(),
      shopsByLocation: new Map()
    };

    this.state = {
      viewMode: 'stanton',       // 'galaxy' | 'stanton' | 'pyro' | 'nyx' | 'globe'
      activeSystemId: 'stanton',
      globeBodyId: null,
      finderMode: 'locations',   // 'locations' | 'components' | 'shipWeapons' | 'fpsWeapons' | 'ships' | 'commodities' | 'mining'
      systemFilter: 'all',
      amenities: new Set(),
      caveFilter: 'all',         // 'all' | 'none' | 'ship' | 'vehicle' | 'foot'
      compCatFilter: 'all',      // 'all' | 'quantum_drive' | 'shield' | 'power_plant' | 'cooler'
      sizeFilter: 'all',         // 'all' | '1' | '2' | '3' | '4' | '5'
      swDamageFilter: 'all',     // 'all' | 'laser' | 'ballistic' | 'distortion' | 'missile'
      fpsClassFilter: 'all',     // 'all' | 'assault_rifle' | 'smg' | 'lmg' | 'sniper' | 'shotgun' | 'pistol' | 'heavy'
      bpCatFilter: 'all',        // 'all' | 'fps_weapon' | 'armor' | 'ship_weapon' | 'component' | 'utility' | 'other'
      bpUnlockFilter: 'all',     // 'all' | 'default' | 'unlockable'
      gearCatFilter: 'all',      // 'all' | 'medical' | 'tool' | 'food' | 'drink' | 'storage'
      query: '',
      layers: {
        grid: true,
        orbits: true,
        labels: true,
        om: true
      },
      selected: null,            // { kind, id }
      highlight: null,           // { title, subtitle, targetBodyIds: Map, targetLocIds: Map }
      route: {
        startLocId: 'loc_orison',
        endLocId: 'loc_area18',
        shipId: 'ship_cutlass_black',
        commodityId: ''
      },
      tradeCalc: {
        scu: '',
        maxBuy: '',
        targetProfit: ''
      }
    };

    // Inspector Back-Navigation (History Stack + Item Origin Anchor)
    this.inspectorHistory = [];
    this.inspectorOrigin = null;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(reason = 'change') {
    for (const fn of this.listeners) fn(this, reason);
  }

  // --- Boot & Persistence (Web-First mit automatischer Nacht-Sync-Erkennung) ---
  async loadInitialData() {
    await this._loadCustomImages();
    const cached = await this._idbGet(IDB_KEY).catch(() => null);
    const cachedData = (cached && cached.data && Array.isArray(cached.data.systems)) ? cached.data : null;
    const cachedTs = Date.parse(cachedData?.meta?.generatedAt || '') || 0;
    const isManualCache = Boolean(cached?.isManualImport);

    // 1. Im Web-Betrieb (GitHub Pages / eigene Domain): zuerst aktuelle Server-world.json pruefen
    const isHttp = typeof location !== 'undefined' && (location.protocol === 'http:' || location.protocol === 'https:');
    if (isHttp) {
      for (const url of ['./data/world.json', './world.json']) {
        try {
          const res = await fetch(url, { cache: 'no-cache' });
          if (res.ok) {
            const serverJson = await res.json();
            const serverTs = Date.parse(serverJson?.meta?.generatedAt || '') || 0;
            // Manuell importierten Snapshot nur behalten, wenn er neuer ist als der Server-Stand
            if (cachedData && isManualCache && cachedTs > serverTs) {
              this.setWorldData(cachedData, `Manueller Cache (${cached.sourceName || 'Import'})`, false);
              return;
            }
            // Server-Snapshot nutzen & als Offline-Cache fuer die PWA sichern
            this.setWorldData(serverJson, `Live-Snapshot (${url})`, true, false);
            return;
          }
        } catch (_) {
          // Offline oder Pfad nicht vorhanden -> naechster Pfad / Offline-Cache
        }
      }
    }

    // 2. Gespeicherter Browser-Cache (Offline-Betrieb oder manuell importierte world.json)
    if (cachedData) {
      this.setWorldData(cachedData, `Browser-Cache (${cached.sourceName || 'gespeicherter Snapshot'})`, false);
      return;
    }

    // 3. Embedded Portable Snapshot (wird von build_portable.py gesetzt)
    if (typeof window !== 'undefined' && window.__EMBEDDED_WORLD__ && window.__EMBEDDED_WORLD__.systems) {
      this.setWorldData(window.__EMBEDDED_WORLD__, window.__EMBEDDED_WORLD_SOURCE__ || 'Portable-Snapshot', false);
      return;
    }

    // 4. Minimaler Notfall-Fallback
    this.setWorldData(FALLBACK_WORLD, 'Minimaler Fallback (world.json nicht gefunden)', false);
  }

  setWorldData(data, sourceLabel = 'Snapshot', persist = true, isManualImport = true) {
    if (!data || !Array.isArray(data.systems) || !Array.isArray(data.bodies) || !Array.isArray(data.locations)) {
      throw new Error('Ungültiges world.json-Schema (systems, bodies oder locations fehlen).');
    }

    // Backwards compatibility with v1.0 snapshots
    data.shipWeapons = Array.isArray(data.shipWeapons) ? data.shipWeapons : [];
    data.fpsWeapons = Array.isArray(data.fpsWeapons) ? data.fpsWeapons : [];
    data.components = Array.isArray(data.components) ? data.components : [];
    data.ships = Array.isArray(data.ships) ? data.ships : [];
    data.commodities = Array.isArray(data.commodities) ? data.commodities : [];
    data.miningOres = Array.isArray(data.miningOres) ? data.miningOres : [];
    data.shops = Array.isArray(data.shops) ? data.shops : [];
    data.blueprints = Array.isArray(data.blueprints) ? data.blueprints : [];
    data.gear = Array.isArray(data.gear) ? data.gear : [];
    if (data.gear.length === 0) {
      this._seedBaselineGear(data);
    }

    this.world = data;
    this.dataSource = sourceLabel;
    this._rebuildIndex();

    if (!this.index.locations.has(this.state.route.startLocId)) {
      this.state.route.startLocId = data.locations[0]?.id || null;
    }
    if (!this.index.locations.has(this.state.route.endLocId)) {
      this.state.route.endLocId = data.locations[1]?.id || data.locations[0]?.id || null;
    }
    if (!this.index.ships.has(this.state.route.shipId)) {
      this.state.route.shipId = data.ships[0]?.id || null;
    }

    if (!this.state.selected) {
      const defSys = this.index.systems.has(this.state.activeSystemId)
        ? this.state.activeSystemId
        : data.systems[0]?.id;
      if (defSys) this.state.selected = { kind: 'system', id: defSys };
      else if (data.bodies.length > 0) this.state.selected = { kind: 'body', id: data.bodies[0].id };
    }

    if (persist) {
      this._idbSet(IDB_KEY, { data, sourceName: sourceLabel, isManualImport: Boolean(isManualImport), savedAt: new Date().toISOString() }).catch(() => {});
    }

    this.emit('world');
  }

  async clearCachedSnapshot() {
    await this._idbDelete(IDB_KEY).catch(() => {});
    await this.loadInitialData();
  }

  exportCleanWorldJson() {
    return JSON.stringify(this.world, (k, v) => (k.startsWith('_') ? undefined : v), 2);
  }

  async _loadCustomImages() {
    const merged = {};
    // 1. Embedded custom-images.json (portable build)
    if (typeof window !== 'undefined' && window.__EMBEDDED_CUSTOM_IMAGES__) {
      Object.assign(merged, window.__EMBEDDED_CUSTOM_IMAGES__.overrides || window.__EMBEDDED_CUSTOM_IMAGES__);
    } else {
      // 2. Relative file data/custom-images.json or custom-images.json
      for (const url of ['./data/custom-images.json', './custom-images.json']) {
        try {
          const res = await fetch(url, { cache: 'no-cache' });
          if (res.ok) {
            const json = await res.json();
            Object.assign(merged, json.overrides || json);
            break;
          }
        } catch (_) {}
      }
    }
    // 3. Browser IndexedDB user edits (highest priority)
    const saved = await this._idbGet(IDB_IMG_KEY).catch(() => null);
    if (saved && typeof saved === 'object') {
      Object.assign(merged, saved);
    }
    // Strip meta keys starting with '_'
    const clean = {};
    for (const [k, v] of Object.entries(merged)) {
      if (!k.startsWith('_') && typeof v === 'string' && v.trim()) clean[k] = v.trim();
    }
    this.customImages = clean;
  }

  getEntityImage(entity) {
    if (!entity || !entity.id) return '';
    return this.customImages[entity.id] || entity.image || '';
  }

  hasCustomImage(id) {
    return Boolean(id && this.customImages[id]);
  }

  setCustomImage(id, src) {
    if (!id) return;
    const val = String(src || '').trim();
    if (!val) delete this.customImages[id];
    else this.customImages[id] = val;
    this._idbSet(IDB_IMG_KEY, this.customImages).catch(() => {});
    this.emit('media');
  }

  removeCustomImage(id) {
    if (!id) return;
    delete this.customImages[id];
    this._idbSet(IDB_IMG_KEY, this.customImages).catch(() => {});
    this.emit('media');
  }

  exportCustomImagesJson() {
    return JSON.stringify({
      _anleitung: "Trage hier eigene Bilder als 'id': 'assets/...' (oder https://-URL) ein. Wird von sync_world.py nicht überschrieben.",
      overrides: this.customImages
    }, null, 2);
  }

  _seedBaselineGear(data) {
    const locById = new Map((data.locations || []).map(l => [l.id, l]));
    const locs = data.locations || [];
    const locHints = {
      loc_lorville: ['lorville'],
      loc_orison: ['orison'],
      loc_area18: ['area18', 'area 18'],
      loc_new_babbage: ['new babbage'],
      loc_everus: ['everus'],
      loc_seraphim: ['seraphim'],
      loc_baijini: ['baijini'],
      loc_tressler: ['tressler'],
      loc_hurl1: ['hur-l1', 'hur l1'],
      loc_checkmate: ['checkmate'],
      loc_orbituary: ['orbituary'],
      loc_levski: ['levski']
    };
    const resolveLocId = origId => {
      if (locById.has(origId)) return origId;
      const hints = locHints[origId] || [];
      for (const h of hints) {
        const hit = locs.find(l => String(l.name || '').toLowerCase().includes(h));
        if (hit) return hit.id;
      }
      return locs[0]?.id || null;
    };

    const shopIds = new Set((data.shops || []).map(s => s.id));
    for (const sh of DEFAULT_GEAR_SHOPS) {
      if (!shopIds.has(sh.id)) {
        const locId = resolveLocId(sh.locationId);
        if (locId) {
          data.shops.push({ ...sh, locationId: locId });
          shopIds.add(sh.id);
        }
      }
    }
    // Remap any missing legacy shopIds in gear soldAt to existing shops when possible
    data.gear = DEFAULT_GEAR_ITEMS.map(item => ({
      ...item,
      stats: item.stats ? { ...item.stats } : {},
      soldAt: (item.soldAt || [])
        .filter(o => shopIds.has(o.shopId))
        .map(o => ({ ...o }))
    }));
  }

  _rebuildIndex() {
    const idx = this.index;
    Object.values(idx).forEach(m => m.clear());
    const w = this.world;

    (w.systems || []).forEach(s => idx.systems.set(s.id, s));
    (w.bodies || []).forEach(b => idx.bodies.set(b.id, b));

    (w.bodies || []).filter(b => !b.parentBodyId).forEach(b => {
      const a = ((b.orbitAngleDeg || 0) * Math.PI) / 180;
      b._pos = [Math.cos(a) * (b.orbitRadiusMkm || 10), 0, Math.sin(a) * (b.orbitRadiusMkm || 10)];
    });
    (w.bodies || []).filter(b => b.parentBodyId).forEach(b => {
      const parent = idx.bodies.get(b.parentBodyId);
      const pPos = parent?._pos || [0, 0, 0];
      const a = ((b.orbitAngleDeg || 0) * Math.PI) / 180;
      b._pos = [
        pPos[0] + Math.cos(a) * (b.orbitRadiusMkm || 2),
        0.35,
        pPos[2] + Math.sin(a) * (b.orbitRadiusMkm || 2)
      ];
    });

    (w.locations || []).forEach(l => {
      idx.locations.set(l.id, l);
      if (l.bodyId) {
        if (!idx.locationsByBody.has(l.bodyId)) idx.locationsByBody.set(l.bodyId, []);
        idx.locationsByBody.get(l.bodyId).push(l);
      }
    });

    (w.shops || []).forEach(s => {
      idx.shops.set(s.id, s);
      if (!idx.shopsByLocation.has(s.locationId)) idx.shopsByLocation.set(s.locationId, []);
      idx.shopsByLocation.get(s.locationId).push(s);
    });

    (w.components || []).forEach(c => idx.components.set(c.id, c));
    (w.shipWeapons || []).forEach(x => idx.shipWeapons.set(x.id, x));
    (w.fpsWeapons || []).forEach(x => idx.fpsWeapons.set(x.id, x));
    (w.ships || []).forEach(s => idx.ships.set(s.id, s));
    (w.commodities || []).forEach(c => idx.commodities.set(c.id, c));
    (w.miningOres || []).forEach(o => idx.ores.set(o.id, o));
    (w.blueprints || []).forEach(bp => idx.blueprints.set(bp.id, bp));
    (w.gear || []).forEach(g => idx.gear.set(g.id, g));

    // Keep per-body locations and per-location shops alphabetically sorted
    for (const [k, list] of idx.locationsByBody.entries()) {
      idx.locationsByBody.set(k, sortByName(list, x => x.name));
    }
    for (const [k, list] of idx.shopsByLocation.entries()) {
      idx.shopsByLocation.set(k, sortByName(list, x => x.name));
    }
  }

  // --- Lookup Helpers ---
  getSystem(id) { return this.index.systems.get(id) || null; }
  getBody(id) { return this.index.bodies.get(id) || null; }
  getLocation(id) { return this.index.locations.get(id) || null; }
  getShop(id) { return this.index.shops.get(id) || null; }
  getComponent(id) { return this.index.components.get(id) || null; }
  getShipWeapon(id) { return this.index.shipWeapons.get(id) || null; }
  getFpsWeapon(id) { return this.index.fpsWeapons.get(id) || null; }
  getShip(id) { return this.index.ships.get(id) || null; }
  getCommodity(id) { return this.index.commodities.get(id) || null; }
  getOre(id) { return this.index.ores.get(id) || null; }
  getBlueprint(id) { return this.index.blueprints.get(id) || null; }
  getGear(id) { return this.index.gear.get(id) || null; }

  getEntityLabel(kind, id) {
    if (!kind || !id) return '';
    if (kind === 'system') return this.getSystem(id)?.name || id;
    if (kind === 'body') return this.getBody(id)?.name || id;
    if (kind === 'location') return this.getLocation(id)?.name || id;
    if (kind === 'component') return this.getComponent(id)?.name || id;
    if (kind === 'shipWeapon') return this.getShipWeapon(id)?.name || id;
    if (kind === 'fpsWeapon') return this.getFpsWeapon(id)?.name || id;
    if (kind === 'ship') return this.getShip(id)?.name || id;
    if (kind === 'commodity') return this.getCommodity(id)?.name || id;
    if (kind === 'ore') return this.getOre(id)?.name || id;
    if (kind === 'blueprint') return this.getBlueprint(id)?.name || id;
    if (kind === 'gear') return this.getGear(id)?.name || id;
    return id;
  }

  _pushInspectorHistory(nextKind, nextId) {
    const cur = this.state.selected;
    if (!cur || (cur.kind === nextKind && cur.id === nextId)) return;
    const last = this.inspectorHistory[this.inspectorHistory.length - 1];
    if (last && last.kind === cur.kind && last.id === cur.id) return;
    this.inspectorHistory.push({
      kind: cur.kind,
      id: cur.id,
      viewMode: this.state.viewMode,
      activeSystemId: this.state.activeSystemId,
      globeBodyId: this.state.globeBodyId
    });
    if (this.inspectorHistory.length > 30) this.inspectorHistory.shift();
  }

  isOriginItemKind(kind) {
    return ['commodity', 'ore', 'blueprint', 'component', 'shipWeapon', 'fpsWeapon', 'ship', 'gear'].includes(kind);
  }

  clearNavigation(clearOrigin = true) {
    this.inspectorHistory = [];
    if (clearOrigin) this.inspectorOrigin = null;
  }

  getInspectorBackState() {
    const sel = this.state.selected;
    while (this.inspectorHistory.length) {
      const top = this.inspectorHistory[this.inspectorHistory.length - 1];
      if (sel && top.kind === sel.kind && top.id === sel.id) {
        this.inspectorHistory.pop();
      } else {
        break;
      }
    }
    const lastRaw = this.inspectorHistory.length ? this.inspectorHistory[this.inspectorHistory.length - 1] : null;
    const prev = lastRaw
      ? { ...lastRaw, label: this.getEntityLabel(lastRaw.kind, lastRaw.id) }
      : null;
    return { prev };
  }

  goBackStep() {
    if (!this.inspectorHistory.length) return null;
    const prev = this.inspectorHistory.pop();
    if (!prev) return null;

    if (this.isOriginItemKind(prev.kind)) {
      this.highlightItem(prev.kind, prev.id, { recordHistory: false, setOrigin: false });
    } else {
      if (prev.viewMode === 'globe' && prev.globeBodyId) {
        this.state.viewMode = 'globe';
        this.state.globeBodyId = prev.globeBodyId;
        this.state.activeSystemId = prev.activeSystemId || this.state.activeSystemId;
      } else if (prev.viewMode) {
        this.state.viewMode = prev.viewMode;
        if (prev.viewMode !== 'galaxy') {
          this.state.activeSystemId = prev.activeSystemId || prev.viewMode;
          this.state.globeBodyId = null;
        }
      }
      this.state.selected = { kind: prev.kind, id: prev.id };
      this.emit('view');
    }
    return prev;
  }


  getBodyLocations(bodyId) { return (this.index.locationsByBody.get(bodyId) || []).filter(l => !isPlaceholderName(l.name)); }
  getLocationShops(locId) { return this.index.shopsByLocation.get(locId) || []; }

  getShopInventory(shopId) {
    const pick = (arr, kind, kindLabel) => sortByName(
      (arr || [])
        .filter(item => !isPlaceholderName(item.name))
        .map(item => {
          const offer = (item.soldAt || []).find(o => o.shopId === shopId);
          return offer ? { ...item, price: offer.price, _kind: kind, _kindLabel: kindLabel } : null;
        })
        .filter(Boolean),
      x => x.name
    );

    const components = pick(this.world?.components, 'component', t('kindPartShort'));
    const shipWeapons = pick(this.world?.shipWeapons, 'shipWeapon', t('kindShipWeaponShort'));
    const fpsWeapons = pick(this.world?.fpsWeapons, 'fpsWeapon', t('kindFpsWeaponShort'));
    const ships = pick(this.world?.ships, 'ship', t('kindShipShort'));
    const gear = pick(this.world?.gear, 'gear', t('kindGearShort'));
    const all = sortByName([...components, ...shipWeapons, ...fpsWeapons, ...ships, ...gear], x => x.name);

    return { components, shipWeapons, fpsWeapons, ships, gear, all };
  }

  getLocationCommodities(locId) {
    const rows = [];
    for (const c of (this.world?.commodities || [])) {
      if (isPlaceholderName(c.name)) continue;
      const m = (c.markets || []).find(x => x.locationId === locId);
      if (m && (m.buy || m.sell)) {
        rows.push({
          id: c.id,
          name: c.name,
          category: c.category || 'Commodity',
          illegal: Boolean(c.illegal),
          buy: m.buy || null,
          sell: m.sell || null
        });
      }
    }
    return sortByName(rows, x => x.name);
  }

  getLocationSystemPos(loc) {
    if (!loc) return [0, 0, 0];
    if (Array.isArray(loc.orbitPos)) return loc.orbitPos;
    const body = this.getBody(loc.bodyId);
    return body?._pos || [0, 0, 0];
  }

  // --- State Mutators ---
  setViewMode(mode, opts = {}) {
    this.state.viewMode = mode;
    if (mode !== 'galaxy' && mode !== 'globe') {
      this.state.activeSystemId = mode;
      this.state.globeBodyId = null;
      if (opts.selectSystem !== false && this.index.systems.has(mode)) {
        if (opts.recordHistory !== false) this._pushInspectorHistory('system', mode);
        this.state.selected = { kind: 'system', id: mode };
      }
    }
    this.emit('view');
  }

  enterGlobeMode(bodyId, opts = {}) {
    const body = this.getBody(bodyId);
    if (!body) return;
    if (opts.recordHistory !== false) this._pushInspectorHistory('body', bodyId);
    this.state.viewMode = 'globe';
    this.state.globeBodyId = bodyId;
    this.state.activeSystemId = body.systemId;
    this.state.selected = { kind: 'body', id: bodyId };
    this.emit('view');
  }

  exitGlobeMode() {
    this.setViewMode(this.state.activeSystemId || 'stanton', { selectSystem: true });
  }

  select(kind, id, opts = {}) {
    if (!id) return;
    if (opts.recordHistory !== false) this._pushInspectorHistory(kind, id);
    this.state.selected = { kind, id };
    this.emit('select');
  }

  setFinderMode(mode) {
    this.state.finderMode = mode;
    this.state.sizeFilter = 'all';
    this.emit('filter');
  }

  setSystemFilter(sys) { this.state.systemFilter = sys; this.emit('filter'); }
  setCaveFilter(val) { this.state.caveFilter = val; this.emit('filter'); }
  setCompCatFilter(val) { this.state.compCatFilter = val; this.emit('filter'); }
  setSizeFilter(val) { this.state.sizeFilter = val; this.emit('filter'); }
  setSwDamageFilter(val) { this.state.swDamageFilter = val; this.emit('filter'); }
  setFpsClassFilter(val) { this.state.fpsClassFilter = val; this.emit('filter'); }
  setBpCatFilter(val) { this.state.bpCatFilter = val; this.emit('filter'); }
  setBpUnlockFilter(val) { this.state.bpUnlockFilter = val; this.emit('filter'); }
  setGearCatFilter(val) { this.state.gearCatFilter = val; this.emit('filter'); }

  toggleAmenity(am) {
    if (this.state.amenities.has(am)) this.state.amenities.delete(am);
    else this.state.amenities.add(am);
    this.emit('filter');
  }

  setQuery(q) { this.state.query = String(q || '').trim().toLowerCase(); this.emit('filter'); }
  setLayer(key, enabled) { this.state.layers[key] = Boolean(enabled); this.emit('layer'); }

  resetFilters() {
    this.state.query = '';
    this.state.systemFilter = 'all';
    this.state.amenities.clear();
    this.state.caveFilter = 'all';
    this.state.compCatFilter = 'all';
    this.state.sizeFilter = 'all';
    this.state.swDamageFilter = 'all';
    this.state.fpsClassFilter = 'all';
    this.state.bpCatFilter = 'all';
    this.state.bpUnlockFilter = 'all';
    this.state.gearCatFilter = 'all';
    this.state.highlight = null;
    this.inspectorOrigin = null;
    this.emit('filter');
  }

  clearHighlight() {
    this.state.highlight = null;
    this.inspectorOrigin = null;
    this.emit('highlight');
  }

  // --- Filtering & Smart Pass-Through ---
  matchesLocationFilter(loc) {
    if (!loc || isPlaceholderName(loc.name)) return false;
    const { systemFilter, amenities, caveFilter, query } = this.state;
    if (systemFilter !== 'all' && loc.systemId !== systemFilter) return false;

    if (loc.category === 'cave') {
      if (caveFilter === 'none') return false;
      if (caveFilter !== 'all' && loc.caveType !== caveFilter) return false;
    }

    for (const am of amenities) {
      if (am === 'bunker' && loc.category !== 'bunker') return false;
      else if (am === 'cave' && loc.category !== 'cave') return false;
      else if (am !== 'bunker' && am !== 'cave' && !(loc.amenities || []).includes(am)) return false;
    }

    if (query && this.state.finderMode === 'locations') {
      const bodyName = this.getBody(loc.bodyId)?.name || '';
      const hay = `${loc.name} ${loc.category} ${loc.systemId} ${bodyName} ${(loc.amenities || []).join(' ')}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  }

  _itemMatchesSystem(soldAt) {
    if (this.state.systemFilter === 'all') return true;
    return (soldAt || []).some(o => {
      const shop = this.getShop(o.shopId);
      const loc = shop ? this.getLocation(shop.locationId) : null;
      return loc && loc.systemId === this.state.systemFilter;
    });
  }

  getFilteredLocations() {
    return (this.world?.locations || []).filter(l => this.matchesLocationFilter(l));
  }

  getGlobeVisibleLocations(bodyId) {
    return this.getBodyLocations(bodyId).filter(l => l.surface && this.matchesLocationFilter(l));
  }

  hasActiveLocationFilter() {
    return (
      this.state.amenities.size > 0 ||
      this.state.caveFilter !== 'all' ||
      (this.state.finderMode === 'locations' && this.state.query.length > 0)
    );
  }

  getBodyMatchCounts() {
    const counts = new Map();
    if (!this.hasActiveLocationFilter()) return counts;
    for (const loc of this.getFilteredLocations()) {
      if (loc.bodyId) counts.set(loc.bodyId, (counts.get(loc.bodyId) || 0) + 1);
    }
    return counts;
  }

  getFinderResults() {
    if (!this.world) return [];
    const { finderMode, query, compCatFilter, sizeFilter, swDamageFilter, fpsClassFilter, bpCatFilter, bpUnlockFilter, gearCatFilter } = this.state;
    let results = [];

    if (finderMode === 'locations') {
      results = this.getFilteredLocations().map(l => ({
        kind: 'location',
        id: l.id,
        title: l.name,
        sub: `${l.systemId.toUpperCase()} • ${l.category.toUpperCase()}${l.bodyId ? ' • ' + (this.getBody(l.bodyId)?.name || '') : ''}`
      }));
    } else if (finderMode === 'components') {
      results = (this.world.components || [])
        .filter(c => {
          if (isPlaceholderName(c.name)) return false;
          if (compCatFilter !== 'all' && c.category !== compCatFilter) return false;
          if (sizeFilter !== 'all' && String(c.size) !== sizeFilter) return false;
          if (!this._itemMatchesSystem(c.soldAt)) return false;
          return !query || `${c.name} ${c.category} ${c.class} s${c.size} grade ${c.grade} ${c.manufacturer}`.toLowerCase().includes(query);
        })
        .map(c => ({
          kind: 'component',
          id: c.id,
          title: `${c.name} (S${c.size} · Grade ${c.grade})`,
          sortKey: c.name,
          sub: `${c.category.replace('_', ' ')} • ${c.class} • ${t('vendorsCount', { n: (c.soldAt || []).length })}`
        }));
    } else if (finderMode === 'shipWeapons') {
      results = (this.world.shipWeapons || [])
        .filter(w => {
          if (isPlaceholderName(w.name)) return false;
          if (swDamageFilter !== 'all' && w.damageClass !== swDamageFilter) return false;
          if (sizeFilter !== 'all' && String(w.size) !== sizeFilter) return false;
          if (!this._itemMatchesSystem(w.soldAt)) return false;
          return !query || `${w.name} ${w.weaponType} ${w.damageClass} s${w.size} ${w.manufacturer}`.toLowerCase().includes(query);
        })
        .map(w => ({
          kind: 'shipWeapon',
          id: w.id,
          title: `${w.name} (S${w.size})`,
          sortKey: w.name,
          sub: `${w.weaponType}${w.stats?.dps ? ` • ${fmtNum(w.stats.dps)} DPS` : ''} • ${t('vendorsCount', { n: (w.soldAt || []).length })}`
        }));
    } else if (finderMode === 'fpsWeapons') {
      results = (this.world.fpsWeapons || [])
        .filter(w => {
          if (isPlaceholderName(w.name)) return false;
          if (fpsClassFilter !== 'all' && w.weaponClass !== fpsClassFilter) return false;
          if (!this._itemMatchesSystem(w.soldAt)) return false;
          return !query || `${w.name} ${w.classLabel} ${w.weaponClass} ${w.damageType} ${w.manufacturer}`.toLowerCase().includes(query);
        })
        .map(w => ({
          kind: 'fpsWeapon',
          id: w.id,
          title: w.name,
          sub: `${translateValue(w.classLabel)}${w.stats?.dps ? ` • ${fmtNum(w.stats.dps)} DPS` : ''} • ${w.damageType} • ${t('vendorsCount', { n: (w.soldAt || []).length })}`
        }));
    } else if (finderMode === 'ships') {
      results = (this.world.ships || [])
        .filter(s => {
          if (isPlaceholderName(s.name)) return false;
          if (!this._itemMatchesSystem(s.soldAt)) return false;
          return !query || `${s.name} ${s.manufacturer} ${s.role} ${s.size}`.toLowerCase().includes(query);
        })
        .map(s => ({
          kind: 'ship',
          id: s.id,
          title: s.name,
          sub: `${s.manufacturer} • ${s.cargoScu} SCU • QD S${s.qdSize}`
        }));
    } else if (finderMode === 'commodities') {
      results = (this.world.commodities || [])
        .filter(c => !isPlaceholderName(c.name) && (!query || `${c.name} ${c.category}`.toLowerCase().includes(query)))
        .map(c => ({
          kind: 'commodity',
          id: c.id,
          title: c.name,
          sub: `${c.category} • Ø K ${fmtNum(c.avgBuy)} / V ${fmtNum(c.avgSell)} aUEC`
        }));
    } else if (finderMode === 'mining') {
      results = (this.world.miningOres || [])
        .filter(o => !isPlaceholderName(o.name) && (!query || `${o.name} ${o.method} ${o.instability}`.toLowerCase().includes(query)))
        .map(o => ({
          kind: 'ore',
          id: o.id,
          title: o.name,
          sub: `${translateValue(o.method)} • ~${fmtNum(o.valuePerScu)} aUEC/SCU • ${t('lblInstability', { val: translateValue(o.instability) })}`
        }));
    } else if (finderMode === 'gear') {
      results = (this.world.gear || [])
        .filter(g => {
          if (isPlaceholderName(g.name)) return false;
          if (gearCatFilter !== 'all' && g.category !== gearCatFilter) return false;
          if (!this._itemMatchesSystem(g.soldAt)) return false;
          return !query || `${g.name} ${g.categoryLabel || ''} ${g.category || ''} ${g.subType || ''} ${g.manufacturer || ''}`.toLowerCase().includes(query);
        })
        .map(g => {
          const prices = (g.soldAt || []).map(o => o.price).filter(p => p > 0);
          const minP = prices.length ? Math.min(...prices) : null;
          const catTxt = translateValue(g.categoryLabel || g.category || 'Gear');
          return {
            kind: 'gear',
            id: g.id,
            title: g.name,
            sub: `${catTxt}${minP != null ? ` • ab ${fmtNum(minP)} aUEC` : ''} • ${t('vendorsCount', { n: (g.soldAt || []).length })}`
          };
        });
    } else if (finderMode === 'blueprints') {
      results = (this.world.blueprints || [])
        .filter(bp => {
          if (isPlaceholderName(bp.name)) return false;
          if (bpCatFilter !== 'all' && bp.category !== bpCatFilter) return false;
          if (bpUnlockFilter === 'default' && !bp.isDefault) return false;
          if (bpUnlockFilter === 'unlockable' && bp.isDefault) return false;
          if (!query) return true;
          const ingText = (bp.ingredients || []).map(x => x.name).join(' ');
          return `${bp.name} ${bp.categoryLabel || ''} ${bp.category || ''} ${bp.manufacturer || ''} ${bp.unlockSource || ''} ${ingText}`.toLowerCase().includes(query);
        })
        .map(bp => {
          const ingCount = (bp.ingredients || []).length;
          const unlockTag = bp.isDefault ? t('bpDefault') : t('bpUnlockable');
          return {
            kind: 'blueprint',
            id: bp.id,
            title: bp.name,
            sub: `${translateValue(bp.categoryLabel || 'Blueprint')} • ${unlockTag}${bp.craftTimeSec ? ` • ${fmtDuration(bp.craftTimeSec)}` : ''}${ingCount ? ` • ${ingCount} Mat.` : ''}`
          };
        });
    }

    return sortByName(results, r => r.sortKey || r.title);
  }

  // --- Highlight Actions ---
  _highlightOffers(soldAt, formatPrice) {
    const bodyMap = new Map();
    const locMap = new Map();
    (soldAt || []).forEach(o => {
      const shop = this.getShop(o.shopId);
      const loc = shop ? this.getLocation(shop.locationId) : null;
      if (!loc) return;
      const tag = formatPrice(o.price);
      locMap.set(loc.id, tag);
      if (loc.bodyId && !bodyMap.has(loc.bodyId)) bodyMap.set(loc.bodyId, tag);
    });
    return { bodyMap, locMap };
  }

  highlightItem(kind, id, opts = {}) {
    if (opts.resetNav) this.inspectorHistory = [];
    else if (opts.recordHistory !== false) this._pushInspectorHistory(kind, id);
    if (opts.setOrigin !== false && this.isOriginItemKind(kind)) {
      this.inspectorOrigin = { kind, id };
    }
    if (kind === 'component') {
      const c = this.getComponent(id);
      if (!c) return;
      const { bodyMap, locMap } = this._highlightOffers(c.soldAt, p => `${fmtNum(p)} aUEC`);
      this.state.highlight = {
        title: `${c.name} (S${c.size} · Grade ${c.grade} ${c.class})`,
        subtitle: t('hlAvailableAt', { n: (c.soldAt || []).length }),
        targetBodyIds: bodyMap,
        targetLocIds: locMap
      };
      this.state.selected = { kind: 'component', id };
    } else if (kind === 'shipWeapon') {
      const w = this.getShipWeapon(id);
      if (!w) return;
      const { bodyMap, locMap } = this._highlightOffers(w.soldAt, p => `${fmtNum(p)} aUEC`);
      this.state.highlight = {
        title: `${w.name} (S${w.size} ${w.weaponType})`,
        subtitle: t('hlShipWeapon', { n: (w.soldAt || []).length }),
        targetBodyIds: bodyMap,
        targetLocIds: locMap
      };
      this.state.selected = { kind: 'shipWeapon', id };
    } else if (kind === 'fpsWeapon') {
      const w = this.getFpsWeapon(id);
      if (!w) return;
      const { bodyMap, locMap } = this._highlightOffers(w.soldAt, p => `${fmtNum(p)} aUEC`);
      this.state.highlight = {
        title: `${w.name} (${w.classLabel})`,
        subtitle: t('hlFpsWeapon', { dmg: w.damageType, n: (w.soldAt || []).length }),
        targetBodyIds: bodyMap,
        targetLocIds: locMap
      };
      this.state.selected = { kind: 'fpsWeapon', id };
    } else if (kind === 'ship') {
      const s = this.getShip(id);
      if (!s) return;
      const { bodyMap, locMap } = this._highlightOffers(s.soldAt, p => `${fmtNum(p / 1e6, 2)}M aUEC`);
      this.state.highlight = {
        title: s.name,
        subtitle: `${s.manufacturer} • ${s.cargoScu} SCU • ${t('vendorsCount', { n: (s.soldAt || []).length })}`,
        targetBodyIds: bodyMap,
        targetLocIds: locMap
      };
      this.state.selected = { kind: 'ship', id };
    } else if (kind === 'commodity') {
      const c = this.getCommodity(id);
      if (!c) return;
      const bodyMap = new Map(), locMap = new Map();
      (c.markets || []).forEach(m => {
        const loc = this.getLocation(m.locationId);
        if (!loc) return;
        const tag = m.buy && m.sell
          ? `K ${fmtNum(m.buy)} / V ${fmtNum(m.sell)}`
          : (m.buy ? `K: ${fmtNum(m.buy)}` : `V: ${fmtNum(m.sell)}`);
        locMap.set(loc.id, tag);
        if (loc.bodyId) bodyMap.set(loc.bodyId, tag);
      });
      this.state.highlight = {
        title: c.name,
        subtitle: t('hlMarkets', { n: (c.markets || []).length }),
        targetBodyIds: bodyMap,
        targetLocIds: locMap
      };
      this.state.selected = { kind: 'commodity', id };
    } else if (kind === 'ore') {
      const ore = this.getOre(id);
      if (!ore) return;
      const bodyMap = new Map();
      (this.world?.bodies || []).forEach(b => {
        const hit = (b.mining || []).find(m => m.oreId === id);
        if (hit) bodyMap.set(b.id, `${ore.name} ${hit.density}%`);
      });
      this.state.highlight = {
        title: `Mining: ${ore.name}`,
        subtitle: t('hlMiningSpots', { method: translateValue(ore.method), val: fmtNum(ore.valuePerScu), n: bodyMap.size }),
        targetBodyIds: bodyMap,
        targetLocIds: new Map()
      };
      this.state.selected = { kind: 'ore', id };
    } else if (kind === 'gear') {
      const g = this.getGear(id);
      if (!g) return;
      const { bodyMap, locMap } = this._highlightOffers(g.soldAt, p => `${fmtNum(p)} aUEC`);
      this.state.highlight = {
        title: g.name,
        subtitle: t('hlGearVendors', { cat: translateValue(g.categoryLabel || g.subType || 'Gear'), n: (g.soldAt || []).length }),
        targetBodyIds: bodyMap,
        targetLocIds: locMap
      };
      this.state.selected = { kind: 'gear', id };
    } else if (kind === 'blueprint') {
      const bp = this.getBlueprint(id);
      if (!bp) return;
      const bodyMap = new Map();
      const locMap = new Map();
      const matchedOres = [];
      (bp.ingredients || []).forEach(ing => {
        const normName = String(ing.name || '').toLowerCase();
        const ore = (ing.resourceKind === 'ore' && ing.resourceId)
          ? this.getOre(ing.resourceId)
          : (this.world?.miningOres || []).find(o => o.name.toLowerCase() === normName);
        if (ore) {
          matchedOres.push(ore.name);
          (this.world?.bodies || []).forEach(b => {
            const hit = (b.mining || []).find(m => m.oreId === ore.id);
            if (hit && !bodyMap.has(b.id)) bodyMap.set(b.id, `${ore.name} ${hit.density}%`);
          });
        }
        const cmd = (ing.resourceKind === 'commodity' && ing.resourceId)
          ? this.getCommodity(ing.resourceId)
          : (this.world?.commodities || []).find(c => c.name.toLowerCase() === normName);
        if (cmd) {
          (cmd.markets || []).filter(m => m.buy > 0).forEach(m => {
            const loc = this.getLocation(m.locationId);
            if (loc && !locMap.has(loc.id)) locMap.set(loc.id, `K: ${fmtNum(m.buy)}`);
          });
        }
      });
      this.state.highlight = {
        title: `Blueprint: ${bp.name}`,
        subtitle: matchedOres.length
          ? t('hlBpResources', { ores: [...new Set(matchedOres)].join(', '), n: bodyMap.size })
          : `${translateValue(bp.categoryLabel || 'Blueprint')} • ${translateValue(bp.unlockSource || '')}`,
        targetBodyIds: bodyMap,
        targetLocIds: locMap
      };
      this.state.selected = { kind: 'blueprint', id };
    }

    this.emit('highlight');
  }

  // --- Routing ---
  setRoute(patch) {
    this.state.route = { ...this.state.route, ...patch };
    this.emit('route');
  }


  setTradeCalc(patch) {
    this.state.tradeCalc = { ...this.state.tradeCalc, ...patch };
    this.emit('route');
  }

  resetTradeCalc() {
    this.state.tradeCalc = { scu: '', maxBuy: '', targetProfit: '' };
    this.emit('route');
  }

  getEffectiveCargoScu(ship = null) {
    const s = ship || this.getShip(this.state.route.shipId) || this.world?.ships?.[0] || { cargoScu: 46 };
    const customScu = parseFloat(this.state.tradeCalc?.scu);
    if (!Number.isNaN(customScu) && customScu > 0) return customScu;
    return s.cargoScu || 0;
  }

  computeTradeCalculator() {
    const tc = this.state.tradeCalc || {};
    const ship = this.getShip(this.state.route.shipId) || this.world?.ships?.[0] || { name: 'Standard', cargoScu: 46, qdSize: 2 };
    const shipCap = ship.cargoScu || 0;
    const rawScu = parseFloat(tc.scu);
    const hasCustomScu = !Number.isNaN(rawScu) && rawScu > 0;
    const scu = hasCustomScu ? rawScu : shipCap;

    const rawMaxBuy = parseFloat(tc.maxBuy);
    const maxBuy = (!Number.isNaN(rawMaxBuy) && rawMaxBuy > 0) ? rawMaxBuy : null;

    const rawTarget = parseFloat(tc.targetProfit);
    const targetProfit = (!Number.isNaN(rawTarget) && rawTarget > 0) ? rawTarget : null;

    const cmd = this.state.route.commodityId ? this.getCommodity(this.state.route.commodityId) : null;
    const startLoc = this.getLocation(this.state.route.startLocId);
    const endLoc = this.getLocation(this.state.route.endLocId);

    const hasAnyInput = hasCustomScu || maxBuy != null || targetProfit != null;

    let refBuyPrice = null;
    let refBuySource = null;
    if (maxBuy != null) {
      refBuyPrice = maxBuy;
      refBuySource = 'manual';
    } else if (cmd) {
      const mA = startLoc ? (cmd.markets || []).find(m => m.locationId === startLoc.id && m.buy > 0) : null;
      if (mA) {
        refBuyPrice = mA.buy;
        refBuySource = 'startA';
      } else if (cmd.avgBuy > 0) {
        refBuyPrice = cmd.avgBuy;
        refBuySource = 'avg';
      }
    }

    const investment = (scu > 0 && refBuyPrice != null) ? Math.round(scu * refBuyPrice) : null;
    const profitPerScuNeeded = (scu > 0 && targetProfit != null) ? (targetProfit / scu) : null;
    const minSellPerScu = (refBuyPrice != null && profitPerScuNeeded != null) ? Math.ceil(refBuyPrice + profitPerScuNeeded) : null;
    const targetRevenue = (investment != null && targetProfit != null) ? Math.round(investment + targetProfit) : null;
    const targetRoiPct = (investment > 0 && targetProfit != null) ? (targetProfit / investment) * 100 : null;
    const exceedsShip = shipCap > 0 && scu > shipCap;

    // Evaluate route A -> B for selected commodity with custom SCU & price
    let routeCheck = null;
    let buyMatches = [];
    let sellMatches = [];
    let suggestions = [];

    if (cmd) {
      const mA = startLoc ? (cmd.markets || []).find(m => m.locationId === startLoc.id) : null;
      const mB = endLoc ? (cmd.markets || []).find(m => m.locationId === endLoc.id) : null;
      const effBuy = maxBuy != null ? maxBuy : (mA?.buy || null);
      if (effBuy && mB?.sell && scu > 0) {
        const actualProfit = Math.round((mB.sell - effBuy) * scu);
        routeCheck = {
          buyPrice: effBuy,
          sellPrice: mB.sell,
          actualProfit,
          hitsTarget: targetProfit != null ? actualProfit >= targetProfit : actualProfit > 0,
          diff: targetProfit != null ? (targetProfit - actualProfit) : 0
        };
      }

      if (maxBuy != null) {
        buyMatches = (cmd.markets || [])
          .filter(m => m.buy > 0 && m.buy <= maxBuy)
          .map(m => ({ location: this.getLocation(m.locationId), locationId: m.locationId, price: m.buy }))
          .filter(x => x.location)
          .sort((a, b) => a.price - b.price)
          .slice(0, 4);
      }
      if (minSellPerScu != null) {
        sellMatches = (cmd.markets || [])
          .filter(m => m.sell > 0 && m.sell >= minSellPerScu)
          .map(m => ({
            location: this.getLocation(m.locationId),
            locationId: m.locationId,
            price: m.sell,
            profit: Math.round((m.sell - refBuyPrice) * scu)
          }))
          .filter(x => x.location)
          .sort((a, b) => b.price - a.price)
          .slice(0, 4);
      }
    } else if (scu > 0 && (maxBuy != null || targetProfit != null)) {
      // Find best trade runs across all commodities matching maxBuy and/or targetProfit
      const candidates = [];
      for (const c of (this.world?.commodities || [])) {
        if (isPlaceholderName(c.name)) continue;
        const buys = (c.markets || []).filter(m => m.buy > 0 && (maxBuy == null || m.buy <= maxBuy));
        const sells = (c.markets || []).filter(m => m.sell > 0);
        if (!buys.length || !sells.length) continue;

        buys.sort((a, b) => a.buy - b.buy);
        sells.sort((a, b) => b.sell - a.sell);
        const bestB = buys[0];
        const bestS = sells[0];
        if (!bestB || !bestS || bestB.locationId === bestS.locationId || bestS.sell <= bestB.buy) continue;

        const locA = this.getLocation(bestB.locationId);
        const locB = this.getLocation(bestS.locationId);
        if (!locA || !locB) continue;

        const profitScu = bestS.sell - bestB.buy;
        const totalProfit = Math.round(profitScu * scu);
        if (targetProfit != null && totalProfit < targetProfit) continue;

        candidates.push({
          commodityId: c.id,
          name: c.name,
          startLoc: locA,
          endLoc: locB,
          buy: bestB.buy,
          sell: bestS.sell,
          profitScu,
          totalProfit
        });
      }
      candidates.sort((a, b) => b.totalProfit - a.totalProfit);
      suggestions = candidates.slice(0, 5);
    }

    return {
      ship,
      shipCap,
      scu,
      hasCustomScu,
      maxBuy,
      targetProfit,
      hasAnyInput,
      cmd,
      refBuyPrice,
      refBuySource,
      investment,
      profitPerScuNeeded,
      minSellPerScu,
      targetRevenue,
      targetRoiPct,
      exceedsShip,
      routeCheck,
      buyMatches,
      sellMatches,
      suggestions
    };
  }

  swapRoute() {
    this.setRoute({
      startLocId: this.state.route.endLocId,
      endLocId: this.state.route.startLocId
    });
  }

  getNearestOM(latDeg, lonDeg) {
    const lat = (latDeg * Math.PI) / 180;
    const lon = (lonDeg * Math.PI) / 180;
    const v = [Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)];
    let best = OM_DIRS[0], bestDot = -2;
    for (const om of OM_DIRS) {
      const dot = v[0] * om.vec[0] + v[1] * om.vec[1] + v[2] * om.vec[2];
      if (dot > bestDot) { bestDot = dot; best = om; }
    }
    return t(best.key);
  }

  computeRouteSummary() {
    const a = this.getLocation(this.state.route.startLocId);
    const b = this.getLocation(this.state.route.endLocId);
    const ship = this.getShip(this.state.route.shipId) || this.world?.ships?.[0] || { name: 'Standard', cargoScu: 46, qdSize: 2 };
    if (!a || !b) return null;

    const isSameSurface = Boolean(a.bodyId && a.bodyId === b.bodyId && a.surface && b.surface);
    let surfaceNav = null;
    if (isSameSurface) {
      const body = this.getBody(a.bodyId);
      const R = body?.radiusKm || 300;
      const lat1 = (a.surface.lat * Math.PI) / 180;
      const lon1 = (a.surface.lon * Math.PI) / 180;
      const lat2 = (b.surface.lat * Math.PI) / 180;
      const lon2 = (b.surface.lon * Math.PI) / 180;
      const dLat = lat2 - lat1;
      const dLon = lon2 - lon1;
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
      const distKm = 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));

      const y = Math.sin(dLon) * Math.cos(lat2);
      const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
      const headingDeg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;

      surfaceNav = {
        bodyName: body?.name || a.bodyId,
        distKm,
        headingDeg: Math.round(headingDeg),
        scmSec: Math.round((distKm * 1000) / 220),
        navSec: Math.round((distKm * 1000) / 1100),
        omStart: this.getNearestOM(a.surface.lat, a.surface.lon),
        omEnd: this.getNearestOM(b.surface.lat, b.surface.lon)
      };
    }

    const sameSystem = a.systemId === b.systemId;
    let distMkm = 0;
    let jumpGate = null;

    if (sameSystem) {
      const pA = this.getLocationSystemPos(a);
      const pB = this.getLocationSystemPos(b);
      distMkm = Math.hypot(pA[0] - pB[0], pA[1] - pB[1], pA[2] - pB[2]);
    } else {
      jumpGate = (this.world?.jumpGates || []).find(
        jg => (jg.fromSystemId === a.systemId && jg.toSystemId === b.systemId) ||
              (jg.toSystemId === a.systemId && jg.fromSystemId === b.systemId)
      ) || null;

      const pA = this.getLocationSystemPos(a);
      const pB = this.getLocationSystemPos(b);
      if (jumpGate) {
        const gA = jumpGate.fromSystemId === a.systemId ? jumpGate.fromPos : jumpGate.toPos;
        const gB = jumpGate.fromSystemId === b.systemId ? jumpGate.fromPos : jumpGate.toPos;
        distMkm =
          Math.hypot(pA[0] - gA[0], pA[1] - gA[1], pA[2] - gA[2]) +
          Math.hypot(pB[0] - gB[0], pB[1] - gB[1], pB[2] - gB[2]);
      } else {
        distMkm = 72.0;
      }
    }

    const qdSpeedKms = ship.qdSize === 3 ? 244000 : (ship.qdSize === 2 ? 220000 : 165000);
    const travelSec = isSameSurface
      ? surfaceNav.navSec
      : Math.round((distMkm * 1e6) / qdSpeedKms + (sameSystem ? 14 : 85));

    const effectiveScu = this.getEffectiveCargoScu(ship);
    const trades = [];
    (this.world?.commodities || []).forEach(c => {
      if (isPlaceholderName(c.name)) return;
      const mA = (c.markets || []).find(m => m.locationId === a.id && m.buy);
      const mB = (c.markets || []).find(m => m.locationId === b.id && m.sell);
      if (mA && mB && mB.sell > mA.buy) {
        const profitScu = mB.sell - mA.buy;
        const investment = mA.buy * effectiveScu;
        const totalProfit = profitScu * effectiveScu;
        const roiPct = investment > 0 ? (totalProfit / investment) * 100 : 0;
        trades.push({ id: c.id, name: c.name, buy: mA.buy, sell: mB.sell, profitScu, totalProfit, roiPct });
      }
    });
    trades.sort((x, y) => y.totalProfit - x.totalProfit);

    let selectedCommodity = null;
    if (this.state.route.commodityId) {
      const cmd = this.getCommodity(this.state.route.commodityId);
      if (cmd) {
        const mA = (cmd.markets || []).find(m => m.locationId === a.id) || null;
        const mB = (cmd.markets || []).find(m => m.locationId === b.id) || null;
        const canTrade = Boolean(mA?.buy && mB?.sell);
        const profitScu = canTrade ? (mB.sell - mA.buy) : null;
        const totalProfit = canTrade ? profitScu * effectiveScu : null;
        const roiPct = canTrade && mA.buy > 0 ? (profitScu / mA.buy) * 100 : null;

        const bestBuys = (cmd.markets || [])
          .filter(m => m.buy > 0)
          .map(m => ({ location: this.getLocation(m.locationId), locationId: m.locationId, price: m.buy }))
          .filter(x => x.location)
          .sort((x, y) => x.price - y.price)
          .slice(0, 3);

        const bestSells = (cmd.markets || [])
          .filter(m => m.sell > 0)
          .map(m => ({ location: this.getLocation(m.locationId), locationId: m.locationId, price: m.sell }))
          .filter(x => x.location)
          .sort((x, y) => y.price - x.price)
          .slice(0, 3);

        selectedCommodity = {
          commodity: cmd,
          atStart: mA,
          atEnd: mB,
          canTrade,
          profitScu,
          totalProfit,
          roiPct,
          bestBuys,
          bestSells
        };
      }
    }

    return { start: a, end: b, ship, effectiveScu, sameSystem, isSameSurface, surfaceNav, jumpGate, distMkm, travelSec, trades, selectedCommodity };
  }

  // --- IndexedDB Helpers ---
  _openIdb() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) return reject(new Error('No IndexedDB'));
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async _idbGet(key) {
    const db = await this._openIdb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async _idbSet(key, val) {
    const db = await this._openIdb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(val, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async _idbDelete(key) {
    const db = await this._openIdb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}

export function fmtNum(val, dec = 0) {
  if (val == null || Number.isNaN(Number(val))) return '–';
  return Number(val).toLocaleString(getLocale(), { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

export function fmtDuration(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}m ${r}s` : `${r}s`;
}
