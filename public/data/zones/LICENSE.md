# License of the files in this folder

`zone-ids.png`, `zones.json` and `borders.json` are derived from
[timezone-boundary-builder](https://github.com/evansiroky/timezone-boundary-builder) release 2026f
(`timezones-with-oceans.geojson.zip`), which is made from OpenStreetMap data.

They are made available under the Open Database License 1.0:
https://opendatacommons.org/licenses/odbl/1-0/ (full text: `public/licenses/ODbL-1.0.txt`).
Any rights in individual contents of the database are licensed under the Database Contents
License 1.0: https://opendatacommons.org/licenses/dbcl/1-0/ (full text: `public/licenses/DbCL-1.0.txt`).

Attribution: Time zone boundaries: timezone-boundary-builder (Evan Siroky), data © OpenStreetMap contributors, ODbL 1.0.

They are rebuilt from the source by `npm run data` (tools/build-data.ts), which is the
documented way to reproduce them.
