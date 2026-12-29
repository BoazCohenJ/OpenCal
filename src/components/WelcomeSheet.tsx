import React from 'react';
import { Text, View } from 'react-native';
import { createStyles, fonts, spacing } from '../theme';
import { WelcomeHero } from './OnboardingIllustrations';
import { Sheet } from './Sheet';
import { Button } from './ui';

export function WelcomeSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const styles = useStyles();
  return (
    <Sheet visible={visible} onClose={onClose} inline>
      <View style={styles.content}>
        <WelcomeHero />
        <Text style={styles.title}>Welcome to OpenCal</Text>
        <Text style={styles.body}>
          Tap any day to open it, swipe left or right to move through time, and press + to add an event.
        </Text>
        <Button title="Got it" onPress={onClose} style={styles.button} />
      </View>
    </Sheet>
  );
}

const useStyles = createStyles((colors) => ({
  content: {
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
  },
  title: {
    fontFamily: fonts.displayBold,
    fontSize: 24,
    color: colors.text,
    textAlign: 'center',
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
    color: colors.textMuted,
    textAlign: 'center',
  },
  button: {
    alignSelf: 'stretch',
    marginTop: spacing.xs,
  },
}));
