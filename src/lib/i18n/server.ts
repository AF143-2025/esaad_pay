import "server-only";
import { cookies } from "next/headers";
import { ar } from "./dictionaries/ar";
import { en, type Dictionary } from "./dictionaries/en";
import { DEFAULT_LOCALE, directionOf, isLocale, LOCALE_COOKIE, type Locale } from "./config";

export function getDictionary(locale: Locale): Dictionary {
  return locale === "en" ? en : ar;
}

export async function getLocale(): Promise<Locale> {
  const store = await cookies();
  const value = store.get(LOCALE_COOKIE)?.value;
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

export async function getI18n() {
  const locale = await getLocale();
  return { locale, dir: directionOf(locale), t: getDictionary(locale) };
}
