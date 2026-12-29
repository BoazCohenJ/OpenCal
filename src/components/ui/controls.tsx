import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, Platform, Pressable, Switch, Text, TextInput, View } from 'react-native';
import { createStyles, radius, spacing, useTheme } from '../../theme';
import { Icon } from '../Icon';
import { InfoButton, InfoCard } from './layout';

/** The app's switch: a dark thumb on yellow when on, since white wouldn't show. */
export function Toggle({ label, value, onValueChange }: { label: string; value: boolean; onValueChange: (v: boolean) => void }) {
  const { colors, scheme } = useTheme();
  // A black knob would vanish into a dark card, where it sticks out past the track.
  const on = scheme === 'dark' ? '#FFFFFF' : colors.onPrimary;
  return (
    <Switch
      accessibilityLabel={label}
      value={value}
      onValueChange={onValueChange}
      trackColor={{ true: colors.primary, false: colors.border }}
      thumbColor={value ? on : '#FFFFFF'}
      // The web Switch has its own prop for the color when on.
      {...(Platform.OS === 'web' ? { activeThumbColor: on } : null)}
    />
  );
}

export function SwitchRow({
  label,
  subtitle,
  value,
  onValueChange,
  info,
}: {
  label: string;
  subtitle?: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
  /** An (i) beside the label that toggles a floating card with `text`. */
  info?: { text: string; open: boolean; onToggle: () => void };
}) {
  const styles = useStyles();
  const [rowHeight, setRowHeight] = useState(0);
  return (
    <View style={[styles.row, info && styles.infoRow]} onLayout={(e) => setRowHeight(e.nativeEvent.layout.height)}>
      <View style={styles.rowBody}>
        {info ? (
          <View style={styles.infoLabelGroup}>
            <Text style={styles.rowLabel}>{label}</Text>
            <InfoButton label={label} open={info.open} onPress={info.onToggle} />
          </View>
        ) : (
          <Text style={styles.rowLabel}>{label}</Text>
        )}
        {subtitle ? <Text style={styles.rowSubtitle}>{subtitle}</Text> : null}
      </View>
      <Toggle label={label} value={value} onValueChange={onValueChange} />
      {info?.open ? <InfoCard text={info.text} top={rowHeight} /> : null}
    </View>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const styles = useStyles();
  const [width, setWidth] = useState(0);
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  const segmentWidth = width > 0 ? (width - 6) / options.length : 0;
  const x = useState(() => new Animated.Value(index))[0];
  useEffect(() => {
    Animated.spring(x, { toValue: index, useNativeDriver: true, damping: 20, stiffness: 260, mass: 0.7 }).start();
  }, [index, x]);
  // Build the animated node once per width: recreating it every render can detach a running
  // native-driver animation on iOS/Android and leave the highlight stuck on the old option.
  const translateX = useMemo(() => Animated.multiply(x, segmentWidth), [x, segmentWidth]);
  return (
    <View style={styles.segmented} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {segmentWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.segmentIndicator,
            { width: segmentWidth, transform: [{ translateX }] },
          ]}
        />
      ) : null}
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            style={[styles.segment, active && segmentWidth === 0 && styles.segmentActive]}
          >
            <Text style={[styles.segmentText, active && styles.segmentTextActive]} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Press-and-hold repeat that speeds up the longer it is held. */
function useHoldRepeat(action: () => void) {
  const latest = useRef(action);
  useLayoutEffect(() => {
    latest.current = action;
  });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeated = useRef(false);
  const stop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  const start = useCallback(() => {
    stop();
    repeated.current = false;
    let delay = 380;
    const tick = () => {
      repeated.current = true;
      latest.current();
      delay = Math.max(40, delay * 0.8);
      timer.current = setTimeout(tick, delay);
    };
    timer.current = setTimeout(tick, delay);
  }, [stop]);
  useEffect(() => stop, [stop]);
  // The release after a hold also fires onPress; skip it so a hold doesn't overshoot by one step.
  const onPress = useCallback(() => {
    if (!repeated.current) latest.current();
    repeated.current = false;
  }, []);
  return { onPressIn: start, onPressOut: stop, onPress };
}

/**
 * −/+ number control. Tap to step, hold to repeat (accelerating), or tap the value to type it.
 * `format` is only used for display; typing always edits the raw number.
 */
export function Stepper({
  value,
  onChange,
  min = 1,
  max = 999,
  step = 1,
  format,
  suffix,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  format?: (v: number) => string;
  /** Unit shown after the raw number while typing, e.g. "min". */
  suffix?: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  const valueRef = useRef(value);
  useLayoutEffect(() => {
    valueRef.current = value;
  });
  const bump = (dir: 1 | -1) => {
    const next = clamp(valueRef.current + dir * step);
    valueRef.current = next;
    onChange(next);
  };
  const down = useHoldRepeat(() => bump(-1));
  const up = useHoldRepeat(() => bump(1));
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const n = parseInt(draft ?? '', 10);
    if (Number.isFinite(n)) onChange(clamp(n));
    setDraft(null);
  };
  return (
    <View style={styles.stepper}>
      <Pressable
        style={({ pressed }) => [styles.stepperButton, value <= min && styles.disabled, pressed && styles.pressed]}
        disabled={value <= min}
        {...down}
        accessibilityLabel="Decrease"
      >
        <Icon name="minus" size={16} color={colors.accentText} strokeWidth={2.5} />
      </Pressable>
      {draft !== null ? (
        <View style={styles.stepperEdit}>
          <TextInput cursorColor={colors.accentText} selectionHandleColor={colors.accentText}
            value={draft}
            onChangeText={(t) => {
              const digits = t.replace(/[^0-9]/g, '');
              setDraft(digits);
              // Apply valid values live; out-of-range input is clamped when the field closes.
              const n = parseInt(digits, 10);
              if (Number.isFinite(n) && n >= min && n <= max) onChange(n);
            }}
            onBlur={commit}
            onSubmitEditing={commit}
            keyboardType="number-pad"
            autoFocus
            selectTextOnFocus
            maxLength={5}
            style={styles.stepperInput}
          />
          {suffix ? <Text style={styles.stepperSuffix}>{suffix}</Text> : null}
        </View>
      ) : (
        <Pressable onPress={() => setDraft(String(value))} accessibilityLabel="Type a value" hitSlop={6}>
          <Text style={styles.stepperValue}>{format ? format(value) : value}</Text>
        </Pressable>
      )}
      <Pressable
        style={({ pressed }) => [styles.stepperButton, value >= max && styles.disabled, pressed && styles.pressed]}
        disabled={value >= max}
        {...up}
        accessibilityLabel="Increase"
      >
        <Icon name="plus" size={16} color={colors.accentText} strokeWidth={2.5} />
      </Pressable>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  infoRow: { zIndex: 2 },
  infoLabelGroup: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 13,
    minHeight: 54,
  },
  rowBody: { flex: 1 },
  rowLabel: { fontSize: 16, color: colors.text, fontWeight: '400', textAlign: 'left' },
  rowSubtitle: { fontSize: 13, color: colors.textMuted, marginTop: 2 },
  segmented: { flexDirection: 'row', backgroundColor: colors.surfaceAlt, borderRadius: radius.md, padding: 3 },
  segment: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 9 },
  segmentActive: { backgroundColor: colors.ink },
  segmentIndicator: { position: 'absolute', top: 3, bottom: 3, left: 3, borderRadius: 9, backgroundColor: colors.ink },
  segmentText: { fontSize: 14, color: colors.textMuted, fontWeight: '600' },
  segmentTextActive: { color: colors.onInk },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  stepperButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperEdit: { flexDirection: 'row', alignItems: 'center', gap: 4, justifyContent: 'center' },
  stepperInput: {
    width: 56,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    backgroundColor: colors.bg,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.accentText,
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  stepperSuffix: { fontSize: 13, color: colors.textMuted, fontWeight: '600' },
  stepperValue: { minWidth: 56, textAlign: 'center', fontSize: 16, fontWeight: '600', color: colors.text },
}));
