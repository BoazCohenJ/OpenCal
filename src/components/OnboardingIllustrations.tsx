import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { radius, useTheme } from '../theme';
import { Logo } from './Logo';

export type FeatureIllustrationKey =
  | 'tap-slot'
  | 'quick-add'
  | 'stamps'
  | 'pause-repeat'
  | 'quiet-time'
  | 'alarms'
  | 'import-ics'
  | 'sync-server';

export function WelcomeHero() {
  const { colors, scheme } = useTheme();
  const outerBg = scheme === 'dark' ? colors.surface : colors.surface;
  const innerBg = scheme === 'dark' ? colors.bg : colors.weekend;

  return (
    <View style={[styles.welcomeCard, { backgroundColor: outerBg, borderColor: colors.border }]}>
      <View style={[styles.welcomeInner, { backgroundColor: innerBg, borderColor: colors.primarySoft }]}>
        <Logo size={96} variant="tile" />
      </View>
    </View>
  );
}

export function FeatureIllustration({
  kind,
  size = 56,
  active = false,
}: {
  kind: FeatureIllustrationKey;
  size?: number;
  active?: boolean;
}) {
  const { colors, scheme } = useTheme();
  const cardBg = scheme === 'dark' ? colors.surfaceAlt : colors.bg;
  const accent = colors.primary;
  const ink = colors.accentText;
  const muted = colors.textFaint;
  const stroke = active ? accent : colors.border;
  const [scale] = useState(() => new Animated.Value(active ? 1.05 : 1));

  useEffect(() => {
    Animated.spring(scale, {
      toValue: active ? 1.05 : 1,
      useNativeDriver: true,
      damping: 14,
      stiffness: 240,
      mass: 0.7,
    }).start();
  }, [active, scale]);

  const icon = (() => {
    switch (kind) {
      case 'tap-slot':
        return (
          <Svg width={size} height={size} viewBox="0 0 56 56">
            <Rect x={2} y={2} width={52} height={52} rx={14} fill={cardBg} stroke={stroke} strokeWidth={active ? 1.8 : 1.2} />
            <Line x1={10} y1={16} x2={46} y2={16} stroke={colors.border} strokeWidth={1.2} strokeDasharray="3 3" />
            <Line x1={10} y1={28} x2={46} y2={28} stroke={colors.border} strokeWidth={1.2} strokeDasharray="3 3" />
            <Line x1={10} y1={40} x2={46} y2={40} stroke={colors.border} strokeWidth={1.2} strokeDasharray="3 3" />
            <Rect x={12} y={18} width={32} height={20} rx={6} fill={colors.primarySoft} stroke={accent} strokeWidth={1.8} />
            <Circle cx={28} cy={18} r={3} fill={accent} />
            <Circle cx={28} cy={38} r={3} fill={accent} />
            <Line x1={18} y1={28} x2={36} y2={28} stroke={ink} strokeWidth={2} strokeLinecap="round" />
          </Svg>
        );
      case 'quick-add':
        return (
          <Svg width={size} height={size} viewBox="0 0 56 56">
            <Rect x={2} y={2} width={52} height={52} rx={14} fill={cardBg} stroke={stroke} strokeWidth={active ? 1.8 : 1.2} />
            <Rect x={9} y={14} width={38} height={14} rx={7} fill={colors.surface} stroke={accent} strokeWidth={1.6} />
            <Line x1={15} y1={21} x2={34} y2={21} stroke={colors.text} strokeWidth={2} strokeLinecap="round" />
            <Path d="M40 16 L41.2 19.2 L44.4 20.4 L41.2 21.6 L40 24.8 L38.8 21.6 L35.6 20.4 L38.8 19.2 Z" fill={accent} />
            <Rect x={10} y={34} width={16} height={9} rx={4.5} fill={colors.primarySoft} />
            <Rect x={29} y={34} width={17} height={9} rx={4.5} fill={colors.surface} stroke={colors.border} strokeWidth={1.2} />
          </Svg>
        );
      case 'stamps':
        return (
          <Svg width={size} height={size} viewBox="0 0 56 56">
            <Rect x={2} y={2} width={52} height={52} rx={14} fill={cardBg} stroke={stroke} strokeWidth={active ? 1.8 : 1.2} />
            <Path
              d="M24 14 C24 11 32 11 32 14 C32 18 29.5 20 29.5 24 L37 26 C39 26.5 40 28 40 30 L16 30 C16 28 17 26.5 19 26 L26.5 24 C26.5 20 24 18 24 14 Z"
              fill={colors.primarySoft}
              stroke={ink}
              strokeWidth={1.8}
              strokeLinejoin="round"
            />
            <Rect x={14} y={34} width={28} height={4} rx={2} fill={accent} />
            <Rect x={12} y={41} width={32} height={5} rx={2.5} fill={colors.surface} stroke={colors.border} strokeWidth={1.2} />
          </Svg>
        );
      case 'pause-repeat':
        return (
          <Svg width={size} height={size} viewBox="0 0 56 56">
            <Rect x={2} y={2} width={52} height={52} rx={14} fill={cardBg} stroke={stroke} strokeWidth={active ? 1.8 : 1.2} />
            <Circle cx={13} cy={28} r={4} fill={accent} />
            <Rect x={21} y={19} width={14} height={18} rx={5} fill={colors.primarySoft} stroke={ink} strokeWidth={1.5} />
            <Line x1={26} y1={24} x2={26} y2={32} stroke={ink} strokeWidth={2.2} strokeLinecap="round" />
            <Line x1={30} y1={24} x2={30} y2={32} stroke={ink} strokeWidth={2.2} strokeLinecap="round" />
            <Circle cx={43} cy={28} r={4} fill={accent} />
          </Svg>
        );
      case 'quiet-time':
        return (
          <Svg width={size} height={size} viewBox="0 0 56 56">
            <Rect x={2} y={2} width={52} height={52} rx={14} fill={cardBg} stroke={stroke} strokeWidth={active ? 1.8 : 1.2} />
            <Path
              d="M33 15 C24.5 16 19 23.5 20.5 32 C22 39.5 29 44 37 42.5 C31 41 27.5 35.5 28.5 29 C29.5 23 33.5 18.5 39 17.5 C37 15.8 35 15 33 15 Z"
              fill={colors.primarySoft}
              stroke={ink}
              strokeWidth={1.8}
              strokeLinejoin="round"
            />
            <Circle cx={39} cy={20} r={2} fill={accent} />
            <Circle cx={42} cy={26} r={1.4} fill={muted} />
          </Svg>
        );
      case 'alarms':
        return (
          <Svg width={size} height={size} viewBox="0 0 56 56">
            <Rect x={2} y={2} width={52} height={52} rx={14} fill={cardBg} stroke={stroke} strokeWidth={active ? 1.8 : 1.2} />
            <Circle cx={28} cy={30} r={12} fill={colors.primarySoft} stroke={ink} strokeWidth={1.8} />
            <Line x1={28} y1={24} x2={28} y2={30} stroke={ink} strokeWidth={2} strokeLinecap="round" />
            <Line x1={28} y1={30} x2={33} y2={33} stroke={ink} strokeWidth={2} strokeLinecap="round" />
            <Path d="M15 17 L20 13 M41 17 L36 13" stroke={accent} strokeWidth={2.2} strokeLinecap="round" />
          </Svg>
        );
      case 'import-ics':
        return (
          <Svg width={size} height={size} viewBox="0 0 56 56">
            <Rect x={2} y={2} width={52} height={52} rx={14} fill={cardBg} stroke={stroke} strokeWidth={active ? 1.8 : 1.2} />
            <Rect x={13} y={14} width={30} height={28} rx={7} fill={colors.surface} stroke={colors.border} strokeWidth={1.4} />
            <Line x1={13} y1={23} x2={43} y2={23} stroke={colors.border} strokeWidth={1.2} />
            <Path d="M28 27 L28 36 M24 32.5 L28 36.5 L32 32.5" stroke={ink} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
            <Circle cx={20} cy={18.5} r={2} fill={accent} />
            <Circle cx={36} cy={18.5} r={2} fill={accent} />
          </Svg>
        );
      case 'sync-server':
        return (
          <Svg width={size} height={size} viewBox="0 0 56 56">
            <Rect x={2} y={2} width={52} height={52} rx={14} fill={cardBg} stroke={stroke} strokeWidth={active ? 1.8 : 1.2} />
            <Rect x={12} y={14} width={32} height={11} rx={4} fill={colors.primarySoft} stroke={ink} strokeWidth={1.4} />
            <Circle cx={18} cy={19.5} r={2} fill={accent} />
            <Line x1={24} y1={19.5} x2={38} y2={19.5} stroke={ink} strokeWidth={1.8} strokeLinecap="round" />
            <Rect x={12} y={31} width={32} height={11} rx={4} fill={colors.surface} stroke={colors.border} strokeWidth={1.4} />
            <Circle cx={18} cy={36.5} r={2} fill={accent} />
            <Line x1={24} y1={36.5} x2={36} y2={36.5} stroke={muted} strokeWidth={1.8} strokeLinecap="round" />
          </Svg>
        );
    }
  })();

  return <Animated.View style={{ transform: [{ scale }] }}>{icon}</Animated.View>;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const HERO_HEIGHT = 132;
const VIEWBOX_W = 320;
const VIEWBOX_H = 132;

const ADDING_BOXES: Box[] = [
  { x: 14, y: 14, w: 186, h: 104 },
  { x: 212, y: 14, w: 94, h: 48 },
  { x: 212, y: 70, w: 94, h: 48 },
];

const DIFFERENT_BOXES: Box[] = [
  { x: 14, y: 16, w: 292, h: 44 },
  { x: 14, y: 70, w: 140, h: 46 },
  { x: 166, y: 70, w: 140, h: 46 },
];

export function PageHeroIllustration({
  variant,
  activeIndex,
}: {
  variant: 'adding' | 'different';
  activeIndex: number;
}) {
  const { colors, scheme } = useTheme();
  const frameBg = colors.surface;
  const gridBg = scheme === 'dark' ? colors.bg : colors.weekend;
  const stroke = colors.border;
  const accent = colors.primary;
  const soft = colors.primarySoft;
  const ink = colors.accentText;

  const [containerWidth, setContainerWidth] = useState(0);
  const boxes = variant === 'adding' ? ADDING_BOXES : DIFFERENT_BOXES;
  const target = boxes[activeIndex] ?? boxes[0]!;

  const [animX] = useState(() => new Animated.Value(0));
  const [animY] = useState(() => new Animated.Value(0));
  const [animW] = useState(() => new Animated.Value(0));
  const [animH] = useState(() => new Animated.Value(0));
  const [pulse] = useState(() => new Animated.Value(1));
  const initialized = useRef(false);

  useEffect(() => {
    if (!containerWidth) return;
    const scale = Math.min(containerWidth / VIEWBOX_W, HERO_HEIGHT / VIEWBOX_H);
    const offsetX = (containerWidth - VIEWBOX_W * scale) / 2;
    const offsetY = (HERO_HEIGHT - VIEWBOX_H * scale) / 2;
    const nextX = offsetX + target.x * scale;
    const nextY = offsetY + target.y * scale;
    const nextW = target.w * scale;
    const nextH = target.h * scale;

    if (!initialized.current) {
      initialized.current = true;
      animX.setValue(nextX);
      animY.setValue(nextY);
      animW.setValue(nextW);
      animH.setValue(nextH);
      return;
    }

    const springCfg = { useNativeDriver: false, damping: 18, stiffness: 220, mass: 0.75 };
    Animated.parallel([
      Animated.spring(animX, { toValue: nextX, ...springCfg }),
      Animated.spring(animY, { toValue: nextY, ...springCfg }),
      Animated.spring(animW, { toValue: nextW, ...springCfg }),
      Animated.spring(animH, { toValue: nextH, ...springCfg }),
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.985, duration: 85, useNativeDriver: false }),
        Animated.spring(pulse, { toValue: 1, useNativeDriver: false, damping: 14, stiffness: 260 }),
      ]),
    ]).start();
  }, [containerWidth, target.x, target.y, target.w, target.h, animX, animY, animW, animH, pulse]);

  return (
    <View style={styles.heroWrap} onLayout={(e) => setContainerWidth(e.nativeEvent.layout.width)}>
      {variant === 'adding' ? (
        <Svg width="100%" height={HERO_HEIGHT} viewBox="0 0 320 132">
          <Rect x={1} y={1} width={318} height={130} rx={18} fill={frameBg} stroke={stroke} strokeWidth={1.2} />
          <Rect x={14} y={14} width={186} height={104} rx={12} fill={gridBg} stroke={stroke} strokeWidth={1} />
          <Line x1={26} y1={42} x2={188} y2={42} stroke={stroke} strokeWidth={1} strokeDasharray="3 3" />
          <Line x1={26} y1={68} x2={188} y2={68} stroke={stroke} strokeWidth={1} strokeDasharray="3 3" />
          <Line x1={26} y1={94} x2={188} y2={94} stroke={stroke} strokeWidth={1} strokeDasharray="3 3" />

          <Rect x={28} y={45} width={156} height={38} rx={10} fill={soft} stroke={stroke} strokeWidth={1.2} />
          <Circle cx={106} cy={45} r={4} fill={accent} />
          <Circle cx={106} cy={83} r={4} fill={accent} />
          <Rect x={40} y={56} width={76} height={6} rx={3} fill={ink} />
          <Rect x={40} y={68} width={48} height={4} rx={2} fill={colors.textMuted} opacity={0.7} />

          <Rect x={212} y={14} width={94} height={48} rx={12} fill={gridBg} stroke={stroke} strokeWidth={1} />
          <Path d="M229 29 L230.5 33 L234.5 34.5 L230.5 36 L229 40 L227.5 36 L223.5 34.5 L227.5 33 Z" fill={accent} />
          <Rect x={240} y={31} width={52} height={6} rx={3} fill={colors.text} />
          <Rect x={224} y={46} width={68} height={5} rx={2.5} fill={colors.textMuted} opacity={0.6} />

          <Rect x={212} y={70} width={94} height={48} rx={12} fill={gridBg} stroke={stroke} strokeWidth={1} />
          <Rect x={222} y={82} width={34} height={24} rx={8} fill={frameBg} stroke={stroke} strokeWidth={1} />
          <Circle cx={239} cy={94} r={5} fill={accent} />
          <Rect x={264} y={86} width={32} height={6} rx={3} fill={colors.text} />
          <Rect x={264} y={97} width={22} height={4} rx={2} fill={colors.textMuted} opacity={0.6} />
        </Svg>
      ) : (
        <Svg width="100%" height={HERO_HEIGHT} viewBox="0 0 320 132">
          <Rect x={1} y={1} width={318} height={130} rx={18} fill={frameBg} stroke={stroke} strokeWidth={1.2} />
          <Rect x={14} y={16} width={292} height={44} rx={12} fill={gridBg} stroke={stroke} strokeWidth={1} />
          <Circle cx={42} cy={38} r={7} fill={accent} />
          <Line x1={56} y1={38} x2={114} y2={38} stroke={stroke} strokeWidth={2} />
          <Rect x={122} y={24} width={76} height={28} rx={9} fill={frameBg} stroke={ink} strokeWidth={1.5} />
          <Line x1={155} y1={32} x2={155} y2={44} stroke={ink} strokeWidth={3} strokeLinecap="round" />
          <Line x1={165} y1={32} x2={165} y2={44} stroke={ink} strokeWidth={3} strokeLinecap="round" />
          <Line x1={206} y1={38} x2={264} y2={38} stroke={stroke} strokeWidth={2} />
          <Circle cx={278} cy={38} r={7} fill={accent} />

          <Rect x={14} y={70} width={140} height={46} rx={12} fill={gridBg} stroke={stroke} strokeWidth={1} />
          <Path
            d="M41 81 C34 82 30 88 31 95 C32 101 38 104 44 103 C39 101 37 97 38 92 C39 87 42 84 46 83 C44.5 81.8 42.8 81 41 81 Z"
            fill={accent}
          />
          <Rect x={58} y={85} width={72} height={6} rx={3} fill={colors.text} />
          <Rect x={58} y={96} width={50} height={4} rx={2} fill={colors.textMuted} opacity={0.65} />

          <Rect x={166} y={70} width={140} height={46} rx={12} fill={gridBg} stroke={stroke} strokeWidth={1} />
          <Circle cx={192} cy={93} r={11} fill={frameBg} stroke={ink} strokeWidth={1.8} />
          <Line x1={192} y1={87} x2={192} y2={93} stroke={ink} strokeWidth={2} strokeLinecap="round" />
          <Line x1={192} y1={93} x2={197} y2={96} stroke={ink} strokeWidth={2} strokeLinecap="round" />
          <Rect x={212} y={85} width={72} height={6} rx={3} fill={colors.text} />
          <Rect x={212} y={96} width={48} height={4} rx={2} fill={colors.textMuted} opacity={0.65} />
        </Svg>
      )}
      {containerWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.focusRing,
            {
              left: animX,
              top: animY,
              width: animW,
              height: animH,
              borderColor: accent,
              backgroundColor: accent,
              opacity: 0.14,
              transform: [{ scale: pulse }],
            },
          ]}
        />
      ) : null}
      {containerWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.focusBorder,
            {
              left: animX,
              top: animY,
              width: animW,
              height: animH,
              borderColor: accent,
              transform: [{ scale: pulse }],
            },
          ]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  welcomeCard: {
    padding: 16,
    borderRadius: 36,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  welcomeInner: {
    padding: 14,
    borderRadius: 28,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroWrap: { width: '100%', height: HERO_HEIGHT, position: 'relative' },
  focusRing: { position: 'absolute', borderRadius: radius.md },
  focusBorder: { position: 'absolute', borderRadius: radius.md, borderWidth: 2 },
});
