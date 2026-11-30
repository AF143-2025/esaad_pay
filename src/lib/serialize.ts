/**
 * JSON-safe conversion: BigInt -> string, Date -> ISO string, Prisma Decimal -> string.
 * Money stays exact on the wire because amounts are transmitted as integer strings.
 */
export function toJsonSafe(value: unknown, depth = 0): unknown {
  if (depth > 12) return null;
  if (value === null || value === undefined) return value ?? null;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((v) => toJsonSafe(v, depth + 1));
  if (typeof value === "object") {
    const ctor = (value as { constructor?: { name?: string } }).constructor?.name;
    if (ctor === "Decimal" || ctor === "Decimal2") return (value as { toString(): string }).toString();
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) out[k] = toJsonSafe(v, depth + 1);
    }
    return out;
  }
  return value;
}

/** Deterministic JSON (sorted keys) used for hashing (audit chain, idempotency fingerprints). */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortKeys(toJsonSafe(value)));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    return Object.keys(value as Record<string, unknown>)
      .sort()
      .reduce<Record<string, unknown>>((acc, key) => {
        acc[key] = sortKeys((value as Record<string, unknown>)[key]);
        return acc;
      }, {});
  }
  return value;
}
