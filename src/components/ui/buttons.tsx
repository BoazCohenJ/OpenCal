import React, { useState } from 'react';
import { Animated, Platform, Pressable, type PressableProps, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { createStyles, type Palette, radius, spacing, useTheme } from '../../theme';
import { deepText, softBg } from '../../utils/color';
import { CappedText } from '../CappedText';
import { Icon, type IconName } from '../Icon';

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
type PressState = { pressed: boolean; hovered?: boolean };

const buttonColors = (colors: Palette): Record<ButtonVariant, { bg: string; fg: string }> => ({
  primary: { bg: colors.primary, fg: colors.onPrimary },
  secondary: { bg: colors.surfaceAlt, fg: colors.text },
  danger: { bg: colors.dangerSoft, fg: colors.danger },
  ghost: { bg: 'transparent', fg: colors.accentText },
});

/**
 * Pressable that dips slightly while pressed and springs back on release.
 * `style` is the visual box (it scales); `containerStyle` is layout on the outer touch target.
 */
export function PressableScale({
  children,
  style,
  containerStyle,
  scaleTo = 0.96,
  onPressIn,
  onPressOut,
  ...rest
}: Omit<PressableProps, 'style' | 'children'> & {
  style?: StyleProp<ViewStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  scaleTo?: number;
  children?: React.ReactNode;
}) {
  const scale = useState(() => new Animated.Value(1))[0];
  const to = (value: number) =>
    Animated.spring(scale, { toValue: value, useNativeDriver: true, isInteraction: false, speed: 40, bounciness: value === 1 ? 8 : 0 }).start();
  return (
    <Pressable
      {...rest}
      style={containerStyle}
      onPressIn={(e) => {
        to(scaleTo);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        to(1);
        onPressOut?.(e);
      }}
    >
      <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  small = false,
  disabled = false,
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  small?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const palette = buttonColors(colors)[variant];
  // Layout props (flex, alignSelf) go on the touch target so buttons can share a row.
  const { flex, alignSelf, ...visual } = StyleSheet.flatten(style) ?? {};
  return (
    <PressableScale
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      scaleTo={0.97}
      containerStyle={{ flex, alignSelf }}
      style={[styles.button, small && styles.buttonSmall, flex !== undefined && styles.buttonFill, { backgroundColor: palette.bg }, disabled && styles.disabled, visual]}
    >
      <CappedText maxFontSizeMultiplier={1.3} style={[styles.buttonText, small && styles.buttonTextSmall, { color: palette.fg }]}>{title}</CappedText>
    </PressableScale>
  );
}

export function IconButton({
  icon,
  onPress,
  accessibilityLabel,
  size = 40,
  color,
}: {
  icon: IconName;
  onPress: () => void;
  accessibilityLabel: string;
  size?: number;
  color?: string;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed, hovered }: PressState) => [
        styles.iconButton,
        { width: size, height: size, borderRadius: size / 2 },
        hovered && styles.hovered,
        pressed && styles.iconButtonPressed,
      ]}
    >
      <Icon name={icon} size={Math.round(size * 0.55)} color={color} />
    </Pressable>
  );
}

/** Text button in a screen's header. `bold` is the screen's main action (Save, Add), drawn as a filled button. */
export function HeaderButton({ title, onPress, bold = false }: { title: string; onPress: () => void; bold?: boolean }) {
  const styles = useStyles();
  // The web header has no padding of its own.
  if (bold) return <Button small title={title} onPress={onPress} style={Platform.OS === 'web' ? styles.headerButtonWeb : undefined} />;
  return (
    <Pressable
      onPress={onPress}
      hitSlop={10}
      style={({ pressed, hovered }: PressState) => [styles.headerButton, Platform.OS === 'web' ? styles.headerTextButtonWeb : styles.headerTextButton, hovered && styles.headerButtonHover, pressed && styles.pressed]}
    >
      <Text style={styles.headerButtonText}>{title}</Text>
    </Pressable>
  );
}

export function Chip({
  label,
  selected = false,
  onPress,
  onLongPress,
  color,
  accessibilityHint,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  color?: string;
  accessibilityHint?: string;
}) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={!onPress}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ selected }}
      style={({ pressed, hovered }: PressState) => [
        styles.chip,
        hovered && !selected && onPress && styles.hovered,
        selected && styles.chipSelected,
        selected && color ? { backgroundColor: softBg(color), borderColor: color } : null,
        pressed && styles.pressed,
      ]}
    >
      {color ? (
        <View style={[styles.chipDot, { backgroundColor: color }]} />
      ) : null}
      <Text
        numberOfLines={1}
        style={[
          styles.chipText,
          selected && styles.chipTextSelected,
          selected && color ? { color: deepText(color) } : null,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export const ColorDot = ({ color, size = 12 }: { color: string; size?: number }) => (
  <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
);

const useStyles = createStyles((colors) => ({
  pressed: { opacity: 0.7 },
  hovered: { backgroundColor: colors.surfaceAlt },
  iconButtonPressed: { backgroundColor: colors.surfaceAlt, opacity: 0.75 },
  disabled: { opacity: 0.4 },
  button: {
    paddingVertical: 14,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Buttons sharing a row stay equally tall when one of them wraps.
  buttonFill: { flexGrow: 1 },
  buttonSmall: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 10 },
  buttonText: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
  buttonTextSmall: { fontSize: 14 },
  iconButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerButtonWeb: { marginRight: 12 },
  headerTextButtonWeb: { marginHorizontal: 8 },
  headerTextButton: { marginRight: 8 },
  headerButton: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: radius.sm },
  headerButtonHover: { backgroundColor: colors.surfaceAlt },
  headerButtonText: { fontSize: 16, color: colors.accentText, fontWeight: '500' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: colors.surfaceAlt,
    // A long calendar or tag name is cut short instead of running off the card.
    maxWidth: 260,
  },
  chipSelected: { backgroundColor: colors.ink },
  chipDot: { width: 10, height: 10, borderRadius: 5 },
  chipText: { flexShrink: 1, fontSize: 14, color: colors.text, fontWeight: '500' },
  chipTextSelected: { color: colors.onInk },
}));
