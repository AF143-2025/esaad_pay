import { ar } from "./ar";
import { en, type Dictionary } from "./en";
import type { Locale } from "../config";

/** Non-server-only accessor (used by API routes and tests). */
export function dictionaryFor(locale: Locale): Dictionary {
  return locale === "en" ? en : ar;
}

export type { Dictionary };
export { ar, en };
