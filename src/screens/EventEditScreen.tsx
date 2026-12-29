import { addDays, addMinutes, differenceInCalendarDays, differenceInMinutes, endOfDay, format, setHours, startOfDay } from 'date-fns';
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { Icon } from '../components/Icon';
import { ColorPicker } from '../components/ColorPicker';
import { DateTimeField } from '../components/DateTimeField';
import { IconButtonTile, IconPicker, IconPickerLayer, useIconPickerReady } from '../components/IconPicker';
import { PauseWindowsEditor } from '../components/PauseWindowsEditor';
import { RecurrenceEditor } from '../components/RecurrenceEditor';
import { ReminderEditor } from '../components/ReminderEditor';
import { RepeatDeleteSheet, type RepeatDeleteChoice } from '../components/RepeatDeleteSheet';
import { useToast } from '../components/Toast';
import { occurrenceDayKey } from '../services/eventTimes';
import { shareEvent } from '../services/exports';
import { nextOccurrence } from '../services/occurrences';
import { describeRRule, endRuleBefore } from '../utils/recurrence';
import { CalendarSelector, TagEditor } from '../components/Selectors';
import { Button, Chip, ColorDot, Disclosure, Divider, HeaderButton, Section, SwitchRow } from '../components/ui';
import { useCalendarContext } from '../context/CalendarContext';
import type { Event } from '../models/Event';
import type { ScreenProps } from '../navigation/types';
import { buildNewEvent, defaultRemindersFor, eventAlarms, INHERITED, inheritedValues, type InheritedField } from '../services/newEvent';
import { templateFromEvent } from '../services/templates';
import { createStyles, fonts, spacing, useTheme } from '../theme';
import { colorName } from '../utils/colorNames';
import { confirmAsync, notify } from '../utils/confirm';
import { deviceTimeZone, formatPauseWindow, parseDayKey, parseTimestamp } from '../utils/dates';
import { formatDuration, reminderList } from '../utils/format';
import { newId } from '../utils/id';
import { useStable } from '../utils/useStable';

const NONE: number[] = [];
const DURATION_PRESETS = [15, 30, 45, 60, 90, 120, 180] as const;

export function EventEditScreen({ navigation, route }: ScreenProps<'EventEdit'>) {
  const styles = useStyles();
  const { colors } = useTheme();
  const showToast = useToast();
  const { calendars, calendarsById, events, saveEvent, deleteEvent, saveTemplate, allTags, savedColors, notificationPrefs, floatingByDefault, defaultEventMinutes, defaultCalendarId } =
    useCalendarContext();
  const existing = route.params?.eventId ? events.find((e) => e.id === route.params?.eventId) : undefined;
  const [form, setForm] = useState<Event>(() => {
    const built = existing ?? buildNewEvent(route.params?.draft, defaultCalendarId, calendarsById, notificationPrefs, defaultEventMinutes);
    const initial = { ...built, id: existing?.id ?? route.params?.importId ?? built.id, floating: built.floating ?? floatingByDefault };
    return calendarsById[initial.calendarId] ? initial : { ...initial, calendarId: defaultCalendarId };
  });
  const [showEmoji, setShowEmoji] = useState(false);
  const pickerReady = useIconPickerReady();
  // Which state the picker was in when the current touch began, so tapping the icon tile of an open picker closes it
  // instead of closing and reopening it.
  const pickerWasOpen = useRef(false);
  const closePickerOnTouch = () => {
    pickerWasOpen.current = showEmoji;
    if (showEmoji) setShowEmoji(false);
  };
  const [deletingRepeat, setDeletingRepeat] = useState(false);
  const removed = useRef(false);
  const confirmingRemoval = useRef(false);
  const selectedStart = route.params?.occurrenceStart
    ? parseTimestamp(route.params.occurrenceStart)
    : existing ? nextOccurrence(existing, calendarsById[existing.calendarId], new Date())?.start ?? parseTimestamp(existing.startDate) : startOfDay(new Date());
  const selectedDay = existing ? parseDayKey(occurrenceDayKey(existing, selectedStart)) : startOfDay(new Date());
  const fromQuickAdd = route.params?.fromQuickAdd ?? false;
  // An invitation opened again: saving replaces the event added from it before.
  const updatingInvite = !!route.params?.importId && events.some((e) => e.id === route.params?.importId);
  // Fields the user (or the Quick Add text) set explicitly; calendar defaults never overwrite these.
  const [touched, setTouched] = useState<Set<InheritedField>>(
    () => new Set(existing ? INHERITED : INHERITED.filter((f) => route.params?.draft?.[f] !== undefined)),
  );

  const update = (patch: Partial<Event>) => setForm((f) => ({ ...f, ...patch }));
  const edit = (patch: Partial<Pick<Event, InheritedField>>) => {
    setTouched((t) => new Set([...t, ...(Object.keys(patch) as InheritedField[])]));
    update(patch);
  };
  const changeCalendar = (calendarId: string) => {
    if (existing) return update({ calendarId });
    const inherited = inheritedValues(calendarsById[calendarId], form.isAllDay, notificationPrefs);
    const patch: Partial<Event> = { calendarId };
    for (const field of INHERITED) {
      if (!touched.has(field)) (patch as Record<string, unknown>)[field] = inherited[field];
    }
    update(patch);
  };
  const start = useMemo(() => parseTimestamp(form.startDate), [form.startDate]);
  const end = useMemo(() => parseTimestamp(form.endDate), [form.endDate]);
  const calendar = calendarsById[form.calendarId];
  const eventColor = form.color ?? calendar?.color ?? colors.primary;

  const setStart = (d: Date) => {
    if (form.isAllDay) {
      // Keep the day count, not a millisecond span, so a 23/25-hour DST day doesn't spill over.
      const days = Math.max(0, differenceInCalendarDays(end, start));
      update({ startDate: startOfDay(d).toISOString(), endDate: endOfDay(addDays(d, days)).toISOString() });
      return;
    }
    const duration = Math.max(0, end.getTime() - start.getTime());
    update({ startDate: d.toISOString(), endDate: new Date(d.getTime() + duration).toISOString() });
  };
  const setEnd = (d: Date) => update({ endDate: (form.isAllDay ? endOfDay(d) : d).toISOString() });
  const setAllDay = (allDay: boolean) => {
    // On new events, swap to the matching default reminders unless the user already changed them.
    const reminders = !existing && !touched.has('reminders') ? { reminders: defaultRemindersFor(calendar, allDay, notificationPrefs) } : {};
    update(
      allDay
        ? { ...reminders, isAllDay: true, startDate: startOfDay(start).toISOString(), endDate: endOfDay(end < start ? start : end).toISOString() }
        : {
            ...reminders,
            isAllDay: false,
            startDate: setHours(startOfDay(start), 9).toISOString(),
            endDate: setHours(startOfDay(start), 10).toISOString(),
          },
    );
  };

  // The same functions on every render, so typing a title doesn't draw every (memoized) field again.
  const onCalendar = useStable(changeCalendar);
  const onStart = useStable(setStart);
  const onEnd = useStable(setEnd);
  const onRepeat = useStable((recurrenceRule: string | undefined) => edit({ recurrenceRule }));
  const onPauses = useStable((pauseWindows: Event['pauseWindows']) => update({ pauseWindows }));
  const onReminders = useStable((reminders: number[]) => edit({ reminders }));
  const onAlarms = useStable((alarms: number[]) => update({ alarms }));
  const onTags = useStable((tags: string[]) => edit({ tags }));
  const onColor = useStable((color: string | undefined) => update({ color }));
  const onTile = useStable(() => setShowEmoji(!pickerWasOpen.current));
  const onIcon = useStable((emoji: string | undefined) => {
    update({ emoji });
    setShowEmoji(false);
  });

  const normalized = (): Event | null => {
    const title = form.title.trim();
    if (!title) {
      notify('Add a title', 'Give your event a name before saving.');
      return null;
    }
    const s = form.isAllDay ? startOfDay(start) : start;
    const e = form.isAllDay ? endOfDay(end) : end;
    if (e < s) {
      notify('Check the times', 'The event ends before it starts.');
      return null;
    }
    return {
      ...form,
      title,
      startDate: s.toISOString(),
      endDate: e.toISOString(),
      location: form.location?.trim() || undefined,
      description: form.description?.trim() || undefined,
      pauseWindows: form.recurrenceRule ? form.pauseWindows : [],
      skippedDates: form.recurrenceRule ? form.skippedDates : [],
      ...eventAlarms(form.reminders, form.alarms, form.alarmsInQuiet),
      alwaysShow: form.alwaysShow ? true : undefined,
    };
  };

  const saved = useRef(false);
  const stampId = useRef(newId());
  const save = () => {
    if (saved.current) return;
    const event = normalized();
    if (!event) return;
    saved.current = true;
    saveEvent(event);
    // From Quick Add, close both the editor and the text screen underneath it.
    if (fromQuickAdd) navigation.popToTop();
    else navigation.goBack();
  };
  const saveRef = useRef(save);
  useLayoutEffect(() => {
    saveRef.current = save;
  });

  useLayoutEffect(() => {
    navigation.setOptions({
      title: existing ? 'Edit event' : updatingInvite ? 'Update event' : 'New event',
      headerLeft: () =>
        fromQuickAdd ? (
          <HeaderButton title="Back" onPress={() => navigation.goBack()} />
        ) : (
          <HeaderButton title="Cancel" onPress={() => navigation.goBack()} />
        ),
      headerRight: () => <HeaderButton title="Save" bold onPress={() => saveRef.current()} />,
    });
  }, [navigation, existing, fromQuickAdd, updatingInvite]);

  const remove = async () => {
    if (!existing || removed.current || confirmingRemoval.current) return;
    if (existing.recurrenceRule) { setDeletingRepeat(true); return; }
    confirmingRemoval.current = true;
    const ok = await confirmAsync(
      'Delete event?',
      'This cannot be undone.',
      'Delete',
      true,
    );
    confirmingRemoval.current = false;
    if (!ok) return;
    if (removed.current) return;
    removed.current = true;
    const snapshot = existing;
    deleteEvent(existing.id);
    navigation.goBack();
    showToast({
      icon: 'check',
      message: `Deleted ${snapshot.title}`,
      actionLabel: 'Undo',
      onAction: () => saveEvent(snapshot),
    });
  };

  const removeRepeat = (choice: RepeatDeleteChoice) => {
    if (!existing?.recurrenceRule || removed.current || choice === 'keep') return;
    removed.current = true;
    setDeletingRepeat(false);
    const day = occurrenceDayKey(existing, selectedStart);
    const first = occurrenceDayKey(existing, parseTimestamp(existing.startDate));
    if (choice === 'all' || (choice === 'following' && day <= first)) deleteEvent(existing.id);
    else if (choice === 'this') saveEvent({ ...existing, skippedDates: [...new Set([...(existing.skippedDates ?? []), day])].sort() });
    else saveEvent({ ...existing, recurrenceRule: endRuleBefore(existing.recurrenceRule, parseDayKey(day)) });
    navigation.goBack();
  };

  // Shares what's on screen, unsaved changes included.
  const shareOut = () => {
    const event = normalized();
    if (event) void shareEvent(event, calendarsById, notificationPrefs.allDayTime);
  };

  const saveAsStamp = () => {
    const event = normalized();
    if (!event) return;
    saveTemplate({ ...templateFromEvent(event), id: stampId.current });
    showToast({ icon: 'check', message: `Saved “${event.title}” as a stamp` });
  };

  const durationMinutes = form.isAllDay ? 0 : differenceInMinutes(end, start);
  const reminderSummary = reminderList(form, notificationPrefs.allDayTime) || 'None';
  const invalidRange = form.isAllDay ? endOfDay(end) < startOfDay(start) : end < start;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" onTouchStart={closePickerOnTouch}>
      <RepeatDeleteSheet
        item={deletingRepeat && existing ? { event: existing, day: selectedDay } : null}
        color={eventColor}
        position={1}
        total={1}
        onChoose={(choice) => {
          const snapshot = existing;
          const wasRemoved = removed.current;
          removeRepeat(choice);
          if (!wasRemoved && choice !== 'keep' && snapshot) {
            showToast({
              icon: 'check',
              message: choice === 'this' ? `Deleted occurrence of ${snapshot.title}` : `Deleted ${snapshot.title}`,
              actionLabel: 'Undo',
              onAction: () => saveEvent(snapshot),
            });
          }
        }}
        onCancel={() => setDeletingRepeat(false)}
      />
      {existing && calendarsById[existing.calendarId]?.subscription ? (
        <View style={styles.feedNote}>
          <Icon name="repeat" size={14} color={colors.textMuted} />
          <Text style={styles.feedNoteText}>
            From the subscribed calendar “{calendarsById[existing.calendarId]!.name}”. Edits to the title, time or repeat are replaced when it refreshes; reminders, color, icon and pauses stay.
          </Text>
        </View>
      ) : null}
      <View style={styles.titleWrap}>
        <View style={styles.titleRow}>
          <IconButtonTile value={form.emoji} color={eventColor} onPress={onTile} />
          <TextInput cursorColor={colors.accentText} selectionHandleColor={colors.accentText}
            style={styles.titleInput}
            placeholder="Title"
            accessibilityLabel="Title"
            placeholderTextColor={colors.textFaint}
            value={form.title}
            onChangeText={(title) => update({ title: title.replace(/\s*\n\s*/g, ' ') })}
            autoFocus={!existing && !form.title}
            // Wraps, so a long title can be read in full. Enter still closes the keyboard.
            multiline
            {...(Platform.OS === 'web' ? { rows: 1 } : null)}
            submitBehavior="blurAndSubmit"
            returnKeyType="done"
          />
        </View>
        {showEmoji || pickerReady ? (
          <IconPickerLayer open={showEmoji}>
            <IconPicker
              color={eventColor}
              value={form.emoji}
              onChange={onIcon}
            />
          </IconPickerLayer>
        ) : null}
      </View>

      <Section>
        <View style={styles.whenRow}>
          <Text style={styles.whenLabel}>Starts</Text>
          <DateTimeField value={start} onChange={onStart} mode={form.isAllDay ? 'date' : 'datetime'} />
        </View>
        <View style={styles.whenRow}>
          <Text style={[styles.whenLabel, invalidRange && styles.rangeError]}>Ends</Text>
          <DateTimeField value={end} onChange={onEnd} mode={form.isAllDay ? 'date' : 'datetime'} />
        </View>
        {!form.isAllDay ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.durationRow}>
            {DURATION_PRESETS.map((mins) => (
              <Chip
                key={mins}
                label={formatDuration(mins)}
                selected={durationMinutes === mins}
                onPress={() => update({ endDate: addMinutes(start, mins).toISOString() })}
              />
            ))}
          </ScrollView>
        ) : null}
        <Divider style={form.isAllDay ? styles.allDayGap : undefined} />
        <SwitchRow label="All day" value={form.isAllDay} onValueChange={setAllDay} />
      </Section>

      <Section title="Calendar">
        <CalendarSelector calendars={calendars} value={form.calendarId} onChange={onCalendar} />
        {calendar?.fold?.enabled || form.alwaysShow ? (
          <SwitchRow
            label="Always show"
            subtitle={`Stays visible when ${calendar?.name ?? 'its calendar'} is folded into one block`}
            value={!!form.alwaysShow}
            onValueChange={(alwaysShow) => update({ alwaysShow })}
          />
        ) : null}
      </Section>

      <Section>
        <Disclosure label="Repeat" icon="repeat" value={form.recurrenceRule ? describeRRule(form.recurrenceRule, start) : 'Never'}>
          <RecurrenceEditor value={form.recurrenceRule} start={start} onChange={onRepeat} summary={false} />
          {form.recurrenceRule ? (
            <>
              <Text style={styles.subheading}>Pauses</Text>
              <PauseWindowsEditor value={form.pauseWindows} onChange={onPauses} />
              {calendar && calendar.pauseWindows.length > 0 ? (
                <Text style={styles.inherited}>
                  Also paused by “{calendar.name}”: {calendar.pauseWindows.map(formatPauseWindow).join(', ')}
                </Text>
              ) : null}
            </>
          ) : null}
          {form.recurrenceRule && form.skippedDates?.length ? (
            <>
              <Text style={styles.subheading}>Deleted dates</Text>
              {form.skippedDates.map((day) => (
                <View key={day} style={styles.skippedRow}>
                  <Text style={styles.skippedDate}>{format(parseDayKey(day), 'EEEE, MMM d, yyyy')}</Text>
                  <Button
                    small
                    variant="ghost"
                    title="Restore"
                    onPress={() => update({ skippedDates: form.skippedDates?.filter((d) => d !== day) })}
                  />
                </View>
              ))}
            </>
          ) : null}
        </Disclosure>
        <Divider />
        <Disclosure label="Reminders" icon="bell" value={reminderSummary}>
          <ReminderEditor
            value={form.reminders}
            onChange={onReminders}
            alarms={form.alarms ?? NONE}
            onAlarmsChange={onAlarms}
            allDay={form.isAllDay}
            allDayTime={notificationPrefs.allDayTime}
          />
          {form.alarms?.some((m) => form.reminders.includes(m)) ? (
            <SwitchRow
              label="Ring during quiet times"
              subtitle={form.alarmsInQuiet ? 'Do Not Disturb still skips them' : undefined}
              value={form.alarmsInQuiet === true}
              onValueChange={(alarmsInQuiet) => update({ alarmsInQuiet })}
            />
          ) : null}
        </Disclosure>
      </Section>

      <Section>
        <View style={styles.detailRow}>
          <Icon name="map-pin" size={20} color={colors.textMuted} />
          <TextInput cursorColor={colors.accentText} selectionHandleColor={colors.accentText}
            style={styles.detailInput}
            placeholder="Location"
            accessibilityLabel="Location"
            placeholderTextColor={colors.textFaint}
            value={form.location ?? ''}
            onChangeText={(location) => edit({ location })}
          />
        </View>
        <Divider />
        <View style={[styles.detailRow, styles.notesRow]}>
          <Icon name="notes" size={20} color={colors.textMuted} />
          <TextInput cursorColor={colors.accentText} selectionHandleColor={colors.accentText}
            style={[styles.detailInput, styles.notesInput]}
            placeholder="Notes"
            accessibilityLabel="Notes"
            placeholderTextColor={colors.textFaint}
            value={form.description ?? ''}
            onChangeText={(description) => update({ description })}
            multiline
          />
        </View>
      </Section>

      <Section>
        <Disclosure label="Color" icon="pipette" value={form.color ? (colorName(form.color, savedColors) ?? form.color) : 'Same as calendar'} right={<ColorDot color={eventColor} size={18} />}>
          <ColorPicker value={form.color} inheritColor={calendar?.color} onChange={onColor} />
        </Disclosure>
        <Divider />
        <Disclosure label="Tags" icon="tag" value={form.tags.join(', ') || 'None'}>
          <View style={styles.disclosed}>
            <TagEditor value={form.tags} onChange={onTags} suggestions={allTags} />
          </View>
        </Disclosure>
        {!form.isAllDay ? (
          <>
            <Divider />
            <SwitchRow
              label="Floating time"
              subtitle={
                form.floating
                  ? `Stays at ${format(start, 'h:mm a')} in any time zone`
                  : `Fixed to ${(form.timeZone ?? deviceTimeZone())?.replace(/_/g, ' ') ?? 'this time zone'}; moves when you travel`
              }
              value={form.floating === true}
              onValueChange={(floating) => update({ floating })}
            />
          </>
        ) : null}
      </Section>

      <View style={styles.actions}>
        {existing ? <Button variant="secondary" title="Share event" onPress={shareOut} /> : null}
        <Button variant="secondary" title="Save as stamp" onPress={saveAsStamp} />
        {existing ? <Button variant="danger" title="Delete event" onPress={remove} /> : null}
      </View>
    </ScrollView>
  );
}

const useStyles = createStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, paddingBottom: 48 },
  titleWrap: { zIndex: 5 },
  feedNote: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', paddingHorizontal: 4, paddingBottom: spacing.md },
  feedNoteText: { flex: 1, fontSize: 13, color: colors.textMuted, lineHeight: 18 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: spacing.lg },
  titleInput: { flex: 1, fontSize: 25, lineHeight: 31, ...(Platform.OS === 'web' ? ({ fieldSizing: 'content' } as object) : null), fontFamily: fonts.display, color: colors.text, paddingVertical: 8 },
  whenRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: 8, rowGap: 6, paddingHorizontal: spacing.lg, paddingTop: 12 },
  allDayGap: { marginTop: 12 },
  whenLabel: { fontSize: 16, fontWeight: '500', color: colors.text },
  subheading: { fontSize: 14, fontWeight: '500', color: colors.textMuted, paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: 4 },
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: spacing.lg, minHeight: 52 },
  notesRow: { alignItems: 'flex-start', paddingTop: 14 },
  detailInput: { flex: 1, fontSize: 16, color: colors.text, paddingVertical: 10 },
  notesInput: { minHeight: 76, paddingTop: 0, textAlignVertical: 'top' },
  disclosed: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  durationRow: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: 6 },
  rangeError: { color: colors.danger },
  inherited: { fontSize: 13, color: colors.textMuted, paddingHorizontal: 16, paddingBottom: 14 },
  skippedRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: spacing.lg, paddingRight: spacing.sm, paddingVertical: 6 },
  skippedDate: { fontSize: 15, color: colors.text },
  actions: { gap: 10, marginTop: 4 },
}));
