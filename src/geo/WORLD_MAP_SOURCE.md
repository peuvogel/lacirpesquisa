# World country geometry

Source: [Natural Earth, Admin 0 countries, 1:50m](https://www.naturalearthdata.com/downloads/50m-cultural-vectors/50m-admin-0-countries-2/).
Download: https://naciscdn.org/naturalearth/50m/cultural/ne_50m_admin_0_countries.zip
Retrieved 2026-11-19. Public domain. Geometry and identifiers only; no statistical observations are bundled.

Archive SHA-256: `5fed433373581fa648920435f937d95f2d3c0200e067409c6478dcdf1b853139`.

`worldCountryCatalog.json` contains Natural Earth's names in Portuguese, English, Spanish and French, ISO identifiers and continents. `worldCountryPaths.json` contains the corresponding projected polygons. Antarctica is omitted from the interactive country map. Tiny territories follow the source's 1:50m coverage.

Rebuild with `scripts/analysis/prepare-world-map.py` (GeoPandas/Shapely) then `scripts/analysis/project-world-map.mjs` (d3-geo). Geometry is simplified by 0.06 degrees while preserving polygon topology, then projected with Natural Earth I and two-decimal SVG coordinates. Country boundaries are displayed as supplied by Natural Earth.
