import {
  addDays,
  addMinutes,
  differenceInMinutes,
  format,
  isSameDay,
  isSameMonth,
  setHours,
  startOfDay,
  startOfMonth,
} from 'date-fns';
import React, { Activity, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { Animated, BackHandler, Platform, Pressable, PressableStateCallbackType, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { CappedText } from '../components/CappedText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BottomNav } from '../components/BottomNav';
import { EventPeek } from '../components/EventPeek';
import { EventGlyph, Icon } from '../components/Icon';
import { MonthYearSheet } from '../components/MonthYearPicker';
import { QuickCreatePanel } from '../components/QuickCreatePanel';
import { RepeatDeleteSheet } from '../components/RepeatDeleteSheet';
import { useToast } from '../components/Toast';
import { InboxButton } from '../components/InboxButton';
import { Button, IconButton, Segmented } from '../components/ui';
import { ViewMenu, type ViewMode, VIEW_OPTIONS } from '../components/ViewMenu';
import { WelcomeSheet } from '../components/WelcomeSheet';
import * as db from '../services/database';
import { WebSidebar } from '../components/WebSidebar';
import { WeekStrip } from '../components/WeekStrip';
import { useCalendarContext } from '../context/CalendarContext';
import type { ScreenProps } from '../navigation/types';
import { BIRTHDAYS_CALENDAR_ID, birthdayIdOf } from '../services/birthdays';
import { foldKey, foldOccurrences, type FoldInfo } from '../services/fold';
import { shareEvent } from '../services/exports';
import { type Occurrence } from '../services/occurrences';
import { confirmDeleteStamp } from '../services/templates';
import { createStyles, fonts, radius, shadow, spacing, useTheme } from '../theme';
import { deepText } from '../utils/color';
import { useDesktop } from '../utils/desktop';
import { dayKey, formatTime, nextRoundedHour, parseDayKey } from '../utils/dates';
import { formatDuration } from '../utils/format';
import { useStable } from '../utils/useStable';
import { DayView } from '../views/DayView';
import { MonthView } from '../views/MonthView';
import { ScheduleView } from '../views/ScheduleView';
import { WeekView } from '../views/WeekView';
import { useCalendarDraft } from './calendar/useCalendarDraft';
import { type Page, type PagedMode, useCalendarPages, ViewLayer } from './calendar/useCalendarPages';
import { useEventActions } from './calendar/useEventActions';

/** What one step moves by in each view, in words. */
const PERIOD: Record<ViewMode, string> = { schedule: 'week', day: 'day', week: 'week', month: 'month' };

/** The view and date a widget link asks for (see Calendar's route params); unset parts stay as they are. */
function fromLink(params: { mode?: string; date?: string } | undefined): { mode?: ViewMode; date?: Date } {
  const mode = VIEW_OPTIONS.find((o) => o.value === params?.mode)?.value;
  const date = params?.date ? parseDayKey(params.date) : undefined;
  return { mode, date: date && !Number.isNaN(date.getTime()) ? date : undefined };
}

export function CalendarScreen({ navigation, route }: ScreenProps<'Calendar'>) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const desktop = useDesktop();
  const {
    calendars,
    calendarsById,
    visibleCalendarIds,
    getOccurrences,
    events,
    saveEvent,
    saveEvents,
    deleteEvent,
    deleteEvents,
    templates,
    deleteTemplate,
    birthdays,
    getEffectiveColor,
    notificationPrefs,
    defaultEventMinutes,
    defaultCalendarId,
    showAllEvents,
  } = useCalendarContext();
  const showToast = useToast();
  const [mode, setMode] = useState<ViewMode>(() => fromLink(route.params).mode ?? 'month');
  const [cursor, setCursor] = useState(() => startOfDay(fromLink(route.params).date ?? new Date()));
  // A widget link while the app is open brings new params: go to that view and date.
  const [seenParams, setSeenParams] = useState(route.params);
  if (route.params !== seenParams) {
    setSeenParams(route.params);
    const link = fromLink(route.params);
    if (link.mode) setMode(link.mode);
    if (link.date) setCursor(startOfDay(link.date));
  }
  const [selectionActive, setSelectionActive] = useState(false);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  // On desktop the month picker drops down from the toolbar title.
  const monthTitleRef = useRef<View>(null);
  const [monthAnchor, setMonthAnchor] = useState<{ x: number; y: number } | null>(null);
  const openMonthPicker = () => {
    const title = monthTitleRef.current;
    if (!desktop || !title) return setMonthPickerOpen(true);
    title.measureInWindow((x, y, _w, h) => {
      setMonthAnchor({ x: x - spacing.md, y: y + h + spacing.sm });
      setMonthPickerOpen(true);
    });
  };
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [welcomeOpen, setWelcomeOpen] = useState(() => !db.getSetting('calendarWelcomeSeen', false));
  const closeWelcome = () => {
    setWelcomeOpen(false);
    db.setSetting('calendarWelcomeSeen', true);
  };
  // The tapped event, kept while its sheet slides away.
  const [peeked, setPeeked] = useState<{ occ: Occurrence; open: boolean } | null>(null);
  const closePeek = () => setPeeked((p) => p && { ...p, open: false });
  // Folded calendars (see services/fold): the calendar/day pairs tapped open. Month always shows
  // blocks folded, since a tap there opens the day.
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(() => new Set());
  const toggleFold = useCallback((fold: FoldInfo) => {
    setUnfolded((prev) => {
      const key = foldKey(fold.calendarId, fold.day);
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);
  const monthOccurrences = useCallback(
    (start: Date, end: Date) => foldOccurrences(getOccurrences(start, end), calendarsById, { unfoldAll: showAllEvents }),
    [getOccurrences, calendarsById, showAllEvents],
  );
  const viewOccurrences = useCallback(
    (start: Date, end: Date) => foldOccurrences(getOccurrences(start, end), calendarsById, { unfoldAll: showAllEvents, expanded: unfolded }),
    [getOccurrences, calendarsById, showAllEvents, unfolded],
  );

  const {
    shown,
    range,
    pan,
    rest,
    layers,
    pageWidth,
    setPageWidth,
    bodyMotion,
    swipeResponder,
    setDirection,
    step,
    stopSliding,
    clearPendingStep,
    recordScrollY,
    refForPage,
    endActiveSelection,
  } = useCalendarPages({
    mode,
    cursor,
    setCursor,
    desktop,
    selectionActive,
    monthOccurrences,
    viewOccurrences,
  });

  const {
    dropStamp,
    commitMoves,
    removeEvents,
    repeatQueue,
    setRepeatQueue,
    answerRepeat,
    currentRepeat,
  } = useEventActions({
    events,
    calendarsById,
    defaultCalendarId,
    saveEvent,
    saveEvents,
    deleteEvent,
    deleteEvents,
    showToast,
  });

  const {
    activeDraft,
    draftProps,
    pressSlot,
    closeDraft,
    openDraftEditor,
    saveDraft,
    patchDraft,
  } = useCalendarDraft({
    mode,
    cursor,
    desktop,
    defaultEventMinutes,
    defaultCalendarId,
    calendarsById,
    notificationPrefs,
    primaryColor: colors.primary,
    navigation,
    saveEvent,
    deleteEvent,
    showToast,
  });

  // Views left by switching (menu, or a tapped day in Month or Week), so Android back returns to them.
  const viewHistory = useRef<{ mode: ViewMode; cursor: Date }[]>([]);
  const viewNow = useRef({ mode, cursor });
  useLayoutEffect(() => {
    viewNow.current = { mode, cursor };
  });
  // A widget link starts a fresh trail: back from where it landed leaves the app.
  useEffect(() => {
    viewHistory.current = [];
  }, [seenParams]);
  const rememberView = useCallback((next: ViewMode) => {
    const current = viewNow.current;
    if (next === current.mode) return;
    const history = viewHistory.current;
    history.push(current);
    if (history.length > 30) history.shift();
  }, []);
  // Android back closes what is open on the calendar first (selection, the new-event pill), then
  // steps back through the views. Read through a ref so the listener always sees this render.
  const onBack = useRef<() => boolean>(() => false);
  useLayoutEffect(() => {
    onBack.current = () => {
      if (endActiveSelection()) return true;
      // Only a pill on the page on screen; one left on another page is already hidden.
      if (activeDraft) {
        closeDraft();
        return true;
      }
      const previous = viewHistory.current.pop();
      if (!previous) return false;
      stopSliding();
      setDirection(0);
      setMode(previous.mode);
      setCursor(previous.cursor);
      return true;
    };
  });
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => onBack.current());
      return () => sub.remove();
    }, []),
  );

  const changeMode = (m: ViewMode) => {
    stopSliding();
    // Tabs don't pile up: back goes to the view it all started from, then out of the app.
    const history = viewHistory.current;
    if (history[0]?.mode === m) viewHistory.current = [];
    else if (history.length) viewHistory.current = [history[0]!];
    else rememberView(m);
    setDirection(0);
    setMode(m);
  };

  const goToday = () => {
    clearPendingStep();
    const today = startOfDay(new Date());
    setDirection(today < cursor ? -1 : 1);
    setCursor(today);
  };

  /** From the month picker: the current month jumps to today, any other to its 1st. */
  const jumpToMonth = (month: Date) => {
    setMonthPickerOpen(false);
    const target = isSameMonth(month, new Date()) ? startOfDay(new Date()) : startOfMonth(month);
    if (target.getTime() === cursor.getTime()) return;
    setDirection(target < cursor ? -1 : 1);
    setCursor(target);
  };

  const now = new Date();
  const lastShown = mode === 'week' ? addDays(range.start, 6) : shown;
  const firstShown = mode === 'week' ? range.start : shown;
  // The year only when nothing on screen is in this one; two months leave no room for it otherwise.
  const thisYear = firstShown.getFullYear() === now.getFullYear() || lastShown.getFullYear() === now.getFullYear();
  const year = thisYear ? '' : ` ${lastShown.getFullYear()}`;
  const title = isSameMonth(firstShown, lastShown)
    ? `${format(firstShown, year ? 'MMM' : 'MMMM')}${year}`
    : `${format(firstShown, 'MMM')} – ${format(lastShown, 'MMM')}${year}`;
  const showingToday =
    mode === 'day' || mode === 'schedule'
      ? isSameDay(shown, now)
      : mode === 'week'
        ? now >= range.start && now < range.end
        : isSameMonth(shown, now);
  // Hidden calendars no longer show as chips, so the calendars button carries a dot while any are off.
  const hiddenCount =
    calendars.filter((c) => !visibleCalendarIds.includes(c.id)).length +
    (birthdays.length && !visibleCalendarIds.includes(BIRTHDAYS_CALENDAR_ID) ? 1 : 0);

  const defaultStart = (): Date => {
    if (isSameDay(cursor, new Date())) return nextRoundedHour();
    if (mode === 'month' && isSameMonth(cursor, new Date())) return nextRoundedHour();
    return setHours(startOfDay(cursor), 9);
  };
  // No start on today: the composer then takes the next hour, which late at night is already tomorrow's.
  const quickAdd = () => {
    const onToday = isSameDay(cursor, new Date()) || (mode === 'month' && isSameMonth(cursor, new Date()));
    navigation.navigate('QuickAdd', onToday ? undefined : { start: defaultStart().toISOString() });
  };

  // Stable, so pages that didn't change can skip re-rendering (MonthView is memoized).
  const openEvent = useCallback(
    (o: Occurrence) => {
      const birthdayId = birthdayIdOf(o.event);
      if (birthdayId) navigation.navigate('BirthdayEdit', { birthdayId });
      else setPeeked({ occ: o, open: true });
    },
    [navigation],
  );
  const openDay = useCallback(
    (d: Date) => {
      stopSliding();
      rememberView('day');
      setDirection(0);
      setCursor(startOfDay(d));
      setMode('day');
    },
    [rememberView, stopSliding, setDirection],
  );

  const newEventAt = (start: Date) =>
    navigation.navigate('EventEdit', { draft: { startDate: start.toISOString(), endDate: addMinutes(start, defaultEventMinutes).toISOString() } });

  // Desktop keyboard shortcuts, active while the calendar is the screen on top and nothing else is open.
  const shortcut = useRef<(e: KeyboardEvent) => void>(() => undefined);
  const handleKey = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (e.metaKey || e.ctrlKey || e.altKey || !navigation.isFocused()) return;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    if (viewMenuOpen || monthPickerOpen || peeked?.open || activeDraft || repeatQueue || selectionActive) return;
    const key = e.key.toLowerCase();
    const go = (fn: () => void) => {
      e.preventDefault();
      fn();
    };
    if (key === 't') go(goToday);
    else if (key === 'arrowleft' || key === 'j' || key === 'p') go(() => step(-1));
    else if (key === 'arrowright' || key === 'k' || key === 'n') go(() => step(1));
    else if (key === 'd') go(() => changeMode('day'));
    else if (key === 'w') go(() => changeMode('week'));
    else if (key === 'm') go(() => changeMode('month'));
    else if (key === 's') go(() => changeMode('schedule'));
    else if (key === 'c') go(() => newEventAt(defaultStart()));
    else if (key === 'q') go(quickAdd);
    else if (key === '/' || key === 'f') go(() => navigation.navigate('HiddenEvents', { search: true }));
  };
  useLayoutEffect(() => {
    shortcut.current = handleKey;
  });
  useEffect(() => {
    if (!desktop) return;
    const onKey = (e: KeyboardEvent) => shortcut.current(e);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [desktop]);

  const jumpTo = (d: Date) => {
    clearPendingStep();
    const target = startOfDay(d);
    if (target.getTime() === cursor.getTime()) return;
    setDirection(target < cursor ? -1 : 1);
    setCursor(target);
  };
  // The same functions on every render, so the bars around the calendar don't redraw with it.
  const onChangeMode = useStable(changeMode);
  const onAdd = useStable(quickAdd);
  const onPickDay = useStable(jumpTo);
  const weekEnd = addDays(range.start, 6);
  const roomyToolbar = useWindowDimensions().width >= 1500;
  const desktopTitle =
    mode === 'day'
      ? format(shown, roomyToolbar ? 'EEEE, MMMM d, yyyy' : 'EEE, MMM d, yyyy')
      : mode === 'week'
        ? `${format(range.start, 'MMM d')} – ${format(weekEnd, range.start.getMonth() === weekEnd.getMonth() ? 'd, yyyy' : 'MMM d, yyyy')}`
        : format(shown, 'MMMM yyyy');

  const todayKey = dayKey(now);
  const renderPage = (view: PagedMode, page: Page) => {
    const active = page.offset === 0;
    const setRef = refForPage(`${view}:${page.slot}`);
    const onScrollY = active ? recordScrollY : undefined;
    if (view === 'month') {
      return <MonthView today={todayKey} month={page.cursor} occurrences={page.occurrences} onPressDay={openDay} />;
    }
    if (view === 'week') {
      return (
        <WeekView
          ref={setRef}
          today={todayKey}
          pageWidth={pageWidth}
          active={active}
          onScrollY={onScrollY}
          weekStart={page.range.start}
          occurrences={page.occurrences}
          onPressEvent={openEvent}
          onPressSlot={pressSlot}
          onPressDay={openDay}
          onToggleFold={toggleFold}
          draft={active && view === mode ? draftProps : null}
          onCommitMoves={commitMoves}
          onDeleteEvents={removeEvents}
          onSelectionModeChange={active ? setSelectionActive : undefined}
        />
      );
    }
    return (
      <DayView
        ref={setRef}
        today={todayKey}
        pageWidth={pageWidth}
        active={active}
        onScrollY={onScrollY}
        date={page.cursor}
        occurrences={page.occurrences}
        onPressEvent={openEvent}
        onPressSlot={pressSlot}
        onToggleFold={toggleFold}
        draft={active && view === mode ? draftProps : null}
        onCommitMoves={commitMoves}
        onDeleteEvents={removeEvents}
        onSelectionModeChange={active ? setSelectionActive : undefined}
      />
    );
  };

  return (
    <View style={[styles.container, desktop && styles.containerDesktop, { paddingTop: insets.top }]}>
      {desktop ? (
        <WebSidebar
          cursor={cursor}
          onSelectDay={jumpTo}
          onNewEvent={() => newEventAt(defaultStart())}
          onOpenSettings={() => navigation.navigate('Settings')}
          onOpenStamps={() => navigation.navigate('Templates')}
          onManageCalendars={() => navigation.navigate('Calendars')}
        />
      ) : null}
      <View
        style={styles.main}
        importantForAccessibility={viewMenuOpen || peeked?.open ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={viewMenuOpen || !!peeked?.open}
      >
      {desktop ? (
        <View style={styles.toolbar}>
          <View style={styles.toolbarLeft}>
          <Pressable
            onPress={goToday}
            disabled={showingToday}
            style={({ hovered }: PressableStateCallbackType & { hovered?: boolean }) => [styles.todayButton, hovered && !showingToday && styles.todayButtonHover]}
            accessibilityLabel="Go to today"
          >
            <Text style={[styles.todayButtonText, showingToday && styles.todayTextOn]}>Today</Text>
          </Pressable>
          <View style={styles.toolbarNav}>
            <IconButton icon="chevron-left" onPress={() => step(-1)} accessibilityLabel="Previous" />
            <IconButton icon="chevron-right" onPress={() => step(1)} accessibilityLabel="Next" />
          </View>
          <Pressable ref={monthTitleRef} onPress={openMonthPicker} accessibilityLabel={`${desktopTitle}. Choose a month`} style={styles.toolbarTitleButton}>
            <Text style={[styles.toolbarTitle, !roomyToolbar && desktopTitle.length > 15 && styles.toolbarTitleLong]} numberOfLines={1}>
              {desktopTitle}
            </Text>
            <Icon name="chevron-down" size={18} color={colors.textFaint} strokeWidth={2.5} />
          </Pressable>
          </View>
          <View style={styles.toolbarRight}>
          <InboxButton onPress={() => navigation.navigate('Inbox')} />
          <IconButton icon="search" onPress={() => navigation.navigate('HiddenEvents', { search: true })} accessibilityLabel="Search events (/)" />
          <Pressable
            onPress={quickAdd}
            style={({ hovered }: PressableStateCallbackType & { hovered?: boolean }) => [styles.quickAdd, hovered && styles.quickAddHover]}
            accessibilityLabel="Quick add with natural language"
          >
            <Icon name="zap" size={16} color={colors.accentText} />
            <Text style={styles.quickAddText} numberOfLines={1}>
              Quick add…
            </Text>
            <Text style={styles.quickAddKey}>Q</Text>
          </Pressable>
          <View style={styles.viewSwitch}>
            <Segmented<ViewMode> options={[...VIEW_OPTIONS].reverse().map((o) => ({ value: o.value, label: o.label }))} value={mode} onChange={changeMode} />
          </View>
          </View>
        </View>
      ) : (
        <View>
          <View style={styles.header}>
            <Pressable
              onPress={() => setMonthPickerOpen(true)}
              style={({ pressed }) => [styles.titleButton, pressed && styles.titlePressed]}
              accessibilityRole="button"
              accessibilityLabel={`${mode === 'month' ? title : format(shown, 'EEEE, MMMM d')}. Choose a month`}
              // Swiping belongs to the screen reader when one is on, so these are how it moves through time.
              accessibilityActions={[
                { name: 'next', label: `Next ${PERIOD[mode]}` },
                { name: 'previous', label: `Previous ${PERIOD[mode]}` },
              ]}
              onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'next' ? 1 : -1)}
            >
              <CappedText style={styles.title} numberOfLines={1} maxFontSizeMultiplier={1.25} adjustsFontSizeToFit minimumFontScale={0.7}>
                {title}
              </CappedText>
              <Icon name="chevron-down" size={20} color={colors.textMuted} />
            </Pressable>
            <Pressable
              onPress={goToday}
              disabled={showingToday}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityState={{ disabled: showingToday }}
              accessibilityLabel="Go to today"
              style={({ pressed }) => [styles.todayTarget, pressed && styles.titlePressed]}
            >
              <View key={showingToday ? 'here' : 'away'} style={[styles.todayIcon, !showingToday && styles.todayIconAway]}>
                <CappedText style={[styles.todayNumber, !showingToday && styles.todayNumberAway]} maxFontSizeMultiplier={1}>
                  {now.getDate()}
                </CappedText>
              </View>
            </Pressable>
            <InboxButton onPress={() => navigation.navigate('Inbox')} />
            <IconButton icon="search" onPress={() => navigation.navigate('HiddenEvents', { search: true })} accessibilityLabel="Search events" />
            <View>
              <IconButton
                icon="layers"
                onPress={() => setViewMenuOpen(true)}
                accessibilityLabel={hiddenCount ? `Calendars, ${hiddenCount} hidden` : 'Calendars'}
              />
              {hiddenCount ? <View style={styles.hiddenDot} pointerEvents="none" /> : null}
            </View>
            <IconButton icon="settings" onPress={() => navigation.navigate('Settings')} accessibilityLabel="Settings" />
          </View>
          {mode === 'day' || mode === 'schedule' ? (
            <WeekStrip day={cursor} today={todayKey} getOccurrences={getOccurrences} onSelect={onPickDay} />
          ) : null}
        </View>
      )}

      <Animated.View style={[styles.body, desktop && styles.bodyDesktop, bodyMotion]} {...swipeResponder.panHandlers}>
        <View style={styles.flex} onLayout={(e) => setPageWidth(e.nativeEvent.layout.width)}>
          {/* The same tree before and after the width is known, so the first page isn't mounted twice. */}
          {layers.map((layer) => (
            <Activity key={layer.view} mode={layer.view === mode ? 'visible' : 'hidden'}>
              <ViewLayer view={layer.view} visible={layer.view === mode} rest={rest} pages={layer.pages} pan={pan} width={pageWidth} renderPage={renderPage} />
            </Activity>
          ))}
          {mode === 'schedule' ? (
            <ScheduleView start={cursor} getOccurrences={viewOccurrences} onPressEvent={openEvent} onPressDay={openDay} onToggleFold={toggleFold} />
          ) : null}
        </View>
      </Animated.View>

      {activeDraft && !desktop ? (
        <View style={[styles.bottomBar, { paddingBottom: insets.bottom + 12 }]}>
          <View style={[styles.draftBar, shadow]}>
            <View style={styles.draftTop}>
              <View style={styles.flex}>
                <Text style={styles.draftDay}>{format(activeDraft.start, 'EEE, MMM d')}</Text>
                <Text style={styles.draftTime}>
                  {formatTime(activeDraft.start)} – {formatTime(activeDraft.end)} · {formatDuration(differenceInMinutes(activeDraft.end, activeDraft.start))}
                </Text>
              </View>
              <Button small variant="ghost" title="Cancel" onPress={closeDraft} />
              <Button small title="Add details" onPress={openDraftEditor} />
            </View>
            {templates.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.stampChips}>
                {templates.map((t) => {
                  const color = t.color ?? calendarsById[t.calendarId]?.color ?? colors.primary;
                  return (
                    <Pressable
                      key={t.id}
                      style={({ pressed }) => [styles.stampChip, pressed && { backgroundColor: colors.surfaceAlt }]}
                      onPress={() => {
                        closeDraft();
                        dropStamp(t, activeDraft.start);
                      }}
                      onLongPress={() => void confirmDeleteStamp(t, deleteTemplate)}
                      delayLongPress={400}
                      accessibilityLabel={`Add ${t.name} here`}
                      accessibilityHint="Long-press to delete this stamp"
                    >
                      <EventGlyph value={t.emoji} fallback="event" size={15} color={deepText(color)} />
                      <Text style={styles.stampChipText} numberOfLines={1}>
                        {t.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}
          </View>
        </View>
      ) : null}
      {!selectionActive && !desktop && !activeDraft ? (
        <BottomNav mode={mode} onChangeMode={onChangeMode} onAdd={onAdd} />
      ) : null}
      </View>

      <RepeatDeleteSheet
        item={currentRepeat}
        color={currentRepeat ? getEffectiveColor(currentRepeat.event) : colors.accentText}
        position={(repeatQueue?.choices.length ?? 0) + 1}
        total={repeatQueue?.repeating.length ?? 0}
        onChoose={answerRepeat}
        onCancel={() => setRepeatQueue(null)}
      />

      <ViewMenu
        visible={viewMenuOpen}
        onClose={() => setViewMenuOpen(false)}
        onManageCalendars={() => navigation.navigate('Calendars')}
      />

      <EventPeek
        visible={!!peeked?.open}
        occ={peeked?.occ ?? null}
        calendar={peeked ? calendarsById[peeked.occ.event.calendarId] : undefined}
        allDayTime={notificationPrefs.allDayTime}
        onClose={closePeek}
        onEdit={() => {
          if (!peeked) return;
          closePeek();
          navigation.navigate('EventEdit', { eventId: peeked.occ.event.id, occurrenceStart: peeked.occ.start.toISOString() });
        }}
        onShare={() => {
          if (peeked) void shareEvent(peeked.occ.event, calendarsById, notificationPrefs.allDayTime);
        }}
        onDelete={() => {
          if (!peeked) return;
          closePeek();
          removeEvents([{ eventId: peeked.occ.event.id, occurrenceStart: peeked.occ.start }]);
        }}
      />

      <MonthYearSheet visible={monthPickerOpen} onClose={() => setMonthPickerOpen(false)} value={cursor} onSelect={jumpToMonth} anchor={monthAnchor} />

      <WelcomeSheet visible={welcomeOpen} onClose={closeWelcome} />

      {activeDraft && desktop ? (
        <QuickCreatePanel
          start={activeDraft.start}
          end={activeDraft.end}
          values={activeDraft}
          calendars={calendars}
          anchor={activeDraft.anchor}
          onChange={patchDraft}
          onSave={saveDraft}
          onMoreOptions={openDraftEditor}
          onClose={closeDraft}
        />
      ) : null}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surface },
  containerDesktop: { flexDirection: 'row' },
  main: { flex: 1, minWidth: 0 },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.xl, paddingVertical: 12, minHeight: 68 },
  toolbarLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexGrow: 1, flexShrink: 1, flexBasis: 370 },
  toolbarRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  toolbarNav: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  toolbarTitleButton: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, minWidth: 200 },
  toolbarTitle: { flexShrink: 1, fontFamily: fonts.displayBold, fontSize: 26, color: colors.text, letterSpacing: -0.6 },
  toolbarTitleLong: { fontSize: 20, letterSpacing: -0.4 },
  todayButton: { height: 36, paddingHorizontal: 16, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border },
  todayButtonHover: { backgroundColor: colors.surfaceAlt },
  todayButtonText: { fontSize: 14, fontWeight: '700', color: colors.text },
  quickAdd: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 36, width: 156, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  quickAddHover: { backgroundColor: colors.surfaceAlt },
  quickAddText: { flex: 1, fontSize: 14, color: colors.textMuted },
  quickAddKey: { fontSize: 11, fontWeight: '700', color: colors.textFaint },
  viewSwitch: { width: 304 },
  bodyDesktop: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  header: { flexDirection: 'row', alignItems: 'center', height: 56, paddingLeft: spacing.lg, paddingRight: 8, gap: 2 },
  titleButton: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4, height: 44 },
  titlePressed: { opacity: 0.6 },
  title: { flexShrink: 1, fontFamily: fonts.display, fontSize: 25, color: colors.text },
  todayTarget: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  todayIcon: { width: 25, height: 25, borderRadius: 7, borderWidth: 2, borderColor: colors.text, alignItems: 'center', justifyContent: 'center' },
  todayIconAway: { backgroundColor: colors.primary, borderColor: colors.primary },
  todayNumber: { fontSize: 12, lineHeight: 15, fontFamily: fonts.display, color: colors.text, includeFontPadding: false },
  todayNumberAway: { color: colors.onPrimary },
  todayTextOn: { color: colors.textFaint },
  hiddenDot: { position: 'absolute', top: 5, right: 4, width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accentText, borderWidth: 2, borderColor: colors.surface },
  body: { flex: 1, overflow: 'hidden', backgroundColor: colors.surface },
  bottomBar: { paddingHorizontal: spacing.md, paddingTop: 10, backgroundColor: colors.surface },
  flex: { flex: 1 },
  draftBar: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, gap: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  draftTop: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  draftDay: { fontSize: 18, fontFamily: fonts.display, color: colors.text },
  draftTime: { fontSize: 14, color: colors.textMuted, marginTop: 1 },
  stampChips: { gap: 6 },
  stampChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  stampChipText: { fontSize: 13, fontWeight: '600', color: colors.text, maxWidth: 140 },
}));
