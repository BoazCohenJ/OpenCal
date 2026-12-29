import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler, Easing, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createStyles, fonts, radius, spacing } from '../theme';
import { useDesktop } from '../utils/desktop';

const HIDDEN_OFFSET = 600;
const DISMISS_DISTANCE = 72;

/**
 * Bottom sheet modal used for pickers and quick actions. Slides up with a spring over a fading
 * backdrop, supports swiping down from its handle/header to dismiss on phones and Escape on web,
 * and animates out before unmounting.
 */
export function Sheet({
  visible,
  onClose,
  title,
  header,
  children,
  actionLabel = 'Done',
  onAction,
  inline = false,
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  /** Drawn under the title (or instead of one), and part of what drags the sheet closed. */
  header?: React.ReactNode;
  children: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  /**
   * Render as an in-window overlay instead of a native Modal Dialog. Use on full-screen views
   * (no native stack header) so closing animations never block taps underneath and rapid
   * close/reopen never races Android Dialog teardown.
   */
  inline?: boolean;
}) {
  // Stay mounted while the close animation runs.
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);

  if (!mounted) return null;

  return (
    <SheetBody
      visible={visible}
      onClose={onClose}
      onUnmounted={() => setMounted(false)}
      title={title}
      header={header}
      actionLabel={actionLabel}
      onAction={onAction}
      inline={inline}
    >
      {children}
    </SheetBody>
  );
}

/**
 * What was in the sheet stays in it while it slides away. The state behind it is usually cleared the
 * moment it closes, which would otherwise swap the title and empty the sheet on its way out.
 */
const KeepWhileClosing = React.memo(
  function KeepWhileClosing({ children }: { open: boolean; children: React.ReactNode }) {
    return <>{children}</>;
  },
  (_, next) => !next.open,
);

/** Mounted only while open or animating out, so every open gets fresh native Animated nodes. */
function SheetBody({
  visible,
  onClose,
  onUnmounted,
  title,
  header,
  children,
  actionLabel,
  onAction,
  inline,
}: {
  visible: boolean;
  onClose: () => void;
  onUnmounted: () => void;
  title?: string;
  header?: React.ReactNode;
  children: React.ReactNode;
  actionLabel: string;
  onAction?: () => void;
  inline: boolean;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const desktop = useDesktop();
  const progress = useState(() => new Animated.Value(0))[0];
  const dragY = useState(() => new Animated.Value(0))[0];

  const onCloseRef = useRef(onClose);
  const onUnmountedRef = useRef(onUnmounted);
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
    onUnmountedRef.current = onUnmounted;
  });
  // Ignore stray/double-tap presses on the backdrop right as the sheet is opening.
  const openedAt = useRef(0);
  const handleBackdropPress = () => {
    const dt = Date.now() - openedAt.current;
    if (dt < 250) return;
    onClose();
  };

  // eslint-disable-next-line react-hooks/refs -- handlers only read refs when gestures fire
  const [dragResponder] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy > 6 && g.dy > Math.abs(g.dx) * 1.4,
      onPanResponderMove: (_, g) => dragY.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > DISMISS_DISTANCE || g.vy > 0.65) {
          onCloseRef.current();
        } else {
          Animated.spring(dragY, { toValue: 0, useNativeDriver: true, isInteraction: false, damping: 20, stiffness: 260 }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(dragY, { toValue: 0, useNativeDriver: true, isInteraction: false, damping: 20, stiffness: 260 }).start();
      },
    }),
  );

  const sheetTranslateY = useMemo(
    () => Animated.add(progress.interpolate({ inputRange: [0, 1], outputRange: [HIDDEN_OFFSET, 0] }), dragY),
    [progress, dragY],
  );
  const desktopTranslateY = useMemo(
    () => progress.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }),
    [progress],
  );

  useEffect(() => {
    if (visible) {
      openedAt.current = Date.now();
      dragY.setValue(0);
      Animated.spring(progress, { toValue: 1, useNativeDriver: true, isInteraction: false, damping: 22, stiffness: 240, mass: 0.9 }).start();
      return;
    }
    Animated.timing(progress, { toValue: 0, duration: 190, easing: Easing.in(Easing.cubic), useNativeDriver: true, isInteraction: false }).start();
    // Unmount on a timer rather than the animation callback, which never fires if frames are paused
    // (app in background). Reopening before it fires cancels it via the effect cleanup.
    const id = setTimeout(() => onUnmountedRef.current(), 210);
    return () => clearTimeout(id);
  }, [visible, progress, dragY]);

  useEffect(() => {
    if (!visible || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [visible]);

  useEffect(() => {
    if (!visible || !inline || Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onCloseRef.current();
      return true;
    });
    return () => sub.remove();
  }, [visible, inline]);

  const content = (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      pointerEvents={visible ? 'auto' : 'none'}
      style={[styles.root, desktop && styles.rootDesktop]}
    >
      <Animated.View style={[styles.backdrop, { opacity: progress }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={handleBackdropPress} accessibilityRole="button" accessibilityLabel="Close" />
      </Animated.View>
      <Animated.View
        style={[
          styles.sheet,
          desktop && styles.sheetDesktop,
          { paddingBottom: (desktop ? 0 : insets.bottom) + spacing.lg },
          desktop
            ? { opacity: progress, transform: [{ translateY: desktopTranslateY }] }
            : { transform: [{ translateY: sheetTranslateY }] },
        ]}
      >
        <KeepWhileClosing open={visible}>
          <View {...(!desktop ? dragResponder.panHandlers : undefined)}>
            {desktop ? null : <View style={styles.handle} />}
            {/* Without a title there's only the handle, the backdrop and Back to close with; desktop has no handle. */}
            {title || desktop ? (
              <View style={styles.header}>
                <Text style={styles.title} numberOfLines={1}>
                  {title}
                </Text>
                <Pressable accessibilityRole="button" onPress={onAction ?? onClose} hitSlop={10} style={({ pressed }) => pressed && styles.pressed}>
                  <Text style={styles.action}>{actionLabel}</Text>
                </Pressable>
              </View>
            ) : null}
            {header}
          </View>
          {children}
        </KeepWhileClosing>
      </Animated.View>
    </KeyboardAvoidingView>
  );

  if (inline) {
    return (
      <View style={styles.inlineHost} pointerEvents={visible ? 'box-none' : 'none'}>
        {content}
      </View>
    );
  }

  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      {content}
    </Modal>
  );
}

const useStyles = createStyles((colors) => ({
  inlineHost: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 100, elevation: 24 },
  root: { flex: 1, justifyContent: 'flex-end' },
  rootDesktop: { justifyContent: 'center' },
  sheetDesktop: { borderRadius: radius.xl, maxWidth: 460, paddingTop: spacing.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: colors.backdrop },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    maxHeight: '85%',
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.border,
    marginBottom: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  title: { flex: 1, fontSize: 21, fontFamily: fonts.display, color: colors.text },
  action: { fontSize: 16, fontWeight: '500', color: colors.accentText },
  pressed: { opacity: 0.65 },
}));
