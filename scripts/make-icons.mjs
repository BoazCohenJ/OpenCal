// Writes src/components/iconPaths.ts: every icon the app draws, as one SVG path each.
//
//   node scripts/make-icons.mjs
//
// The drawings come from Lucide. Its own React Native components work out their attributes on every
// render and mount a native view for each stroke, which adds up on screens with dozens of icons (and
// each is a module to load at launch). One merged path looks the same and costs a fraction.
//
// To add an icon: add it to a list below (names from https://lucide.dev/icons), then run this.
import { readFileSync, writeFileSync } from 'node:fs';

/** Interface icons: the app's name for it, then Lucide's. */
const UI_ICONS = {
  'alarm-clock': 'alarm-clock',
  'arrow-down': 'arrow-down',
  'arrow-up': 'arrow-up',
  bell: 'bell',
  cake: 'cake',
  'bell-off': 'bell-off',
  'bell-ring': 'bell-ring',
  calendar: 'calendar-days',
  check: 'check',
  'chevron-down': 'chevron-down',
  'chevron-left': 'chevron-left',
  'chevron-right': 'chevron-right',
  'chevron-up': 'chevron-up',
  clock: 'clock',
  info: 'info',
  layers: 'layers',
  notes: 'text-align-start',
  tag: 'hash',
  pencil: 'pencil',
  trash: 'trash',
  share: 'share-2',
  globe: 'globe',
  sun: 'sun',
  transfer: 'arrow-down-up',
  smile: 'face-slightly-smiling',
  'map-pin': 'map-pin',
  minus: 'minus',
  moon: 'moon',
  pause: 'pause',
  pipette: 'pipette',
  plus: 'plus',
  repeat: 'repeat',
  search: 'search',
  settings: 'settings',
  sparkles: 'sparkles',
  stamp: 'stamp',
  title: 'type',
  'view-schedule': 'list',
  'view-day': 'calendar-1',
  'view-week': 'calendar-week*',
  'view-month': 'calendar-days',
  x: 'x',
  zap: 'zap',
};
/** Icons for events and stamps. Keys are stored in events, so they must stay as they are (see eventIconKeys.ts). */
const EVENT_ICONS = {
  coffee: 'coffee',
  meal: 'utensils',
  pizza: 'pizza',
  salad: 'salad',
  drinks: 'beer',
  cake: 'cake',
  party: 'party-popper',
  gift: 'gift',
  work: 'briefcase',
  call: 'phone',
  laptop: 'laptop',
  study: 'book-open',
  school: 'graduation-cap',
  write: 'pencil',
  gym: 'dumbbell',
  walk: 'footprints',
  bike: 'bike',
  swim: 'waves-horizontal',
  sport: 'trophy',
  health: 'heart-pulse',
  doctor: 'stethoscope',
  meds: 'pill',
  haircut: 'scissors',
  shopping: 'shopping-cart',
  home: 'house',
  pet: 'dog',
  baby: 'baby',
  people: 'users',
  love: 'heart',
  travel: 'plane',
  drive: 'car',
  movie: 'film',
  music: 'music',
  games: 'gamepad-2',
  money: 'wallet',
  nature: 'leaf',
  morning: 'sun',
  night: 'moon',
  star: 'star',
  event: 'calendar-days',
};
/** Not from Lucide: a calendar with a single row of days, to sit beside calendar-1 (day) and calendar-days (month). */
const CALENDAR_WEEK = [
  ['path', { d: 'M8 2v3' }],
  ['path', { d: 'M16 2v3' }],
  ['rect', { x: 3, y: 3, width: 18, height: 18, rx: 2 }],
  ['path', { d: 'M3 9h18' }],
  ['path', { d: 'M8 15h.01' }],
  ['path', { d: 'M12 15h.01' }],
  ['path', { d: 'M16 15h.01' }],
];

export function nodesOf(name) {
  if (name === 'calendar-week*') return CALENDAR_WEEK;
  const source = readFileSync(new URL(`../node_modules/lucide-react-native/dist/esm/icons/${name}.mjs`, import.meta.url), 'utf8');
  const data = /const __iconData = (\{[\s\S]*?\n\});/.exec(source);
  if (!data) throw new Error(`${name}: no icon data found`);
  return new Function(`return ${data[1]}`)().node;
}

const NUMBER = String.raw`[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?`;
const round = (n) => String(Math.round(n * 1000) / 1000);

/** One shape as path data that starts with an absolute move, so it can follow another. */
function toPath([tag, a], name) {
  const known = { path: ['d'], circle: ['cx', 'cy', 'r'], ellipse: ['cx', 'cy', 'rx', 'ry'], line: ['x1', 'y1', 'x2', 'y2'], rect: ['x', 'y', 'width', 'height', 'rx', 'ry'], polyline: ['points'], polygon: ['points'] }[tag];
  const extra = Object.keys(a).filter((k) => k !== 'key' && !known?.includes(k));
  if (!known || extra.length) throw new Error(`${name}: can't merge <${tag}> with ${extra.join(', ') || 'this tag'}`);
  const n = (k) => Number(a[k] ?? 0);
  switch (tag) {
    case 'path': {
      const d = a.d.trim();
      if (d[0] !== 'm') return d;
      // A relative move is only absolute at the very start; pairs after it are relative lines.
      const start = new RegExp(`^m\\s*(${NUMBER})[\\s,]*(${NUMBER})\\s*`).exec(d);
      const after = d.slice(start[0].length);
      return `M${start[1]} ${start[2]}${after && !/^[a-z]/i.test(after) ? 'l' : ''}${after}`;
    }
    case 'circle':
    case 'ellipse': {
      const rx = tag === 'circle' ? n('r') : n('rx');
      const ry = tag === 'circle' ? n('r') : n('ry');
      return `M${round(n('cx') - rx)} ${n('cy')}a${rx} ${ry} 0 1 0 ${round(2 * rx)} 0a${rx} ${ry} 0 1 0 ${round(-2 * rx)} 0z`;
    }
    case 'line':
      return `M${n('x1')} ${n('y1')}L${n('x2')} ${n('y2')}`;
    case 'rect': {
      const [x, y, w, h] = [n('x'), n('y'), n('width'), n('height')];
      const r = Math.min(n(a.rx === undefined ? 'ry' : 'rx'), w / 2, h / 2);
      if (!r) return `M${x} ${y}h${w}v${h}h${-w}z`;
      const arc = (dx, dy) => `a${r} ${r} 0 0 1 ${dx} ${dy}`;
      return `M${round(x + r)} ${y}h${round(w - 2 * r)}${arc(r, r)}v${round(h - 2 * r)}${arc(-r, r)}h${round(2 * r - w)}${arc(-r, -r)}v${round(2 * r - h)}${arc(r, -r)}z`;
    }
    default:
      return `M${a.points.trim()}${tag === 'polygon' ? 'z' : ''}`;
  }
}

export const LISTS = { UI_ICONS, EVENT_ICONS };
export const pathOf = (name) => nodesOf(name).map((node) => toPath(node, name)).join('');

const key = (k) => (/^\w+$/.test(k) ? k : `'${k}'`);
const list = (name, icons, doc) =>
  `/** ${doc} */\nexport const ${name} = {\n${Object.entries(icons).map(([k, v]) => `  ${key(k)}: '${pathOf(v)}',`).join('\n')}\n} as const;\n`;

writeFileSync(
  new URL('../src/components/iconPaths.ts', import.meta.url),
  `// Generated by scripts/make-icons.mjs; change the lists there and run it again.
// Drawings from Lucide (https://lucide.dev), ISC License, Copyright (c) Lucide Icons and Contributors.
// Each is drawn on a 24×24 grid with round strokes and no fill.

${list('UI_ICONS', UI_ICONS, 'Interface icons.')}
${list('EVENT_ICONS', EVENT_ICONS, 'Icons users can attach to events and stamps. The key is what gets stored (as `icon:<key>`), so keys must stay as they are once shipped.')}`,
);
