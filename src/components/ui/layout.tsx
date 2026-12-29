import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleProp, StyleSheet, Text, TextInput, TextInputProps, View, ViewStyle } from 'react-native';
import { createStyles, fonts, radius, spacing, useTheme } from '../../theme';
import { animateNextLayout } from '../../utils/motion';
import { Icon, type IconName } from '../Icon';

type PressState = { pressed: boolean; hovered?: boolean };

export function Section({
  title,
  footer,
  children,
  style,
  allowOverflow = false,
}: {
  title?: string;
  footer?: string;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Lets a floating `InfoCard` extend past the card's rounded box. Also give the section a `zIndex` above the ones after it. */
  allowOverflow?: boolean;
}) {
  const styles = useStyles();
  return (
    <View style={[styles.section, style]}>
      {title ? <Text style={styles.sectionTitle}>{title}</Text> : null}
      <View style={[styles.card, allowOverflow && styles.cardOverflow]}>{children}</View>
      {footer ? <Text style={styles.sectionFooter}>{footer}</Text> : null}
    </View>
  );
}

export function Row({
  label,
  subtitle,
  value,
  onPress,
  left,
  right,
  destructive = false,
}: {
  label: string;
  subtitle?: string;
  value?: string;
  onPress?: () => void;
  left?: React.ReactNode;
  right?: React.ReactNode;
  destructive?: boolean;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const content = (
    <>
      {left ? <View style={styles.rowLeft}>{left}</View> : null}
      <View style={styles.rowBody}>
        <Text style={[styles.rowLabel, destructive && { color: colors.danger }]}>{label}</Text>
        {subtitle ? <Text style={styles.rowSubtitle}>{subtitle}</Text> : null}
      </View>
      {value ? <Text style={styles.rowValue}>{value}</Text> : null}
      {right}
      {onPress ? <Icon name="chevron-right" size={18} color={colors.textFaint} /> : null}
    </>
  );
  if (!onPress) return <View style={styles.row}>{content}</View>;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed, hovered }: PressState) => [styles.row, (pressed || hovered) && { backgroundColor: colors.surfaceAlt }]}
    >
      {content}
    </Pressable>
  );
}

/** A row that shows its setting as text and opens the editor for it in place, right below. */
export function Disclosure({
  label,
  value,
  icon,
  right,
  defaultOpen = false,
  children,
}: {
  label: string;
  value?: string;
  icon?: IconName;
  /** Drawn before the arrow, e.g. a color swatch. */
  right?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <View>
      <Pressable
        onPress={() => {
          animateNextLayout(180);
          setOpen(!open);
        }}
        accessibilityRole="button"
        accessibilityLabel={value ? `${label}: ${value}` : label}
        accessibilityState={{ expanded: open }}
        style={({ pressed, hovered }: PressState) => [styles.row, (pressed || hovered) && { backgroundColor: colors.surfaceAlt }]}
      >
        {icon ? <Icon name={icon} size={20} color={colors.textMuted} /> : null}
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={[styles.rowValue, styles.disclosureValue]} numberOfLines={1}>
          {value}
        </Text>
        {right}
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textFaint} />
      </Pressable>
      {open ? children : null}
    </View>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  const styles = useStyles();
  return <View style={[styles.divider, style]} />;
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {children}
    </View>
  );
}

export function TextField({ onFocus, onBlur, ...props }: TextInputProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <TextInput cursorColor={colors.accentText} selectionHandleColor={colors.accentText}
      placeholderTextColor={colors.textFaint}
      {...props}
      onFocus={(e) => {
        setFocused(true);
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        onBlur?.(e);
      }}
      style={[styles.input, props.multiline && styles.inputMultiline, focused && styles.inputFocused, props.style]}
    />
  );
}

/**
 * Web only: runs `handler` on every mouse or pen press anywhere in the page, before the press reaches its
 * target. Phones get this from `onTouchStart` on the screen, which react-native-web doesn't fire for a mouse.
 */
export function useWebPointerDown(handler: () => void) {
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onDown = () => latest.current();
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, []);
}

/** The (i) button that sits beside a label and shows or hides an `InfoCard`. */
export function InfoButton({ label, open, onPress }: { label: string; open: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} hitSlop={10} accessibilityRole="button" accessibilityLabel={`About ${label.toLowerCase()}`} accessibilityState={{ expanded: open }}>
      <Icon name="info" size={18} color={open ? colors.accentText : colors.textMuted} />
    </Pressable>
  );
}

/**
 * Explanatory text that floats over the rows below its row instead of pushing them down. Render it inside
 * a row that has a `zIndex`, and pass that row's measured height as `top`.
 */
export function InfoCard({ text, top }: { text: string; top: number }) {
  const styles = useStyles();
  return (
    <View style={[styles.infoCard, { top }]}>
      <Text style={styles.infoText}>{text}</Text>
    </View>
  );
}

export function EmptyState({ icon, title, subtitle, children }: { icon: IconName; title: string; subtitle?: string; children?: React.ReactNode }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Icon name={icon} size={28} color={colors.accentText} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      {subtitle ? <Text style={styles.emptySubtitle}>{subtitle}</Text> : null}
      {children ? <View style={styles.emptyAction}>{children}</View> : null}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  infoCard: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.bg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  infoText: { fontSize: 13, lineHeight: 18, color: colors.textMuted },
  section: { marginBottom: 20 },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textMuted,
    marginBottom: 8,
    marginLeft: spacing.xs,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  cardOverflow: { overflow: 'visible' },
  sectionFooter: { fontSize: 12, color: colors.textMuted, marginTop: 6, marginHorizontal: spacing.xs, lineHeight: 17 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 13,
    minHeight: 54,
  },
  rowLeft: { alignItems: 'center', justifyContent: 'center' },
  rowBody: { flex: 1 },
  rowLabel: { fontSize: 16, color: colors.text, fontWeight: '400', textAlign: 'left' },
  rowSubtitle: { fontSize: 13, color: colors.textMuted, marginTop: 2 },
  disclosureValue: { flex: 1, textAlign: 'right' },
  rowValue: { fontSize: 15, color: colors.textMuted },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.hairline, marginLeft: spacing.lg },
  field: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: 8 },
  fieldLabel: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  input: {
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
  },
  inputFocused: {
    borderColor: colors.accentText,
    backgroundColor: colors.surface,
  },
  inputMultiline: { minHeight: 88, textAlignVertical: 'top' },
  empty: { alignItems: 'center', padding: spacing.xl, gap: spacing.sm },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  emptyTitle: { fontSize: 22, fontFamily: fonts.display, color: colors.text, textAlign: 'center' },
  emptyAction: { marginTop: spacing.sm },
  emptySubtitle: { fontSize: 14, color: colors.textMuted, textAlign: 'center', lineHeight: 20 },
}));
