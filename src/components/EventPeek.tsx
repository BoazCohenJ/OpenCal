import React from 'react';
import { ScrollView, Text, View } from 'react-native';
import { CappedText } from './CappedText';
import type { Calendar } from '../models/Calendar';
import type { Occurrence } from '../services/occurrences';
import { createStyles, fonts, spacing, useTheme } from '../theme';
import { deepText, softBg } from '../utils/color';
import { formatRange, parseTimestamp } from '../utils/dates';
import { eventLabel, reminderList } from '../utils/format';
import { describeRRule } from '../utils/recurrence';
import { EventGlyph, Icon, type IconName } from './Icon';
import { Sheet } from './Sheet';
import { Button, ColorDot, IconButton } from './ui';

/** What a tapped event is, to read rather than edit, with Edit, Share and Delete. Empty details are left out. */
export function EventPeek({
  visible,
  occ,
  calendar,
  allDayTime,
  onClose,
  onEdit,
  onShare,
  onDelete,
}: {
  visible: boolean;
  occ: Occurrence | null;
  calendar?: Calendar;
  allDayTime: number;
  onClose: () => void;
  onEdit: () => void;
  onShare: () => void;
  onDelete: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  if (!occ) return null;
  const { event } = occ;
  const reminders = reminderList(event, allDayTime);
  const header = (
    <View style={[styles.head, { backgroundColor: softBg(occ.color) }]}>
      <EventGlyph value={event.emoji?.startsWith('icon:') ? event.emoji : undefined} fallback="event" size={24} color={deepText(occ.color)} />
      <View style={styles.headText}>
        <CappedText style={[styles.title, { color: deepText(occ.color) }]} numberOfLines={5} maxFontSizeMultiplier={1.3}>{eventLabel(event)}</CappedText>
        <CappedText style={[styles.when, { color: deepText(occ.color) }]} maxFontSizeMultiplier={1.5}>{formatRange(occ.start, occ.end, event.isAllDay)}</CappedText>
      </View>
    </View>
  );
  return (
    <Sheet visible={visible} onClose={onClose} header={header} actionLabel="Close" inline>
      <ScrollView style={styles.scroll} bounces={false}>
        {event.location ? <Detail icon="map-pin" text={event.location} /> : null}
        {event.recurrenceRule ? <Detail icon="repeat" text={describeRRule(event.recurrenceRule, parseTimestamp(event.startDate))} /> : null}
        {reminders ? <Detail icon="bell" text={reminders} /> : null}
        {event.description ? <Detail icon="notes" text={event.description} /> : null}
        {event.tags.length ? <Detail icon="tag" text={event.tags.map((t) => `#${t}`).join('  ')} /> : null}
        {calendar ? (
          <View style={styles.detail}>
            <View style={styles.detailIcon}>
              <ColorDot color={calendar.color} size={14} />
            </View>
            <Text style={[styles.detailText, { color: colors.text }]}>{calendar.name}</Text>
          </View>
        ) : null}
      </ScrollView>
      <View style={styles.actions}>
        <Button title="Edit" onPress={onEdit} style={styles.edit} />
        <IconButton icon="share" size={48} onPress={onShare} accessibilityLabel="Share event" />
        <IconButton icon="trash" size={48} color={colors.danger} onPress={onDelete} accessibilityLabel="Delete event" />
      </View>
    </Sheet>
  );
}

function Detail({ icon, text }: { icon: IconName; text: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.detail}>
      <View style={styles.detailIcon}>
        <Icon name={icon} size={20} color={colors.textMuted} />
      </View>
      <Text style={styles.detailText} selectable>
        {text}
      </Text>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  scroll: { flexGrow: 0, flexShrink: 1 },
  head: { flexDirection: 'row', gap: 14, padding: spacing.lg, borderRadius: 16, marginBottom: spacing.sm },
  headText: { flex: 1, gap: 4 },
  title: { fontSize: 21, lineHeight: 26, fontFamily: fonts.display },
  when: { fontSize: 15, fontFamily: fonts.regular },
  detail: { flexDirection: 'row', gap: 14, paddingHorizontal: spacing.lg, paddingVertical: 10 },
  detailIcon: { width: 24, height: 22, alignItems: 'center', justifyContent: 'center' },
  detailText: { flex: 1, minWidth: 0, fontSize: 16, lineHeight: 22, color: colors.text },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: spacing.md },
  edit: { flex: 1 },
}));
