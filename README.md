# STARMAP // CITIZEN — Interaktive 3D Star Citizen Sternenkarte

Browserbasierte, modulare 3D-Sternenkarte für **Stanton, Pyro und Nyx** mit Planeten-Globus-Zoomstufe (OM-1 bis OM-6), über 1.000 synchronisierbaren POIs, Schiffs-, Komponenten-, Schiffs- & FPS-Waffen-Finder, Handels- & Routenrechner sowie PWA-/Android-Unterstützung.

## 1. Veröffentlichung auf GitHub Pages (kostenlos)

1. Erstelle auf GitHub ein neues **Public**-Repository (z. B. `starmap-citizen`).
2. Lade den gesamten Inhalt dieses Ordners direkt ins Hauptverzeichnis (`index.html` muss auf oberster Ebene liegen).
3. Öffne im Repository **Settings → Pages** → wähle **Deploy from a branch** → Branch `main` / `/ (root)` → **Save**.
4. Nach ca. 1–2 Minuten ist die Karte unter `https://<dein-name>.github.io/<repo-name>/` erreichbar.

## 2. Automatischen 24h-Sync (ca. 01:00 Uhr nachts) aktivieren

Der Workflow `.github/workflows/sync-world.yml` ruft täglich um `00:00 UTC` (01:00 Uhr MEZ / 02:00 Uhr MESZ) automatisch `sync_world.py` auf und aktualisiert `data/world.json`:

1. Im Repository **Settings → Actions → General** öffnen.
2. Unter *Workflow permissions* **Read and write permissions** aktivieren → **Save**.
3. *(Optional für Live-Warenpreise)* Unter **Settings → Secrets and variables → Actions** ein neues Secret `UEX_API_TOKEN` mit deinem UEX-Corp-Token anlegen.
4. Unter dem Reiter **Actions → Sync Star Citizen World Data → Run workflow** kannst du den ersten Voll-Sync sofort manuell starten.

## 3. Eigene `.de`- oder `.com`-Domain anbinden

1. Beim Domain-Anbieter **4× A-Records** für `@` setzen:
   - `185.199.108.153`
   - `185.199.109.153`
   - `185.199.110.153`
   - `185.199.111.153`
2. Einen **CNAME-Record** für `www` auf `<dein-name>.github.io` setzen.
3. In GitHub unter **Settings → Pages → Custom domain** deine Domain eintragen und anschließend **Enforce HTTPS** aktivieren.

## 4. Android-App (`.apk`) erzeugen

Da die App bereits eine vollständige **PWA** (`manifest.json`, `sw.js`, Icons, Touch-Steuerung) ist:
- **Direkt auf dem Handy:** Webseite in Chrome/Edge öffnen → Menü → **App installieren**.
- **Als `.apk`-Datei:** Deine Live-URL auf [pwabuilder.com](https://www.pwabuilder.com/) eingeben und unter **Android → Package** direkt die fertige `.apk` (oder `.aab`) herunterladen.

## 5. Eigene Bilder & Farben anpassen

- **Farben:** Alle 5 Hauptfarben lassen sich zentral oben in `starmap-design.css` unter `:root` ändern.
- **Eigene Grafiken:** Bilder im Ordner `assets/` ablegen und per Objekt-ID in `data/custom-images.json` verknüpfen (wird von `sync_world.py` niemals überschrieben).
