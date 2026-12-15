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
    def ingest_wiki_items(self, rows: List[Dict[str, Any]]) -> Dict[str, int]:
        stats = {"components": 0, "shipWeapons": 0, "fpsWeapons": 0}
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
            except Exception as exc:
                print(f"    [Warnung Item übersprungen] {r.get('name')}: {exc}")

        return stats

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

        # 3. Item & Weapon Terminal Prices
        print("  [*] UEX Corp: Lade Komponenten- & Waffenpreise (/items_prices_all) …")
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
        ]
        tot_items = {"components": 0, "shipWeapons": 0, "fpsWeapons": 0}
        for lbl, params in item_queries:
            rows = paginate_wiki("/items", params, max_pages=args.max_pages, label=lbl)
            st = builder.ingest_wiki_items(rows)
            for k in tot_items:
                tot_items[k] += st[k]
        print(
            f"    -> Neu: +{tot_items['components']} Komponenten, "
            f"+{tot_items['shipWeapons']} Schiffswaffen, +{tot_items['fpsWeapons']} FPS-Waffen"
        )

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

    # Update metadata & write atomically
    builder.world["meta"]["schemaVersion"] = "1.3.0"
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
        f"{len(w['shipWeapons'])} Schiffswaffen | {len(w['fpsWeapons'])} FPS-Waffen | {len(w['commodities'])} Waren"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
