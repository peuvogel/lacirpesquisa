"""Prepare the bundled Natural Earth 1:50m map (public domain).
Usage: python3 scripts/analysis/prepare-world-map.py /tmp/ne_50m_admin_0_countries.zip /tmp/world-prepared.json
Source: https://naciscdn.org/naturalearth/50m/cultural/ne_50m_admin_0_countries.zip
"""
import json, sys
import geopandas as gpd
from shapely.geometry import mapping
frame = gpd.read_file('zip://' + sys.argv[1])
result = []
for _, row in frame.iterrows():
    def code(*keys):
        return next((str(row[k]) for k in keys if str(row.get(k, '')) not in ['', '-99', '-099', 'nan', 'None']), '')
    iso3 = code('ISO_A3_EH', 'ISO_A3', 'ADM0_A3')
    aliases = list(dict.fromkeys(str(row[k]) for k in ['ADMIN', 'NAME', 'NAME_LONG', 'NAME_EN', 'NAME_PT', 'NAME_ES', 'NAME_FR'] if str(row.get(k, '')) not in ['', 'nan', '-99', 'None']))
    result.append(dict(iso3=iso3, iso2=code('ISO_A2_EH', 'ISO_A2'), numeric=code('ISO_N3_EH', 'ISO_N3', 'UN_A3'), sourceId=code('ADM0_A3'), name=code('NAME_PT', 'NAME_EN', 'ADMIN'), continent=code('CONTINENT'), aliases=aliases,
                       geometry=mapping(row.geometry.simplify(.06, preserve_topology=True))))
with open(sys.argv[2], 'w') as out:
    json.dump(result, out)
