// Environment and benchmark data from free public APIs (no keys).
//   stats/environment.json  heat (ERA5-Land) and air (CAMS) for the 14 regions and Tashkent's 12 districts;
//                           regions are sampled at their administrative centre, not the geometric centre
//   stats/benchmarks.json   Uzbekistan next to its Central Asian neighbours (World Bank WDI)
// Every figure is computed from an API response. A series the API does not return is
// left out and listed in the report; nothing is estimated or filled in.
// Raw responses are cached in .cache/env/; run with --refresh to download them again.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { booleanPointInPolygon } from '@turf/turf';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../../public/data');
const CACHE = path.join(HERE, '.cache/env');
const REFRESH = process.argv.includes('--refresh');
const UA = { 'User-Agent': 'shahar-data/0.1' };
fs.mkdirSync(CACHE, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round = (x, d = 1) => Math.round(x * 10 ** d) / 10 ** d;
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const rdGeo = (f) => JSON.parse(fs.readFileSync(path.join(OUT, f), 'utf8'));
const problems = []; // everything that failed or was skipped, printed at the end

// Fetch JSON with an on-disk cache. Returns { data, cached }.
// Rate-limit answers (HTTP 429) are retried after a pause; other errors are thrown.
async function getJson(key, url) {
  const file = path.join(CACHE, `${key}.json`);
  if (!REFRESH && fs.existsSync(file)) return { data: JSON.parse(fs.readFileSync(file, 'utf8')), cached: true };
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: UA });
    const text = await res.text();
    if (res.ok) {
      const data = JSON.parse(text);
      fs.writeFileSync(file, text);
      return { data, cached: false };
    }
    // An hourly or daily quota will not clear by waiting a minute, so give up at once.
    const retryable = (res.status === 429 && !/hourly|daily/i.test(text)) || res.status >= 500;
    if (!retryable || attempt >= 4) throw new Error(`HTTP ${res.status} ${text.slice(0, 200)}`);
    console.log(`  HTTP ${res.status}, waiting 65 s (attempt ${attempt})`);
    await sleep(65_000);
  }
}

// ---------------------------------------------------------------- areas
// Both APIs answer for a single point. The geometric centre of a region is a poor choice:
// it can lie in empty desert or high in the mountains (the centre of Tashkent Region is
// at about 2,650 m), far from where people live. A region is therefore sampled at its
// administrative centre, taken from OpenStreetMap: place nodes tagged capital=4 plus the
// admin_centre members of the admin_level=4 boundary relations (Karshi and Termez carry
// no capital tag). Each node is matched to its region by point-in-polygon.
// Tashkent city and its districts are compact and flat, so they use their own centres.
const CITY = '1726';
const CAPITALS_QUERY = '[out:json][timeout:90];area["ISO3166-1"="UZ"][admin_level=2]->.uz;' +
  '(node(area.uz)[place][capital=4];rel(area.uz)[boundary=administrative][admin_level=4];node(r:"admin_centre"););out body;';
let capitalNodes = [];
try {
  const { data } = await getJson('osm_capitals', `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(CAPITALS_QUERY)}`);
  capitalNodes = data.elements.filter((e) => e.type === 'node' && e.tags?.place);
} catch (e) {
  problems.push(`OSM capitals: ${e.message}; regions sampled at their geometric centre`);
}
const areas = []; // { id, name, center:[lon,lat] (the sampled point), district, samplePoint? }
for (const f of rdGeo('geo/country.json').features) {
  const p = f.properties, id = String(p.id);
  const area = { id, name: p.name.en, center: p.center, district: false };
  if (id !== CITY) {
    const inside = capitalNodes.filter((n) => booleanPointInPolygon([n.lon, n.lat], f));
    // A node tagged capital=4 wins over one that is only an admin_centre member.
    const cap = inside.find((n) => n.tags.capital === '4') ?? inside[0];
    if (cap) {
      const t = cap.tags;
      area.center = [round(cap.lon, 5), round(cap.lat, 5)];
      area.samplePoint = {
        osm: cap.id,
        name: { ru: t['name:ru'] ?? t.name, uz: t['name:uz'] ?? t.name, en: t['name:en'] ?? t.name },
      };
    } else problems.push(`region ${id}: no administrative centre found in OSM, sampled at the geometric centre`);
  }
  areas.push(area);
}
for (const f of rdGeo('geo/regions/1726.json').features) {
  const p = f.properties;
  areas.push({ id: String(p.id), name: p.name.en, center: p.center, district: true });
}
const districts = areas.filter((a) => a.district);
const out = Object.fromEntries(areas.map((a) => [a.id, { center: a.center, ...(a.samplePoint && { samplePoint: a.samplePoint }) }]));
const emptySize = (a) => (a.samplePoint ? 2 : 1); // number of keys an area has before any data is added

// Ask Open-Meteo for several points at once. The answer is an array in the order
// of the request (a bare object when only one point was sent).
async function openMeteo(tag, base, query, batchSize, pauseMs) {
  const results = new Map(); // area id -> response for that point
  for (let i = 0; i < areas.length; i += batchSize) {
    const batch = areas.slice(i, i + batchSize);
    const url = `${base}?latitude=${batch.map((a) => a.center[1]).join(',')}` +
      `&longitude=${batch.map((a) => a.center[0]).join(',')}&${query}`;
    // The cache key covers the whole request, so changed coordinates are fetched again.
    const key = `${tag}_${batch[0].id}_${crypto.createHash('sha1').update(url).digest('hex').slice(0, 10)}`;
    try {
      const { data, cached } = await getJson(key, url);
      const list = Array.isArray(data) ? data : [data];
      if (list.length !== batch.length) throw new Error(`asked for ${batch.length} points, got ${list.length}`);
      batch.forEach((a, k) => results.set(a.id, list[k]));
      console.log(`  ${tag} ${batch.map((a) => a.id).join(' ')} ${cached ? '(cache)' : 'ok'}`);
      if (!cached && i + batchSize < areas.length) await sleep(pauseMs);
    } catch (e) {
      problems.push(`${tag}: batch ${batch.map((a) => a.id).join(',')} failed: ${e.message}`);
      console.log(`  ${tag} batch failed: ${e.message}`);
    }
  }
  return results;
}

// ---------------------------------------------------------------- heat (ERA5-Land)
// The model is pinned. Without models= the archive answers with its "best match", which
// switches source between 2016 and 2017 and so shifts the second period against the first.
const HEAT_FROM = 2000, HEAT_TO = 2025;
console.log('Heat: Open-Meteo archive (ERA5-Land)');
const heatRaw = await openMeteo(
  'heat', 'https://archive-api.open-meteo.com/v1/archive',
  `start_date=${HEAT_FROM}-01-01&end_date=${HEAT_TO}-12-31&daily=temperature_2m_max&models=era5_land&timezone=Asia%2FTashkent`,
  5, 20_000,
);

const heatCells = new Map(); // area id -> "lat,lon" of the model cell that answered
for (const a of areas) {
  const r = heatRaw.get(a.id);
  if (!r?.daily) continue;
  heatCells.set(a.id, `${r.latitude},${r.longitude}`);
  out[a.id].elevation = r.elevation; // metres, as used by the API for this point
  const byYear = {}; // year -> { n, missing, d35, d40, jul:[] }
  r.daily.time.forEach((day, i) => {
    const y = day.slice(0, 4), t = r.daily.temperature_2m_max[i];
    const s = (byYear[y] ??= { n: 0, missing: 0, d35: 0, d40: 0, jul: [] });
    s.n++;
    if (t == null) { s.missing++; return; }
    if (t >= 35) s.d35++;
    if (t >= 40) s.d40++;
    if (day.slice(5, 7) === '07') s.jul.push(t);
  });
  const hot35 = {}, hot40 = {}, tmaxJul = {};
  for (const [y, s] of Object.entries(byYear)) {
    // A day count is only meaningful for a complete year.
    const full = s.n >= 365 && s.missing === 0;
    if (!full) { problems.push(`heat ${a.id} ${y}: ${s.missing} of ${s.n} days missing, year left out`); continue; }
    hot35[y] = s.d35;
    hot40[y] = s.d40;
    if (s.jul.length === 31) tmaxJul[y] = round(mean(s.jul), 1);
  }
  // Decade means need all ten years; otherwise the field is not written.
  const decade = (from, to) => {
    const v = [];
    for (let y = from; y <= to; y++) if (hot35[y] != null) v.push(hot35[y]);
    return v.length === to - from + 1 ? round(mean(v), 1) : undefined;
  };
  Object.assign(out[a.id], {
    hotDays35: hot35, hotDays40: hot40, tmaxJul,
    hot35_2000s: decade(2000, 2009), hot35_2016_25: decade(2016, 2025),
  });
}
const districtHeatCells = new Set(districts.map((d) => heatCells.get(d.id)).filter(Boolean));

// ---------------------------------------------------------------- air (CAMS)
// The API accepts older start dates but answers with nulls before its archive begins,
// so the request starts early and the first real value is read from the response.
const AIR_FROM = '2022-01-01', AIR_TO = '2025-12-31';
console.log('Air: Open-Meteo air quality (CAMS)');
const airRaw = await openMeteo(
  'air', 'https://air-quality-api.open-meteo.com/v1/air-quality',
  `hourly=pm2_5,pm10&start_date=${AIR_FROM}&end_date=${AIR_TO}&timezone=Asia%2FTashkent`,
  6, 8_000,
);

const WHO_PM25_24H = 15; // µg/m³, WHO 2021 guideline for the 24-hour mean
const MIN_HOURS_PER_DAY = 18; // a day needs at least 75 % of its hours to get a daily mean
const MIN_YEAR_COVERAGE = 0.9; // a year needs at least 90 % of its hours to get an annual mean
const hoursIn = (y) => ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365) * 24;
let airFirst = null, airLast = null;
const air = {}; // area id -> { pm25, pm10, pm25DaysOver15 }

for (const a of areas) {
  const r = airRaw.get(a.id);
  if (!r?.hourly) continue;
  const h = r.hourly;
  const years = {}; // year -> { pm25:[], pm10:[], days:{ date -> [pm2.5 values] } }
  h.time.forEach((t, i) => {
    const y = t.slice(0, 4), s = (years[y] ??= { pm25: [], pm10: [], days: {} });
    if (h.pm2_5[i] != null) {
      s.pm25.push(h.pm2_5[i]);
      (s.days[t.slice(0, 10)] ??= []).push(h.pm2_5[i]);
      if (!airFirst || t < airFirst) airFirst = t;
      if (!airLast || t > airLast) airLast = t;
    }
    if (h.pm10[i] != null) s.pm10.push(h.pm10[i]);
  });
  const pm25 = {}, pm10 = {}, over = {};
  for (const [y, s] of Object.entries(years)) {
    const need = hoursIn(+y) * MIN_YEAR_COVERAGE;
    if (s.pm25.length >= need) {
      pm25[y] = round(mean(s.pm25), 1);
      over[y] = Object.values(s.days).filter((v) => v.length >= MIN_HOURS_PER_DAY && mean(v) > WHO_PM25_24H).length;
    }
    if (s.pm10.length >= need) pm10[y] = round(mean(s.pm10), 1);
  }
  if (Object.keys(pm25).length) air[a.id] = { pm25, pm10, pm25DaysOver15: over };
  else problems.push(`air ${a.id}: no full calendar year in the response`);
}

// The CAMS grid is coarse, so the districts of one city can all receive the same values.
// They count as identical when no annual value differs from the city value by more than 5 %.
const districtAir = districts.filter((d) => air[d.id]);
let maxRelDiff = 0;
if (air[CITY]) for (const d of districtAir) for (const k of ['pm25', 'pm10']) for (const [y, v] of Object.entries(air[d.id][k])) {
  const c = air[CITY][k][y];
  if (c) maxRelDiff = Math.max(maxRelDiff, Math.abs(v - c) / c);
}
const districtsIdentical = districtAir.length > 0 && !!air[CITY] && maxRelDiff <= 0.05;
for (const a of areas) {
  if (!air[a.id]) continue;
  if (a.district && districtsIdentical) continue; // the city-level value stands for all districts
  Object.assign(out[a.id], air[a.id]);
}

const SAMPLING = 'Each region is sampled at its regional administrative centre (OSM capital=4, or the admin_centre of the region boundary; see samplePoint), because the geometric centre of a region can lie in desert or mountains; "center" holds the sampled coordinates. Tashkent city and its districts are sampled at their own centres. Place names © OpenStreetMap contributors (ODbL).';
const airYears = [...new Set(Object.values(air).flatMap((v) => Object.keys(v.pm25)))].sort();
const environment = {
  generatedAt: new Date().toISOString(),
  meta: {
    heat: {
      source: 'Open-Meteo Historical Weather API (ERA5-Land, Copernicus/ECMWF)',
      url: 'https://open-meteo.com/en/docs/historical-weather-api',
      licence: 'CC BY 4.0',
      note: `Reanalysis model value at one point per area (see sampling), not a weather-station record. Daily maximum air temperature at 2 m, ${HEAT_FROM}-${HEAT_TO}, days in Asia/Tashkent time. hotDays35/hotDays40 = days per year with Tmax >= 35/40 °C; tmaxJul = mean daily maximum in July; hot35_2000s and hot35_2016_25 = mean hotDays35 per year over 2000-2009 and 2016-2025.`,
      sampling: SAMPLING,
      tashkentDistricts: `The 12 district centre points fall into ${districtHeatCells.size} model grid cell(s); districts in the same cell differ only by the API's elevation adjustment, so differences between districts are not meaningful.`,
    },
    air: {
      source: 'Open-Meteo Air Quality API (CAMS, Copernicus)',
      url: 'https://open-meteo.com/en/docs/air-quality-api',
      licence: 'CC BY 4.0',
      note: `Model estimate, ~40 km grid (CAMS global), at one point per area (see sampling); not a monitoring-station measurement. Annual PM10 in the west of the country is dominated by desert dust episodes. Hourly values available from ${airFirst} to ${airLast}; annual means for full calendar years only (${airYears.join(', ')}). pm25/pm10 = annual mean, µg/m³. pm25DaysOver15 = days whose daily mean PM2.5 exceeded ${WHO_PM25_24H} µg/m³ (WHO 24-hour guideline).`,
      tashkentDistricts: districtsIdentical
        ? `Not given per district: the model returns the same values for all 12 district centre points (largest difference from the city value in any annual figure: ${round(maxRelDiff * 100, 1)} %). Use the city-level value (${CITY}) for every district.`
        : `Given per district: annual values differ from the city value by up to ${round(maxRelDiff * 100, 1)} %.`,
      sampling: SAMPLING,
    },
  },
  areas: out,
};
// Areas for which neither API returned anything are not written at all.
for (const [id, v] of Object.entries(out)) if (Object.keys(v).length === emptySize(v)) { delete out[id]; problems.push(`area ${id}: no data, left out`); }
const envFile = path.join(OUT, 'stats/environment.json');
fs.writeFileSync(envFile, JSON.stringify(environment));

// ---------------------------------------------------------------- World Bank benchmarks
const COUNTRIES = {
  UZB: { ru: 'Узбекистан', uz: 'Oʻzbekiston', en: 'Uzbekistan' },
  KAZ: { ru: 'Казахстан', uz: 'Qozogʻiston', en: 'Kazakhstan' },
  KGZ: { ru: 'Кыргызстан', uz: 'Qirgʻiziston', en: 'Kyrgyzstan' },
  TJK: { ru: 'Таджикистан', uz: 'Tojikiston', en: 'Tajikistan' },
  TKM: { ru: 'Туркменистан', uz: 'Turkmaniston', en: 'Turkmenistan' },
};
const PCT_POP = { ru: '% населения', uz: 'aholiga nisbatan %', en: '% of population' };
const PER_1000 = { ru: 'на 1 000 жителей', uz: '1 000 aholiga', en: 'per 1,000 people' };
const INDICATORS = {
  'SP.URB.TOTL.IN.ZS': {
    title: { ru: 'Городское население', uz: 'Shahar aholisi', en: 'Urban population' },
    unit: PCT_POP, higherIsBetter: null,
  },
  'SP.POP.GROW': {
    title: { ru: 'Прирост населения', uz: 'Aholi oʻsishi', en: 'Population growth' },
    unit: { ru: '% в год', uz: 'yiliga %', en: '% per year' }, higherIsBetter: null,
  },
  'SP.POP.0014.TO.ZS': {
    title: { ru: 'Население в возрасте 0–14 лет', uz: '0–14 yoshdagi aholi', en: 'Population aged 0–14' },
    unit: PCT_POP, higherIsBetter: null,
  },
  'SE.PRM.ENRL.TC.ZS': {
    title: {
      ru: 'Учеников на одного учителя в начальной школе',
      uz: 'Boshlangʻich maktabda bir oʻqituvchiga toʻgʻri keladigan oʻquvchilar',
      en: 'Pupils per teacher, primary school',
    },
    unit: { ru: 'учеников на учителя', uz: 'oʻquvchi / oʻqituvchi', en: 'pupils per teacher' }, higherIsBetter: false,
  },
  'SH.MED.BEDS.ZS': {
    title: { ru: 'Больничные койки', uz: 'Shifoxona oʻrinlari', en: 'Hospital beds' },
    unit: PER_1000, higherIsBetter: true,
  },
  'SH.MED.PHYS.ZS': {
    title: { ru: 'Врачи', uz: 'Shifokorlar', en: 'Physicians' },
    unit: PER_1000, higherIsBetter: true,
  },
  'EN.ATM.PM25.MC.M3': {
    title: {
      ru: 'PM2.5: среднегодовая концентрация, которой подвергается население',
      uz: 'PM2.5: aholi nafas oladigan havodagi oʻrtacha yillik miqdor',
      en: 'PM2.5: mean annual exposure',
    },
    unit: { ru: 'мкг/м³', uz: 'mkg/m³', en: 'µg/m³' }, higherIsBetter: false,
  },
  'NY.GDP.PCAP.PP.KD': {
    title: { ru: 'ВВП на душу населения по ППС', uz: 'Aholi jon boshiga YaIM (XQP boʻyicha)', en: 'GDP per capita, PPP' },
    unit: {
      ru: 'международные доллары в постоянных ценах 2021 г.',
      uz: '2021-yilgi oʻzgarmas narxlarda xalqaro dollar',
      en: 'constant 2021 international $',
    },
    higherIsBetter: true,
  },
  'SH.H2O.SMDW.ZS': {
    title: {
      ru: 'Доступ к безопасной питьевой воде',
      uz: 'Xavfsiz ichimlik suvidan foydalanish',
      en: 'Safely managed drinking water',
    },
    unit: PCT_POP, higherIsBetter: true,
  },
  'EG.ELC.ACCS.ZS': {
    title: { ru: 'Доступ к электроэнергии', uz: 'Elektr energiyasidan foydalanish', en: 'Access to electricity' },
    unit: PCT_POP, higherIsBetter: true,
  },
};

console.log('Benchmarks: World Bank WDI');
const bench = {
  generatedAt: new Date().toISOString(),
  meta: { source: 'World Bank, World Development Indicators', url: 'https://data.worldbank.org/', licence: 'CC BY 4.0' },
  indicators: {},
  countries: Object.fromEntries(Object.entries(COUNTRIES).map(([c, name]) => [c, { name, values: {} }])),
};
const wbNames = {}; // indicator code -> the World Bank's own English name, for the report
for (const [code, def] of Object.entries(INDICATORS)) {
  const url = `https://api.worldbank.org/v2/country/${Object.keys(COUNTRIES).join(';')}/indicator/${code}?format=json&per_page=500&date=2010:2025`;
  let rows;
  try {
    const { data, cached } = await getJson(`wb_${code}`, url);
    // A good answer is [paging, rows]; an unknown code comes back as [{ message: [...] }].
    if (!Array.isArray(data) || !Array.isArray(data[1])) {
      throw new Error(data?.[0]?.message?.[0]?.value ?? 'no rows in response');
    }
    if (data[0].pages > 1) throw new Error(`response has ${data[0].pages} pages, expected 1`);
    rows = data[1];
    if (!cached) await sleep(500);
  } catch (e) {
    problems.push(`World Bank ${code}: ${e.message}; indicator left out`);
    try { fs.rmSync(path.join(CACHE, `wb_${code}.json`)); } catch {}
    continue;
  }
  let any = false;
  for (const iso of Object.keys(COUNTRIES)) {
    const series = {};
    for (const r of rows) {
      if (r.countryiso3code === iso && r.value != null) series[r.date] = round(r.value, 3);
    }
    const yearsWith = Object.keys(series).sort();
    if (!yearsWith.length) { problems.push(`World Bank ${code}: no values for ${iso} since 2010`); continue; }
    const last = yearsWith[yearsWith.length - 1];
    bench.countries[iso].values[code] = { latest: { year: +last, value: series[last] }, series };
    any = true;
  }
  if (!any) { problems.push(`World Bank ${code}: no values for any country; indicator left out`); continue; }
  wbNames[code] = rows[0]?.indicator?.value;
  bench.indicators[code] = def;
}
const benchFile = path.join(OUT, 'stats/benchmarks.json');
fs.writeFileSync(benchFile, JSON.stringify(bench));

// ---------------------------------------------------------------- report
const kb = (f) => `${(fs.statSync(f).size / 1024).toFixed(1)} kB`;
const withHeat = areas.filter((a) => out[a.id]?.hotDays35);
const withAir = areas.filter((a) => out[a.id]?.pm25);
console.log(`\nenvironment.json ${kb(envFile)}`);
console.log(`  heat: ${withHeat.length}/${areas.length} areas, ${HEAT_FROM}-${HEAT_TO}; district points in ${districtHeatCells.size} cell(s)`);
console.log(`  air:  ${withAir.length}/${areas.length} areas, years ${airYears.join(', ')}; data ${airFirst} .. ${airLast}`);
console.log(`  air, Tashkent districts: max difference from city ${round(maxRelDiff * 100, 1)} % -> ${districtsIdentical ? 'city value only' : 'kept per district'}`);
console.log('  area (sampled at)              35+ 2000s  35+ 2016-25  40+ 2016-25  JulTmax 2025  PM2.5 2025  PM10 2025  days>15  elev m');
const avg40 = (v) => { const a = []; for (let y = 2016; y <= 2025; y++) if (v.hotDays40?.[y] != null) a.push(v.hotDays40[y]); return a.length ? round(mean(a), 1) : '-'; };
for (const a of [...withHeat].sort((x, y) => (out[y.id].hot35_2016_25 ?? 0) - (out[x.id].hot35_2016_25 ?? 0))) {
  const v = out[a.id], c = (x, n) => String(x ?? '-').padStart(n);
  console.log(`  ${a.id.padEnd(8)}${(a.samplePoint ? `${a.name.slice(0, 9)}@${a.samplePoint.name.en}` : a.name).slice(0, 21).padEnd(22)}${c(v.hot35_2000s, 10)}${c(v.hot35_2016_25, 13)}${c(avg40(v), 13)}${c(v.tmaxJul?.[2025], 14)}${c(v.pm25?.[2025], 12)}${c(v.pm10?.[2025], 11)}${c(v.pm25DaysOver15?.[2025], 9)}${c(v.elevation, 8)}`);
}
console.log(`\nbenchmarks.json ${kb(benchFile)}: ${Object.keys(bench.indicators).length}/${Object.keys(INDICATORS).length} indicators`);
for (const code of Object.keys(bench.indicators)) {
  const cells = Object.keys(COUNTRIES).map((iso) => {
    const l = bench.countries[iso].values[code]?.latest;
    return `${iso} ${l ? `${l.value} (${l.year})` : '-'}`;
  });
  console.log(`  ${code.padEnd(18)} ${cells.join('  ')}\n    ${wbNames[code]}`);
}
console.log(problems.length ? `\nProblems (${problems.length}):\n  ${problems.join('\n  ')}` : '\nNo problems.');
