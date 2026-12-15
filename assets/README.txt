STARMAP // CITIZEN — EIGENE GRAFIKEN (assets/)
===============================================

Lege eigene Bilder einfach in passende Unterordner ab, z. B.:
  assets/bodies/hurston.webp
  assets/ships/cutlass_black.webp
  assets/weapons/fs9.png
  assets/locations/orison.webp

Verknuepfe sie dann in data/custom-images.json ueber die Objekt-ID
(die ID siehst du direkt im Inspektor unter dem Namen):

{
  "overrides": {
    "hurston": "assets/bodies/hurston.webp",
    "ship_cutlass_black": "assets/ships/cutlass_black.webp",
    "fps_fs9": "assets/weapons/fs9.png"
  }
}

EMPFOHLENE FORMATE & GROESSEN:
- Format: WebP (beste Wahl), PNG (mit Transparenz fuer Waffen/Teile), JPG oder SVG
- Planeten / Monde / Systeme: 256 x 256 px (1:1 Quadrat, wird rund dargestellt)
- Schiffe / Orte / Stationen: 320 x 220 px (Querformat ca. 4:3 / 16:10, object-fit: cover)
- Waffen / Komponenten / Waren: 320 x 220 px (Querformat, transparenter Hintergrund, object-fit: contain)
- Ziel-Dateigroesse: 10 bis 40 KB pro Bild fuer blitzschnelle Ladezeiten im Web.
