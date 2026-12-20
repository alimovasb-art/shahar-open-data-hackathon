/*
 * Downloads of the "in figures" sheets: an Excel workbook with every figure as a number,
 * and a PDF with every tab as it looks on screen. Loaded only when a download is asked for.
 */
import writeXlsxFile, { type Cell, type Row, type Sheet } from "write-excel-file/browser";
import type { Feature, Geometry } from "geojson";
import type { AreaProps, Lang, Names, Years } from "@/lib/types";
import { nameOf, translate } from "@/lib/i18n";
import { COMPONENTS, type Datasets, type Profile, type Score, type Val, type Weights } from "@/lib/analytics";
import { ta, type AKey } from "@/lib/i18nAnalytics";
import { DEFS, type DefKey } from "./Analytics";

type Area = Feature<Geometry, AreaProps>;
export type XlsxInput = {
  lang: Lang; city: boolean; title: string; fileName: string;
  areas: Area[]; data: Datasets; profiles: Map<string, Profile>; ref: Profile | null; refId: string;
  scores: Map<string, Score>; weights: Weights; available: Set<string>;
};

const HEAD = { fontWeight: "bold", backgroundColor: "#EFE7D6", wrap: true, alignVertical: "top" } as const;
const SUB = { fontStyle: "italic", textColor: "#5B6577", wrap: true, alignVertical: "top" } as const;
const num = (v: number | null | undefined, format = "0.0", bold = false): Cell =>
  v == null || !isFinite(v) ? null : { value: v, type: Number, format, ...(bold ? { fontWeight: "bold" as const } : {}) };
const str = (v: string, bold = false): Cell => ({ value: v, type: String, ...(bold ? { fontWeight: "bold" as const } : {}) });
/** a filter over the header row and every row under it (rows and columns count from 1) */
const filter = (cols: number, rows: number) => ({ from: { row: 1, column: 1 }, to: { row: Math.max(rows, 1), column: Math.max(cols, 1) } });
const yearsOf = (...ss: Array<Years | undefined>) => [...new Set(ss.flatMap(s => Object.keys(s ?? {})))].sort();

/** How each catalogue measure goes into a cell: a factor to the column's unit and a number format. */
const XL: Partial<Record<DefKey, { k?: number; f: string; unit?: AKey }>> = {
  natural: { f: "0.0" }, migration: { f: "0.0" }, birth: { f: "0.0" }, age: { f: "0.0" },
  kids: { f: "0.0%" }, old: { f: "0.0%" }, urban: { f: "0.0%" },
  pupils: { f: "#,##0" }, preschool: { f: "0%" }, doctors: { f: "0.0" }, beds: { f: "0.0" },
  housing: { f: "#,##0" }, housingStock: { f: "0.0" },
  wage: { k: 1e-6, f: "0.00", unit: "xlMlnSum" }, unemp: { f: "0.0" }, poverty: { f: "0.0" },
  grp: { k: 1e-3, f: "0.00", unit: "xlMlnSum" }, invest: { k: 1e-3, f: "0.00", unit: "xlMlnSum" },
  water: { f: "0.0" }, gas: { f: "0.0" }, sewer: { f: "0.0" }, emis: { f: "#,##0" },
  farSchool: { f: "0.0%" }, pm25: { f: "0.0" },
};
const COUNTRY_ONLY = new Set<DefKey>(["urban", "doctors", "beds", "farSchool", "pm25"]);

export async function downloadXlsx(x: XlsxInput) {
  const { lang, city, data, areas, profiles, ref } = x;
  const t = (k: AKey, v?: Record<string, string | number>) => ta(lang, k, v);
  const today = new Date().toLocaleDateString(lang === "en" ? "en-GB" : lang === "uz" ? "uz-Latn-UZ" : "ru-RU");
  const refName = city ? translate(lang, "capitalShort") : translate(lang, "country");
  const rows: Array<{ id: string; name: string; p: Profile | null; isRef: boolean }> = [
    { id: x.refId, name: refName, p: ref, isRef: true },
    ...areas.map(a => ({ id: a.properties.id, name: nameOf(a.properties.name, lang), p: profiles.get(a.properties.id) ?? null, isRef: false })),
  ];
  const sheets: Sheet<unknown>[] = [];

  /* ----- summary: one row per area, one column per measure */
  type Col = { head: string; sub: string; get: (p: Profile) => number | null; f: string };
  const cols: Col[] = [];
  const popYear = ref?.pop?.year ?? "";
  cols.push({ head: t("xlPop"), sub: t("xlPopSub", { y: popYear }), get: p => p.pop?.value ?? null, f: "#,##0" });
  const yearOf = (get: (p: Profile) => Val | null) => (ref && get(ref)?.year) || rows.map(r => (r.p ? get(r.p)?.year : "")).find(Boolean) || "";
  const addDef = (k: DefKey) => {
    const def = DEFS[k] as (typeof DEFS)[DefKey] & { sub?: AKey };
    const spec = XL[k];
    if (!spec || (city && COUNTRY_ONLY.has(k))) return;
    if (!rows.some(r => r.p && def.get(r.p) != null)) return;
    const y = yearOf(def.get);
    const sub = [def.sub ? t(def.sub, { y }) : y ? t("yearShort", { y }) : "", spec.unit ? t(spec.unit) : ""].filter(Boolean).join("; ");
    cols.push({ head: t(def.title), sub, get: p => { const v = def.get(p); return v ? v.value * (spec.k ?? 1) : null; }, f: spec.f });
  };
  (["natural", "migration", "birth", "age", "kids", "old", "urban"] as DefKey[]).forEach(addDef);
  const sa = ref?.schoolAge;
  if (sa && rows.some(r => r.p?.schoolAge)) {
    cols.push({ head: t("cSchoolAge2030", { t: sa.targetYear }), sub: t("cSchoolAge2030Sub", { h: sa.targetYear - Number(sa.baseYear), t: sa.targetYear }), get: p => p.schoolAge?.change ?? null, f: "0.0%" });
  }
  (["pupils", "preschool", "doctors", "beds", "housing", "housingStock", "wage", "unemp", "poverty", "grp", "invest", "water", "gas", "sewer", "emis", "farSchool", "pm25"] as DefKey[]).forEach(addDef);
  if (!city && rows.some(r => r.p?.hot35Change)) {
    cols.push({ head: t("xlH35"), sub: t("xlAvg0009"), get: p => p.hot35Change?.from ?? null, f: "0" });
    cols.push({ head: t("xlH35"), sub: t("xlAvg1625"), get: p => p.hot35Change?.to ?? null, f: "0" });
  }
  sheets.push({
    sheet: t("xlSummary"),
    data: [
      [{ value: x.title, type: String, fontWeight: "bold", fontSize: 14 }],
      [str(t("xlMade", { d: today }))],
      [],
      [{ value: t("xlArea"), type: String, ...HEAD }, { value: t("xlCode"), type: String, ...HEAD }, ...cols.map(c => ({ value: c.head, type: String, ...HEAD }) as Cell)],
      [{ value: "", type: String, ...SUB }, { value: "", type: String, ...SUB }, ...cols.map(c => ({ value: c.sub, type: String, ...SUB }) as Cell)],
      ...rows.map(r => [str(r.name, r.isRef), str(r.id, r.isRef), ...cols.map(c => num(r.p ? c.get(r.p) : null, c.f, r.isRef))] as Row),
    ],
    columns: [{ width: 30 }, { width: 11 }, ...cols.map(() => ({ width: 16 }))],
    stickyRowsCount: 5, stickyColumnsCount: 1,
  });

  /* ----- index: rank, score and every part */
  const comps = COMPONENTS.filter(c => x.available.has(c.key));
  const ranked = areas.map(a => ({ a, s: x.scores.get(a.properties.id) })).filter(r => r.s)
    .sort((p, q) => (p.s!.rank || 999) - (q.s!.rank || 999));
  if (ranked.length) {
    const compName = (k: string) => t(`comp_${k}` as AKey);
    sheets.push({
      sheet: t("xlIndex"),
      data: [
        [{ value: t(city ? "idxRankD" : "idxRank"), type: String, fontWeight: "bold", fontSize: 14 }],
        [{ value: t(city ? "idxMethodD" : "idxMethod"), type: String, wrap: true, columnSpan: 8, height: 60, alignVertical: "top" }],
        [str(t("xlWeights"), true)],
        ...comps.map(c => [str(compName(c.key)), num(x.weights[c.key] ?? 0, "0")] as Row),
        [],
        [t("xlRank"), t("xlArea"), t("xlCode"), t("xlScore"), t("xlUsed"), ...comps.flatMap(c => [`${compName(c.key)}: ${t("xlValue")}`, `${compName(c.key)}: ${t("xlPos")}`])]
          .map(h => ({ value: h, type: String, ...HEAD }) as Cell),
        ...ranked.map(({ a, s }) => [
          num(s!.rank || null, "0"), str(nameOf(a.properties.name, lang)), str(a.properties.id), num(s!.index, "0"), num(s!.used, "0"),
          ...comps.flatMap(c => {
            const part = s!.parts.find(p => p.key === c.key);
            const f = c.key === "schoolAgeChange" ? "0.0%" : c.key === "preschoolCoverage" ? "0%" : c.key === "pupilsPerSchool" ? "#,##0" : "0.0";
            return [num(part?.value ?? null, f), num(part?.score != null ? part.score * 100 : null, "0")];
          }),
        ] as Row),
      ],
      columns: [{ width: 8 }, { width: 28 }, { width: 11 }, { width: 12 }, { width: 12 }, ...comps.flatMap(() => [{ width: 18 }, { width: 14 }])],
    });
  }

  /* ----- every SIAT series for these areas, one row per indicator and area */
  if (data.ind) {
    const ind = data.ind;
    const ids = rows.map(r => r.id);
    const keys = Object.keys(ind.meta).filter(k => ids.some(id => ind.values[k]?.[id]));
    const years = yearsOf(...keys.flatMap(k => ids.map(id => ind.values[k]?.[id])));
    const head = [t("xlIndicator"), t("xlUnit"), t("xlTable"), t("xlArea"), t("xlCode"), ...years].map(h => ({ value: h, type: String, ...HEAD }) as Cell);
    const body: Row[] = keys.flatMap(k => {
      const m = ind.meta[k];
      return rows.flatMap(r => {
        const s = ind.values[k]?.[r.id];
        if (!s) return [];
        return [[str(nameOf(m.title, lang)), str(nameOf(m.unit, lang)), str(m.siatId ? `SIAT ${m.siatId}` : ""), str(r.name, r.isRef), str(r.id), ...years.map(y => num(s[y], "#,##0.##"))] as Row];
      });
    });
    sheets.push({ sheet: t("xlSeries"), data: [head, ...body], columns: [{ width: 40 }, { width: 18 }, { width: 11 }, { width: 26 }, { width: 11 }, ...years.map(() => ({ width: 11 }))], stickyRowsCount: 1, stickyColumnsCount: 1, autoFilter: filter(head.length, body.length + 1) });
  }

  /* ----- heat and air, by year */
  if (!city && data.env) {
    const env = data.env;
    const measures: Array<[AKey, keyof typeof env.areas[string]]> = [["xlH35", "hotDays35"], ["xlH40", "hotDays40"], ["xlTmax", "tmaxJul"], ["xlPm25", "pm25"], ["xlPm10", "pm10"], ["xlPmDays", "pm25DaysOver15"]];
    const envRows = rows.filter(r => env.areas[r.id]);
    const years = yearsOf(...envRows.flatMap(r => measures.map(([, k]) => env.areas[r.id][k] as Years | undefined)));
    const head = [t("xlArea"), t("xlCode"), t("xlPoint"), t("xlElev"), t("xlIndicator"), ...years].map(h => ({ value: h, type: String, ...HEAD }) as Cell);
    const body: Row[] = envRows.flatMap(r => {
      const e = env.areas[r.id];
      return measures.flatMap(([label, k]) => {
        const s = e[k] as Years | undefined;
        if (!s) return [];
        return [[str(r.name), str(r.id), str(nameOf(e.samplePoint?.name as Names | undefined, lang)), num(e.elevation, "0"), str(t(label)), ...years.map(y => num(s[y], "0.0"))] as Row];
      });
    });
    sheets.push({ sheet: t("xlClimate"), data: [head, ...body], columns: [{ width: 26 }, { width: 11 }, { width: 22 }, { width: 10 }, { width: 34 }, ...years.map(() => ({ width: 8 }))], stickyRowsCount: 1, stickyColumnsCount: 1, autoFilter: filter(head.length, body.length + 1) });
  }

  /* ----- neighbours (World Bank) */
  if (!city && data.bench) {
    const b = data.bench;
    const codes = Object.keys(b.indicators);
    const years = yearsOf(...codes.flatMap(c => Object.values(b.countries).map(k => k.values[c]?.series)));
    const head = [t("xlIndicator"), t("xlUnit"), t("xlCountry"), t("xlYear"), t("xlLatest"), ...years].map(h => ({ value: h, type: String, ...HEAD }) as Cell);
    const body: Row[] = codes.flatMap(code => Object.entries(b.countries).flatMap(([iso, c]) => {
      const v = c.values[code];
      if (!v?.latest && !v?.series) return [];
      return [[str(nameOf(b.indicators[code].title, lang)), str(nameOf(b.indicators[code].unit, lang)), str(nameOf(c.name, lang), iso === "UZB"), num(v.latest?.year, "0"), num(v.latest?.value, "#,##0.0"), ...years.map(y => num(v.series?.[y], "#,##0.0"))] as Row];
    }));
    sheets.push({ sheet: t("xlWorld"), data: [head, ...body], columns: [{ width: 40 }, { width: 22 }, { width: 18 }, { width: 8 }, { width: 14 }, ...years.map(() => ({ width: 10 }))], stickyRowsCount: 1, stickyColumnsCount: 1, autoFilter: filter(head.length, body.length + 1) });
  }

  /* ----- sources */
  const src: Row[] = [[t("xlIndicator"), t("xlSource"), t("xlTable"), t("xlLink"), t("xlUnit"), t("xlNote"), t("xlLicence")].map(h => ({ value: h, type: String, ...HEAD }) as Cell)];
  if (data.ind) {
    for (const [, m] of Object.entries(data.ind.meta)) {
      src.push([str(nameOf(m.title, lang)), str("SIAT, stat.uz"), str(m.siatId ? `SIAT ${m.siatId}` : ""), str(m.url), str(nameOf(m.unit, lang)), str(m.note ?? ""), str(data.ind.licence)]);
    }
  }
  if (city) {
    src.push([str(t("cPupilsPerSchool")), str("toshstat.uz"), null, str("https://toshstat.uz/2024/Umumiy%20urta/umumtalim2024.pdf"), null, null, null]);
    src.push([str(t("cPreschool")), str("toshstat.uz"), null, str("https://toshstat.uz/2023/talim/ijtimoiyavgust.pdf"), null, null, null]);
  }
  if (data.env && !city) {
    for (const m of Object.values(data.env.meta)) src.push([null, str(m.source), null, str(m.url), null, str(m.note ?? ""), str(m.licence)]);
  }
  if (data.acc && !city) {
    const m = data.acc.meta;
    src.push([str(t("cFar_school")), str(m.population.source), null, str(m.population.url), null, str(m.method ?? ""), str(m.population.licence)]);
    src.push([null, str(m.facilities.source), null, str("https://www.openstreetmap.org/copyright"), null, null, str(m.facilities.licence)]);
  }
  if (data.bench && !city) src.push([null, str(data.bench.meta.source), null, str(data.bench.meta.url), null, null, str(data.bench.meta.licence)]);
  sheets.push({ sheet: t("xlSources"), data: src, columns: [{ width: 40 }, { width: 30 }, { width: 11 }, { width: 52 }, { width: 16 }, { width: 50 }, { width: 12 }], stickyRowsCount: 1 });

  await writeXlsxFile(sheets as Sheet<Blob>[], { fontFamily: "Calibri", fontSize: 11 }).toFile(x.fileName);
}

/* ------------------------------------------------------------------ pdf */

type Block = { el: HTMLElement; newPage: boolean };

/** The report is cut into blocks (the cover, a tab heading, each card), so no card is split across pages. */
function blocksOf(root: HTMLElement): Block[] {
  const out: Block[] = [];
  let newPage = false;
  const visit = (el: Element) => {
    if (!(el instanceof HTMLElement) || el.offsetHeight === 0) return;
    if (el.classList.contains("rep-tab")) { [...el.children].forEach(visit); return; }
    if (el.classList.contains("dash-grid") || el.classList.contains("rep-flat")) { [...el.children].forEach(visit); return; }
    if (el.classList.contains("rep-h")) newPage = el.dataset.first !== "1";
    out.push({ el, newPage });
    newPage = false;
  };
  [...root.children].forEach(visit);
  return out;
}

export async function downloadPdf(root: HTMLElement, fileName: string, footer: string) {
  const [{ jsPDF }, h2i] = await Promise.all([import("jspdf"), import("html-to-image")]);
  const fontEmbedCSS = await h2i.getFontEmbedCSS(root);
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  const M = 12, W = 210 - 2 * M, TOP = M, BOTTOM = 297 - 14, GAP = 3.5;
  const rootW = root.getBoundingClientRect().width;
  const s = W / rootW;
  let cols = [TOP, TOP];
  let started = false;
  for (const b of blocksOf(root)) {
    const r = b.el.getBoundingClientRect();
    let w = r.width * s, h = r.height * s;
    if (h > BOTTOM - TOP) { const k = (BOTTOM - TOP) / h; w *= k; h *= k; }
    const full = r.width > rootW * 0.6;
    if (b.newPage && started) { pdf.addPage(); cols = [TOP, TOP]; }
    let col = full ? -1 : cols[0] <= cols[1] + 0.5 ? 0 : 1;
    let y = full ? Math.max(...cols) : cols[col];
    // a heading stays with the first card under it
    const needs = b.el.classList.contains("rep-h") ? h + 40 : h;
    if (y + needs > BOTTOM && y > TOP + 0.5) { pdf.addPage(); cols = [TOP, TOP]; y = TOP; if (!full) col = 0; }
    const xPos = full || col === 0 ? M : M + (rootW - r.width) * s;
    const img = await h2i.toJpeg(b.el, { pixelRatio: 2, quality: 0.9, backgroundColor: "#ffffff", fontEmbedCSS });
    pdf.addImage(img, "JPEG", xPos, y, w, h, undefined, "FAST");
    if (full) cols = [y + h + GAP, y + h + GAP]; else cols[col] = y + h + GAP;
    started = true;
  }
  const n = pdf.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    pdf.setPage(i);
    pdf.setFontSize(8);
    pdf.setTextColor(120);
    pdf.text(`Shahar Pulse  ·  ${footer}`, M, 297 - 7);
    pdf.text(`${i} / ${n}`, 210 - M, 297 - 7, { align: "right" });
  }
  pdf.save(fileName);
}
