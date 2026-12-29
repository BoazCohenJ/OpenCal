import { addDays, addWeeks, isSameDay, startOfWeek } from 'date-fns';
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, View } from 'react-native';
import { CappedText } from './CappedText';
import { occurrencesByDay, type Occurrence } from '../services/occurrences';
import { createStyles, fonts } from '../theme';
import { formatFullDay, formatWeekdayShort, parseDayKey, WEEK_STARTS_ON } from '../utils/dates';

const MAX_DOTS = 3;
const SWIPE_DISTANCE = 40;

/**
 * The week around the day on screen, above the Day and Schedule views: tap a day to go to it, swipe
 * for the week before or after. Dots are the colors of the calendars with something on that day.
 */
export const WeekStrip = React.memo(function WeekStrip({
  day,
  today,
  getOccurrences,
  onSelect,
}: {
  day: Date;
  /** Today's day key. */
  today: string;
  getOccurrences: (from: Date, to: Date) => Occurrence[];
  onSelect: (day: Date) => void;
}) {
  const styles = useStyles();
  const weekMs = startOfWeek(day, { weekStartsOn: WEEK_STARTS_ON }).getTime();
  const todayDate = useMemo(() => parseDayKey(today), [today]);
  const week = useMemo(() => {
    const start = new Date(weekMs);
    const lists = occurrencesByDay(getOccurrences(start, addDays(start, 7)), start, 7);
    return lists.map((list, i) => ({
      date: addDays(start, i),
      count: list.length,
      dots: [...new Set(list.map((o) => o.color))].slice(0, MAX_DOTS),
    }));
  }, [weekMs, getOccurrences]);

  const slide = useState(() => new Animated.Value(0))[0];
  const [slideStyle] = useState(() => ({
    opacity: slide.interpolate({ inputRange: [-80, 0, 80], outputRange: [0, 1, 0], extrapolate: 'clamp' }),
    transform: [{ translateX: slide }],
  }));
  // Leaving Day or Schedule mid-slide ends the animation, which mustn't move the next view's date.
  const mounted = useRef(true);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const step = (dir: 1 | -1) => {
    Animated.timing(slide, { toValue: -dir * 80, duration: 110, easing: Easing.in(Easing.quad), useNativeDriver: true, isInteraction: false }).start(() => {
      if (!mounted.current) return;
      onSelect(addWeeks(day, dir));
      slide.setValue(dir * 80);
      Animated.timing(slide, { toValue: 0, duration: 170, easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false }).start();
    });
  };
  const latest = useRef(step);
  useLayoutEffect(() => {
    latest.current = step;
  });
  const [responder] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.4,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => slide.setValue(Math.max(-60, Math.min(60, g.dx * 0.5))),
      onPanResponderRelease: (_, g) => {
        if (Math.abs(g.dx) > SWIPE_DISTANCE || Math.abs(g.vx) > 0.4) latest.current(g.dx < 0 ? 1 : -1);
        else Animated.spring(slide, { toValue: 0, useNativeDriver: true, isInteraction: false }).start();
      },
      onPanResponderTerminate: () => slide.setValue(0),
    }),
  );

  return (
    <View style={styles.clip} {...responder.panHandlers}>
      <Animated.View style={[styles.strip, slideStyle]}>
        {week.map(({ date, count, dots }, i) => {
          const selected = isSameDay(date, day);
          const isToday = isSameDay(date, todayDate);
          return (
            <Pressable
              key={i}
              onPress={() => onSelect(date)}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={`${formatFullDay(date)}, ${count} ${count === 1 ? 'event' : 'events'}`}
              style={({ pressed }) => [styles.day, pressed && styles.pressed]}
            >
              <CappedText style={[styles.weekday, selected && styles.weekdaySelected]} maxFontSizeMultiplier={1.2}>
                {formatWeekdayShort(date)}
              </CappedText>
              {/* A new view when it changes kind: Android can draw a background added later with square corners. */}
              <View
                key={`${selected}${isToday}`}
                style={[styles.badge, isToday && styles.badgeToday, selected && (isToday ? styles.badgeTodaySelected : styles.badgeSelected)]}
              >
                <CappedText
                  style={[styles.number, selected && !isToday && styles.numberSelected, selected && isToday && styles.numberToday]}
                  maxFontSizeMultiplier={1.2}
                >
                  {date.getDate()}
                </CappedText>
              </View>
              <View style={styles.dots}>
                {dots.map((color) => (
                  <View key={color} style={[styles.dot, { backgroundColor: color }]} />
                ))}
              </View>
            </Pressable>
          );
        })}
      </Animated.View>
    </View>
  );
});

const useStyles = createStyles((colors) => ({
  clip: { overflow: 'hidden', paddingHorizontal: 8, paddingBottom: 6 },
  strip: { flexDirection: 'row' },
  day: { flex: 1, alignItems: 'center', gap: 4, paddingTop: 2 },
  pressed: { opacity: 0.6 },
  weekday: { fontSize: 12, fontWeight: '500', color: colors.textFaint },
  weekdaySelected: { color: colors.text },
  badge: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  badgeToday: { backgroundColor: colors.primarySoft, borderWidth: 2, borderColor: colors.primary },
  badgeSelected: { backgroundColor: colors.ink },
  badgeTodaySelected: { backgroundColor: colors.primary },
  number: { fontSize: 17, fontFamily: fonts.medium, color: colors.text },
  numberSelected: { color: colors.onInk },
  numberToday: { color: colors.onPrimary },
  // Always there, so the strip keeps its height on a week with nothing in it.
  dots: { flexDirection: 'row', gap: 3, height: 5 },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
}));
