import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CappedText } from './CappedText';
import { useCalendarContext } from '../context/CalendarContext';
import { DEFAULT_FOLD, type Calendar } from '../models/Calendar';
import { BIRTHDAY_COLOR, BIRTHDAYS_CALENDAR_ID } from '../services/birthdays';
import { createStyles, radius, spacing, useTheme } from '../theme';
import { Icon, type IconName } from './Icon';
import { Sheet } from './Sheet';
import { SwitchRow } from './ui';

type Visibility = 'show' | 'fold' | 'hide';

const VISIBILITY_OPTIONS: { value: Visibility; label: string }[] = [
  { value: 'show', label: 'Show' },
  { value: 'fold', label: 'Fold' },
  { value: 'hide', label: 'Hide' },
];

export type ViewMode = 'schedule' | 'day' | 'week' | 'month';

export const VIEW_OPTIONS: { value: ViewMode; label: string; icon: IconName }[] = [
  { value: 'schedule', label: 'Schedule', icon: 'view-schedule' },
  { value: 'day', label: 'Day', icon: 'view-day' },
  { value: 'week', label: 'Week', icon: 'view-week' },
  { value: 'month', label: 'Month', icon: 'view-month' },
];

/**
 * Which calendars are on screen. Each one can be shown, folded into one block per day (see
 * services/fold) or hidden.
 */
export function ViewMenu({ visible, onClose, onManageCalendars }: { visible: boolean; onClose: () => void; onManageCalendars: () => void }) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Calendars" inline>
      <ViewMenuContent onClose={onClose} onManageCalendars={onManageCalendars} />
    </Sheet>
  );
}

/** Apart from the sheet, so none of this is worked out while the menu is closed. */
function ViewMenuContent({ onClose, onManageCalendars }: { onClose: () => void; onManageCalendars: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { calendars, visibleCalendarIds, toggleCalendarVisibility, saveCalendar, birthdays, showAllEvents, setShowAllEvents } =
    useCalendarContext();
  const rows: { id: string; name: string; color: string; calendar?: Calendar }[] = [
    ...calendars.map((c) => ({ id: c.id, name: c.name, color: c.color, calendar: c })),
    ...(birthdays.length ? [{ id: BIRTHDAYS_CALENDAR_ID, name: 'Birthdays', color: BIRTHDAY_COLOR }] : []),
  ];
  const anyFolded = calendars.some((c) => c.fold?.enabled && visibleCalendarIds.includes(c.id));

  const setVisibility = (id: string, calendar: Calendar | undefined, next: Visibility) => {
    const visible = visibleCalendarIds.includes(id);
    if (visible !== (next !== 'hide')) toggleCalendarVisibility(id);
    if (!calendar || next === 'hide') return;
    const folded = !!calendar.fold?.enabled;
    if (folded !== (next === 'fold')) saveCalendar({ ...calendar, fold: { ...DEFAULT_FOLD, ...calendar.fold, enabled: next === 'fold' } });
  };

  return (
    <>
      {anyFolded ? (
        <View style={styles.showAll}>
          <SwitchRow
            label="Show all events"
            value={showAllEvents}
            onValueChange={setShowAllEvents}
          />
        </View>
      ) : null}

      <ScrollView style={styles.list} bounces={false}>
        {rows.map((c) => {
          const on = visibleCalendarIds.includes(c.id);
          const value: Visibility = !on ? 'hide' : c.calendar?.fold?.enabled ? 'fold' : 'show';
          // Birthdays are all-day, so there's nothing to fold.
          const options = c.calendar ? VISIBILITY_OPTIONS : VISIBILITY_OPTIONS.filter((o) => o.value !== 'fold');
          return (
            <View key={c.id} style={styles.row}>
              <View style={[styles.dot, { backgroundColor: on ? c.color : 'transparent', borderColor: c.color }]} />
              <Text style={[styles.rowName, !on && styles.rowNameOff]} numberOfLines={1}>
                {c.name}
              </Text>
              <View style={styles.seg} accessibilityRole="radiogroup" accessibilityLabel={`${c.name}: show, fold or hide`}>
                {options.map((o) => {
                  const active = o.value === value;
                  return (
                    <Pressable
                      key={o.value}
                      onPress={() => setVisibility(c.id, c.calendar, o.value)}
                      hitSlop={4}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: active }}
                      accessibilityLabel={`${o.label} ${c.name}`}
                      style={[styles.segItem, active && styles.segItemOn]}
                    >
                      <CappedText style={[styles.segText, active && styles.segTextOn]} maxFontSizeMultiplier={1.15}>{o.label}</CappedText>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          );
        })}
      </ScrollView>
      <Pressable
        onPress={() => {
          onClose();
          onManageCalendars();
        }}
        accessibilityRole="button"
        style={({ pressed }) => [styles.row, styles.manage, pressed && { backgroundColor: colors.surfaceAlt }]}
      >
        <Icon name="settings" size={18} color={colors.textMuted} />
        <Text style={styles.manageText}>Manage calendars</Text>
        <Icon name="chevron-right" size={18} color={colors.textFaint} />
      </Pressable>
    </>
  );
}

const useStyles = createStyles((colors) => ({
  list: { maxHeight: 420 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, paddingHorizontal: 6, borderRadius: radius.md },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2 },
  seg: { flexDirection: 'row', backgroundColor: colors.surfaceAlt, borderRadius: 10, padding: 3 },
  segItem: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 8 },
  segItemOn: { backgroundColor: colors.surface, shadowColor: colors.shadow, shadowOpacity: 0.12, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segText: { fontSize: 13, fontWeight: '500', color: colors.textMuted },
  segTextOn: { color: colors.text },
  showAll: { marginBottom: spacing.sm, backgroundColor: colors.bg, borderRadius: radius.md, overflow: 'hidden' },
  rowName: { flex: 1, fontSize: 16, textAlign: 'left', fontWeight: '500', color: colors.text },
  rowNameOff: { color: colors.textMuted },
  manage: { marginTop: 4, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, borderRadius: 0 },
  manageText: { flex: 1, fontSize: 16, color: colors.text },
}));
