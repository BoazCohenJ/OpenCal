import React from 'react';
import Svg, { G, Path, Rect } from 'react-native-svg';

// Mirrors scripts/make-logo.js (the generator for the app icon and splash): keep them in sync.
const YELLOW = '#FFC91F';
const INK = '#101317';

/** The pen-circled date: ~1.1 turns drifting outward so the ends overlap like a hand-drawn circle. */
function circledDatePath(cx: number, cy: number, r: number): string {
  const start = -70;
  const sweep = 385;
  const steps = 96;
  const r0 = r * 0.96;
  const r1 = r * 1.1;
  const points: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = ((start + sweep * t) * Math.PI) / 180;
    const rr = r0 + (r1 - r0) * t;
    points.push(`${(cx + rr * 1.06 * Math.cos(a)).toFixed(1)} ${(cy + rr * 0.94 * Math.sin(a)).toFixed(1)}`);
  }
  return `M ${points[0]} L ${points.slice(1).join(' L ')}`;
}

const PAGE = { x: 140, y: 190, w: 720, h: 690, r: 120, band: 180 };
const RING = { w: 64, h: 150, y: PAGE.y - 70 };
const DATE_PATH = circledDatePath(500, PAGE.y + PAGE.band + (PAGE.h - PAGE.band) / 2, 138);

/**
 * OpenCal logo: an ink calendar page on the yellow app-icon square, with today circled. `tile` fills
 * the box (settings, tour); `mark` is the smaller framing of the splash screen, which Android crops
 * to a circle.
 */
export function Logo({ size = 64, variant = 'mark' }: { size?: number; variant?: 'mark' | 'tile' }) {
  const box = variant === 'tile' ? 1 : 0.62;
  const at = (scale: number) => `translate(${500 * (1 - scale)} ${500 * (1 - scale)}) scale(${scale})`;
  return (
    <Svg width={size} height={size} viewBox="0 0 1000 1000" accessibilityLabel="OpenCal logo">
      <G transform={at(box)}>
        <Rect width={1000} height={1000} rx={224} fill={YELLOW} />
        <G transform={at(0.8)}>
          <Rect x={PAGE.x} y={PAGE.y} width={PAGE.w} height={PAGE.h} rx={PAGE.r} fill={INK} />
          {[330, 670].map((x) => (
            <Rect key={x} x={x - RING.w / 2} y={RING.y} width={RING.w} height={RING.h} rx={RING.w / 2} fill={INK} />
          ))}
          <Rect x={PAGE.x} y={PAGE.y + PAGE.band - 20} width={PAGE.w} height={24} fill={YELLOW} />
          <Path d={DATE_PATH} fill="none" stroke={YELLOW} strokeWidth={60} strokeLinecap="round" strokeLinejoin="round" />
        </G>
      </G>
    </Svg>
  );
}
