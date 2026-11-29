import en from "../../../locales/en.json";
import de from "../../../locales/de.json";
import pl from "../../../locales/pl.json";
import type { AppLanguage } from "../../core/types";

const DICTIONARIES: Record<AppLanguage, Record<string, unknown>> = {
  en,
  de,
  pl,
};

function getNestedValue(obj: Record<string, unknown>, key: string): string | undefined {
  const parts = key.split(".");
  let cursor: unknown = obj;
  for (const part of parts) {
    if (cursor && typeof cursor === "object" && part in (cursor as Record<string, unknown>)) {
      cursor = (cursor as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return typeof cursor === "string" ? cursor : undefined;
}

export function translate(
  lang: AppLanguage,
  key: string,
  vars?: Record<string, string | number>
): string {
  const dict = DICTIONARIES[lang] ?? DICTIONARIES.en;
  let value = getNestedValue(dict, key) ?? getNestedValue(DICTIONARIES.en, key) ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      value = value.replaceAll(`{${k}}`, String(v));
    }
  }
  return value;
}

export function getIntlLocale(lang: AppLanguage): string {
  if (lang === "de") return "de-DE";
  if (lang === "pl") return "pl-PL";
  return "en-US";
}

export function formatNumberLocale(
  value: number,
  lang: AppLanguage,
  decimals: number,
  separatorPref: "auto" | "." | "," = "auto"
): string {
  const formatted = new Intl.NumberFormat(getIntlLocale(lang), {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  }).format(value);

  if (separatorPref === ".") {
    return formatted.replace(/,/g, " ").replace(/(\d)\s(\d{1,3})$/, "$1.$2");
  }
  if (separatorPref === ",") {
    return formatted.replace(/\./g, ",");
  }
  return formatted;
}

export function formatDateLocale(
  isoDate: string,
  lang: AppLanguage,
  dateFormat: "DD.MM.YYYY" | "YYYY-MM-DD" | "MM/DD/YYYY"
): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  const pad = (n: number) => String(n).padStart(2, "0");
  const dd = pad(d.getDate());
  const mm = pad(d.getMonth() + 1);
  const yyyy = d.getFullYear();
  const hh = pad(d.getHours());
  const min = pad(d.getMinutes());

  if (dateFormat === "YYYY-MM-DD") return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
  if (dateFormat === "MM/DD/YYYY") return `${mm}/${dd}/${yyyy} ${hh}:${min}`;
  if (lang === "en" && dateFormat === "DD.MM.YYYY") return `${dd}.${mm}.${yyyy} ${hh}:${min}`;
  return `${dd}.${mm}.${yyyy} ${hh}:${min}`;
}
