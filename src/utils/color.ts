export const DEFAULT_EVENT_COLOR = '#4F6BED';

/** Accepts `abc`, `#abc`, `aabbcc`, `#AABBCC`. Returns `#AABBCC` or null. */
export function normalizeHex(input: string, allowShort = true): string | null {
  let v = input.trim();
  if (!v) return null;
  if (!v.startsWith('#')) v = `#${v}`;
  if (allowShort && /^#[0-9a-f]{3}$/i.test(v)) {
    v = `#${v.slice(1).split('').map((c) => c + c).join('')}`;
  }
  return /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : null;
}

function toRgb(hex: string): [number, number, number] {
  const n = normalizeHex(hex) ?? DEFAULT_EVENT_COLOR;
  return [parseInt(n.slice(1, 3), 16), parseInt(n.slice(3, 5), 16), parseInt(n.slice(5, 7), 16)];
}

export function mix(hex: string, other: string, amount: number): string {
  const [r1, g1, b1] = toRgb(hex);
  const [r2, g2, b2] = toRgb(other);
  const c = [r1 + (r2 - r1) * amount, g1 + (g2 - g1) * amount, b1 + (b2 - b1) * amount];
  return `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

let eventScheme: 'light' | 'dark' = 'light';
const CACHE_LIMIT = 512;
const readableCache = new Map<string, string>();
const softBgCache = { light: new Map<string, string>(), dark: new Map<string, string>() };
const deepTextCache = { light: new Map<string, string>(), dark: new Map<string, string>() };

function cachedColor(cache: Map<string, string>, hex: string, compute: (h: string) => string): string {
  let out = cache.get(hex);
  if (out !== undefined) return out;
  if (cache.size >= CACHE_LIMIT) cache.clear();
  out = compute(hex);
  cache.set(hex, out);
  return out;
}

/** Set by ThemeProvider so event tints match the active background. */
export function setEventColorScheme(scheme: 'light' | 'dark'): void {
  eventScheme = scheme;
}

/** Soft tint of an event color for block/pill backgrounds. */
export const softBg = (hex: string): string =>
  cachedColor(softBgCache[eventScheme], hex, (h) => (eventScheme === 'dark' ? mix(h, '#16191E', 0.68) : mix(h, '#FFFFFF', 0.78)));
/** Readable text color on `softBg(hex)`. */
export const deepText = (hex: string): string =>
  cachedColor(deepTextCache[eventScheme], hex, (h) => (eventScheme === 'dark' ? mix(h, '#FFFFFF', 0.6) : mix(h, '#0B0D10', 0.58)));

export function readableOn(hex: string): string {
  return cachedColor(readableCache, hex, (h) => {
    const [r, g, b] = toRgb(h);
    return 0.299 * r + 0.587 * g + 0.114 * b > 165 ? '#101317' : '#FFFFFF';
  });
}

export interface Hsv {
  /** 0–360 */
  h: number;
  /** 0–1 */
  s: number;
  /** 0–1 */
  v: number;
}

export function hexToHsv(hex: string): Hsv {
  const [r, g, b] = toRgb(hex).map((c) => c / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return { h, s: max ? d / max : 0, v: max };
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return `#${[r, g, b].map((n) => Math.round((n + m) * 255).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}
