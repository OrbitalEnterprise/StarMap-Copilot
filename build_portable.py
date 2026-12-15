#!/usr/bin/env python3
"""
build_portable.py — Erzeugt eine eigenständige starmap-portable.html für Doppelklick (file://)
Bündelt starmap-design.css, js/media.js, js/store.js, js/map-engine.js, js/ui.js, js/main.js
und bettet (falls vorhanden) data/world.json sowie data/custom-images.json direkt ein.

Verwendung:
  python build_portable.py
"""

from __future__ import annotations

import json
import os
import re
import sys


def read_first_existing(paths: list[str]) -> tuple[str, str]:
    for p in paths:
        if os.path.exists(p):
            with open(p, "r", encoding="utf-8") as f:
                return p, f.read()
    raise FileNotFoundError(f"Keine der Dateien gefunden: {paths}")


def strip_es_module_syntax(js_code: str) -> str:
    js_code = re.sub(r"^\s*import\s+.*?from\s+['\"][^'\"]+['\"];?\s*$", "", js_code, flags=re.MULTILINE)
    js_code = re.sub(r"^\s*export\s+(?=(class|function|const|let|var)\b)", "", js_code, flags=re.MULTILINE)
    return js_code.strip()


def main() -> int:
    _, html = read_first_existing(["index.html"])
    _, css = read_first_existing(["starmap-design.css"])
    _, media_js = read_first_existing(["js/media.js", "media.js"])
    _, store_js = read_first_existing(["js/store.js", "store.js"])
    _, engine_js = read_first_existing(["js/map-engine.js", "map-engine.js"])
    _, ui_js = read_first_existing(["js/ui.js", "ui.js"])
    _, main_js = read_first_existing(["js/main.js", "main.js"])

    embed_chunks = []

    for wpath in ["data/world.json", "world.json"]:
        if os.path.exists(wpath):
            with open(wpath, "r", encoding="utf-8") as f:
                world_obj = json.load(f)
            safe_json = json.dumps(world_obj, ensure_ascii=False).replace("</", "<\\/")
            embed_chunks.append(
                f"window.__EMBEDDED_WORLD__ = {safe_json};\n"
                f"window.__EMBEDDED_WORLD_SOURCE__ = 'Eingebetteter Snapshot ({wpath})';"
            )
            print(f"[+] Eingebettete Datenbasis: {wpath} ({len(world_obj.get('locations', []))} Orte)")
            break

    for cpath in ["data/custom-images.json", "custom-images.json"]:
        if os.path.exists(cpath):
            with open(cpath, "r", encoding="utf-8") as f:
                ci_obj = json.load(f)
            safe_ci = json.dumps(ci_obj, ensure_ascii=False).replace("</", "<\\/")
            embed_chunks.append(f"window.__EMBEDDED_CUSTOM_IMAGES__ = {safe_ci};")
            print(f"[+] Eingebettete Custom-Images: {cpath}")
            break

    store_clean = strip_es_module_syntax(store_js)
    if "__EMBEDDED_WORLD__" not in store_clean:
        embedded_hook = """    // 1b. Check embedded snapshot (portable single-file build)
    if (typeof window !== 'undefined' && window.__EMBEDDED_WORLD__ && window.__EMBEDDED_WORLD__.systems) {
      this.setWorldData(window.__EMBEDDED_WORLD__, window.__EMBEDDED_WORLD_SOURCE__ || 'Portable-Snapshot', false);
      return;
    }
"""
        store_clean = store_clean.replace(
            "for (const url of ['./data/world.json', './world.json'])",
            embedded_hook.strip() + "\n    for (const url of ['./data/world.json', './world.json'])",
            1,
        )

    bundled_js = "\n\n// ==========================================================================\n".join([
        "(function () {",
        "'use strict';",
        "\n".join(embed_chunks),
        "// --- MODULE: media.js ---\n" + strip_es_module_syntax(media_js),
        "// --- MODULE: store.js ---\n" + store_clean,
        "// --- MODULE: map-engine.js ---\n" + strip_es_module_syntax(engine_js),
        "// --- MODULE: ui.js ---\n" + strip_es_module_syntax(ui_js),
        "// --- MODULE: main.js ---\n" + strip_es_module_syntax(main_js),
        "})();",
    ])

    html = re.sub(r'^\s*<link\s+rel="(manifest|icon|apple-touch-icon)"[^>]*>\s*\n?', '', html, flags=re.MULTILINE)
    out_html = re.sub(
        r'<link\s+rel="stylesheet"\s+href="[^"]*starmap-design\.css"\s*/?>',
        lambda _: f"<style>\n{css}\n  </style>",
        html,
        count=1,
    )
    out_html = re.sub(
        r'<script\s+type="module"\s+src="[^"]*main\.js"\s*>\s*</script>',
        lambda _: f"<script>\n{bundled_js}\n  </script>",
        out_html,
        count=1,
    )

    out_path = "starmap-portable.html"
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(out_html)

    print(f"[✓] {out_path} erfolgreich erstellt ({round(os.path.getsize(out_path) / 1024, 1)} KB).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
