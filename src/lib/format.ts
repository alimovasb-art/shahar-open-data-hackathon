import type { Lang, Years } from "./types";

// Uzbek writes numbers like Russian: 1 234 567,8
const LOCALE: Record<Lang, string> = { ru: "ru-RU", uz: "ru-RU", en: "en-GB" };

export const fmt = (lang: Lang, n: number | null | undefined, digits = 0) =>
  n == null || !isFinite(n)
    ? "—"
    : new Intl.NumberFormat(LOCALE[lang], { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(n);

export const pct = (lang: Lang, n: number | null | undefined, digits = 0) =>
  n == null || !isFinite(n) ? "—" : fmt(lang, n * 100, digits) + "%";

export const signedPct = (lang: Lang, n: number, digits = 1) => (n > 0 ? "+" : n < 0 ? "−" : "") + pct(lang, Math.abs(n), digits);

export function compact(lang: Lang, n: number) {
  if (lang === "uz") return n >= 1e6 ? fmt(lang, n / 1e6, 1) + " mln" : fmt(lang, n / 1000) + " ming";
  const d = n >= 1e6 ? 1 : 0; // "3,0 млн" next to "2,1 млн", not "3 млн"
  return new Intl.NumberFormat(LOCALE[lang], { notation: "compact", maximumFractionDigits: d, minimumFractionDigits: d }).format(n);
}

/** Trend forecast: average annual growth over the available years, extended to `target`. */
export function trendForecast(pop: Years | null | undefined, target = 2030) {
  if (!pop) return null;
  const years = Object.keys(pop).map(Number).filter(y => pop[y] != null && pop[y] > 0).sort((a, b) => a - b);
  if (years.length < 2) return null;
  const first = years[0], last = years[years.length - 1];
  const p0 = pop[first], p1 = pop[last];
  const cagr = Math.pow(p1 / p0, 1 / (last - first)) - 1;
  const rates = years.slice(1).map((y, i) => pop[y] / pop[years[i]] - 1);
  const sd = rates.length > 1 ? Math.sqrt(rates.reduce((s, r) => s + (r - cagr) ** 2, 0) / (rates.length - 1)) : 0.004;
  const h = target - last;
  const value = p1 * Math.pow(1 + cagr, h);
  const band = p1 * (Math.pow(1 + cagr + sd, h) - Math.pow(1 + cagr, h));
  return { years, first, last, latest: p1, cagr, value, band, target };
}
