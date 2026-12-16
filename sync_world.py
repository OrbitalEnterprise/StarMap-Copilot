#!/usr/bin/env python3
"""
sync_world.py — Automatisierte Daten-Pipeline für STARMAP // CITIZEN
Kein pip install nötig (nutzt ausschließlich die Python-Standardbibliothek).

Quellen:
  1. Star Citizen Wiki API (https://api.star-citizen.wiki/api)
     -> Orte/POIs, Schiffe, Schiffskomponenten, Schiffswaffen, FPS-Waffen, Waren
  2. UEX Corp API 2.0 (https://api.uexcorp.space/2.0) [optional mit Token]
     -> Live-Handelspreise (Kauf/Verkauf), Terminal-Preise für Items, Waffen & Schiffe

Beispiele:
  python sync_world.py                         # Vollständiger Wiki-Sync -> data/world.json
  python sync_world.py --max-pages 5           # Schneller Testlauf (~15 Sek.)
  python sync_world.py --uex-token DEIN_TOKEN  # Wiki-Sync + Live-Preise von UEX Corp
  python sync_world.py --only uex --uex-token DEIN_TOKEN
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

WIKI_BASES = [
    "https://api.star-citizen.wiki/api",
    "https://api.star-citizen.wiki/api/v3",
    "https://api.star-citizen.wiki/api/v2",
]
UEX_BASE = "https://api.uexcorp.space/2.0"
MEDIAWIKI_API = "https://starcitizen.tools/api.php"

USER_AGENT = "StarmapCitizenWebSync/1.1 (+https://github.com/starmap-citizen)"
ACTIVE_SYSTEMS = {"stanton", "pyro", "nyx"}

# Aliases to match Wiki/UEX parent names reliably to our canonical body IDs

BASELINE_GEAR_SHOPS: List[Dict[str, Any]] = [{"id": "shop_pharmacy_lorville", "locationId": "loc_lorville", "name": "Maria Pure of Heart (Pharmacy)", "type": "medical"}, {"id": "shop_pharmacy_orison", "locationId": "loc_orison", "name": "Orison General (Pharmacy)", "type": "medical"}, {"id": "shop_pharmacy_a18", "locationId": "loc_area18", "name": "Empire Health Services (Pharmacy)", "type": "medical"}, {"id": "shop_pharmacy_nb", "locationId": "loc_new_babbage", "name": "Brentworth Care Center (Pharmacy)", "type": "medical"}, {"id": "shop_pharmacy_everus", "locationId": "loc_everus", "name": "Everus Harbor Clinic", "type": "medical"}, {"id": "shop_pharmacy_seraphim", "locationId": "loc_seraphim", "name": "Seraphim Medical Clinic", "type": "medical"}, {"id": "shop_pharmacy_tressler", "locationId": "loc_tressler", "name": "Port Tressler Clinic", "type": "medical"}, {"id": "shop_pharmacy_checkmate", "locationId": "loc_checkmate", "name": "Checkmate Medical Bay", "type": "medical"}, {"id": "shop_cargo_everus", "locationId": "loc_everus", "name": "Cargo Center (Everus Harbor)", "type": "cargo"}, {"id": "shop_cargo_seraphim", "locationId": "loc_seraphim", "name": "Cargo Center (Seraphim)", "type": "cargo"}, {"id": "shop_cargo_baijini", "locationId": "loc_baijini", "name": "Cargo Center (Baijini Point)", "type": "cargo"}, {"id": "shop_cargo_tressler", "locationId": "loc_tressler", "name": "Cargo Center (Port Tressler)", "type": "cargo"}, {"id": "shop_cargo_checkmate", "locationId": "loc_checkmate", "name": "Checkmate Cargo Services", "type": "cargo"}, {"id": "shop_kelto_everus", "locationId": "loc_everus", "name": "Kel-To Rx & Convenience (Everus)", "type": "supplies"}, {"id": "shop_kelto_seraphim", "locationId": "loc_seraphim", "name": "Kel-To Convenience (Seraphim)", "type": "supplies"}, {"id": "shop_kelto_nb", "locationId": "loc_new_babbage", "name": "Kel-To / Wally's Bar (New Babbage)", "type": "supplies"}, {"id": "shop_casaba_a18", "locationId": "loc_area18", "name": "Cubby / Plaza Food Court (Area18)", "type": "supplies"}, {"id": "shop_kelto_tressler", "locationId": "loc_tressler", "name": "Kel-To & Food Court (Port Tressler)", "type": "supplies"}, {"id": "shop_kelto_checkmate", "locationId": "loc_checkmate", "name": "Checkmate Cantina & Supplies", "type": "supplies"}, {"id": "shop_levski_supplies", "locationId": "loc_levski", "name": "Grand Barter Market (Levski)", "type": "supplies"}]
BASELINE_GEAR_ITEMS: List[Dict[str, Any]] = [{"id": "gear_medpen_hemozal", "name": "MedPen (Hemozal)", "category": "medical", "categoryLabel": "Medizin", "subType": "MedPen", "manufacturer": "CureLife", "stats": {"effect": "Heilung & Blutstillung", "uses": 1}, "soldAt": [{"shopId": "shop_pharmacy_lorville", "price": 100}, {"shopId": "shop_pharmacy_orison", "price": 100}, {"shopId": "shop_pharmacy_a18", "price": 100}, {"shopId": "shop_pharmacy_nb", "price": 100}, {"shopId": "shop_pharmacy_everus", "price": 100}, {"shopId": "shop_pharmacy_seraphim", "price": 100}, {"shopId": "shop_pharmacy_tressler", "price": 100}, {"shopId": "shop_pharmacy_checkmate", "price": 115}, {"shopId": "shop_kelto_everus", "price": 105}]}, {"id": "gear_medpen_roxaphen", "name": "AdrenaPen (Demexatrine)", "category": "medical", "categoryLabel": "Medizin", "subType": "MedPen", "manufacturer": "CureLife", "stats": {"effect": "Ausdauer & Schock-Schutz", "uses": 1}, "soldAt": [{"shopId": "shop_pharmacy_lorville", "price": 100}, {"shopId": "shop_pharmacy_orison", "price": 100}, {"shopId": "shop_pharmacy_a18", "price": 100}, {"shopId": "shop_pharmacy_nb", "price": 100}, {"shopId": "shop_pharmacy_tressler", "price": 100}]}, {"id": "gear_medpen_opio", "name": "OpioPen (Roxaphen)", "category": "medical", "categoryLabel": "Medizin", "subType": "MedPen", "manufacturer": "CureLife", "stats": {"effect": "Schmerzmittel (Verletzungen)", "uses": 1}, "soldAt": [{"shopId": "shop_pharmacy_lorville", "price": 100}, {"shopId": "shop_pharmacy_a18", "price": 100}, {"shopId": "shop_pharmacy_nb", "price": 100}, {"shopId": "shop_pharmacy_everus", "price": 100}, {"shopId": "shop_pharmacy_checkmate", "price": 115}]}, {"id": "gear_medpen_cortico", "name": "CorticoPen (Sterogen)", "category": "medical", "categoryLabel": "Medizin", "subType": "MedPen", "manufacturer": "CureLife", "stats": {"effect": "Kopf-/Sicht-Verletzungen", "uses": 1}, "soldAt": [{"shopId": "shop_pharmacy_orison", "price": 100}, {"shopId": "shop_pharmacy_nb", "price": 100}, {"shopId": "shop_pharmacy_seraphim", "price": 100}]}, {"id": "gear_medpen_detox", "name": "DetoxPen (Resurgera)", "category": "medical", "categoryLabel": "Medizin", "subType": "MedPen", "manufacturer": "CureLife", "stats": {"effect": "Baut BDL / Überdosis ab", "uses": 1}, "soldAt": [{"shopId": "shop_pharmacy_lorville", "price": 100}, {"shopId": "shop_pharmacy_orison", "price": 100}, {"shopId": "shop_pharmacy_a18", "price": 100}, {"shopId": "shop_pharmacy_nb", "price": 100}]}, {"id": "gear_paramed", "name": "ParaMed Medical Device", "category": "medical", "categoryLabel": "Medizin", "subType": "Medical Tool", "manufacturer": "CureLife", "stats": {"effect": "Heilen, Scannen & Medikamente", "rangeM": 10}, "soldAt": [{"shopId": "shop_pharmacy_lorville", "price": 2360}, {"shopId": "shop_pharmacy_orison", "price": 2360}, {"shopId": "shop_pharmacy_a18", "price": 2360}, {"shopId": "shop_pharmacy_nb", "price": 2360}, {"shopId": "shop_pharmacy_everus", "price": 2360}, {"shopId": "shop_pharmacy_seraphim", "price": 2360}, {"shopId": "shop_pharmacy_tressler", "price": 2360}, {"shopId": "shop_pharmacy_checkmate", "price": 2550}]}, {"id": "gear_medgel_refill", "name": "MedGel Refill (ParaMed)", "category": "medical", "categoryLabel": "Medizin", "subType": "Refill", "manufacturer": "CureLife", "stats": {"effect": "Nachfüllkartusche für ParaMed"}, "soldAt": [{"shopId": "shop_pharmacy_lorville", "price": 160}, {"shopId": "shop_pharmacy_orison", "price": 160}, {"shopId": "shop_pharmacy_a18", "price": 160}, {"shopId": "shop_pharmacy_nb", "price": 160}, {"shopId": "shop_pharmacy_everus", "price": 160}, {"shopId": "shop_pharmacy_checkmate", "price": 180}]}, {"id": "gear_pyro_multitool", "name": "Pyro RYT Multi-Tool", "category": "tool", "categoryLabel": "Tools", "subType": "Multi-Tool", "manufacturer": "Greycat Industrial", "stats": {"effect": "Modular (Tractor, Mining, Salvage, Med)"}, "soldAt": [{"shopId": "shop_cargo_everus", "price": 460}, {"shopId": "shop_cargo_seraphim", "price": 460}, {"shopId": "shop_cargo_baijini", "price": 460}, {"shopId": "shop_cargo_tressler", "price": 460}, {"shopId": "shop_cargo_checkmate", "price": 510}, {"shopId": "shop_tammany", "price": 460}, {"shopId": "shop_platbay_hurl1", "price": 460}, {"shopId": "shop_kelto_orison", "price": 460}]}, {"id": "gear_truhold_tractor", "name": "TruHold Tractor Beam Attachment", "category": "tool", "categoryLabel": "Tools", "subType": "Multi-Tool Attachment", "manufacturer": "Greycat Industrial", "stats": {"rangeM": 15, "maxMassScu": 8}, "soldAt": [{"shopId": "shop_cargo_everus", "price": 440}, {"shopId": "shop_cargo_seraphim", "price": 440}, {"shopId": "shop_cargo_baijini", "price": 440}, {"shopId": "shop_cargo_tressler", "price": 440}, {"shopId": "shop_cargo_checkmate", "price": 490}, {"shopId": "shop_platbay_hurl1", "price": 440}, {"shopId": "shop_tammany", "price": 440}]}, {"id": "gear_maxlift_tractor", "name": "MaxLift Tractor Beam", "category": "tool", "categoryLabel": "Tools", "subType": "Heavy Tractor Beam", "manufacturer": "Greycat Industrial", "stats": {"rangeM": 25, "maxMassScu": 32}, "soldAt": [{"shopId": "shop_cargo_everus", "price": 19500}, {"shopId": "shop_cargo_seraphim", "price": 19500}, {"shopId": "shop_cargo_baijini", "price": 19500}, {"shopId": "shop_cargo_tressler", "price": 19500}, {"shopId": "shop_platbay_hurl1", "price": 19500}, {"shopId": "shop_tammany", "price": 19500}, {"shopId": "shop_kelto_orison", "price": 19500}, {"shopId": "shop_orbituary_armory", "price": 20400}]}, {"id": "gear_orebit_mining", "name": "OreBit Mining Attachment", "category": "tool", "categoryLabel": "Tools", "subType": "Multi-Tool Attachment", "manufacturer": "Greycat Industrial", "stats": {"effect": "Hand-Mining (Hadanite, Janalite)"}, "soldAt": [{"shopId": "shop_cargo_everus", "price": 465}, {"shopId": "shop_cargo_tressler", "price": 465}, {"shopId": "shop_platbay_hurl1", "price": 465}, {"shopId": "shop_tammany", "price": 465}]}, {"id": "gear_cambio_lite_srt", "name": "Cambio-Lite SRT Salvage Attachment", "category": "tool", "categoryLabel": "Tools", "subType": "Multi-Tool Attachment", "manufacturer": "Greycat Industrial", "stats": {"effect": "RMC-Reparatur & Hand-Salvage"}, "soldAt": [{"shopId": "shop_cargo_everus", "price": 520}, {"shopId": "shop_cargo_seraphim", "price": 520}, {"shopId": "shop_cargo_tressler", "price": 520}, {"shopId": "shop_cargo_checkmate", "price": 560}, {"shopId": "shop_platbay_hurl1", "price": 520}]}, {"id": "gear_lifeguard_med", "name": "LifeGuard Medical Attachment", "category": "tool", "categoryLabel": "Tools", "subType": "Multi-Tool Attachment", "manufacturer": "Greycat Industrial", "stats": {"effect": "Heilstrahl für Pyro Multi-Tool"}, "soldAt": [{"shopId": "shop_pharmacy_lorville", "price": 490}, {"shopId": "shop_pharmacy_orison", "price": 490}, {"shopId": "shop_pharmacy_nb", "price": 490}, {"shopId": "shop_pharmacy_everus", "price": 490}]}, {"id": "gear_oxytorch", "name": "OxyTorch Cutter Attachment", "category": "tool", "categoryLabel": "Tools", "subType": "Multi-Tool Attachment", "manufacturer": "Greycat Industrial", "stats": {"effect": "Schneidbrenner für Türen/Wracks"}, "soldAt": [{"shopId": "shop_cargo_everus", "price": 430}, {"shopId": "shop_cargo_baijini", "price": 430}, {"shopId": "shop_tammany", "price": 430}]}, {"id": "gear_storall_1scu", "name": "Stor*All Box (1 SCU)", "category": "storage", "categoryLabel": "Behälter", "subType": "Personal Storage Crate", "manufacturer": "Stor*All", "stats": {"capacityScu": 1}, "soldAt": [{"shopId": "shop_cargo_everus", "price": 3250}, {"shopId": "shop_cargo_seraphim", "price": 3250}, {"shopId": "shop_cargo_baijini", "price": 3250}, {"shopId": "shop_cargo_tressler", "price": 3250}, {"shopId": "shop_cargo_checkmate", "price": 3600}, {"shopId": "shop_levski_supplies", "price": 3400}]}, {"id": "gear_storall_2scu", "name": "Stor*All Box (2 SCU)", "category": "storage", "categoryLabel": "Behälter", "subType": "Personal Storage Crate", "manufacturer": "Stor*All", "stats": {"capacityScu": 2}, "soldAt": [{"shopId": "shop_cargo_everus", "price": 5750}, {"shopId": "shop_cargo_seraphim", "price": 5750}, {"shopId": "shop_cargo_baijini", "price": 5750}, {"shopId": "shop_cargo_tressler", "price": 5750}, {"shopId": "shop_cargo_checkmate", "price": 6200}]}, {"id": "gear_storall_4scu", "name": "Stor*All Box (4 SCU)", "category": "storage", "categoryLabel": "Behälter", "subType": "Personal Storage Crate", "manufacturer": "Stor*All", "stats": {"capacityScu": 4}, "soldAt": [{"shopId": "shop_cargo_everus", "price": 10900}, {"shopId": "shop_cargo_seraphim", "price": 10900}, {"shopId": "shop_cargo_baijini", "price": 10900}, {"shopId": "shop_cargo_tressler", "price": 10900}, {"shopId": "shop_cargo_checkmate", "price": 11800}]}, {"id": "gear_storall_8scu", "name": "Stor*All Box (8 SCU)", "category": "storage", "categoryLabel": "Behälter", "subType": "Personal Storage Crate", "manufacturer": "Stor*All", "stats": {"capacityScu": 8}, "soldAt": [{"shopId": "shop_cargo_everus", "price": 21500}, {"shopId": "shop_cargo_seraphim", "price": 21500}, {"shopId": "shop_cargo_baijini", "price": 21500}, {"shopId": "shop_cargo_tressler", "price": 21500}]}, {"id": "gear_cruz_lux", "name": "Cruz Lux", "category": "drink", "categoryLabel": "Getränke", "subType": "Sports Drink (Hydration + Food)", "manufacturer": "Cruz", "stats": {"hydration": "+100%", "nutrition": "+100%"}, "soldAt": [{"shopId": "shop_kelto_everus", "price": 5}, {"shopId": "shop_kelto_seraphim", "price": 5}, {"shopId": "shop_kelto_nb", "price": 5}, {"shopId": "shop_kelto_tressler", "price": 5}, {"shopId": "shop_casaba_a18", "price": 5}, {"shopId": "shop_kelto_checkmate", "price": 7}, {"shopId": "shop_levski_supplies", "price": 6}]}, {"id": "gear_cruz_dark", "name": "Cruz Dark", "category": "drink", "categoryLabel": "Getränke", "subType": "Sports Drink (Hydration + Food)", "manufacturer": "Cruz", "stats": {"hydration": "+100%", "nutrition": "+100%"}, "soldAt": [{"shopId": "shop_kelto_everus", "price": 5}, {"shopId": "shop_kelto_seraphim", "price": 5}, {"shopId": "shop_kelto_tressler", "price": 5}, {"shopId": "shop_kelto_checkmate", "price": 7}]}, {"id": "gear_cruz_pulse", "name": "Cruz Pulse", "category": "drink", "categoryLabel": "Getränke", "subType": "Sports Drink (Hydration + Food)", "manufacturer": "Cruz", "stats": {"hydration": "+100%", "nutrition": "+100%"}, "soldAt": [{"shopId": "shop_kelto_nb", "price": 5}, {"shopId": "shop_kelto_seraphim", "price": 5}, {"shopId": "shop_casaba_a18", "price": 5}]}, {"id": "gear_vestal_water", "name": "Vestal Water", "category": "drink", "categoryLabel": "Getränke", "subType": "Water", "manufacturer": "Vestal", "stats": {"hydration": "+50%"}, "soldAt": [{"shopId": "shop_kelto_everus", "price": 3}, {"shopId": "shop_kelto_seraphim", "price": 3}, {"shopId": "shop_kelto_nb", "price": 3}, {"shopId": "shop_kelto_tressler", "price": 3}, {"shopId": "shop_casaba_a18", "price": 3}, {"shopId": "shop_kelto_checkmate", "price": 4}, {"shopId": "shop_levski_supplies", "price": 4}]}, {"id": "gear_fizz_cola", "name": "FizzZ Soda (Original)", "category": "drink", "categoryLabel": "Getränke", "subType": "Soft Drink", "manufacturer": "FizzZ", "stats": {"hydration": "+35%"}, "soldAt": [{"shopId": "shop_casaba_a18", "price": 4}, {"shopId": "shop_kelto_everus", "price": 4}, {"shopId": "shop_kelto_tressler", "price": 4}]}, {"id": "gear_pips_sparkling", "name": "Pips Sparkling", "category": "drink", "categoryLabel": "Getränke", "subType": "Sparkling Drink", "manufacturer": "Pips", "stats": {"hydration": "+40%"}, "soldAt": [{"shopId": "shop_kelto_nb", "price": 5}, {"shopId": "shop_kelto_seraphim", "price": 5}, {"shopId": "shop_casaba_a18", "price": 5}]}, {"id": "gear_double_dog", "name": "Double Dog", "category": "food", "categoryLabel": "Essen", "subType": "Hot Dog", "manufacturer": "Hot Dog Stand", "stats": {"nutrition": "+45%"}, "soldAt": [{"shopId": "shop_kelto_everus", "price": 8}, {"shopId": "shop_kelto_seraphim", "price": 8}, {"shopId": "shop_kelto_tressler", "price": 8}, {"shopId": "shop_casaba_a18", "price": 8}, {"shopId": "shop_kelto_checkmate", "price": 10}]}, {"id": "gear_torpedo_burrito", "name": "Torpedo Burrito", "category": "food", "categoryLabel": "Essen", "subType": "Burrito", "manufacturer": "Torpedo Burrito", "stats": {"nutrition": "+60%"}, "soldAt": [{"shopId": "shop_casaba_a18", "price": 9}, {"shopId": "shop_kelto_everus", "price": 9}, {"shopId": "shop_kelto_nb", "price": 9}, {"shopId": "shop_kelto_tressler", "price": 9}]}, {"id": "gear_mre_ration", "name": "MRE Military Ration Pack", "category": "food", "categoryLabel": "Essen", "subType": "Ration", "manufacturer": "UEE Supply", "stats": {"nutrition": "+80%", "hydration": "+25%"}, "soldAt": [{"shopId": "shop_kelto_everus", "price": 15}, {"shopId": "shop_kelto_tressler", "price": 15}, {"shopId": "shop_kelto_checkmate", "price": 18}, {"shopId": "shop_levski_supplies", "price": 16}]}, {"id": "gear_whammers_burger", "name": "Whammers Classic Burger", "category": "food", "categoryLabel": "Essen", "subType": "Burger", "manufacturer": "Whammers", "stats": {"nutrition": "+65%"}, "soldAt": [{"shopId": "shop_kelto_nb", "price": 12}, {"shopId": "shop_kelto_seraphim", "price": 12}, {"shopId": "shop_kelto_tressler", "price": 12}]}, {"id": "gear_nutrition_bar", "name": "Protein Nutrition Bar", "category": "food", "categoryLabel": "Essen", "subType": "Snack / Bar", "manufacturer": "Kel-To", "stats": {"nutrition": "+30%"}, "soldAt": [{"shopId": "shop_kelto_everus", "price": 4}, {"shopId": "shop_kelto_seraphim", "price": 4}, {"shopId": "shop_kelto_nb", "price": 4}, {"shopId": "shop_kelto_tressler", "price": 4}, {"shopId": "shop_casaba_a18", "price": 4}, {"shopId": "shop_kelto_checkmate", "price": 5}]}]

BODY_ALIASES = {
    "hurston": "hurston",
    "aberdeen": "aberdeen",
    "arial": "arial",
    "magda": "magda",
    "ita": "ita",
    "crusader": "crusader",
    "daymar": "daymar",
    "yela": "yela",
    "cellin": "cellin",
    "arccorp": "arccorp",
    "wala": "wala",
    "lyria": "lyria",
    "microtech": "microtech",
    "calliope": "calliope",
    "clio": "clio",
    "euterpe": "euterpe",
    "pyro i": "pyro_i",
    "pyro 1": "pyro_i",
    "monox": "monox",
    "pyro ii": "monox",
    "pyro 2": "monox",
    "bloom": "pyro_iii_bloom",
    "pyro iii": "pyro_iii_bloom",
    "pyro 3": "pyro_iii_bloom",
    "pyro iv": "pyro_iv",
    "pyro 4": "pyro_iv",
    "pyro v": "pyro_v",
    "pyro 5": "pyro_v",
    "terminus": "terminus",
    "pyro vi": "terminus",
    "pyro 6": "terminus",
    "delamar": "delamar",
}


def slugify(text: str, prefix: str = "") -> str:
    s = re.sub(r"[^a-z0-9]+", "_", str(text or "").lower()).strip("_")
    if not s:
        s = "item"
    return f"{prefix}{s}" if prefix else s


def deterministic_lat_lon(seed_key: str) -> Tuple[float, float]:
    """Erzeugt stabile, gut verteilte Kugel-Koordinaten für POIs ohne exakte Spiel-Koordinaten."""
    h = hashlib.sha256(seed_key.encode("utf-8")).digest()
    u1 = int.from_bytes(h[0:4], "big") / 0xFFFFFFFF
    u2 = int.from_bytes(h[4:8], "big") / 0xFFFFFFFF
    lat = round((u1 * 130.0) - 65.0, 2)       # -65° bis +65° (gut sichtbar auf Globus)
    lon = round((u2 * 360.0) - 180.0, 2)      # -180° bis +180°
    return lat, lon


def extract_text(val: Any) -> str:
    """Extrahiert lesbaren Text aus Strings, Dicts ({'name': ...}) oder Listen."""
    if val is None:
        return ""
    if isinstance(val, str):
        return val.strip()
    if isinstance(val, dict):
        for k in ("name", "en_EN", "title", "location", "code", "label"):
            if val.get(k):
                return extract_text(val[k])
        return ""
    if isinstance(val, list) and val:
        return extract_text(val[0])
    return str(val).strip()


def safe_float(val: Any, default: Optional[float] = None) -> Optional[float]:
    """Konvertiert Zahlen, Strings, verschachtelte API-Dicts oder Damage-Listen sicher in float."""
    if val is None or isinstance(val, bool):
        return default
    if isinstance(val, (int, float)):
        return float(val)
    if isinstance(val, str):
        s = val.strip().replace(",", ".")
        if not s:
            return default
        try:
            return float(s)
        except ValueError:
            m = re.search(r"-?\d+(?:\.\d+)?", s)
            return float(m.group(0)) if m else default
    if isinstance(val, dict):
        # 1. Direkte Summen- / Hauptwert-Felder bevorzugen
        for key in (
            "alpha_total", "total", "alpha", "sustained", "burst",
            "max", "value", "amount", "base_price", "price", "dps",
            "rpm", "fire_rate", "range", "effective_range", "speed",
            "scu", "capacity", "hp", "max_shield_health",
        ):
            if key in val and val[key] is not None:
                res = safe_float(val[key], None)
                if res is not None:
                    return res
        # 2. Schadenskanäle (physical + energy + distortion + ...) aufsummieren
        dmg_keys = ("physical", "energy", "distortion", "thermal", "biochemical", "stun")
        channel_vals = [
            safe_float(val[k], None)
            for k in dmg_keys
            if k in val and val[k] is not None
        ]
        channel_vals = [v for v in channel_vals if v is not None]
        if channel_vals:
            return sum(channel_vals)
        # 3. Fallback: erster numerischer Wert im Dict
        for v in val.values():
            res = safe_float(v, None)
            if res is not None:
                return res
        return default
    if isinstance(val, list) and val:
        # Damage-Array z. B. [{"name": "Energy", "damage": 40}, ...]
        nums = [safe_float(x, None) for x in val]
        nums = [n for n in nums if n is not None]
        if nums:
            return sum(nums) if len(nums) > 1 else nums[0]
    return default


def safe_int(val: Any, default: int = 0) -> int:
    f = safe_float(val, None)
    return int(round(f)) if f is not None else default


def _round_stat(val: float) -> Any:
    """Rundet große Werte ganzzahlig, kleine Werte (<50) auf 1 Nachkommastelle."""
    if val >= 50 or abs(val - round(val)) < 0.05:
        return int(round(val))
    return round(val, 1)


def _extract_weapon_telemetry(raw_item: Dict[str, Any], primary_obj: Dict[str, Any], is_fps: bool = False) -> Dict[str, Any]:
    """
    Extrahiert Damage, DPS, Range, Muzzle Velocity, RPM, Magazin & Tracking
    robust aus allen bekannten Star-Citizen-Wiki-API-v2/v3-Strukturen.
    Berechnet fehlende Werte (z. B. DPS aus Damage * RPM / 60 oder Range aus Speed * Lifetime).
    """
    wp = primary_obj if isinstance(primary_obj, dict) else {}
    top_ammo = raw_item.get("ammunition") if isinstance(raw_item.get("ammunition"), dict) else {}
    wp_ammo = wp.get("ammunition") if isinstance(wp.get("ammunition"), dict) else {}
    if not wp_ammo and isinstance(wp.get("ammo"), dict):
        wp_ammo = wp.get("ammo")
    mag_obj = wp.get("magazine") if isinstance(wp.get("magazine"), dict) else (
        raw_item.get("magazine") if isinstance(raw_item.get("magazine"), dict) else {}
    )
    mag_ammo = mag_obj.get("ammunition") if isinstance(mag_obj.get("ammunition"), dict) else {}
    ammo = wp_ammo or top_ammo or mag_ammo

    # Inspect all fire modes and prefer the highest-RPM/DPS primary mode
    modes = [m for m in (wp.get("modes") or []) if isinstance(m, dict)]
    best_mode: Dict[str, Any] = {}
    if modes:
        def _mode_score(m: Dict[str, Any]) -> float:
            return (
                (safe_float(m.get("dps") or m.get("damage_per_second"), 0.0) or 0.0) * 10.0
                + (safe_float(m.get("rpm") or m.get("rounds_per_minute") or m.get("fire_rate"), 0.0) or 0.0)
            )
        best_mode = max(modes, key=_mode_score)

    # 1) RPM / Fire Rate
    rpm_v = safe_float(
        best_mode.get("rpm")
        or best_mode.get("rounds_per_minute")
        or best_mode.get("fire_rate")
        or wp.get("rpm")
        or wp.get("rounds_per_minute")
        or wp.get("fire_rate")
        or wp.get("rof")
    )

    # 2) Damage per Shot (Alpha / Single-Shot Damage)
    damage_v = safe_float(
        wp.get("damage_per_shot")
        or best_mode.get("damage_per_shot")
        or best_mode.get("alpha")
        or wp.get("alpha")
        or wp.get("damage_total")
        or wp.get("damage")
        or wp.get("damages")
        or ammo.get("damage_total")
        or ammo.get("alpha")
        or ammo.get("damage")
        or ammo.get("damages")
        or raw_item.get("damage")
        or raw_item.get("damages")
    )
    # Handle shotgun pellets if damage looks like per-pellet and pellets_per_shot > 1
    pellets = safe_int(best_mode.get("pellets_per_shot") or wp.get("pellets_per_shot") or ammo.get("pellets_per_shot"), 1)
    if damage_v and pellets > 1 and not wp.get("damage_per_shot") and not best_mode.get("damage_per_shot"):
        # Only multiply if value comes from ammo pellet damage
        if ammo.get("damage") or ammo.get("damages"):
            damage_v = damage_v * pellets

    # 3) DPS (Damage per Second)
    dps_v = safe_float(
        best_mode.get("dps")
        or best_mode.get("damage_per_second")
        or wp.get("dps")
        or wp.get("damage_per_second")
        or wp.get("sustained_dps")
        or wp.get("burst_dps")
        or raw_item.get("dps")
    )

    # Derive DPS <-> Damage mathematically when one is missing
    if (not dps_v or dps_v <= 0) and damage_v and damage_v > 0 and rpm_v and rpm_v > 0:
        dps_v = damage_v * (rpm_v / 60.0)
    elif (not damage_v or damage_v <= 0) and dps_v and dps_v > 0 and rpm_v and rpm_v > 0:
        damage_v = dps_v / (rpm_v / 60.0)

    # 4) Muzzle Velocity (m/s)
    vel_v = safe_float(
        wp.get("muzzle_velocity")
        or wp.get("projectile_speed")
        or wp.get("linear_speed")
        or wp.get("speed")
        or ammo.get("speed")
        or ammo.get("muzzle_velocity")
        or ammo.get("projectile_speed")
        or raw_item.get("muzzle_velocity")
        or raw_item.get("speed")
    )

    # 5) Range (m)
    rng_v = safe_float(
        wp.get("effective_range")
        or best_mode.get("effective_range")
        or wp.get("range")
        or wp.get("max_range")
        or wp.get("lock_range_max")
        or best_mode.get("range")
        or ammo.get("range")
        or ammo.get("max_range")
        or raw_item.get("effective_range")
        or raw_item.get("range")
    )
    if (not rng_v or rng_v <= 0) and vel_v and vel_v > 0:
        lifetime = safe_float(ammo.get("lifetime") or wp.get("lifetime"))
        if lifetime and lifetime > 0:
            rng_v = vel_v * lifetime

    out: Dict[str, Any] = {}
    if damage_v and damage_v > 0:
        out["damage"] = _round_stat(damage_v)
    if dps_v and dps_v > 0:
        out["dps"] = _round_stat(dps_v)
    if rng_v and rng_v > 0:
        out["rangeM"] = int(round(rng_v))
    if vel_v and vel_v > 0:
        out["muzzleVelocityMs"] = int(round(vel_v))
    if rpm_v and rpm_v > 0:
        out["rpm"] = int(round(rpm_v))

    if is_fps:
        mag_v = safe_float(
            wp.get("magazine_size")
            or wp.get("ammo_capacity")
            or wp.get("capacity")
            or mag_obj.get("max_ammo_count")
            or mag_obj.get("capacity")
        )
        if mag_v and mag_v > 0:
            out["magSize"] = int(round(mag_v))
    else:
        sig = extract_text(wp.get("signal_type") or wp.get("tracking_signal"))
        if sig:
            out["tracking"] = sig

    return out


def _merge_stats(existing: Optional[Dict[str, Any]], incoming: Dict[str, Any]) -> Dict[str, Any]:
    """Führt neue API-Stats mit bestehenden Basiswerten zusammen und vereinheitlicht alte Schlüssel."""
    merged: Dict[str, Any] = {}
    old = existing if isinstance(existing, dict) else {}
    # Migrate legacy stat keys cleanly
    key_map = {
        "alpha": "damage",
        "speedMs": "muzzleVelocityMs",
        "effectiveRangeM": "rangeM",
        "fireRateRpm": "rpm",
    }
    for k, v in old.items():
        nk = key_map.get(k, k)
        if v is not None and v != "":
            merged[nk] = v
    for k, v in (incoming or {}).items():
        if v is not None and v != "" and (not isinstance(v, (int, float)) or v > 0):
            merged[k] = v
    return merged





def extract_api_image(raw: Dict[str, Any]) -> str:
    """Liest vorhandene Bild-URLs aus SC-Wiki-API-Objekten (media/image/thumbnail)."""
    if not isinstance(raw, dict):
        return ""
    for key in ("thumbnail", "image", "image_url", "icon"):
        v = raw.get(key)
        if isinstance(v, str) and v.startswith(("http://", "https://", "assets/")):
            return v
        if isinstance(v, dict):
            for sub in ("thumbnail", "small", "medium", "url", "source", "heap_url"):
                sv = v.get(sub)
                if isinstance(sv, str) and sv.startswith(("http://", "https://")):
                    return sv
    media = raw.get("media")
    if isinstance(media, list) and media:
        m0 = media[0]
        if isinstance(m0, dict):
            for sub in ("thumbnail", "small", "medium", "source_url", "url"):
                sv = m0.get(sub)
                if isinstance(sv, str) and sv.startswith(("http://", "https://")):
                    return sv
    return ""


def fetch_mediawiki_thumbnails(
    titles: List[str],
    thumb_size: int = 320,
    delay_sec: float = 0.25,
) -> Dict[str, str]:
    """
    Holt niedrig aufgelöste Thumbnails (Standard: 320px Breite) in 50er-Batches
    über die offene Star Citizen Wiki MediaWiki-API (starcitizen.tools).
    Liefert Mapping {original_title_lower: thumbnail_url}.
    """
    result: Dict[str, str] = {}
    unique = []
    seen = set()
    for t in titles:
        clean = str(t or "").strip()
        # Strip parenthetical suffixes like "Bloom (Pyro III)" -> "Bloom"
        base = re.sub(r"\s*\([^)]*\)\s*$", "", clean).strip() or clean
        if base.lower() not in seen:
            seen.add(base.lower())
            unique.append((clean, base))

    batch_size = 45
    total_batches = (len(unique) + batch_size - 1) // batch_size
    for b_idx in range(0, len(unique), batch_size):
        chunk = unique[b_idx : b_idx + batch_size]
        query_titles = "|".join(base for _, base in chunk)
        params = urllib.parse.urlencode({
            "action": "query",
            "prop": "pageimages",
            "piprop": "thumbnail",
            "pithumbsize": str(thumb_size),
            "redirects": "1",
            "format": "json",
            "titles": query_titles,
        })
        payload = http_get_json(f"{MEDIAWIKI_API}?{params}")
        if isinstance(payload, dict) and isinstance(payload.get("query"), dict):
            q = payload["query"]
            # Follow normalized & redirected titles back to original requested keys
            norm_map = {n["to"]: n["from"] for n in q.get("normalized", []) if isinstance(n, dict)}
            redir_map = {r["to"]: r["from"] for r in q.get("redirects", []) if isinstance(r, dict)}
            pages = q.get("pages", {})
            if isinstance(pages, dict):
                for p in pages.values():
                    if not isinstance(p, dict):
                        continue
                    thumb = (p.get("thumbnail") or {}).get("source")
                    if not thumb:
                        continue
                    ptitle = str(p.get("title") or "")
                    # Register final title plus any redirect/normalized ancestors
                    keys = {ptitle.lower()}
                    cur = ptitle
                    for _ in range(3):
                        if cur in redir_map:
                            cur = redir_map[cur]
                            keys.add(cur.lower())
                        if cur in norm_map:
                            cur = norm_map[cur]
                            keys.add(cur.lower())
                    for k in keys:
                        result[k] = thumb
        if total_batches > 1 and (b_idx // batch_size + 1) % 4 == 0:
            print(f"      … Thumbnails Batch {b_idx // batch_size + 1}/{total_batches} ({len(result)} Bilder)")
        time.sleep(delay_sec)

    return result


def http_get_json(
    url: str,
    headers: Optional[Dict[str, str]] = None,
    timeout: int = 30,
    retries: int = 3,
) -> Optional[Any]:
    req_headers = {
        "User-Agent": USER_AGENT,
        "Accept": "application/json",
    }
    if headers:
        req_headers.update(headers)

    ctx = ssl.create_default_context()
    for attempt in range(1, retries + 1):
        req = urllib.request.Request(url, headers=req_headers, method="GET")
        try:
            with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
                return json.loads(raw)
        except urllib.error.HTTPError as e:
            if e.code == 429:
                wait = min(15, 2 ** attempt)
                print(f"    [429 Rate-Limit] Warte {wait}s …")
                time.sleep(wait)
                continue
            if e.code in (404, 401, 403):
                return None
            if attempt == retries:
                print(f"    [HTTP {e.code}] {url}")
                return None
            time.sleep(1.5 * attempt)
        except Exception as e:
            if attempt == retries:
                print(f"    [Netzwerkfehler] {url}: {e}")
                return None
            time.sleep(1.5 * attempt)
    return None


def probe_wiki_endpoint(path: str, params: Optional[Dict[str, Any]] = None) -> Optional[Tuple[str, Any]]:
    query = urllib.parse.urlencode(params or {})
    suffix = f"?{query}" if query else ""
    for base in WIKI_BASES:
        url = f"{base}{path}{suffix}"
        data = http_get_json(url)
        if data is not None and ("data" in data or isinstance(data, list)):
            return base, data
    return None



def _format_patch_version(raw: str) -> str:
    """Normalisiert API-Buildstrings wie '4.1.1-LIVE.9712345' zu '4.1.1 LIVE'."""
    s = str(raw or "").strip()
    if not s:
        return ""
    # Strip long numeric build suffix after channel (e.g. -LIVE.9712345 or .9712345)
    m = re.match(r"^(\d+\.\d+(?:\.\d+)?)(?:[-_\s]?(LIVE|PTU|EPTU|HOTFIX|TECH-PREVIEW))?", s, flags=re.IGNORECASE)
    if m:
        ver = m.group(1)
        ch = (m.group(2) or "LIVE").upper()
        return f"{ver} {ch}"
    return s[:24]


def fetch_live_game_version(uex_token: Optional[str] = None) -> str:
    """
    Ermittelt die aktuellste Star Citizen LIVE-Patch-Version automatisch:
      1. Star Citizen Wiki API: /game-versions/default bzw. /game-versions
      2. Fallback: UEX Corp API 2.0: /game_versions
    """
    # 1. Star Citizen Wiki API /game-versions/default
    probed = probe_wiki_endpoint("/game-versions/default")
    if probed:
        _, payload = probed
        obj = payload.get("data", payload) if isinstance(payload, dict) else {}
        if isinstance(obj, dict):
            code = extract_text(obj.get("code") or obj.get("version") or obj.get("name"))
            if code:
                return _format_patch_version(code)

    # 1b. Star Citizen Wiki API /game-versions (Liste)
    probed_list = probe_wiki_endpoint("/game-versions", {"limit": 20})
    if probed_list:
        _, payload = probed_list
        rows = payload.get("data", payload) if isinstance(payload, dict) else payload
        if isinstance(rows, list) and rows:
            chosen = next((r for r in rows if isinstance(r, dict) and r.get("is_default")), None)
            if not chosen:
                chosen = next(
                    (r for r in rows if isinstance(r, dict) and str(r.get("channel") or "").lower() == "live"),
                    rows[0],
                )
            if isinstance(chosen, dict):
                code = extract_text(chosen.get("code") or chosen.get("version") or chosen.get("name"))
                if code:
                    return _format_patch_version(code)

    # 2. Fallback: UEX Corp API 2.0 /game_versions
    headers = {"Authorization": f"Bearer {uex_token}"} if uex_token else {}
    uex_ver = http_get_json(f"{UEX_BASE}/game_versions", headers=headers)
    if isinstance(uex_ver, dict):
        data = uex_ver.get("data", uex_ver)
        if isinstance(data, dict):
            live = extract_text(data.get("live") or data.get("version") or data.get("ptu"))
            if live:
                return _format_patch_version(live)
        elif isinstance(data, list) and data:
            first = data[0]
            live = extract_text(first.get("live") or first.get("version") or first.get("name")) if isinstance(first, dict) else extract_text(first)
            if live:
                return _format_patch_version(live)

    return ""


def paginate_wiki(
    path: str,
    params: Optional[Dict[str, Any]] = None,
    max_pages: int = 0,
    delay_sec: float = 0.28,
    label: str = "",
) -> List[Dict[str, Any]]:
    base_params = dict(params or {})
    base_params.setdefault("limit", 100)
    base_params["page"] = 1

    probed = probe_wiki_endpoint(path, base_params)
    if not probed:
        print(f"  [-] Endpunkt nicht erreichbar: {path}")
        return []

    base_url, first_payload = probed
    items: List[Dict[str, Any]] = []

    def extract_rows(payload: Any) -> Tuple[List[Dict[str, Any]], int]:
        if isinstance(payload, list):
            return payload, 1
        rows = payload.get("data", []) if isinstance(payload, dict) else []
        meta = payload.get("meta", {}) if isinstance(payload, dict) else {}
        last_page = safe_int(meta.get("last_page") or meta.get("lastPage"), 1) or 1
        return rows if isinstance(rows, list) else [], last_page

    rows, last_page = extract_rows(first_payload)
    items.extend(rows)

    cap = min(last_page, max_pages) if max_pages > 0 else last_page
    tag = label or path
    print(f"  [+] {tag}: Seite 1/{cap} ({len(rows)} Einträge) via {base_url}")

    for page in range(2, cap + 1):
        time.sleep(delay_sec)
        p = dict(base_params)
        p["page"] = page
        url = f"{base_url}{path}?{urllib.parse.urlencode(p)}"
        payload = http_get_json(url)
        if not payload:
            break
        page_rows, _ = extract_rows(payload)
        if not page_rows:
            break
        items.extend(page_rows)
        if page % 5 == 0 or page == cap:
            print(f"      … {tag}: Seite {page}/{cap} (gesamt: {len(items)})")

    return items


# ============================================================================
# WORLD MERGER (erhält verifizierte Koordinaten & Struktur, ergänzt alles Neue)
# ============================================================================
class WorldBuilder:
    def __init__(self, seed: Dict[str, Any]):
        self.world = seed
        self.world.setdefault("meta", {})
        self.world.setdefault("systems", [])
        self.world.setdefault("jumpGates", [])
        self.world.setdefault("bodies", [])
        self.world.setdefault("locations", [])
        self.world.setdefault("shops", [])
        self.world.setdefault("components", [])
        self.world.setdefault("shipWeapons", [])
        self.world.setdefault("fpsWeapons", [])
        self.world.setdefault("ships", [])
        self.world.setdefault("commodities", [])
        self.world.setdefault("miningOres", [])
        self.world.setdefault("blueprints", [])
        self.world.setdefault("gear", [])

        # Fast lookup maps by canonical ID and normalized name
        self.body_by_id = {b["id"]: b for b in self.world["bodies"]}
        self.body_by_name = {b["name"].lower(): b["id"] for b in self.world["bodies"]}
        self.body_by_name.update(BODY_ALIASES)

        self.loc_by_id = {l["id"]: l for l in self.world["locations"]}
        self.loc_by_norm = {self._norm(l["name"]): l["id"] for l in self.world["locations"]}

        self.shop_by_id = {s["id"]: s for s in self.world["shops"]}
        self.shop_by_key: Dict[Tuple[str, str], str] = {
            (s["locationId"], self._norm(s["name"])): s["id"] for s in self.world["shops"]
        }

        self.comp_by_norm = {self._norm(c["name"]): c for c in self.world["components"]}
        self.sw_by_norm = {self._norm(w["name"]): w for w in self.world["shipWeapons"]}
        self.fps_by_norm = {self._norm(w["name"]): w for w in self.world["fpsWeapons"]}
        self.ship_by_norm = {self._norm(s["name"]): s for s in self.world["ships"]}
        self.cmd_by_norm = {self._norm(c["name"]): c for c in self.world["commodities"]}
        self.ore_by_norm = {self._norm(o["name"]): o for o in self.world["miningOres"]}
        self.bp_by_norm = {self._norm(bp["name"]): bp for bp in self.world["blueprints"]}
        self.gear_by_norm = {self._norm(g["name"]): g for g in self.world["gear"]}
        if not self.world["gear"]:
            self._seed_baseline_gear()

    def _seed_baseline_gear(self) -> None:
        """Befüllt fehlende Basis-Gegenstände (MedPens, Tools, Crates, Essen, Getränke) bei Upgrade alter world.json."""
        for sh in BASELINE_GEAR_SHOPS:
            if sh["id"] not in self.shop_by_id and sh["locationId"] in self.loc_by_id:
                entry = dict(sh)
                self.world["shops"].append(entry)
                self.shop_by_id[entry["id"]] = entry
                self.shop_by_key[(entry["locationId"], self._norm(entry["name"]))] = entry["id"]
        for item in BASELINE_GEAR_ITEMS:
            norm = self._norm(item["name"])
            if norm in self.gear_by_norm:
                continue
            cloned = json.loads(json.dumps(item))
            cloned["soldAt"] = [o for o in cloned.get("soldAt", []) if o["shopId"] in self.shop_by_id]
            self.world["gear"].append(cloned)
            self.gear_by_norm[norm] = cloned

    @staticmethod
    def _norm(text: str) -> str:
        return re.sub(r"[^a-z0-9]+", " ", str(text or "").lower()).strip()

    def _detect_system_and_body(self, *texts: str) -> Tuple[Optional[str], Optional[str]]:
        joined = " ".join(str(t or "") for t in texts).lower()
        body_id = None
        for alias, bid in self.body_by_name.items():
            if re.search(rf"\b{re.escape(alias)}\b", joined):
                body_id = bid
                break
        sys_id = None
        if body_id and body_id in self.body_by_id:
            sys_id = self.body_by_id[body_id]["systemId"]
        else:
            for candidate in ACTIVE_SYSTEMS:
                if re.search(rf"\b{candidate}\b", joined):
                    sys_id = candidate
                    break
        return sys_id, body_id

    def _classify_location(self, name: str, raw_type: str = "") -> Tuple[str, Optional[str]]:
        t = f"{name} {raw_type}".lower()
        if "cave" in t or "höhle" in t or "kudre ore" in t:
            ctype = "ship" if "ship" in t else ("vehicle" if "vehicle" in t or "drive" in t else "foot")
            return "cave", ctype
        if any(k in t for k in ("bunker", "ugf", "security post", "hdsf", "onyx", "facility")):
            return "bunker", None
        if any(k in t for k in ("distribution", "hdpc", "logistics")):
            return "distribution", None
        if any(k in t for k in ("prison", "klescher", "rehabilitation")):
            return "prison", None
        if any(k in t for k in ("scrap", "breaker", "salvage yard", "reclamation")):
            return "scrapyard", None
        if any(k in t for k in ("mining", "hdms", "shubin", "arccorp mining")):
            return "mining", None
        if re.search(r"\b(hur|cru|arc|mic)-l[1-5]\b", t) or "lagrange" in t:
            return "lagrange", None
        if any(k in t for k in ("station", "harbor", "port ", "tressler", "baijini", "seraphim", "grimhex", "checkmate", "orbituary", "ruin")):
            return "station", None
        if any(k in t for k in ("lorville", "orison", "area18", "new babbage", "levski", "landing zone", "city")):
            return "city", None
        return "outpost", None

    def ensure_location(
        self,
        name: str,
        system_hint: str = "",
        body_hint: str = "",
        raw_type: str = "",
        amenities: Optional[List[str]] = None,
        description: str = "",
    ) -> Optional[str]:
        clean_name = str(name or "").strip()
        if not clean_name:
            return None

        # Match existing location by normalized name or partial hub match
        norm = self._norm(clean_name)
        if norm in self.loc_by_norm:
            loc = self.loc_by_id[self.loc_by_norm[norm]]
            for am in amenities or []:
                if am not in loc["amenities"]:
                    loc["amenities"].append(am)
            return loc["id"]

        # Fuzzy match against well-known hubs (e.g., "Orison" inside "Orison - August Dunlow")
        for existing_norm, loc_id in self.loc_by_norm.items():
            if len(existing_norm) >= 5 and (existing_norm in norm or norm in existing_norm):
                loc = self.loc_by_id[loc_id]
                for am in amenities or []:
                    if am not in loc["amenities"]:
                        loc["amenities"].append(am)
                return loc_id

        sys_id, body_id = self._detect_system_and_body(system_hint, body_hint, clean_name)
        if sys_id not in ACTIVE_SYSTEMS:
            return None

        cat, cave_type = self._classify_location(clean_name, raw_type)
        loc_id = slugify(f"{sys_id}_{clean_name}", prefix="loc_")
        if loc_id in self.loc_by_id:
            return loc_id

        is_orbital = cat in ("station", "lagrange")
        surface = None
        orbit_pos = None
        if not is_orbital and body_id:
            lat, lon = deterministic_lat_lon(f"{body_id}:{clean_name}")
            surface = {"lat": lat, "lon": lon, "altKm": 0.0, "coordSource": "wiki-grid"}
        elif is_orbital:
            # Place orbital station deterministically near parent body or Lagrange ring
            h = hashlib.sha256(clean_name.encode("utf-8")).digest()
            ang = (int.from_bytes(h[0:2], "big") / 65535.0) * 6.28318
            rad = 14.0 + (int.from_bytes(h[2:4], "big") / 65535.0) * 28.0
            orbit_pos = [round(rad * __import__("math").cos(ang), 2), 0.5, round(rad * __import__("math").sin(ang), 2)]

        entry = {
            "id": loc_id,
            "systemId": sys_id,
            "bodyId": body_id,
            "name": clean_name,
            "category": cat,
            "surface": surface,
            "orbitPos": orbit_pos,
            "caveType": cave_type,
            "amenities": sorted(set(amenities or [])),
            "padSizes": ["S", "M", "L"] if cat in ("city", "station", "lagrange", "distribution") else (["S", "M"] if cat in ("mining", "outpost") else []),
            "description": description or f"Automatisch synchronisierter Standort ({cat}) in {sys_id.title()}.",
        }
        self.world["locations"].append(entry)
        self.loc_by_id[loc_id] = entry
        self.loc_by_norm[norm] = loc_id
        return loc_id

    def ensure_shop(self, shop_name: str, location_id: str, shop_type: str = "components") -> str:
        clean = str(shop_name or "Local Terminal").strip()
        key = (location_id, self._norm(clean))
        if key in self.shop_by_key:
            return self.shop_by_key[key]

        sid = slugify(f"{location_id}_{clean}", prefix="shop_")
        if sid in self.shop_by_id:
            self.shop_by_key[key] = sid
            return sid

        entry = {
            "id": sid,
            "locationId": location_id,
            "name": clean,
            "type": shop_type,
        }
        self.world["shops"].append(entry)
        self.shop_by_id[sid] = entry
        self.shop_by_key[key] = sid

        # Update location amenities
        loc = self.loc_by_id.get(location_id)
        if loc:
            am = "ship_dealer" if shop_type == "ships" else ("weapons" if "weapon" in shop_type else "components")
            if am not in loc["amenities"]:
                loc["amenities"].append(am)
        return sid

    def _upsert_offer(self, sold_at: List[Dict[str, Any]], shop_id: str, price: float) -> None:
        p = int(round(price))
        if p <= 0:
            return
        for offer in sold_at:
            if offer["shopId"] == shop_id:
                offer["price"] = p
                return
        sold_at.append({"shopId": shop_id, "price": p})

    def _extract_wiki_shops(self, raw_item: Dict[str, Any], shop_type: str) -> List[Tuple[str, float]]:
        offers: List[Tuple[str, float]] = []
        shops = raw_item.get("shops") or []
        if isinstance(shops, dict):
            shops = shops.get("data", [])
        if not isinstance(shops, list):
            return offers

        for sh in shops:
            if not isinstance(sh, dict):
                continue
            name_raw = extract_text(sh.get("name_raw") or sh.get("name"))
            loc_str = extract_text(sh.get("location") or sh.get("station") or sh.get("parent")) or name_raw
            parts = [p.strip() for p in re.split(r"\s[-–—|]\s", name_raw) if p.strip()]
            shop_name = parts[0] if parts else name_raw
            loc_hint = parts[-1] if len(parts) > 1 else loc_str
            loc_id = self.ensure_location(loc_hint, system_hint=loc_str, body_hint=loc_str)
            if not loc_id:
                continue

            price = 0.0
            for key in ("price", "base_price", "price_buy", "buy_price"):
                cand = safe_float(sh.get(key), 0.0) or 0.0
                if cand > 0:
                    price = cand
                    break
            if price <= 0 and isinstance(sh.get("items"), list) and sh["items"]:
                it0 = sh["items"][0]
                if isinstance(it0, dict):
                    price = safe_float(it0.get("base_price") or it0.get("price"), 0.0) or 0.0
            if price <= 0:
                price = safe_float(raw_item.get("base_price") or raw_item.get("price"), 0.0) or 0.0

            if price > 0:
                sid = self.ensure_shop(shop_name, loc_id, shop_type)
                offers.append((sid, price))
        return offers

    # --- Ingest Wiki Locations ---
    def ingest_wiki_locations(self, rows: List[Dict[str, Any]]) -> int:
        before = len(self.world["locations"])
        for r in rows:
            if not isinstance(r, dict):
                continue
            try:
                name = extract_text(r.get("name") or r.get("title"))
                if not name:
                    continue
                parent_name = extract_text(r.get("parent"))
                sys_name = extract_text(r.get("star_system") or r.get("system"))
                raw_type = extract_text(r.get("type") or r.get("location_type"))

                if raw_type.lower() in ("star", "planet", "moon", "system", "starsystem"):
                    continue

                amenities: List[str] = []
                raw_am = r.get("amenities") or []
                am_text = " ".join(
                    extract_text(a) for a in raw_am
                ).lower() if isinstance(raw_am, list) else extract_text(raw_am).lower()

                if "trade" in am_text or "commodity" in am_text:
                    amenities.append("trade")
                if "refinery" in am_text:
                    amenities.append("refinery")
                if "hospital" in am_text or "clinic" in am_text or "med" in am_text:
                    amenities.append("medbay")
                if "vehicle" in am_text or "garage" in am_text or "platinum bay" in am_text:
                    amenities.append("garage")
                if "hangar" in am_text or "landing" in am_text:
                    amenities.append("hangar")
                if "armistice" in am_text:
                    amenities.append("armistice")
                if "weapon" in am_text or "armor" in am_text:
                    amenities.append("weapons")
                if "ship" in am_text and "shop" in am_text:
                    amenities.append("ship_dealer")

                self.ensure_location(
                    name=name,
                    system_hint=sys_name,
                    body_hint=parent_name,
                    raw_type=raw_type,
                    amenities=amenities,
                    description=extract_text(r.get("description"))[:240],
                )
            except Exception as exc:
                print(f"    [Warnung Location übersprungen] {r.get('name')}: {exc}")
        return len(self.world["locations"]) - before

    # --- Ingest Wiki Vehicles / Ships ---
    def ingest_wiki_vehicles(self, rows: List[Dict[str, Any]]) -> int:
        count = 0
        for r in rows:
            if not isinstance(r, dict):
                continue
            try:
                name = extract_text(r.get("name"))
                if not name:
                    continue
                norm = self._norm(name)
                mfr_name = extract_text(r.get("manufacturer")) or "Unknown"

                cargo = safe_int(r.get("cargo_capacity") or r.get("scu"), 0)
                size_raw = extract_text(r.get("size_class") or r.get("size")) or "Medium"
                crew_obj = r.get("crew")
                if isinstance(crew_obj, dict):
                    cmin = safe_int(crew_obj.get("min"), 1) or 1
                    cmax = safe_int(crew_obj.get("max"), cmin) or cmin
                    crew = f"{cmin}–{cmax}" if cmin != cmax else str(cmin)
                else:
                    crew = extract_text(crew_obj) or "1"

                foci = r.get("foci") or []
                role = extract_text(foci[0]) if (isinstance(foci, list) and foci) else (extract_text(r.get("type")) or "Ship")

                qd_size = 1 if size_raw.lower() in ("snub", "small", "1", "2") else (3 if size_raw.lower() in ("large", "capital", "5", "6") else 2)
                offers = self._extract_wiki_shops(r, "ships")
                img_url = extract_api_image(r)

                if norm in self.ship_by_norm:
                    ship = self.ship_by_norm[norm]
                    if cargo > 0:
                        ship["cargoScu"] = cargo
                    if img_url and not ship.get("image"):
                        ship["image"] = img_url
                    for sid, price in offers:
                        self._upsert_offer(ship["soldAt"], sid, price)
                else:
                    ship = {
                        "id": slugify(name, prefix="ship_"),
                        "name": name,
                        "manufacturer": mfr_name,
                        "role": role,
                        "size": size_raw,
                        "crew": crew,
                        "cargoScu": cargo,
                        "qdSize": qd_size,
                        "image": img_url or None,
                        "soldAt": [],
                    }
                    for sid, price in offers:
                        self._upsert_offer(ship["soldAt"], sid, price)
                    self.world["ships"].append(ship)
                    self.ship_by_norm[norm] = ship
                    count += 1
            except Exception as exc:
                print(f"    [Warnung Schiff übersprungen] {r.get('name')}: {exc}")
        return count

    # --- Ingest Wiki Items (Components + Ship Weapons + FPS Weapons) ---
    @staticmethod
    def _classify_gear(name: str, itype: str = "", sub: str = "", classification: str = "", uex_cat: str = "") -> Optional[Tuple[str, str, str]]:
        """Ordnet kaufbare Gegenstände in medical / tool / food / drink / storage ein.
        Liefert (category, categoryLabel, subType) oder None."""
        low_name = (name or "").lower()
        if not low_name or "placeholder" in low_name or "uninitialized" in low_name or "unintitialized" in low_name:
            return None
        combined = f"{itype} {sub} {classification} {uex_cat} {low_name}".lower()

        # 1) Medical (MedPens, ParaMed, MedGel, OxyPen)
        if (
            any(k in itype for k in ("medical", "medpen", "fps_consumable"))
            or any(k in combined for k in (
                "medpen", "hemozal", "roxaphen", "demexatrine", "cortico", "sterogen",
                "detoxpen", "resurgera", "opiop", "adrenapen", "paramed", "medgel",
                "medgun", "oxyp", "medical device", "medical attachment", "lifeguard"
            ))
            or ("medical" in uex_cat.lower() and "armor" not in combined and "helmet" not in combined)
        ):
            sub_t = "MedPen" if "pen" in low_name else ("Medical Tool" if any(k in low_name for k in ("paramed", "medgun", "lifeguard")) else "Medical")
            return ("medical", "Medizin", sub_t)

        # 2) Storage Crates (Personal Storage Boxes / Stor*All SCU Crates)
        if (
            any(k in combined for k in ("stor*all", "stor-all", "storall", "storage crate", "cargo box", "cargo container", "scu box", "scu crate"))
            or (any(k in itype for k in ("container", "cargo")) and any(k in low_name for k in ("scu", "crate", "box", "stor")))
            or ("container" in uex_cat.lower() and any(k in low_name for k in ("scu", "crate", "box", "stor")))
        ):
            return ("storage", "Behälter", "Personal Storage Crate")

        # 3) Tools & Utility Attachments (Multi-Tool, Tractor Beams, Salvage/Mining/Cutter Tools)
        if (
            any(k in combined for k in (
                "multi-tool", "multitool", "pyro ryt", "truhold", "maxlift", "tractor beam",
                "orebit", "cambio", "oxytorch", "cutter attachment", "mining attachment",
                "salvage attachment", "quikflare", "flare"
            ))
            or (any(k in itype for k in ("gadget", "tool", "utility")) and "ship" not in combined and "armor" not in combined)
            or (any(k in uex_cat.lower() for k in ("tool", "gadget", "utility")) and "ship" not in combined)
        ):
            sub_t = "Tractor Beam" if "tractor" in low_name else ("Multi-Tool" if "multi" in low_name else "Tool")
            return ("tool", "Tools", sub_t)

        # 4) Drinks (Water, Cruz, Fizz, Pips, Energy Drinks, Coffee, Soda, Beer, Wine)
        if (
            any(k in itype for k in ("drink", "bottle", "beverage"))
            or any(k in uex_cat.lower() for k in ("drink", "beverage"))
            or any(k in low_name for k in (
                "cruz ", "vestal", "water", "fizz", "pips", "soda", "cola", "juice",
                "coffee", "tea", "latte", "espresso", "smoothee", "smoothie", "beer",
                "ale", "lager", "wine", "whiskey", "vodka", "energy drink", "hydration",
                "cocktail", "sparkling", "kombucha", "vesta"
            ))
        ):
            return ("drink", "Getränke", "Drink")

        # 5) Food (Burritos, Hot Dogs, Burgers, MRE, Bars, Noodles, Rice, Fruit, Snacks)
        if (
            "food" in itype
            or "food" in uex_cat.lower()
            or any(k in low_name for k in (
                "burrito", "hot dog", "hotdog", "double dog", "burger", "whammer", "sandwich",
                "mre", "ration", "nutrition bar", "protein bar", "granola", "noodle", "ramen",
                "rice", "taco", "pizza", "soup", "steak", "wrap", "salad", "pasta", "snack",
                "bar (", "cookie", "muffin", "donut", "jerky", "pitambu", "medmon", "reventa",
                "prota", "lunes", "fruit", "apple", "pear", "berry", "cake", "pie"
            ))
        ):
            return ("food", "Essen", "Food")

        return None

    def ingest_wiki_items(self, rows: List[Dict[str, Any]]) -> Dict[str, int]:
        stats = {"components": 0, "shipWeapons": 0, "fpsWeapons": 0, "gear": 0}
        for r in rows:
            if not isinstance(r, dict):
                continue
            try:
                name = extract_text(r.get("name"))
                if not name:
                    continue
                itype = extract_text(r.get("type")).lower()
                sub = extract_text(r.get("sub_type")).lower()
                classification = extract_text(r.get("classification")).lower()
                combined = f"{itype} {sub} {classification} {name}".lower()

                mfr_name = extract_text(r.get("manufacturer")) or "Unknown"
                size = safe_int(r.get("size"), 1) or 1
                grade = (extract_text(r.get("grade")) or "C").upper()
                item_class = extract_text(r.get("class")) or "Civilian"
                norm = self._norm(name)

                # 1) SHIP WEAPONS & MISSILES
                if any(k in itype for k in ("weapongun", "missile", "bomb", "turret")) or "ship.weapon" in classification:
                    offers = self._extract_wiki_shops(r, "ship_weapons")
                    is_missile = "missile" in combined or "torpedo" in combined or "bomb" in combined
                    if is_missile:
                        dmg_class = "missile"
                        wtype = "Missile / Torpedo"
                    elif "distortion" in combined:
                        dmg_class = "distortion"
                        wtype = "Distortion Weapon"
                    elif any(k in combined for k in ("ballistic", "gatling", "mass driver", "scattergun")):
                        dmg_class = "ballistic"
                        wtype = "Ballistic Gatling" if "gatling" in combined else "Ballistic Cannon"
                    else:
                        dmg_class = "laser"
                        wtype = "Laser Repeater" if "repeater" in combined else "Laser Cannon"

                    wp = r.get("vehicle_weapon") or r.get("weapon") or r.get("missile") or {}
                    w_stats = _extract_weapon_telemetry(r, wp, is_fps=False)

                    if norm in self.sw_by_norm:
                        target = self.sw_by_norm[norm]
                        target["stats"] = _merge_stats(target.get("stats"), w_stats)
                        for sid, price in offers:
                            self._upsert_offer(target["soldAt"], sid, price)
                    else:
                        entry = {
                            "id": slugify(name, prefix="sw_"),
                            "name": name,
                            "weaponType": wtype,
                            "damageClass": dmg_class,
                            "size": size,
                            "manufacturer": mfr_name,
                            "stats": w_stats,
                            "soldAt": [],
                        }
                        for sid, price in offers:
                            self._upsert_offer(entry["soldAt"], sid, price)
                        self.world["shipWeapons"].append(entry)
                        self.sw_by_norm[norm] = entry
                        stats["shipWeapons"] += 1
                    continue

                # 2) FPS / PLAYER WEAPONS & UTILITY TOOLS
                if "weaponpersonal" in itype or "fps.weapon" in classification or (
                    "tractor" in combined and any(k in combined for k in ("maxlift", "multi-tool", "pyro ryt"))
                ):
                    offers = self._extract_wiki_shops(r, "fps_weapons")
                    if any(k in combined for k in ("sniper", "marksman", "p6-lr", "a03", "scalpel", "arrowhead")):
                        wcls, wlbl = "sniper", "Sniper"
                    elif any(k in combined for k in ("lmg", "fs-9", "demeco", "f55")):
                        wcls, wlbl = "lmg", "LMG"
                    elif any(k in combined for k in ("smg", "c54", "p8-sc", "custodian", "lumin")):
                        wcls, wlbl = "smg", "SMG"
                    elif any(k in combined for k in ("shotgun", "br-2", "ravager", "devastator", "r97")):
                        wcls, wlbl = "shotgun", "Shotgun"
                    elif any(k in combined for k in ("pistol", "revolver", "coda", "arclight", "lh86", "s-38", "salvo")):
                        wcls, wlbl = "pistol", "Pistole"
                    elif any(k in combined for k in ("railgun", "launcher", "grenade", "tractor", "multi-tool", "medgun", "heavy")):
                        wcls, wlbl = "heavy", "Schwer / Tool"
                    else:
                        wcls, wlbl = "assault_rifle", "Sturmgewehr"

                    dmg_type = "Plasma" if "plasma" in combined else (
                        "Energy" if any(k in combined for k in ("laser", "energy", "volt", "electron")) else (
                            "Utility" if any(k in combined for k in ("tractor", "multi-tool", "medgun")) else "Ballistic"
                        )
                    )

                    pw = r.get("personal_weapon") or r.get("weapon") or {}
                    f_stats = _extract_weapon_telemetry(r, pw, is_fps=True)

                    if norm in self.fps_by_norm:
                        target = self.fps_by_norm[norm]
                        target["stats"] = _merge_stats(target.get("stats"), f_stats)
                        for sid, price in offers:
                            self._upsert_offer(target["soldAt"], sid, price)
                    else:
                        entry = {
                            "id": slugify(name, prefix="fps_"),
                            "name": name,
                            "weaponClass": wcls,
                            "classLabel": wlbl,
                            "damageType": dmg_type,
                            "manufacturer": mfr_name,
                            "stats": f_stats,
                            "soldAt": [],
                        }
                        for sid, price in offers:
                            self._upsert_offer(entry["soldAt"], sid, price)
                        self.world["fpsWeapons"].append(entry)
                        self.fps_by_norm[norm] = entry
                        stats["fpsWeapons"] += 1
                    # Utility tools & medical devices (Multi-Tool, Tractor Beam, ParaMed) should ALSO appear in Gear & Items
                    if not self._classify_gear(name, itype, sub, classification):
                        continue

                # 3) SHIP COMPONENTS (QD, Shield, PowerPlant, Cooler, Mining/Salvage)
                comp_cat = None
                if "quantumdrive" in itype or "quantum drive" in combined:
                    comp_cat = "quantum_drive"
                elif "shield" in itype:
                    comp_cat = "shield"
                elif "powerplant" in itype or "power plant" in combined:
                    comp_cat = "power_plant"
                elif "cooler" in itype:
                    comp_cat = "cooler"
                elif "mininglaser" in itype or "salvage" in itype:
                    comp_cat = "utility"

                if comp_cat:
                    c_stats: Dict[str, Any] = {}
                    qd = r.get("quantum_drive")
                    sh_obj = r.get("shield")
                    pp_obj = r.get("power_plant")
                    if comp_cat == "quantum_drive" and isinstance(qd, dict):
                        spd = safe_float(qd.get("drive_speed") or qd.get("speed"))
                        spool = safe_float(qd.get("spool_up_time") or qd.get("spool_time"))
                        if spd and spd > 0:
                            c_stats["speedMms"] = round(spd / 1e6) if spd > 10000 else round(spd)
                        if spool and spool > 0:
                            c_stats["spoolSec"] = round(spool, 1)
                    elif comp_cat == "shield" and isinstance(sh_obj, dict):
                        hp = safe_float(sh_obj.get("max_shield_health") or sh_obj.get("hp"))
                        regen = safe_float(sh_obj.get("max_shield_regen") or sh_obj.get("regen"))
                        if hp and hp > 0:
                            c_stats["hp"] = round(hp)
                        if regen and regen > 0:
                            c_stats["regen"] = round(regen)
                    elif comp_cat == "power_plant" and isinstance(pp_obj, dict):
                        pwr = safe_float(pp_obj.get("power_output") or pp_obj.get("output"))
                        if pwr and pwr > 0:
                            c_stats["powerOutput"] = round(pwr)

                    offers = self._extract_wiki_shops(r, "components")
                    if norm in self.comp_by_norm:
                        target = self.comp_by_norm[norm]
                        target["stats"] = _merge_stats(target.get("stats"), c_stats)
                        for sid, price in offers:
                            self._upsert_offer(target["soldAt"], sid, price)
                    else:
                        entry = {
                            "id": slugify(name, prefix="cmp_"),
                            "name": name,
                            "category": comp_cat,
                            "size": size,
                            "grade": grade,
                            "class": item_class,
                            "manufacturer": mfr_name,
                            "stats": c_stats,
                            "soldAt": [],
                        }
                        for sid, price in offers:
                            self._upsert_offer(entry["soldAt"], sid, price)
                        self.world["components"].append(entry)
                        self.comp_by_norm[norm] = entry
                        stats["components"] += 1
                    continue

                # 4) BUYABLE GEAR, MEDICAL, TOOLS, FOOD, DRINKS & STORAGE CRATES
                gear_cls = self._classify_gear(name, itype, sub, classification)
                if gear_cls:
                    g_cat, g_lbl, g_sub = gear_cls
                    shop_type = "medical" if g_cat == "medical" else ("cargo" if g_cat == "storage" else "supplies")
                    offers = self._extract_wiki_shops(r, shop_type)
                    # Keep valid classified gear items (even if Wiki omitted shop links, UEX sync attaches live prices next)
                    if any(bad in combined for bad in ("playerdeco", "furniture", "chair", "table", "lamp", "plush", "poster", "trophy", "bobblehead", "flare_test")):
                        continue
                    g_stats: Dict[str, Any] = {}
                    food_obj = r.get("food") or r.get("consumable") or {}
                    if isinstance(food_obj, dict):
                        nutr = safe_float(food_obj.get("nutritional_density_rating") or food_obj.get("nutrition"))
                        hydr = safe_float(food_obj.get("hydration_efficacy_index") or food_obj.get("hydration"))
                        if nutr and nutr > 0:
                            g_stats["nutrition"] = f"+{int(round(nutr))}%" if nutr <= 100 else str(int(round(nutr)))
                        if hydr and hydr > 0:
                            g_stats["hydration"] = f"+{int(round(hydr))}%" if hydr <= 100 else str(int(round(hydr)))
                    scu_match = re.search(r"\b(\d+(?:\.\d+)?)\s*scu\b", name, re.I)
                    if g_cat == "storage" and scu_match:
                        g_stats["capacityScu"] = safe_float(scu_match.group(1), 1)

                    if norm in self.gear_by_norm:
                        target = self.gear_by_norm[norm]
                        target["stats"] = _merge_stats(target.get("stats"), g_stats)
                        for sid, price in offers:
                            self._upsert_offer(target["soldAt"], sid, price)
                    else:
                        entry = {
                            "id": slugify(name, prefix="gear_"),
                            "name": name,
                            "category": g_cat,
                            "categoryLabel": g_lbl,
                            "subType": g_sub,
                            "manufacturer": mfr_name,
                            "stats": g_stats,
                            "soldAt": [],
                        }
                        img = extract_api_image(r)
                        if img:
                            entry["image"] = img
                        for sid, price in offers:
                            self._upsert_offer(entry["soldAt"], sid, price)
                        self.world["gear"].append(entry)
                        self.gear_by_norm[norm] = entry
                        stats["gear"] += 1
            except Exception as exc:
                print(f"    [Warnung Item übersprungen] {r.get('name')}: {exc}")

        return stats


    # --- Ingest Wiki Blueprints (Crafting) ---
    def _extract_bp_ingredients(self, raw_bp: Dict[str, Any]) -> List[Dict[str, Any]]:
        """Extrahiert Zutaten / Ressourcen robust aus flachen oder verschachtelten Blueprint-Strukturen."""
        collected: List[Dict[str, Any]] = []
        seen_names: Dict[str, Dict[str, Any]] = {}

        def add_ing(name: str, qty_scu: Optional[float], qty_units: Optional[float], min_qual: Optional[float]) -> None:
            clean = str(name or "").strip()
            if not clean:
                return
            norm = self._norm(clean)
            if not norm:
                return
            # Match to known mining ore or commodity ID for 3D map highlighting
            ore_match = self.ore_by_norm.get(norm)
            cmd_match = self.cmd_by_norm.get(norm)
            res_id = ore_match["id"] if ore_match else (cmd_match["id"] if cmd_match else None)
            res_kind = "ore" if ore_match else ("commodity" if cmd_match else None)

            if norm in seen_names:
                existing = seen_names[norm]
                if qty_scu and qty_scu > 0:
                    existing["quantityScu"] = round((existing.get("quantityScu") or 0) + qty_scu, 3)
                if qty_units and qty_units > 0:
                    existing["quantityUnits"] = int(round((existing.get("quantityUnits") or 0) + qty_units))
                if min_qual and (not existing.get("minQuality") or min_qual > existing["minQuality"]):
                    existing["minQuality"] = int(round(min_qual))
                return

            item: Dict[str, Any] = {"name": clean}
            if res_id:
                item["resourceId"] = res_id
                item["resourceKind"] = res_kind
            if qty_scu is not None and qty_scu > 0:
                item["quantityScu"] = round(qty_scu, 3)
            elif qty_units is not None and qty_units > 0:
                item["quantityUnits"] = int(round(qty_units))
            if min_qual is not None and min_qual > 0:
                item["minQuality"] = int(round(min_qual))
            seen_names[norm] = item
            collected.append(item)

        def walk(node: Any, depth: int = 0) -> None:
            if depth > 6 or node is None:
                return
            if isinstance(node, list):
                for el in node:
                    walk(el, depth + 1)
                return
            if not isinstance(node, dict):
                return

            # Check if this node represents a resource/material leaf
            kind = str(node.get("kind") or node.get("type") or "").lower()
            res_name = extract_text(
                node.get("resource_name")
                or node.get("material_name")
                or node.get("commodity_name")
                or node.get("item_name")
                or node.get("resource")
                or node.get("material")
                or node.get("commodity")
                or (node.get("name") if kind in ("resource", "material", "commodity", "item", "ore", "ingredient", "") else "")
            )
            qty_scu = safe_float(
                node.get("quantity_scu")
                or node.get("scu")
                or node.get("amount_scu")
                or (node.get("quantity") if str(node.get("unit") or "").lower() == "scu" else None)
            )
            qty_units = safe_float(
                node.get("quantity_units")
                or node.get("count")
                or node.get("amount")
                or (node.get("quantity") if qty_scu is None else None)
            )
            min_qual = safe_float(node.get("min_quality") or node.get("minimum_quality") or node.get("quality"))

            # Recurse into child containers first if this is a group/tier/slot node
            child_keys = ("children", "inputs", "ingredients", "requirements", "materials", "resources", "parts", "costs", "items")
            has_children = any(isinstance(node.get(k), (list, dict)) and node.get(k) for k in child_keys)
            if has_children:
                for k in child_keys:
                    if node.get(k):
                        walk(node[k], depth + 1)
                # Only also add self if it explicitly carries a resource_name & quantity
                if node.get("resource_name") or node.get("material_name"):
                    add_ing(res_name, qty_scu, qty_units, min_qual)
            elif res_name and (qty_scu is not None or qty_units is not None or kind in ("resource", "material", "commodity", "ore", "ingredient")):
                add_ing(res_name, qty_scu, qty_units, min_qual)

        # Inspect top-level ingredient fields & first tier (Tier 1 base recipe)
        tiers = raw_bp.get("tiers")
        if isinstance(tiers, list) and tiers:
            walk(tiers[0], 0)
        for key in ("ingredients", "requirements", "materials", "resources", "aspects", "costs"):
            if raw_bp.get(key):
                walk(raw_bp[key], 0)

        return collected

    def ingest_wiki_blueprints(self, rows: List[Dict[str, Any]]) -> int:
        added = 0
        for r in rows:
            if not isinstance(r, dict):
                continue
            try:
                out_obj = r.get("output") if isinstance(r.get("output"), dict) else {}
                name = extract_text(
                    r.get("output_name")
                    or out_obj.get("name")
                    or r.get("name")
                    or r.get("title")
                    or r.get("key")
                )
                if not name:
                    continue

                raw_cat = extract_text(
                    r.get("category_name")
                    or r.get("category")
                    or out_obj.get("type")
                    or out_obj.get("sub_type")
                    or r.get("type")
                )
                comb = f"{name} {raw_cat} {extract_text(r.get('output_class'))}".lower()

                if any(k in comb for k in ("armor", "armour", "helmet", "core", "arms", "legs", "undersuit", "backpack", "clothing", "jacket")):
                    cat, cat_lbl = "armor", "Rüstung"
                elif any(k in comb for k in ("weaponpersonal", "rifle", "smg", "lmg", "sniper", "shotgun", "pistol", "revolver", "railgun", "launcher", "fps", "optic", "barrel", "underbarrel", "magazine", "knife")):
                    cat, cat_lbl = "fps_weapon", "FPS-Waffe"
                elif any(k in comb for k in ("weapongun", "repeater", "cannon", "gatling", "missile", "torpedo", "turret", "ship weapon", "vehicle weapon")):
                    cat, cat_lbl = "ship_weapon", "Schiffswaffe"
                elif any(k in comb for k in ("quantum", "shield", "powerplant", "power plant", "cooler", "thruster", "component")):
                    cat, cat_lbl = "component", "Komponente"
                elif any(k in comb for k in ("medpen", "hemozal", "multi-tool", "multitool", "tractor", "maxlift", "medgun", "mining", "gadget", "tool", "salvage", "utility")):
                    cat, cat_lbl = "utility", "Tool & Utility"
                else:
                    cat, cat_lbl = "other", "Sonstiges"

                tiers = r.get("tiers") if isinstance(r.get("tiers"), list) else []
                t0 = tiers[0] if (tiers and isinstance(tiers[0], dict)) else {}

                craft_sec = safe_int(
                    r.get("craft_time_seconds")
                    or r.get("craft_time")
                    or t0.get("craft_time_seconds")
                    or t0.get("craft_time"),
                    0,
                )
                is_default = bool(r.get("is_default") or r.get("unlocked_by_default") or r.get("default"))
                tier_count = len(tiers) if tiers else max(1, safe_int(r.get("tier") or r.get("max_tier"), 1))

                # Unlock / Acquisition info
                unlock_parts: List[str] = []
                if is_default:
                    unlock_parts.append("Standard (ab Start verfügbar)")
                for uk in ("unlock_source", "obtainable_from", "acquisition", "source", "dismantle"):
                    val = r.get(uk)
                    if val:
                        txt = extract_text(val)
                        if txt and txt not in unlock_parts:
                            unlock_parts.append(txt)
                missions = r.get("missions") or r.get("mission_rewards") or r.get("rewards")
                if isinstance(missions, list) and missions:
                    mnames = [extract_text(m) for m in missions[:3] if extract_text(m)]
                    if mnames:
                        unlock_parts.append("Missionen: " + ", ".join(mnames))
                unlock_source = " • ".join(unlock_parts) if unlock_parts else ("Standard (ab Start verfügbar)" if is_default else "Missionen / Reputation / Loot")

                ingredients = self._extract_bp_ingredients(r)
                mfr = extract_text(r.get("manufacturer") or out_obj.get("manufacturer")) or ""
                img_url = extract_api_image(r) or extract_api_image(out_obj)
                desc = extract_text(r.get("description") or out_obj.get("description"))[:260]
                norm = self._norm(name)

                if norm in self.bp_by_norm:
                    bp = self.bp_by_norm[norm]
                    if ingredients:
                        bp["ingredients"] = ingredients
                    if craft_sec > 0:
                        bp["craftTimeSec"] = craft_sec
                    if img_url and not bp.get("image"):
                        bp["image"] = img_url
                    if desc and not bp.get("description"):
                        bp["description"] = desc
                    if unlock_source:
                        bp["unlockSource"] = unlock_source
                    bp["isDefault"] = is_default
                    bp["tiers"] = tier_count
                else:
                    bp = {
                        "id": slugify(name, prefix="bp_"),
                        "name": name,
                        "category": cat,
                        "categoryLabel": cat_lbl,
                        "manufacturer": mfr,
                        "isDefault": is_default,
                        "tiers": tier_count,
                        "craftTimeSec": craft_sec,
                        "unlockSource": unlock_source,
                        "ingredients": ingredients,
                        "image": img_url or None,
                        "description": desc or f"Crafting-Blueprint ({cat_lbl}) aus Star Citizen.",
                    }
                    self.world["blueprints"].append(bp)
                    self.bp_by_norm[norm] = bp
                    added += 1
            except Exception as exc:
                print(f"    [Warnung Blueprint übersprungen] {r.get('name') or r.get('output_name')}: {exc}")
        return added


    # --- Ingest UEX Corp API 2.0 Live Prices (Commodities, Items/Weapons, Ships) ---
    def ingest_uex(self, token: Optional[str]) -> Dict[str, int]:
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        summary = {"terminals": 0, "commodityPrices": 0, "itemPrices": 0, "shipPrices": 0}

        # 1. Terminals -> map id_terminal to our locationId & shopId
        print("  [*] UEX Corp: Lade Terminals …")
        term_resp = http_get_json(f"{UEX_BASE}/terminals", headers=headers)
        term_map: Dict[int, Dict[str, Any]] = {}
        if isinstance(term_resp, dict) and isinstance(term_resp.get("data"), list):
            for t in term_resp["data"]:
                tid = t.get("id")
                sys_name = str(t.get("star_system_name") or "")
                if sys_name.lower() not in ACTIVE_SYSTEMS:
                    continue
                loc_name = t.get("city_name") or t.get("space_station_name") or t.get("outpost_name") or t.get("name") or ""
                body_name = t.get("moon_name") or t.get("planet_name") or ""
                loc_id = self.ensure_location(loc_name, system_hint=sys_name, body_hint=body_name, amenities=["trade"])
                if tid and loc_id:
                    term_map[int(tid)] = {
                        "locId": loc_id,
                        "name": str(t.get("name") or loc_name),
                        "type": str(t.get("type") or "trade"),
                    }
            summary["terminals"] = len(term_map)
            print(f"  [+] UEX Terminals zugeordnet: {len(term_map)}")
        else:
            print("  [!] UEX Terminals nicht abrufbar (evtl. Token nötig: --uex-token).")
            return summary

        # 2. Commodity Live Prices
        print("  [*] UEX Corp: Lade Live-Warenpreise (/commodities_prices_all) …")
        cp_resp = http_get_json(f"{UEX_BASE}/commodities_prices_all", headers=headers)
        if isinstance(cp_resp, dict) and isinstance(cp_resp.get("data"), list):
            for row in cp_resp["data"]:
                tid = row.get("id_terminal")
                cname = row.get("commodity_name")
                if not tid or not cname or int(tid) not in term_map:
                    continue
                loc_id = term_map[int(tid)]["locId"]
                buy = safe_float(row.get("price_buy"), 0.0) or None
                sell = safe_float(row.get("price_sell"), 0.0) or None
                if not buy and not sell:
                    continue

                norm = self._norm(cname)
                if norm not in self.cmd_by_norm:
                    cmd = {
                        "id": slugify(cname, prefix="cmd_"),
                        "name": cname,
                        "category": str(row.get("commodity_kind") or "Commodity"),
                        "illegal": bool(row.get("is_illegal")),
                        "avgBuy": int(round(buy)) if buy else 0,
                        "avgSell": int(round(sell)) if sell else 0,
                        "markets": [],
                    }
                    self.world["commodities"].append(cmd)
                    self.cmd_by_norm[norm] = cmd

                cmd = self.cmd_by_norm[norm]
                existing_m = next((m for m in cmd["markets"] if m["locationId"] == loc_id), None)
                if existing_m:
                    if buy:
                        existing_m["buy"] = int(round(buy))
                    if sell:
                        existing_m["sell"] = int(round(sell))
                else:
                    cmd["markets"].append({
                        "locationId": loc_id,
                        "buy": int(round(buy)) if buy else None,
                        "sell": int(round(sell)) if sell else None,
                    })
                summary["commodityPrices"] += 1

            # Recompute average buy/sell across all live markets
            for cmd in self.world["commodities"]:
                buys = [m["buy"] for m in cmd["markets"] if m.get("buy")]
                sells = [m["sell"] for m in cmd["markets"] if m.get("sell")]
                if buys:
                    cmd["avgBuy"] = int(round(sum(buys) / len(buys)))
                if sells:
                    cmd["avgSell"] = int(round(sum(sells) / len(sells)))

        # 3. Item, Weapon & Supplies/Gear Terminal Prices
        uex_cat_map: Dict[int, str] = {}
        cat_resp = http_get_json(f"{UEX_BASE}/categories", headers=headers)
        if isinstance(cat_resp, dict) and isinstance(cat_resp.get("data"), list):
            for c_row in cat_resp["data"]:
                cid = c_row.get("id")
                cname = f"{c_row.get('section') or ''} {c_row.get('name') or ''}".strip()
                if cid and cname:
                    uex_cat_map[int(cid)] = cname

        print("  [*] UEX Corp: Lade Komponenten-, Waffen- & Ausrüstungspreise (/items_prices_all) …")
        ip_resp = http_get_json(f"{UEX_BASE}/items_prices_all", headers=headers)
        if isinstance(ip_resp, dict) and isinstance(ip_resp.get("data"), list):
            for row in ip_resp["data"]:
                tid = row.get("id_terminal")
                iname = row.get("item_name")
                price = safe_float(row.get("price_buy"), 0.0) or 0.0
                if not tid or not iname or price <= 0 or int(tid) not in term_map:
                    continue
                norm = self._norm(iname)
                tinfo = term_map[int(tid)]
                if norm in self.comp_by_norm:
                    sid = self.ensure_shop(tinfo["name"], tinfo["locId"], "components")
                    self._upsert_offer(self.comp_by_norm[norm]["soldAt"], sid, price)
                    summary["itemPrices"] += 1
                elif norm in self.sw_by_norm:
                    sid = self.ensure_shop(tinfo["name"], tinfo["locId"], "ship_weapons")
                    self._upsert_offer(self.sw_by_norm[norm]["soldAt"], sid, price)
                    summary["itemPrices"] += 1
                elif norm in self.fps_by_norm:
                    sid = self.ensure_shop(tinfo["name"], tinfo["locId"], "fps_weapons")
                    self._upsert_offer(self.fps_by_norm[norm]["soldAt"], sid, price)
                    summary["itemPrices"] += 1
                else:
                    # Also ingest / update buyable Gear (Food, Drinks, Medical, Tools, Storage Crates)
                    uex_cat_str = uex_cat_map.get(safe_int(row.get("id_category"), 0), "")
                    if norm in self.gear_by_norm:
                        g_entry = self.gear_by_norm[norm]
                        stype = "medical" if g_entry.get("category") == "medical" else ("cargo" if g_entry.get("category") == "storage" else "supplies")
                        sid = self.ensure_shop(tinfo["name"], tinfo["locId"], stype)
                        self._upsert_offer(g_entry["soldAt"], sid, price)
                        summary["itemPrices"] += 1
                    else:
                        g_cls = self._classify_gear(iname, uex_cat=uex_cat_str)
                        if g_cls:
                            g_cat, g_lbl, g_sub = g_cls
                            stype = "medical" if g_cat == "medical" else ("cargo" if g_cat == "storage" else "supplies")
                            sid = self.ensure_shop(tinfo["name"], tinfo["locId"], stype)
                            g_stats: Dict[str, Any] = {}
                            scu_m = re.search(r"\b(\d+(?:\.\d+)?)\s*scu\b", iname, re.I)
                            if g_cat == "storage" and scu_m:
                                g_stats["capacityScu"] = safe_float(scu_m.group(1), 1)
                            g_entry = {
                                "id": slugify(iname, prefix="gear_"),
                                "name": iname,
                                "category": g_cat,
                                "categoryLabel": g_lbl,
                                "subType": g_sub,
                                "manufacturer": str(row.get("company_name") or ""),
                                "stats": g_stats,
                                "soldAt": [],
                            }
                            self._upsert_offer(g_entry["soldAt"], sid, price)
                            self.world["gear"].append(g_entry)
                            self.gear_by_norm[norm] = g_entry
                            summary["itemPrices"] += 1

        # 4. Ship Purchase Prices
        print("  [*] UEX Corp: Lade Schiffspreise (/vehicles_purchases_prices_all) …")
        vp_resp = http_get_json(f"{UEX_BASE}/vehicles_purchases_prices_all", headers=headers)
        if isinstance(vp_resp, dict) and isinstance(vp_resp.get("data"), list):
            for row in vp_resp["data"]:
                tid = row.get("id_terminal")
                vname = row.get("vehicle_name")
                price = safe_float(row.get("price_buy"), 0.0) or 0.0
                if not tid or not vname or price <= 0 or int(tid) not in term_map:
                    continue
                norm = self._norm(vname)
                if norm in self.ship_by_norm:
                    tinfo = term_map[int(tid)]
                    sid = self.ensure_shop(tinfo["name"], tinfo["locId"], "ships")
                    self._upsert_offer(self.ship_by_norm[norm]["soldAt"], sid, price)
                    summary["shipPrices"] += 1

        return summary



    def enrich_thumbnails(self, scope: str = "core", thumb_size: int = 320, refresh: bool = False) -> int:
        """Befüllt fehlende Vorschaubilder (image) über die Star Citizen Wiki MediaWiki-API."""
        if scope == "none":
            return 0

        targets: List[Dict[str, Any]] = []
        # Always include systems, bodies, ships, major hubs, commodities & mining ores in 'core'
        targets.extend(self.world.get("systems", []))
        targets.extend(self.world.get("bodies", []))
        targets.extend(self.world.get("ships", []))
        targets.extend(self.world.get("commodities", []))
        targets.extend(self.world.get("miningOres", []))
        targets.extend(self.world.get("blueprints", []))
        targets.extend([x for x in self.world.get("gear", []) if x.get("soldAt")])
        targets.extend([
            l for l in self.world.get("locations", [])
            if l.get("category") in ("city", "station", "lagrange", "prison")
        ])

        if scope == "all":
            targets.extend(self.world.get("components", []))
            targets.extend(self.world.get("shipWeapons", []))
            targets.extend(self.world.get("fpsWeapons", []))
        else:
            # In 'core' mode include weapons & components that have active shops (most useful in-game)
            targets.extend([x for x in self.world.get("components", []) if x.get("soldAt")])
            targets.extend([x for x in self.world.get("shipWeapons", []) if x.get("soldAt")])
            targets.extend([x for x in self.world.get("fpsWeapons", []) if x.get("soldAt")])

        pending = [t for t in targets if t.get("name") and (refresh or not t.get("image"))]
        if not pending:
            return 0

        print(f"  [*] MediaWiki Thumbnails ({thumb_size}px): Prüfe {len(pending)} Einträge …")
        thumbs = fetch_mediawiki_thumbnails([t["name"] for t in pending], thumb_size=thumb_size)
        matched = 0
        for item in pending:
            raw_name = str(item.get("name") or "").strip()
            base_name = re.sub(r"\s*\([^)]*\)\s*$", "", raw_name).strip()
            url = thumbs.get(raw_name.lower()) or thumbs.get(base_name.lower())
            if url:
                item["image"] = url
                matched += 1
        return matched


def main() -> int:
    parser = argparse.ArgumentParser(description="Synchronisiert Star-Citizen-Daten nach data/world.json")
    parser.add_argument("--seed", default="data/world.json", help="Bestehende world.json als Koordinaten-Basis")
    parser.add_argument("--out", default="data/world.json", help="Zieldatei (Standard: data/world.json)")
    parser.add_argument("--max-pages", type=int, default=0, help="Seitenlimit pro Endpunkt (0 = alle Seiten)")
    parser.add_argument("--only", choices=["all", "wiki", "uex"], default="all", help="Welche Quellen abfragen")
    parser.add_argument("--uex-token", default=os.environ.get("UEX_API_TOKEN", ""), help="Optionaler UEX Corp API v2 Bearer-Token")
    parser.add_argument("--images", choices=["none", "core", "all"], default="core", help="Niedrig aufgelöste Vorschaubilder abrufen (Standard: core)")
    parser.add_argument("--thumb-size", type=int, default=320, help="Breite der Thumbnails in Pixeln (Standard: 320)")
    parser.add_argument("--refresh-images", action="store_true", help="Auch bereits vorhandene Bild-URLs neu abrufen")
    args = parser.parse_args()

    # Load existing seed (fallback to ./world.json if data/world.json doesn't exist yet)
    seed_path = args.seed
    if not os.path.exists(seed_path) and os.path.exists("world.json"):
        seed_path = "world.json"

    if os.path.exists(seed_path):
        with open(seed_path, "r", encoding="utf-8") as f:
            seed = json.load(f)
        print(f"[*] Basis-Snapshot geladen: {seed_path}")
    else:
        print(f"[!] Warnung: Keine Basisdatei ({seed_path}) gefunden – starte leer.")
        seed = {"meta": {}, "systems": [], "jumpGates": [], "bodies": [], "locations": [], "shops": []}

    builder = WorldBuilder(seed)

    if args.only in ("all", "wiki"):
        print("\n=== 1/2 STAR CITIZEN WIKI API SYNC ===")
        locs = paginate_wiki("/locations", {"limit": 100}, max_pages=args.max_pages, label="Locations")
        added_locs = builder.ingest_wiki_locations(locs)
        print(f"    -> +{added_locs} neue Orte/POIs integriert (gesamt: {len(builder.world['locations'])})")

        vehicles = paginate_wiki("/vehicles", {"limit": 100, "include": "shops"}, max_pages=args.max_pages, label="Vehicles")
        added_ships = builder.ingest_wiki_vehicles(vehicles)
        print(f"    -> +{added_ships} neue Schiffe integriert (gesamt: {len(builder.world['ships'])})")

        # Fetch Ship Components, Ship Weapons & FPS Weapons via targeted filters to avoid downloading 10.000+ cosmetics
        item_queries = [
            ("Quantum Drives", {"filter[type]": "QuantumDrive", "include": "shops"}),
            ("Shields", {"filter[type]": "Shield", "include": "shops"}),
            ("Power Plants", {"filter[type]": "PowerPlant", "include": "shops"}),
            ("Coolers", {"filter[type]": "Cooler", "include": "shops"}),
            ("Schiffswaffen (Guns)", {"filter[type]": "WeaponGun", "include": "shops"}),
            ("Raketen (Missiles)", {"filter[type]": "Missile", "include": "shops"}),
            ("FPS-Waffen (Personal)", {"filter[type]": "WeaponPersonal", "include": "shops"}),
            ("Essen (Food)", {"filter[type]": "Food", "include": "shops"}),
            ("Getränke (Drink)", {"filter[type]": "Drink", "include": "shops"}),
            ("Getränke (Bottle)", {"filter[type]": "Bottle", "include": "shops"}),
            ("Medizin & Verbrauch (Medical)", {"filter[type]": "FPS_Consumable", "include": "shops"}),
            ("Tools & Gadgets", {"filter[type]": "Gadget", "include": "shops"}),
            ("Behälter / Crates (Container)", {"filter[type]": "Container", "include": "shops"}),
            ("Fracht-Behälter (Cargo)", {"filter[type]": "Cargo", "include": "shops"}),
            ("Tool-Aufsätze (Attachments)", {"filter[type]": "WeaponAttachment", "include": "shops"}),
        ]
        tot_items = {"components": 0, "shipWeapons": 0, "fpsWeapons": 0, "gear": 0}
        for lbl, params in item_queries:
            rows = paginate_wiki("/items", params, max_pages=args.max_pages, label=lbl)
            st = builder.ingest_wiki_items(rows)
            for k in tot_items:
                tot_items[k] += st[k]
        print(
            f"    -> Neu: +{tot_items['components']} Komponenten, "
            f"+{tot_items['shipWeapons']} Schiffswaffen, +{tot_items['fpsWeapons']} FPS-Waffen, "
            f"+{tot_items['gear']} Gegenstände/Bedarf"
        )

        bp_rows = paginate_wiki("/blueprints", {"limit": 100}, max_pages=args.max_pages, label="Blueprints")
        added_bps = builder.ingest_wiki_blueprints(bp_rows)
        print(f"    -> +{added_bps} neue Blueprints integriert (gesamt: {len(builder.world['blueprints'])})")

    if args.only in ("all", "uex"):
        print("\n=== 2/2 UEX CORP API 2.0 (LIVE-PREISE) ===")
        uex_stats = builder.ingest_uex(args.uex_token or None)
        print(
            f"    -> Terminals: {uex_stats['terminals']}, Warenpreise: {uex_stats['commodityPrices']}, "
            f"Item/Waffen-Preise: {uex_stats['itemPrices']}, Schiffspreise: {uex_stats['shipPrices']}"
        )


    if args.images != "none":
        print("\n=== 3/3 VORSCHAUBILDER (WIKI THUMBNAILS) ===")
        matched_imgs = builder.enrich_thumbnails(scope=args.images, thumb_size=args.thumb_size, refresh=args.refresh_images)
        print(f"    -> +{matched_imgs} niedrig aufgelöste Vorschaubilder ({args.thumb_size}px) zugeordnet")

    # Aktuellen LIVE-Patch automatisch abfragen (Wiki API / UEX Fallback)
    live_patch = fetch_live_game_version(args.uex_token or None)
    if live_patch:
        builder.world["meta"]["gameVersion"] = live_patch
        print(f"\n[+] Aktueller LIVE-Patch erkannt: {live_patch}")
    elif not builder.world["meta"].get("gameVersion"):
        builder.world["meta"]["gameVersion"] = "4.x LIVE"

    # Update metadata & write atomically
    builder.world["meta"]["schemaVersion"] = "1.5.0"
    builder.world["meta"]["generatedAt"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    out_dir = os.path.dirname(args.out)
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)
    tmp_path = args.out + ".tmp"
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(builder.world, f, ensure_ascii=False, indent=2)
    os.replace(tmp_path, args.out)

    w = builder.world
    print("\n=== FERTIG ===")
    print(f"Gespeichert in: {args.out}")
    print(
        f"Bestand: {len(w['bodies'])} Planeten/Monde | {len(w['locations'])} Orte/POIs | "
        f"{len(w['shops'])} Shops | {len(w['ships'])} Schiffe | {len(w['components'])} Komponenten | "
        f"{len(w['shipWeapons'])} Schiffswaffen | {len(w['fpsWeapons'])} FPS-Waffen | "
        f"{len(w['gear'])} Gegenstände | {len(w['blueprints'])} Blueprints | {len(w['commodities'])} Waren | Patch: {w['meta'].get('gameVersion')}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
