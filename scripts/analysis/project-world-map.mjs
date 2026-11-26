// node scripts/analysis/project-world-map.mjs /tmp/lacir-world-prepared.json
import { readFileSync, writeFileSync } from 'node:fs';
import { geoArea, geoNaturalEarth1, geoPath } from 'd3-geo';
const source = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const features = source.filter(({ iso3 }) => iso3 !== 'ATA').map((country) => {
  const feature = { type: 'Feature', properties: {}, geometry: country.geometry };
  // Winding is corrected per polygon: multipart countries can contain rings
  // with different source orientation, which would otherwise fill the ocean.
  const polygons = feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates;
  for (const coordinates of polygons) {
    if (geoArea({ type: 'Polygon', coordinates }) > 2 * Math.PI) for (const ring of coordinates) ring.reverse();
  }

  return { country, feature };
});
const projection = geoNaturalEarth1().fitExtent([[8, 8], [952, 462]], { type: 'FeatureCollection', features: features.map(({ feature }) => feature) });
const path = geoPath(projection).digits(2);
const rawCountries = features.map(({ country, feature }) => {
  const { geometry, ...metadata } = country;
  return { ...metadata, d: path(feature) };
});
const grouped = new Map();
for (const country of rawCountries) { if (!grouped.has(country.iso3)) grouped.set(country.iso3, []); grouped.get(country.iso3).push(country); }
const countries = [...grouped.values()].map((group) => {
  const main = group.find(({ iso3, sourceId }) => iso3 === sourceId) ?? group[0];
  return { ...main, aliases: [...new Set(group.flatMap(({ aliases }) => aliases))], d: group.map(({ d }) => d).join('') };
});
writeFileSync('src/geo/worldCountryCatalog.json', JSON.stringify(countries.map(({ d, ...country }) => country)));
writeFileSync('src/geo/worldCountryPaths.json', JSON.stringify(countries.map(({ iso3, d }) => ({ iso3, d }))));
console.log(`Prepared ${countries.length} country and territory polygons.`);
