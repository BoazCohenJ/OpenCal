// Import each weight from its own folder: the package root would bundle all 14 Rubik fonts.
import { Rubik_400Regular } from '@expo-google-fonts/rubik/400Regular';
import { Rubik_500Medium } from '@expo-google-fonts/rubik/500Medium';
import { Rubik_600SemiBold } from '@expo-google-fonts/rubik/600SemiBold';
import { Rubik_700Bold } from '@expo-google-fonts/rubik/700Bold';
import { useFonts } from 'expo-font';
import { createNavigationContainerRef, DarkTheme, DefaultTheme, NavigationContainer, type LinkingOptions, type Theme } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackHeaderProps } from '@react-navigation/native-stack';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useMemo, useState } from 'react';
import { Linking, Platform, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Logo } from './src/components/Logo';
import { DialogHeader, dialog } from './src/components/WebDialog';
import { InviteWatcher } from './src/components/InviteWatcher';
import { SubscriptionWatcher } from './src/components/SubscriptionWatcher';
import { SyncWatcher } from './src/components/SyncWatcher';
import { ToastProvider } from './src/components/Toast';
import { PromptHost } from './src/components/PromptHost';
import { UpdateWatcher } from './src/components/UpdateWatcher';
import { CalendarProvider, useCalendarContext } from './src/context/CalendarContext';
import type { RootStackParamList } from './src/navigation/types';
import { deliverFile, isFileLink } from './src/services/incomingFiles';
import { APP_SCHEME } from './src/services/scheme';
import { CalendarScreen } from './src/screens/CalendarScreen';
import { createStyles, fonts, ThemeProvider, useTheme } from './src/theme';
import { useDesktop } from './src/utils/desktop';
import { WidgetWatcher } from './src/widgets/WidgetWatcher';

const Stack = createNativeStackNavigator<RootStackParamList>();
const navigationRef = createNavigationContainerRef<RootStackParamList>();

/** How long the first screen waits for the link the app was opened with (a widget's view and date). */
const LINK_WAIT_MS = 600;

let launchLink: Promise<string | null> | undefined;
/** getInitialURL stopped waiting before the link was read; it's delivered through subscribe instead. */
let linkLate = false;

/**
 * The link the app was opened with. Android can take a while to hand it over (seconds when a widget
 * update had already started the app in the background), longer than React Navigation's default
 * 150 ms wait, and then a widget opened the default view instead of the one it links to.
 */
function getInitialURL(): Promise<string | null> {
  // A file opened with OpenCal isn't a screen link: hand it to InviteWatcher instead.
  launchLink ??= Linking.getInitialURL()
    .catch(() => null)
    .then((url) => {
      if (url && isFileLink(url)) {
        deliverFile(url);
        return null;
      }
      return url;
    });
  const link = launchLink;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      linkLate = true;
      resolve(null);
    }, LINK_WAIT_MS);
    void link.then((url) => {
      if (linkLate) return;
      clearTimeout(timer);
      resolve(url);
    });
  });
}

/** Links that arrive while the app is open, plus a launch link that came too late for getInitialURL. */
function subscribe(listener: (url: string) => void): () => void {
  const sub = Linking.addEventListener('url', ({ url }) => (isFileLink(url) ? deliverFile(url) : listener(url)));
  let open = true;
  void launchLink?.then((url) => {
    if (!open || !linkLate || !url) return;
    linkLate = false;
    listener(url);
  });
  return () => {
    open = false;
    sub.remove();
  };
}

/**
 * Links home-screen widgets open (see src/widgets/look.ts). The calendar stays underneath anything opened.
 * Not used on web, where it would put screens in the address bar of a static site that can't serve them.
 */
const linking: LinkingOptions<RootStackParamList> = {
  prefixes: [`${APP_SCHEME}://`],
  getInitialURL,
  subscribe,
  config: {
    initialRouteName: 'Calendar',
    screens: {
      Calendar: 'calendar',
      EventEdit: 'event/:eventId',
      BirthdayEdit: 'birthday/:birthdayId',
      QuickAdd: 'quick-add',
    },
  },
};

// Keep the native launch screen up until fonts are loaded, then fade into the app.
void SplashScreen.preventAutoHideAsync().catch(() => undefined);
SplashScreen.setOptions({ duration: 250, fade: true });

/**
 * Forms and settings are phone-width layouts: on a wide browser window keep each in a centred,
 * readable column. Wrapped once at module level so the screen components stay stable between renders.
 */
function narrow<P extends object>(Screen: React.ComponentType<P>): React.ComponentType<P> {
  if (Platform.OS !== 'web') return Screen;
  const Narrow = (props: P) => (
    <View style={{ flex: 1, width: '100%', maxWidth: WEB_COLUMN, alignSelf: 'center' }}>
      <Screen {...props} />
    </View>
  );
  return Narrow;
}

/**
 * A screen whose code runs when it's first opened (or in the quiet moments after launch, see
 * preloadScreens) instead of before the calendar can be drawn.
 */
function lazyScreen(load: () => React.ComponentType<any>): () => React.ComponentType<any> {
  let screen: React.ComponentType<any> | undefined;
  return () => (screen ??= load());
}

/* eslint-disable @typescript-eslint/no-require-imports -- import() would make opening a screen asynchronous */
const lazy = {
  SettingsScreen: lazyScreen(() => dialog(narrow((require('./src/screens/SettingsScreen') as typeof import('./src/screens/SettingsScreen')).SettingsScreen))),
  NotificationsScreen: lazyScreen(() => dialog(narrow((require('./src/screens/NotificationsScreen') as typeof import('./src/screens/NotificationsScreen')).NotificationsScreen))),
  CalendarsScreen: lazyScreen(() => dialog(narrow((require('./src/screens/CalendarsScreen') as typeof import('./src/screens/CalendarsScreen')).CalendarsScreen))),
  CalendarEditScreen: lazyScreen(() => dialog(narrow((require('./src/screens/CalendarEditScreen') as typeof import('./src/screens/CalendarEditScreen')).CalendarEditScreen))),
  CalendarDeleteScreen: lazyScreen(() => dialog(narrow((require('./src/screens/CalendarDeleteScreen') as typeof import('./src/screens/CalendarDeleteScreen')).CalendarDeleteScreen))),
  TemplatesScreen: lazyScreen(() => dialog(narrow((require('./src/screens/TemplatesScreen') as typeof import('./src/screens/TemplatesScreen')).TemplatesScreen))),
  TemplateEditScreen: lazyScreen(() => dialog(narrow((require('./src/screens/TemplateEditScreen') as typeof import('./src/screens/TemplateEditScreen')).TemplateEditScreen))),
  HiddenEventsListScreen: lazyScreen(() => dialog(narrow((require('./src/screens/HiddenEventsListScreen') as typeof import('./src/screens/HiddenEventsListScreen')).HiddenEventsListScreen))),
  BirthdaysScreen: lazyScreen(() => dialog(narrow((require('./src/screens/BirthdaysScreen') as typeof import('./src/screens/BirthdaysScreen')).BirthdaysScreen))),
  ColorRulesScreen: lazyScreen(() => dialog(narrow((require('./src/screens/ColorRulesScreen') as typeof import('./src/screens/ColorRulesScreen')).ColorRulesScreen))),
  ImportExportScreen: lazyScreen(() => dialog(narrow((require('./src/screens/ImportExportScreen') as typeof import('./src/screens/ImportExportScreen')).ImportExportScreen))),
  SyncScreen: lazyScreen(() => dialog(narrow((require('./src/screens/SyncScreen') as typeof import('./src/screens/SyncScreen')).SyncScreen))),
  InboxScreen: lazyScreen(() => dialog(narrow((require('./src/screens/InboxScreen') as typeof import('./src/screens/InboxScreen')).InboxScreen))),
  EventEditScreen: lazyScreen(() => dialog(narrow((require('./src/screens/EventEditScreen') as typeof import('./src/screens/EventEditScreen')).EventEditScreen))),
  QuickAddScreen: lazyScreen(() => dialog(narrow((require('./src/screens/QuickAddScreen') as typeof import('./src/screens/QuickAddScreen')).QuickAddScreen))),
  FocusEditScreen: lazyScreen(() => dialog(narrow((require('./src/screens/FocusEditScreen') as typeof import('./src/screens/FocusEditScreen')).FocusEditScreen))),
  StampScreen: lazyScreen(() => dialog(narrow((require('./src/screens/StampScreen') as typeof import('./src/screens/StampScreen')).StampScreen))),
  WidgetSettingsScreen: lazyScreen(() => dialog(narrow((require('./src/screens/WidgetSettingsScreen') as typeof import('./src/screens/WidgetSettingsScreen')).WidgetSettingsScreen))),
  BirthdayEditScreen: lazyScreen(() => dialog(narrow((require('./src/screens/BirthdayEditScreen') as typeof import('./src/screens/BirthdayEditScreen')).BirthdayEditScreen))),
  OnboardingScreen: lazyScreen(() => (require('./src/screens/OnboardingScreen') as typeof import('./src/screens/OnboardingScreen')).OnboardingScreen),
};
/* eslint-enable @typescript-eslint/no-require-imports */

/** Most likely to be opened first. The tour is left out: it's shown once, and then right at launch. */
const PRELOAD: (() => unknown)[] = [
  lazy.EventEditScreen,
  lazy.QuickAddScreen,
  lazy.SettingsScreen,
  ...Object.values(lazy).filter((load) => load !== lazy.OnboardingScreen),
];

/** Loads the other screens one at a time while the app is idle, so opening one doesn't wait for its code. */
function preloadScreens(): () => void {
  const queue = [...PRELOAD];
  let idle: number | undefined;
  const next = () => {
    queue.shift()?.();
    if (queue.length) wait();
  };
  const wait = () => {
    idle = typeof requestIdleCallback === 'function' ? requestIdleCallback(next) : undefined;
  };
  const timer = setTimeout(wait, 1500);
  return () => {
    clearTimeout(timer);
    if (idle !== undefined) cancelIdleCallback(idle);
  };
}

/** Width of the centred column non-calendar screens use on web (see `narrow`). */
const WEB_COLUMN = 720;

const useWebHeaderInset: () => number =
  Platform.OS === 'web'
    ? function useWebHeaderInsetWeb() {
        return Math.max(0, (useWindowDimensions().width - WEB_COLUMN) / 2);
      }
    : () => 0;

/** Desktop browsers show editors and settings as dialogs over the calendar (see WebDialog). */
const dialogOptions = {
  presentation: 'transparentModal',
  animation: 'fade',
  animationDuration: 140,
  header: (props: NativeStackHeaderProps) => <DialogHeader {...props} />,
  contentStyle: { backgroundColor: 'transparent' },
} as const;

function RootNavigator() {
  const styles = useStyles();
  const desktop = useDesktop();
  // Line the header buttons up with the column below them instead of the window edges.
  const headerInset = useWebHeaderInset();
  const { colors } = useTheme();
  const { ready, error, onboardingDone } = useCalendarContext();
  // Decided once: finishing the tour later must not change the navigator's first screen.
  const [firstRoute] = useState<keyof RootStackParamList>(onboardingDone ? 'Calendar' : 'Onboarding');
  const [fontsLoaded, fontError] = useFonts({ Rubik_400Regular, Rubik_500Medium, Rubik_600SemiBold, Rubik_700Bold });
  const loading = !ready || (!fontsLoaded && !fontError);
  useEffect(() => {
    if (!loading) void SplashScreen.hideAsync().catch(() => undefined);
  }, [loading]);
  useEffect(() => (loading ? undefined : preloadScreens()), [loading]);
  if (loading) {
    // Same logo, size and background colour as the native splash, so any handoff is seamless.
    return (
      <View style={styles.center}>
        <Logo size={180} />
      </View>
    );
  }
  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorTitle}>Couldn’t open your calendar</Text>
        <Text style={styles.errorText}>{error}</Text>
      </View>
    );
  }
  return (
    <Stack.Navigator
      initialRouteName={firstRoute}
      screenOptions={{
        headerShadowVisible: false,
        headerTintColor: colors.accentText,
        headerTitleStyle: { color: colors.text, fontFamily: fonts.display, fontSize: 20 },
        headerStyle: { backgroundColor: colors.bg },
        contentStyle: { backgroundColor: colors.bg },
        headerBackButtonDisplayMode: 'minimal',
        // Not in the native stack's option types; honoured by the web header.
        ...({ headerLeftContainerStyle: { paddingLeft: headerInset }, headerRightContainerStyle: { paddingRight: headerInset } } as object),
        animation: 'slide_from_right',
        animationDuration: 280,
      }}
    >
      <Stack.Screen name="Calendar" component={CalendarScreen} options={{ headerShown: false }} />
      <Stack.Screen
        name="Onboarding"
        getComponent={lazy.OnboardingScreen}
        options={{ headerShown: false, gestureEnabled: false, animation: 'fade', animationDuration: 200 }}
      />
      <Stack.Group screenOptions={desktop ? dialogOptions : {}}>
        <Stack.Screen name="Settings" getComponent={lazy.SettingsScreen} options={{ title: 'Settings' }} />
        <Stack.Screen name="Notifications" getComponent={lazy.NotificationsScreen} options={{ title: 'Notifications' }} />
        <Stack.Screen name="Calendars" getComponent={lazy.CalendarsScreen} options={{ title: 'Calendars' }} />
        <Stack.Screen name="CalendarEdit" getComponent={lazy.CalendarEditScreen} options={{ title: 'Calendar' }} />
        <Stack.Screen name="CalendarDelete" getComponent={lazy.CalendarDeleteScreen} options={{ title: 'Delete calendar' }} />
        <Stack.Screen name="Templates" getComponent={lazy.TemplatesScreen} options={{ title: 'Stamps' }} />
        <Stack.Screen name="TemplateEdit" getComponent={lazy.TemplateEditScreen} options={{ title: 'Stamp' }} />
        <Stack.Screen name="HiddenEvents" getComponent={lazy.HiddenEventsListScreen} options={{ title: 'Event list' }} />
        <Stack.Screen name="Birthdays" getComponent={lazy.BirthdaysScreen} options={{ title: 'Birthdays' }} />
        <Stack.Screen name="ColorRules" getComponent={lazy.ColorRulesScreen} options={{ title: 'Color rules' }} />
        <Stack.Screen name="ImportExport" getComponent={lazy.ImportExportScreen} options={{ title: 'Import & export' }} />
        <Stack.Screen name="Sync" getComponent={lazy.SyncScreen} options={{ title: 'Sync' }} />
        <Stack.Screen name="Inbox" getComponent={lazy.InboxScreen} options={{ title: 'Assistant changes' }} />
      </Stack.Group>
      <Stack.Group
        screenOptions={desktop ? { ...dialogOptions, animationDuration: 140 } : { presentation: 'modal', animation: 'slide_from_bottom' }}
      >
        <Stack.Screen name="EventEdit" getComponent={lazy.EventEditScreen} options={{ title: 'Event' }} />
        <Stack.Screen name="QuickAdd" getComponent={lazy.QuickAddScreen} options={{ title: 'New event' }} />
        <Stack.Screen name="FocusEdit" getComponent={lazy.FocusEditScreen} options={{ title: 'Quiet time' }} />
        <Stack.Screen name="Stamp" getComponent={lazy.StampScreen} options={{ title: 'Add from stamp' }} />
        <Stack.Screen name="BirthdayEdit" getComponent={lazy.BirthdayEditScreen} options={{ title: 'Birthday' }} />
        <Stack.Screen name="WidgetSettings" getComponent={lazy.WidgetSettingsScreen} options={{ title: 'Widget settings' }} />
      </Stack.Group>
    </Stack.Navigator>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <CalendarProvider>
        <ThemedApp />
      </CalendarProvider>
    </SafeAreaProvider>
  );
}

function ThemedApp() {
  const { themeMode } = useCalendarContext();
  return (
    <ThemeProvider mode={themeMode}>
      <AppShell />
    </ThemeProvider>
  );
}

const AppShell = React.memo(function AppShell() {
  const { colors, scheme } = useTheme();
  const navigationTheme = useMemo<Theme>(() => {
    const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: colors.accentText,
        background: colors.bg,
        card: colors.bg,
        text: colors.text,
        border: colors.border,
      },
    };
  }, [colors, scheme]);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    // Text fields draw their own focus state; drop the browser's default outline.
    const style = document.createElement('style');
    style.textContent = `input, textarea { outline: none; } * { scrollbar-width: thin; scrollbar-color: ${colors.border} transparent; }`;
    document.head.appendChild(style);
    return () => style.remove();
  }, [colors.border]);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ToastProvider>
        <NavigationContainer ref={navigationRef} theme={navigationTheme} linking={Platform.OS === 'web' ? undefined : linking}>
          <RootNavigator />
        </NavigationContainer>
        <UpdateWatcher />
        <SyncWatcher />
        <SubscriptionWatcher />
        <WidgetWatcher />
        <InviteWatcher navigation={navigationRef} />
        <PromptHost />
      </ToastProvider>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
    </View>
  );
});

const useStyles = createStyles((colors) => ({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.bg, gap: 8 },
  errorTitle: { fontSize: 22, fontFamily: fonts.display, color: colors.text },
  errorText: { fontSize: 14, color: colors.textMuted, textAlign: 'center' },
}));
