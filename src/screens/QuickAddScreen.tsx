import { addDays, addMinutes, differenceInCalendarDays, differenceInMinutes, endOfDay, format, isSameDay } from 'date-fns';
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { DateTimeField } from '../components/DateTimeField';
import { CalendarSelector } from '../components/Selectors';
import { useToast } from '../components/Toast';
import { Button, Chip, HeaderButton, Section } from '../components/ui';
import { useCalendarContext } from '../context/CalendarContext';
import type { ScreenProps } from '../navigation/types';
import { parseEventText } from '../services/naturalLanguage';
import { buildNewEvent } from '../services/newEvent';
import { confirmDeleteStamp } from '../services/templates';
import { createStyles, fonts, radius, spacing, useTheme } from '../theme';
import { deepText, softBg } from '../utils/color';
import { formatTime, nextRoundedHour } from '../utils/dates';

export function QuickAddScreen({ navigation, route }: ScreenProps<'QuickAdd'>) {
  const styles = useStyles();
  const { colors } = useTheme();
  const showToast = useToast();
  const { calendars, calendarsById, defaultCalendarId, defaultEventMinutes, notificationPrefs, saveEvent, deleteEvent, templates, deleteTemplate } =
    useCalendarContext();
  const sharedText = route.params?.sharedText;
  const [text, setText] = useState(sharedText ?? '');
  const [calendarId, setCalendarId] = useState(defaultCalendarId);
  // A date or time picked by hand, until the text names another one.
  const [picked, setPicked] = useState<{ start: Date; dateText?: string } | null>(null);
  const added = useRef(false);
  const shownStart = route.params?.start;
  const [fallbackStart] = useState(() => (shownStart ? new Date(shownStart) : nextRoundedHour()));
  // The day a time on its own belongs to: the picked one, or the one on screen when that isn't today.
  const day = picked?.start ?? (shownStart ? fallbackStart : undefined);
  const parsed = useMemo(() => parseEventText(text, undefined, day), [text, day]);
  const hasInput = text.trim().length > 0;

  useLayoutEffect(() => {
    navigation.setOptions({ headerLeft: () => <HeaderButton title="Cancel" onPress={() => navigation.goBack()} /> });
  }, [navigation]);

  const resolvedTimes = () => {
    const start = picked && (!parsed.start || picked.dateText === parsed.dateText) ? picked.start : (parsed.start ?? fallbackStart);
    if (parsed.isAllDay && parsed.start && parsed.end) {
      return { start, end: endOfDay(addDays(start, differenceInCalendarDays(parsed.end, parsed.start))) };
    }
    const minutes = parsed.start && parsed.end ? differenceInMinutes(parsed.end, parsed.start) : defaultEventMinutes;
    return { start, end: addMinutes(start, minutes) };
  };

  const addNow = () => {
    if (!hasInput || added.current) return;
    added.current = true;
    const { start, end } = resolvedTimes();
    const event = buildNewEvent(
      {
        title: parsed.title || text.trim(),
        location: parsed.location,
        startDate: start.toISOString(),
        endDate: end.toISOString(),
        isAllDay: parsed.isAllDay,
        calendarId,
        description: sharedText,
      },
      defaultCalendarId,
      calendarsById,
      notificationPrefs,
      defaultEventMinutes,
    );
    saveEvent(event);
    navigation.goBack();
    showToast({
      icon: 'check',
      message: `Added ${event.title} · ${event.isAllDay ? format(start, 'EEE, MMM d') : format(start, 'EEE h:mm a')}`,
      actionLabel: 'Undo',
      onAction: () => deleteEvent(event.id),
    });
  };

  const review = () => {
    const { start, end } = resolvedTimes();
    // Push (not replace) so "Edit text" in the editor returns here with the text intact.
    navigation.push('EventEdit', {
      fromQuickAdd: true,
      draft: {
        title: parsed.title,
        location: parsed.location,
        startDate: start.toISOString(),
        endDate: end.toISOString(),
        isAllDay: parsed.isAllDay,
        calendarId,
        // The whole message someone shared, so nothing in it is lost once the title is trimmed.
        description: sharedText,
      },
    });
  };

  const { start, end } = resolvedTimes();
  const color = calendarsById[calendarId]?.color ?? colors.border;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <TextInput cursorColor={colors.accentText} selectionHandleColor={colors.accentText}
        value={text}
        onChangeText={setText}
        placeholder="Lunch with John Fri 1pm at Cafe X"
        placeholderTextColor={colors.textFaint}
        accessibilityLabel="Describe the event"
        style={styles.input}
        maxFontSizeMultiplier={1.3}
        autoFocus
        multiline
        submitBehavior="submit"
        onSubmitEditing={addNow}
        returnKeyType="done"
      />

      {/* What will be added, updating as you type. Always there, so nothing below it moves. */}
      <View style={[styles.preview, { backgroundColor: softBg(color) }]}>
        <Text style={[styles.previewTitle, { color: deepText(color) }]} numberOfLines={2}>
          {parsed.title || 'New event'}
        </Text>
        <View style={styles.previewWhen}>
          <DateTimeField value={start} onChange={(d) => setPicked({ start: d, dateText: parsed.dateText })} mode={parsed.isAllDay ? 'date' : 'datetime'} />
          {!parsed.isAllDay || !isSameDay(start, end) ? (
            <Text style={[styles.previewLine, { color: deepText(color) }]}>to {parsed.isAllDay ? format(end, 'EEE, MMM d') : isSameDay(start, end) ? formatTime(end) : `${format(end, 'EEE, MMM d')}, ${formatTime(end)}`}</Text>
          ) : null}
        </View>
        {parsed.location ? (
          <Text style={[styles.previewLine, { color: deepText(color) }]} numberOfLines={1}>
            {parsed.location}
          </Text>
        ) : null}
      </View>

      <View style={styles.actions}>
        <Button variant="secondary" title="More options" onPress={review} style={styles.action} />
        <Button title="Add event" onPress={addNow} disabled={!hasInput} style={styles.action} />
      </View>

      <Section title="Calendar">
        <CalendarSelector calendars={calendars} value={calendarId} onChange={setCalendarId} />
      </Section>

      {templates.length && !sharedText ? (
        <Section title="Stamps">
          <View style={styles.wrap}>
            {templates.map((t) => (
              <Chip
                key={t.id}
                label={t.name}
                color={t.color ?? calendarsById[t.calendarId]?.color}
                accessibilityHint="Long-press to delete this stamp"
                onPress={() => navigation.replace('Stamp', { templateId: t.id, start: start.toISOString() })}
                onLongPress={() => void confirmDeleteStamp(t, deleteTemplate)}
              />
            ))}
          </View>
        </Section>
      ) : null}
    </ScrollView>
  );
}

const useStyles = createStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, paddingBottom: 48 },
  input: { fontSize: 25, lineHeight: 32, fontFamily: fonts.medium, color: colors.text, minHeight: 92, textAlignVertical: 'top', paddingVertical: 4 },
  preview: { borderRadius: radius.lg, padding: 16, gap: 4, minHeight: 138, marginTop: spacing.md },
  previewTitle: { fontSize: 18, fontFamily: fonts.display },
  previewWhen: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginVertical: 4 },
  previewLine: { fontSize: 15, fontFamily: fonts.regular },
  actions: { flexDirection: 'row', gap: 10, marginTop: spacing.md, marginBottom: spacing.xl },
  action: { flex: 1 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: spacing.lg },
}));
