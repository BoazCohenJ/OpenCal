import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../../components/Icon';
import { Button } from '../../components/ui';
import type { Occurrence } from '../../services/occurrences';
import { createStyles, fonts, radius, shadow } from '../../theme';
import { deepText, softBg } from '../../utils/color';
import { formatDelta } from '../../utils/format';
import { useStable } from '../../utils/useStable';
import type { DragHandlers, MoveDelta } from './useEventSelection';

const TAP_SLOP = 6;

/** Small check box drawn on events while selecting. */
export function SelectionCheckbox({ color, checked, size = 18 }: { color: string; checked: boolean; size?: number }) {
  const styles = useStyles();
  // Sits on the event's tint, so it is drawn in the text color of that tint.
  const ink = deepText(color);
  return (
    <View
      style={[
        styles.checkbox,
        { width: size, height: size, borderRadius: size * 0.28, borderColor: ink },
        checked && { backgroundColor: ink },
      ]}
    >
      {checked ? <Icon name="check" size={size * 0.66} color={softBg(color)} strokeWidth={3} /> : null}
    </View>
  );
}

/** Only mounted while an occurrence is checked, so normal blocks skip allocating a PanResponder. */
function DraggableSelectedBlock({
  style,
  selectedStyle,
  drag,
  offset,
  onToggle,
  accessibilityLabel,
  children,
}: {
  style: StyleProp<ViewStyle>;
  selectedStyle: StyleProp<ViewStyle>;
  drag: DragHandlers;
  offset: Animated.ValueXY;
  onToggle: () => void;
  accessibilityLabel?: string;
  children: React.ReactNode;
}) {
  const latest = useRef({ drag, onToggle });
  useLayoutEffect(() => {
    latest.current = { drag, onToggle };
  });

  // eslint-disable-next-line react-hooks/refs -- the handlers read refs when a gesture fires, never during render
  const [responder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: () => latest.current.drag.onStart(),
      onPanResponderMove: (_, g) => latest.current.drag.onMove(g.dx, g.dy),
      onPanResponderRelease: (_, g) => {
        if (Math.abs(g.dy) < TAP_SLOP && Math.abs(g.dx) < TAP_SLOP) {
          latest.current.drag.onEnd(null, null);
          latest.current.onToggle();
        } else {
          latest.current.drag.onEnd(g.dx, g.dy);
        }
      },
      onPanResponderTerminate: () => latest.current.drag.onEnd(null, null),
    }),
  );

  return (
    <Animated.View
      {...responder.panHandlers}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: true }}
      style={[style, selectedStyle, shadow, { zIndex: 10, transform: offset.getTranslateTransform() }]}
    >
      {children}
    </Animated.View>
  );
}

/** What a block on the time grid can be asked to do. The same functions for as long as the view lives. */
export interface BlockHandlers {
  open: (o: Occurrence) => void;
  toggle: (o: Occurrence) => void;
  select: (o: Occurrence) => void;
  drag: DragHandlers;
}

/**
 * Wraps a view's handlers, which are new on every render, in ones that never change, so a memoized
 * block is only drawn again when the event or its place does.
 */
export function useBlockHandlers({ open, toggle, select, drag }: BlockHandlers): BlockHandlers {
  const stableOpen = useStable(open);
  const stableToggle = useStable(toggle);
  const stableSelect = useStable(select);
  const onStart = useStable(drag.onStart);
  const onMove = useStable(drag.onMove);
  const onEnd = useStable(drag.onEnd);
  return useMemo(
    () => ({ open: stableOpen, toggle: stableToggle, select: stableSelect, drag: { onStart, onMove, onEnd } }),
    [stableOpen, stableToggle, stableSelect, onStart, onMove, onEnd],
  );
}

/** Where a memoized block goes and what it can do. Everything but the event is a plain value or never changes. */
export interface BlockProps {
  occ: Occurrence;
  top: number;
  /** Height of the event's slot; the block is drawn a little shorter to leave a gap. */
  height: number;
  left: number;
  width: number;
  selected: boolean;
  selectionMode: boolean;
  handlers: BlockHandlers;
  offset: Animated.ValueXY;
}

/**
 * An event on the time grid that can be opened, long-pressed into selection, toggled and, once
 * checked, dragged. `style` positions and colors the block; checked blocks follow `offset`.
 */
export function SelectableBlock({
  style,
  selectedStyle,
  selected,
  selectionMode,
  drag,
  offset,
  onOpen,
  onToggle,
  onLongPress,
  accessibilityLabel,
  children,
}: {
  style: StyleProp<ViewStyle>;
  selectedStyle: StyleProp<ViewStyle>;
  selected: boolean;
  selectionMode: boolean;
  drag: DragHandlers;
  offset: Animated.ValueXY;
  onOpen: () => void;
  onToggle: () => void;
  onLongPress: () => void;
  accessibilityLabel?: string;
  children: React.ReactNode;
}) {
  if (selectionMode && selected) {
    return (
      <DraggableSelectedBlock
        style={style}
        selectedStyle={selectedStyle}
        drag={drag}
        offset={offset}
        onToggle={onToggle}
        accessibilityLabel={accessibilityLabel}
      >
        {children}
      </DraggableSelectedBlock>
    );
  }
  return (
    <Pressable
      onPress={selectionMode ? onToggle : onOpen}
      onLongPress={selectionMode ? undefined : onLongPress}
      delayLongPress={350}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={selectionMode ? 'Tap to select' : 'Long-press to select several events'}
      style={({ pressed }) => [style, pressed && { opacity: 0.8 }]}
    >
      {children}
    </Pressable>
  );
}

const describeDelta = ({ days, minutes }: MoveDelta): string =>
  [days ? `${days > 0 ? '+' : '−'}${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'}` : '', minutes ? formatDelta(minutes) : '']
    .filter(Boolean)
    .join(' ');

/**
 * Floating toolbar shown while occurrences are checked: count, the staged move, nudges, Delete,
 * and Done (saves) / Cancel (discards, only while there are unsaved moves).
 */
export function SelectionToolbar({
  count,
  summary,
  hasPending,
  hasRecurring,
  showDayNudges,
  onMove,
  onDelete,
  onCancel,
  onDone,
  onHeight,
}: {
  count: number;
  summary: MoveDelta | 'mixed';
  hasPending: boolean;
  hasRecurring: boolean;
  /** Week view: also offers ±1 day, and the hint mentions sideways drags. */
  showDayNudges: boolean;
  onMove: (delta: MoveDelta) => void;
  onDelete: () => void;
  onCancel: () => void;
  onDone: () => void;
  /** How much of the bottom of the view the toolbar takes up. */
  onHeight: (height: number) => void;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const bottom = insets.bottom + 12;
  const moving = summary === 'mixed' ? (hasPending ? 'moved' : '') : describeDelta(summary);
  return (
    <View style={[styles.toolbar, shadow, { bottom }]} onLayout={(e) => onHeight(Math.ceil(e.nativeEvent.layout.height + bottom))}>
      <View style={styles.toolbarTop}>
        <View style={styles.toolbarTitleBlock}>
          <Text style={styles.toolbarTitle} numberOfLines={1}>
            {count} selected
          </Text>
          {moving ? (
            <Text style={styles.toolbarMoving} numberOfLines={1}>
              {moving}
            </Text>
          ) : null}
        </View>
        <View style={styles.toolbarButtons}>
          <Button small variant="danger" title="Delete" onPress={onDelete} />
          {hasPending ? <Button small variant="ghost" title="Cancel" onPress={onCancel} /> : null}
          <Button small variant={hasPending ? 'primary' : 'ghost'} title="Done" onPress={onDone} />
        </View>
      </View>
      <Text style={styles.toolbarHint}>
        {showDayNudges
          ? 'Drag a selected event up or down to change the time, sideways to change the day.'
          : 'Drag a selected event to move all of them together.'}
        {hasRecurring ? ' Moving one day of a repeating event makes it a separate event.' : ''}
      </Text>
      {showDayNudges ? (
        <View style={styles.toolbarActions}>
          <Button small variant="secondary" title="− 1 day" onPress={() => onMove({ days: -1, minutes: 0 })} style={styles.nudge} />
          <Button small variant="secondary" title="+ 1 day" onPress={() => onMove({ days: 1, minutes: 0 })} style={styles.nudge} />
        </View>
      ) : null}
      <View style={styles.toolbarActions}>
        <Button small variant="secondary" title="− 1 hr" onPress={() => onMove({ days: 0, minutes: -60 })} style={styles.nudge} />
        <Button small variant="secondary" title="− 15 min" onPress={() => onMove({ days: 0, minutes: -15 })} style={styles.nudge} />
        <Button small variant="secondary" title="+ 15 min" onPress={() => onMove({ days: 0, minutes: 15 })} style={styles.nudge} />
        <Button small variant="secondary" title="+ 1 hr" onPress={() => onMove({ days: 0, minutes: 60 })} style={styles.nudge} />
      </View>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  // Tight padding so "− 15 min" fits on one line on narrow phones.
  nudge: { flex: 1, paddingHorizontal: 4 },
  checkbox: { borderWidth: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  toolbar: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: 14,
    gap: 8,
  },
  toolbarTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  toolbarTitleBlock: { flexShrink: 1 },
  toolbarTitle: { fontSize: 18, fontFamily: fonts.display, color: colors.text },
  toolbarMoving: { fontSize: 12, fontWeight: '700', color: colors.accentText, marginTop: 1 },
  toolbarButtons: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  toolbarHint: { fontSize: 12, color: colors.textMuted, lineHeight: 17 },
  toolbarActions: { flexDirection: 'row', gap: 6 },
}));
