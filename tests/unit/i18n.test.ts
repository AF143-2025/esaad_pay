import { describe, expect, it } from "vitest";
import { ar, en } from "@/lib/i18n/dictionaries";

type Tree = Record<string, unknown>;

function shape(value: unknown, path = ""): string[] {
  if (Array.isArray(value)) return [`${path}[${value.length}]`];
  if (value && typeof value === "object") return Object.entries(value as Tree).flatMap(([k, v]) => shape(v, path ? `${path}.${k}` : k));
  return [path];
}

function placeholders(value: unknown, path = "", out = new Map<string, string[]>()): Map<string, string[]> {
  if (typeof value === "string") out.set(path, [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort());
  else if (Array.isArray(value)) value.forEach((v, i) => placeholders(v, `${path}[${i}]`, out));
  else if (value && typeof value === "object") for (const [k, v] of Object.entries(value as Tree)) placeholders(v, path ? `${path}.${k}` : k, out);
  return out;
}

describe("dictionaries", () => {
  it("Arabic and English have exactly the same keys and list lengths", () => {
    expect(shape(ar).sort()).toEqual(shape(en).sort());
  });

  it("use the same {placeholders} in both languages", () => {
    const enP = placeholders(en);
    const arP = placeholders(ar);
    for (const [key, names] of enP) expect(arP.get(key), key).toEqual(names);
  });

  it("have no empty strings", () => {
    const empties = [...placeholders(ar).keys(), ...placeholders(en).keys()].filter((k) => {
      const get = (d: unknown) => k.split(/\.|\[|\]/).filter(Boolean).reduce<unknown>((o, part) => (o as Tree)?.[part], d);
      return get(ar) === "" || get(en) === "";
    });
    expect(empties).toEqual([]);
  });

  it("shows the mandatory sandbox banner text", () => {
    expect(en.common.sandboxBanner).toBe("SANDBOX MODE — NO REAL MONEY");
    expect(ar.common.sandboxBanner.length).toBeGreaterThan(0);
  });
});
