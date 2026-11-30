/**
 * Decorative "clay tablet" texture: rows of cuneiform-like wedge impressions, generated
 * deterministically (same output on server and client). Used sparingly — on cards and one hero.
 */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HORIZONTAL = "M0 -3 L5 -0.6 L16 -0.35 L16 0.35 L5 0.6 L0 3 Z";
const CORNER = "M5 -5 L0 0 L5 5 L3.2 0 Z";

export function WedgeField({
  width,
  height,
  seed = 7,
  rowGap = 13,
  color = "#D6B15E",
  opacity = 0.16,
  className,
}: {
  width: number;
  height: number;
  seed?: number;
  rowGap?: number;
  color?: string;
  opacity?: number;
  className?: string;
}) {
  const rand = mulberry32(seed);
  const marks: Array<{ x: number; y: number; r: number; kind: "h" | "c"; s: number }> = [];
  for (let y = rowGap / 2; y < height; y += rowGap) {
    let x = rand() * 10;
    while (x < width) {
      const roll = rand();
      const kind = roll < 0.12 ? "c" : "h";
      const r = kind === "c" ? 0 : roll < 0.3 ? 90 : roll < 0.38 ? 45 : 0;
      const s = 0.7 + rand() * 0.5;
      marks.push({ x, y: y + (rand() - 0.5) * 2, r, kind, s });
      x += (r === 90 ? 7 : 18) * s + rand() * 8;
    }
  }
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden className={className} style={{ opacity }}>
      {marks.map((m, i) => (
        <path
          key={i}
          d={m.kind === "c" ? CORNER : HORIZONTAL}
          fill={color}
          transform={`translate(${m.x.toFixed(1)} ${m.y.toFixed(1)}) rotate(${m.r}) scale(${m.s.toFixed(2)})`}
        />
      ))}
    </svg>
  );
}
