// District analytics of Tashkent for the "Census 2026" tab: re-keys the file that the
// Shahar Pulse census pipeline builds (pipeline/build_dash.py in
// github.com/AsanAshirov/OpenData-Challenge, written as app/data/tk/dash.json there)
// to the SOATO codes this app uses, and spells Uzbek names with the letters ʻ and ʼ.
//
//   node 08-tk-census.mjs <path to dash.json>
//
// Output: public/data/tk/census.json
import fs from 'node:fs';
import path from 'node:path';
import { OUT, writeJson } from './lib.mjs';

const src = process.argv[2];
if (!src || !fs.existsSync(src)) {
  console.error('usage: node 08-tk-census.mjs <path to dash.json>');
  process.exit(1);
}
const dash = JSON.parse(fs.readFileSync(src, 'utf8'));

// the districts of Tashkent in this app: SOATO code and the readable id the pipeline uses
const region = JSON.parse(fs.readFileSync(path.join(OUT, 'geo/regions/1726.json'), 'utf8'));
const PIPELINE_SLUG = { sergeli: 'sirgali' };   // the pipeline keeps the older spelling
const soato = new Map(region.features.map(f => {
  const slug = f.properties.slug;
  return [`toshkent_shahri/${(PIPELINE_SLUG[slug] ?? slug).replace(/-/g, '_')}_tuman`, f.properties.id];
}));

const uz = s => (typeof s === 'string' ? s.replace(/‘/g, 'ʻ').replace(/’/g, 'ʼ') : s);
const districts = dash.districts.map(d => {
  const id = soato.get(d.id);
  if (!id) throw new Error('no SOATO code for ' + d.id);
  return { ...d, id, key: d.id, name_uz: uz(d.name_uz) };
});

const size = writeJson('tk/census.json', { ...dash, districts });
console.log(`tk/census.json: ${districts.length} districts, ${(size / 1024).toFixed(1)} KB`);
