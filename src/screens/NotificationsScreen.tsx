import { useFocusEffect } from '@react-navigation/native';
import { format, isSameDay } from 'date-fns';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { Icon, type IconName } from '../components/Icon';
import { ReminderEditor } from '../components/ReminderEditor';
import { Sheet } from '../components/Sheet';
import { TimePicker } from '../components/DateTimeField';
import { Button, ColorDot, Divider, InfoButton, InfoCard, Row, Section, Segmented, SwitchRow, useWebPointerDown } from '../components/ui';
import { useCalendarContext } from '../context/CalendarContext';
import type { FocusKind, FocusWindow } from '../models/NotificationPrefs';
import type { ScreenProps } from '../navigation/types';
import { activeFocusPeriod } from '../services/focus';
import { notificationsSupported, planReminders, sendTestAlarm, sendTestNotification } from '../services/notifications';
import { createStyles, fonts, radius, spacing, useTheme } from '../theme';
import { notify } from '../utils/confirm';
import { formatTime } from '../utils/dates';
import { animateNextLayout } from '../utils/motion';
import { describeRRule } from '../utils/recurrence';

const HORIZONS = ['7', '14', '30', '60'] as const;
const RING_LENGTHS = ['1', '5', '10', '15', '30'] as const;
const SNOOZE_LENGTHS = ['5', '10', '15', '30'] as const;
const ALARM_INFO =
  'Tap Alarm on any reminder of an event to make it ring until you dismiss or snooze it. Alarms use your alarm volume. In quiet time they arrive silently unless the event says to ring.';
/** The listed choice matching `value`, or the closest one when a stored value isn't in the list. */
const nearest = <T extends string>(options: readonly T[], value: number): T =>
  options.reduce((best, o) => (Math.abs(Number(o) - value) < Math.abs(Number(best) - value) ? o : best), options[0]!);

const timeOfDay = (minutes: number): Date => {
  const d = new Date();
  d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return d;
};
const formatMinutes = (minutes: number) => formatTime(timeOfDay(minutes));

/** "Weekly on Mon · 5:00 PM – 6:00 PM", "Wed, Sep 30 · 10:00 PM – 7:00 AM". */
function describeWindow(w: FocusWindow): string {
  const start = new Date(w.startDate);
  const end = new Date(w.endDate);
  const time = `${formatTime(start)} – ${formatTime(end)}`;
  if (!w.recurrenceRule) {
    return end.getTime() - start.getTime() < 86400000
      ? `${format(start, 'EEE, MMM d')} · ${time}`
      : `${format(start, 'MMM d, h:mm a')} – ${format(end, 'MMM d, h:mm a')}`;
  }
  return `${describeRRule(w.recurrenceRule, start)} · ${time}`;
}

export function NotificationsScreen({ navigation }: ScreenProps<'Notifications'>) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { notificationPrefs: prefs, updateNotificationPrefs, reminderStatus, refreshReminders, calendars, events, calendarsById } =
    useCalendarContext();
  const [editingAllDayTime, setEditingAllDayTime] = useState(false);
  // Which touch began with the card open, so tapping the (i) of an open card closes it instead of reopening it.
  const [alarmInfoOpen, setAlarmInfoOpen] = useState(false);
  const [alarmRowHeight, setAlarmRowHeight] = useState(0);
  const infoWasOpen = useRef(false);
  const closeInfoOnTouch = () => {
    infoWasOpen.current = alarmInfoOpen;
    if (alarmInfoOpen) setAlarmInfoOpen(false);
  };
  useWebPointerDown(closeInfoOnTouch);

  useFocusEffect(
    useCallback(() => {
      void refreshReminders();
    }, [refreshReminders]),
  );

  const upcoming = useMemo(() => planReminders(events, calendarsById, prefs), [events, calendarsById, prefs]);
  const status = reminderStatus?.status ?? (notificationsSupported ? 'undetermined' : 'unsupported');

  const activeFocus = useMemo(() => activeFocusPeriod(prefs.focusWindows), [prefs.focusWindows]);
  const windows = useMemo(
    () => [...prefs.focusWindows].sort((a, b) => a.kind.localeCompare(b.kind) || a.startDate.localeCompare(b.startDate)),
    [prefs.focusWindows],
  );
  const toggleWindow = (id: string, enabled: boolean) => {
    animateNextLayout();
    updateNotificationPrefs({ focusWindows: prefs.focusWindows.map((w) => (w.id === id ? { ...w, enabled } : w)) });
  };

  const toggleMuted = (id: string, on: boolean) =>
    updateNotificationPrefs({
      mutedCalendarIds: on ? prefs.mutedCalendarIds.filter((x) => x !== id) : [...prefs.mutedCalendarIds, id],
    });

  const test = async () => {
    const ok = await sendTestNotification(prefs);
    if (!ok) notify('Notifications are blocked', 'Allow notifications for OpenCal in your device settings, then try again.');
  };
  const testAlarm = async () => {
    const ok = await sendTestAlarm(prefs);
    if (!ok) notify('Notifications are blocked', 'Allow notifications for OpenCal in your device settings, then try again.');
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} onTouchStart={closeInfoOnTouch}>
      <StatusCard
        status={status}
        enabled={prefs.enabled}
        scheduled={reminderStatus?.scheduled ?? 0}
        upcoming={upcoming.length}
        next={reminderStatus?.next ?? upcoming[0]?.date ?? null}
        horizonDays={prefs.horizonDays}
        focus={activeFocus ? { kind: activeFocus.kind, until: activeFocus.end } : null}
        onEnable={() => void refreshReminders({ askPermission: true, askAlways: true })}
      />

      <Section>
        <SwitchRow
          label="Event reminders"
          value={prefs.enabled}
          onValueChange={(enabled) => updateNotificationPrefs({ enabled })}
        />
        <Divider />
        <SwitchRow
          label="Play sound"
          value={prefs.sound}
          onValueChange={(sound) => updateNotificationPrefs({ sound })}
        />
      </Section>

      <Section title="Quiet & Do Not Disturb">
        {windows.length === 0 ? <Text style={styles.emptyWindows}>No quiet times scheduled.</Text> : null}
        {windows.map((w, i) => (
          <View key={w.id}>
            {i > 0 ? <Divider /> : null}
            <Pressable
              style={({ pressed }) => [styles.windowRow, pressed && styles.pressed, !w.enabled && styles.windowOff]}
              onPress={() => navigation.navigate('FocusEdit', { windowId: w.id })}
            >
              <View style={[styles.windowIcon, w.kind === 'dnd' && styles.windowIconDnd]}>
                <Icon name={w.kind === 'dnd' ? 'bell-off' : 'moon'} size={16} color={w.kind === 'dnd' ? colors.onPrimary : colors.accentText} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.windowTitle}>{w.label || (w.kind === 'dnd' ? 'Do Not Disturb' : 'Quiet')}</Text>
                <Text style={styles.windowMeta} numberOfLines={2}>
                  {describeWindow(w)}
                </Text>
              </View>
              <Switch
                value={w.enabled}
                onValueChange={(on) => toggleWindow(w.id, on)}
                trackColor={{ true: colors.primary, false: colors.border }}
                thumbColor={colors.surface}
              />
            </Pressable>
          </View>
        ))}
        <View style={styles.windowActions}>
          <Button small variant="secondary" title="Add quiet time" onPress={() => navigation.navigate('FocusEdit', { kind: 'quiet' })} style={styles.flex} />
          <Button small variant="secondary" title="Add Do Not Disturb" onPress={() => navigation.navigate('FocusEdit', { kind: 'dnd' })} style={styles.flex} />
        </View>
      </Section>

      <Section title="Defaults for new events">
        <Text style={styles.subhead}>Timed events</Text>
        <ReminderEditor value={prefs.defaultReminders} onChange={(defaultReminders) => updateNotificationPrefs({ defaultReminders })} />
        <Divider />
        <Text style={styles.subhead}>All-day events</Text>
        <ReminderEditor
          allDay
          allDayTime={prefs.allDayTime}
          value={prefs.defaultAllDayReminders}
          onChange={(defaultAllDayReminders) => updateNotificationPrefs({ defaultAllDayReminders })}
        />
        <Divider />
        <Row
          label="All-day reminder time"
          value={formatMinutes(prefs.allDayTime)}
          onPress={() => setEditingAllDayTime(true)}
        />
      </Section>

      <Section title="Alarms" allowOverflow style={{ zIndex: 3 }}>
        <View style={styles.subheadRow} onLayout={(e) => setAlarmRowHeight(e.nativeEvent.layout.height)}>
          <Text style={styles.subheadText}>Ring for</Text>
          <InfoButton label="Alarms" open={alarmInfoOpen} onPress={() => setAlarmInfoOpen(!infoWasOpen.current)} />
          {alarmInfoOpen ? <InfoCard text={ALARM_INFO} top={alarmRowHeight} /> : null}
        </View>
        <View style={styles.segmentWrap}>
          <Segmented
            options={RING_LENGTHS.map((m) => ({ value: m, label: `${m} min` }))}
            value={nearest(RING_LENGTHS, prefs.alarmRingMinutes)}
            onChange={(m) => updateNotificationPrefs({ alarmRingMinutes: Number(m) })}
          />
        </View>
        <Text style={styles.subhead}>Snooze for</Text>
        <View style={styles.segmentWrap}>
          <Segmented
            options={SNOOZE_LENGTHS.map((m) => ({ value: m, label: `${m} min` }))}
            value={nearest(SNOOZE_LENGTHS, prefs.alarmSnoozeMinutes)}
            onChange={(m) => updateNotificationPrefs({ alarmSnoozeMinutes: Number(m) })}
          />
        </View>
        {notificationsSupported ? (
          <View style={styles.segmentWrap}>
            <Button small variant="secondary" title="Test an alarm" onPress={() => void testAlarm()} />
          </View>
        ) : null}
      </Section>

      <Section
        title="Schedule ahead"
        footer="Phones limit queued reminders, so OpenCal schedules the soonest and refills when you open it."
      >
        <View style={styles.segmentWrap}>
          <Segmented
            options={HORIZONS.map((d) => ({ value: d, label: `${d} days` }))}
            value={(HORIZONS.find((d) => Number(d) === prefs.horizonDays) ?? '30') as (typeof HORIZONS)[number]}
            onChange={(d) => updateNotificationPrefs({ horizonDays: Number(d) })}
          />
        </View>
      </Section>

      {calendars.length > 0 ? (
        <Section title="Calendars">
          {calendars.map((c, i) => (
            <View key={c.id}>
              {i > 0 ? <Divider /> : null}
              <View style={styles.calendarRow}>
                <ColorDot color={c.color} size={12} />
                <View style={styles.flex}>
                  <SwitchRow
                    label={c.name}
                    value={!prefs.mutedCalendarIds.includes(c.id)}
                    onValueChange={(on) => toggleMuted(c.id, on)}
                  />
                </View>
              </View>
            </View>
          ))}
        </Section>
      ) : null}

      {notificationsSupported ? <Button variant="secondary" title="Send a test notification" onPress={() => void test()} /> : null}

      <Sheet visible={editingAllDayTime} onClose={() => setEditingAllDayTime(false)} title="All-day reminder time">
        {editingAllDayTime ? (
          <TimePicker
            value={timeOfDay(prefs.allDayTime)}
            onChange={(d) => updateNotificationPrefs({ allDayTime: d.getHours() * 60 + d.getMinutes() })}
          />
        ) : null}
      </Sheet>
    </ScrollView>
  );
}

function StatusCard({
  status,
  enabled,
  scheduled,
  upcoming,
  next,
  horizonDays,
  focus,
  onEnable,
}: {
  status: string;
  enabled: boolean;
  scheduled: number;
  upcoming: number;
  next: Date | null;
  horizonDays: number;
  focus: { kind: FocusKind; until: Date } | null;
  onEnable: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  let icon: IconName = 'bell-ring';
  let title = 'Reminders are on';
  let body: string | null = next
    ? `${scheduled || upcoming} queued for the next ${horizonDays} days. Next: ${format(next, 'EEE, MMM d')} at ${formatTime(next)}.`
    : `Nothing due in the next ${horizonDays} days.`;
  let action: React.ReactNode = null;
  let tone: 'ok' | 'warn' = 'ok';

  if (status === 'unsupported') {
    icon = 'bell-off';
    title = 'Not available here';
    body = 'Reminders work in the iOS and Android apps.';
    tone = 'warn';
  } else if (!enabled) {
    icon = 'bell-off';
    title = 'Reminders are paused';
    body = null;
    tone = 'warn';
  } else if (status === 'denied') {
    icon = 'bell-off';
    title = 'Blocked by your device';
    body = 'Allow notifications for OpenCal in system settings to get reminders.';
    action = <Button small title="Open settings" onPress={() => void Linking.openSettings()} />;
    tone = 'warn';
  } else if (status === 'undetermined') {
    icon = 'bell';
    title = 'Allow notifications';
    body = 'OpenCal needs permission to remind you before events.';
    action = <Button small title="Enable" onPress={onEnable} />;
    tone = 'warn';
  } else {
    if (focus) {
      icon = focus.kind === 'dnd' ? 'bell-off' : 'moon';
      const until = format(focus.until, isSameDay(focus.until, new Date()) ? 'h:mm a' : 'EEE h:mm a');
      title = `${focus.kind === 'dnd' ? 'Do Not Disturb' : 'Quiet'} until ${until}`;
    }
  }

  return (
    <View style={[styles.status, tone === 'warn' && styles.statusWarn]}>
      <View style={[styles.statusIcon, tone === 'warn' && styles.statusIconWarn]}>
        <Icon name={icon} size={20} color={tone === 'warn' ? colors.accentText : colors.onPrimary} />
      </View>
      <View style={styles.flex}>
        <Text style={[styles.statusTitle, tone === 'ok' && styles.statusTitleOk]}>{title}</Text>
        {body ? <Text style={[styles.statusBody, tone === 'ok' && styles.statusBodyOk]}>{body}</Text> : null}
        {action ? <View style={styles.statusAction}>{action}</View> : null}
      </View>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, paddingBottom: 48 },
  flex: { flex: 1 },
  pressed: { opacity: 0.75 },
  emptyWindows: { fontSize: 15, color: colors.textMuted, paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  windowRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: spacing.lg, paddingVertical: 12 },
  windowOff: { opacity: 0.55 },
  windowIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  windowIconDnd: { backgroundColor: colors.primary },
  windowTitle: { fontSize: 16, fontWeight: '600', color: colors.text },
  windowMeta: { fontSize: 13, color: colors.textMuted, marginTop: 2 },
  windowActions: { flexDirection: 'row', gap: 8, padding: spacing.md },
  subhead: { fontSize: 13, fontWeight: '600', color: colors.textMuted, paddingHorizontal: spacing.lg, paddingTop: spacing.md, marginBottom: -8 },
  subheadRow: {
    zIndex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    marginBottom: -8,
  },
  subheadText: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  segmentWrap: { padding: spacing.md },
  calendarRow: { flexDirection: 'row', alignItems: 'center', paddingLeft: spacing.lg },
  status: {
    flexDirection: 'row',
    gap: 14,
    padding: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.ink,
    marginBottom: spacing.lg,
  },
  statusWarn: { backgroundColor: colors.primarySoft },
  statusIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusIconWarn: { backgroundColor: colors.surface },
  statusTitle: { fontFamily: fonts.display, fontSize: 19, color: colors.text },
  statusBody: { fontSize: 14, color: colors.textMuted, marginTop: 3, lineHeight: 20 },
  statusTitleOk: { color: colors.onInk },
  statusBodyOk: { color: colors.onInkMuted },
  statusAction: { alignSelf: 'flex-start', marginTop: 10 },
}));
