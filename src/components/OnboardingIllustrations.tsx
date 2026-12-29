import React, { useEffect, useState } from 'react';
import { Animated, StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { createStyles, radius, spacing, useTheme } from '../theme';
import { deepText, softBg } from '../utils/color';
import { CappedText } from './CappedText';
import { EventGlyph, Icon, type EventIconKey, type IconName, toIconValue } from './Icon';

/*
 * Small pictures of the calendar for the welcome tour, drawn with the same colors, blocks and icons as
 * the real views. They are decoration: the feature cards below them say the same in words, so screen
 * readers skip them and their text doesn't grow with the phone's text size.
 */

export type SceneName = 'tap-slot' | 'quick-add' | 'stamps' | 'pause-repeat' | 'quiet-time' | 'alarms';

const IRIS = '#4F6BED';
const EMERALD = '#10B981';
const APRICOT = '#F2994A';

const HEIGHT = 172;
const FIRST_LINE = 20;
const HOUR = 44;
const GUTTER = 54;

/** Top of an hour on the little day grid, counted from its first line. */
const at = (hours: number) => FIRST_LINE + hours * HOUR;

function Label({ style, children }: { style: StyleProp<TextStyle>; children: React.ReactNode }) {
  return (
    <CappedText maxFontSizeMultiplier={1} numberOfLines={1} style={style}>
      {children}
    </CappedText>
  );
}

function DayGrid({ hours, children }: { hours: string[]; children: React.ReactNode }) {
  const styles = useStyles();
  return (
    <View style={StyleSheet.absoluteFill}>
      {hours.map((hour, i) => (
        <React.Fragment key={hour}>
          <View style={[styles.hourLine, { top: at(i) }]} />
          <View style={[styles.hourLabelBox, { top: at(i) - 8 }]}>
            <Label style={styles.hourLabel}>{hour}</Label>
          </View>
        </React.Fragment>
      ))}
      <View style={styles.gridSide} />
      <View style={styles.gridBody}>{children}</View>
    </View>
  );
}

function EventBlock({
  title,
  detail,
  color,
  glyph,
  icon,
  style,
}: {
  title: string;
  detail?: string;
  color: string;
  glyph?: EventIconKey;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  const ink = deepText(color);
  return (
    <View style={[styles.block, { backgroundColor: softBg(color) }, style]}>
      <View style={styles.blockHead}>
        {glyph ? <EventGlyph value={toIconValue(glyph)} size={15} color={ink} /> : null}
        {icon ? <Icon name={icon} size={15} color={ink} /> : null}
        <Label style={[styles.blockTitle, { color: ink }]}>{title}</Label>
      </View>
      {detail ? <Label style={[styles.blockDetail, { color: ink }]}>{detail}</Label> : null}
    </View>
  );
}

function TapSlot() {
  const styles = useStyles();
  const { colors } = useTheme();
  const ink = deepText(colors.primary);
  return (
    <DayGrid hours={['12 PM', '1 PM', '2 PM', '3 PM']}>
      <View style={[styles.draft, { top: at(1), height: HOUR * 1.5 }]}>
        <Label style={[styles.blockTitle, { color: ink }]}>New event</Label>
        <Label style={[styles.blockDetail, { color: ink }]}>1 PM – 2:30 PM</Label>
        <View style={[styles.grip, styles.gripTop]} />
        <View style={[styles.grip, styles.gripBottom]} />
      </View>
    </DayGrid>
  );
}

function QuickAdd() {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.centered}>
      <View style={styles.input}>
        <Label style={styles.inputText}>Lunch with Dana Fri 1pm at Cafe X</Label>
        <View style={styles.caret} />
      </View>
      <Icon name="arrow-down" size={18} color={colors.textFaint} />
      <EventBlock title="Lunch with Dana" detail="Fri, 1 PM – 2 PM • Cafe X" color={APRICOT} glyph="meal" style={styles.wideBlock} />
    </View>
  );
}

function StampChip({ title, color, glyph, picked = false }: { title: string; color: string; glyph: EventIconKey; picked?: boolean }) {
  const styles = useStyles();
  return (
    <View style={[styles.stamp, { backgroundColor: softBg(color), borderColor: picked ? color : 'transparent' }]}>
      <EventGlyph value={toIconValue(glyph)} size={15} color={deepText(color)} />
      <Label style={[styles.stampText, { color: deepText(color) }]}>{title}</Label>
    </View>
  );
}

function Stamps() {
  const styles = useStyles();
  return (
    <>
      <DayGrid hours={['5 PM', '6 PM', '7 PM']}>
        <EventBlock title="Gym" detail="6 PM – 7 PM" color={EMERALD} glyph="gym" style={{ top: at(1) + 1, height: HOUR - 2 }} />
      </DayGrid>
      <View style={styles.stampBar}>
        <StampChip title="Coffee" color={APRICOT} glyph="coffee" />
        <StampChip title="Gym" color={EMERALD} glyph="gym" picked />
        <StampChip title="Study" color={IRIS} glyph="study" />
      </View>
    </>
  );
}

const WEEKS = [
  { day: '7', paused: false },
  { day: '14', paused: false },
  { day: '21', paused: true },
  { day: '28', paused: true },
  { day: '4', paused: false },
];

function PauseRepeat() {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.weeks}>
      {WEEKS.map(({ day, paused }) => (
        <View key={day} style={styles.week}>
          <Label style={styles.weekName}>Mon</Label>
          <Label style={[styles.weekDay, paused && styles.weekDayPaused]}>{day}</Label>
          {paused ? (
            <View style={styles.pausedBlock}>
              <Icon name="pause" size={18} color={colors.textFaint} />
            </View>
          ) : (
            <View style={[styles.weekBlock, { backgroundColor: softBg(IRIS) }]}>
              <EventGlyph value={toIconValue('music')} size={18} color={deepText(IRIS)} />
              <Label style={[styles.weekTitle, { color: deepText(IRIS) }]}>Piano</Label>
            </View>
          )}
        </View>
      ))}
    </View>
  );
}

function QuietTime() {
  const styles = useStyles();
  return (
    <DayGrid hours={['9 AM', '10 AM', '11 AM', '12 PM']}>
      <EventBlock title="Exam" detail="10 AM – 12 PM" color={IRIS} glyph="school" style={[styles.leftHalf, { top: at(1) + 1, height: HOUR * 2 - 2 }]} />
      <EventBlock title="Quiet" detail="10 AM – 12 PM" color="#79828F" icon="moon" style={[styles.rightHalf, { top: at(1) + 1, height: HOUR * 2 - 2 }]} />
    </DayGrid>
  );
}

function Alarms() {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.centered}>
      <View style={styles.alarm}>
        <View style={styles.alarmHead}>
          <View style={styles.alarmIcon}>
            <Icon name="alarm-clock" size={24} color={colors.onPrimary} />
          </View>
          <View style={styles.alarmBody}>
            <Label style={styles.alarmTitle}>Flight to Rome</Label>
            <Label style={styles.alarmTime}>6:00 AM</Label>
          </View>
        </View>
        <View style={styles.alarmActions}>
          <View style={styles.alarmButton}>
            <Label style={styles.alarmButtonText}>Snooze</Label>
          </View>
          <View style={[styles.alarmButton, styles.alarmButtonMain]}>
            <Label style={[styles.alarmButtonText, styles.alarmButtonMainText]}>Dismiss</Label>
          </View>
        </View>
      </View>
    </View>
  );
}

const SCENES: Record<SceneName, () => React.JSX.Element> = {
  'tap-slot': TapSlot,
  'quick-add': QuickAdd,
  stamps: Stamps,
  'pause-repeat': PauseRepeat,
  'quiet-time': QuietTime,
  alarms: Alarms,
};

/** Fades its scene in; keyed by scene, so each change starts again. */
function FadeIn({ children }: { children: React.ReactNode }) {
  const [shown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const fade = Animated.timing(shown, { toValue: 1, duration: 220, useNativeDriver: true });
    fade.start();
    return () => fade.stop();
  }, [shown]);
  const translateY = shown.interpolate({ inputRange: [0, 1], outputRange: [6, 0] });
  return <Animated.View style={[StyleSheet.absoluteFill, { opacity: shown, transform: [{ translateY }] }]}>{children}</Animated.View>;
}

/** The picture above a tour page's feature cards, showing the feature that is picked. */
export function FeatureScene({ name }: { name: SceneName }) {
  const styles = useStyles();
  const Scene = SCENES[name];
  return (
    <View style={styles.frame} pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <FadeIn key={name}>
        <Scene />
      </FadeIn>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  frame: {
    height: HEIGHT,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.md },

  hourLine: { position: 'absolute', left: GUTTER, right: 0, height: 1, backgroundColor: colors.hairline },
  hourLabelBox: { position: 'absolute', left: 0, width: GUTTER - 8, height: 16, justifyContent: 'center' },
  hourLabel: { fontSize: 11, lineHeight: 16, color: colors.textFaint, fontWeight: '400', textAlign: 'right' },
  gridSide: { position: 'absolute', left: GUTTER, top: 0, bottom: 0, width: 1, backgroundColor: colors.hairline },
  gridBody: { position: 'absolute', left: GUTTER + 4, right: spacing.md, top: 0, bottom: 0 },

  block: { position: 'absolute', left: 0, right: 0, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 },
  blockHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  blockTitle: { flexShrink: 1, fontSize: 14, lineHeight: 18, fontWeight: '600' },
  blockDetail: { fontSize: 12, lineHeight: 16, fontWeight: '400' },
  wideBlock: { position: 'relative', alignSelf: 'stretch', paddingVertical: 8 },
  leftHalf: { right: '50%', marginRight: 2 },
  rightHalf: { left: '50%', marginLeft: 2 },

  draft: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.primary,
    backgroundColor: softBg(colors.primary),
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  grip: { position: 'absolute', width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.surface },
  gripTop: { right: 14, top: -8 },
  gripBottom: { left: 14, bottom: -8 },

  input: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    height: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.accentText,
    backgroundColor: colors.bg,
  },
  inputText: { flexShrink: 1, fontSize: 14, lineHeight: 20, color: colors.text, fontWeight: '400' },
  caret: { width: 2, height: 20, marginLeft: 2, backgroundColor: colors.accentText },

  stampBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  stamp: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, borderWidth: 2 },
  stampText: { fontSize: 13, lineHeight: 17, fontWeight: '600' },

  weeks: { flex: 1, flexDirection: 'row', gap: 6, paddingHorizontal: spacing.md, paddingVertical: spacing.lg },
  week: { flex: 1, alignItems: 'center' },
  weekName: { fontSize: 12, lineHeight: 16, color: colors.textMuted, fontWeight: '500' },
  weekDay: { fontSize: 18, lineHeight: 26, color: colors.text, fontWeight: '600' },
  weekDayPaused: { color: colors.textFaint },
  weekBlock: { flex: 1, alignSelf: 'stretch', marginTop: spacing.sm, borderRadius: 10, alignItems: 'center', justifyContent: 'center', gap: 4 },
  weekTitle: { fontSize: 13, lineHeight: 17, fontWeight: '600' },
  pausedBlock: {
    flex: 1,
    alignSelf: 'stretch',
    marginTop: spacing.sm,
    borderRadius: 10,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },

  alarm: { alignSelf: 'stretch', gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.bg },
  alarmHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  alarmIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  alarmBody: { flex: 1 },
  alarmTitle: { fontSize: 16, lineHeight: 21, color: colors.text, fontWeight: '600' },
  alarmTime: { fontSize: 13, lineHeight: 18, color: colors.textMuted, fontWeight: '400' },
  alarmActions: { flexDirection: 'row', gap: spacing.sm },
  alarmButton: { flex: 1, height: 38, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceAlt },
  alarmButtonMain: { backgroundColor: colors.primary },
  alarmButtonText: { fontSize: 14, lineHeight: 18, color: colors.text, fontWeight: '600' },
  alarmButtonMainText: { color: colors.onPrimary },
}));
