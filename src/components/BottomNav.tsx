import React, { startTransition } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { CappedText } from './CappedText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createStyles, useTheme } from '../theme';
import { Icon } from './Icon';
import { PressableScale } from './ui';
import { VIEW_OPTIONS, type ViewMode } from './ViewMenu';

/** The phone's bottom bar: one tab per view, and the button that adds an event, within reach of the thumb. */
export const BottomNav = React.memo(function BottomNav({
  mode,
  onChangeMode,
  onAdd,
}: {
  mode: ViewMode;
  onChangeMode: (mode: ViewMode) => void;
  onAdd: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingBottom: insets.bottom + 6 }]}>
      <View style={styles.tabs} accessibilityRole="tablist">
        {VIEW_OPTIONS.map((o) => {
          const active = o.value === mode;
          return (
            <Pressable
              key={o.value}
              onPress={() => startTransition(() => onChangeMode(o.value))}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={o.label}
              style={({ pressed }) => [styles.tab, pressed && styles.pressed]}
            >
              <View key={active ? 'on' : 'off'} style={[styles.icon, active && styles.iconOn]}>
                <Icon name={o.icon} size={21} color={active ? colors.onInk : colors.textMuted} />
              </View>
              <CappedText style={[styles.label, active && styles.labelOn]} numberOfLines={1} maxFontSizeMultiplier={1.15}>
                {o.label}
              </CappedText>
            </Pressable>
          );
        })}
      </View>
      <PressableScale style={styles.add} scaleTo={0.92} onPress={onAdd} accessibilityRole="button" accessibilityLabel="New event">
        <Icon name="plus" size={28} color={colors.onPrimary} strokeWidth={2.4} />
      </PressableScale>
    </View>
  );
});

const useStyles = createStyles((colors) => ({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 6,
    paddingRight: 14,
    paddingTop: 8,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  tabs: { flex: 1, flexDirection: 'row' },
  tab: { flex: 1, alignItems: 'center', gap: 3 },
  pressed: { opacity: 0.6 },
  icon: { width: 48, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  iconOn: { backgroundColor: colors.ink },
  label: { fontSize: 12, fontWeight: '500', color: colors.textMuted },
  labelOn: { color: colors.text },
  add: { width: 56, height: 52, borderRadius: 18, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
}));
