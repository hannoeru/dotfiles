import { RATES } from "./rates.js";

const ALIASES = { UK: "GB", USA: "US", JPN: "JA", DEU: "DE", KOR: "KR" };

export function normalizeCountry(code) {
  const upper = String(code).trim().toUpperCase();
  return ALIASES[upper] ?? upper;
}

export function taxRate(country) {
  return (RATES[normalizeCountry(country)] ?? 0) / 100;
}
