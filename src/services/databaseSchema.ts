import * as SQLite from 'expo-sqlite';
import type { PauseWindow } from '../models/PauseWindow';
import type { SyncKind } from '../models/Sync';

export const db = SQLite.openDatabaseSync('calendar.db');
const SCHEMA_VERSION = 10;

export type Row = Record<string, any>;

export const parseJson = <T>(value: unknown, fallback: T): T => {
  if (typeof value !== 'string' || !value) return fallback;
  // Most events have no tags, reminders or skipped dates; reading them is most of the parsing at launch.
  if (value === '[]' && Array.isArray(fallback) && !fallback.length) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
};

export const orNull = (v?: string | null): string | null => (v ? v : null);
export const orUndef = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

export function initDatabase(): void {
  db.execSync('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
  const version = db.getFirstSync<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0;
  if (version >= SCHEMA_VERSION) return;

  db.withTransactionSync(() => {
    if (version < 1) {
      db.execSync(`
        CREATE TABLE IF NOT EXISTS calendars (
          id TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL,
          color TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS events (
          id TEXT PRIMARY KEY NOT NULL,
          title TEXT NOT NULL,
          description TEXT,
          startDate TEXT NOT NULL,
          endDate TEXT NOT NULL,
          isAllDay INTEGER NOT NULL DEFAULT 0,
          location TEXT,
          calendarId TEXT NOT NULL REFERENCES calendars(id),
          color TEXT,
          recurrenceRule TEXT,
          reminders TEXT,
          emoji TEXT,
          tags TEXT
        );
        CREATE TABLE IF NOT EXISTS pause_windows (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          eventId TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
          startDate TEXT NOT NULL,
          endDate TEXT NOT NULL
        );
      `);
    }
    if (version < 2) {
      db.execSync(`
        ALTER TABLE calendars ADD COLUMN sortOrder INTEGER NOT NULL DEFAULT 0;
        CREATE TABLE IF NOT EXISTS calendar_pause_windows (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          calendarId TEXT NOT NULL REFERENCES calendars(id) ON DELETE CASCADE,
          startDate TEXT NOT NULL,
          endDate TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS templates (
          id TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL,
          title TEXT NOT NULL,
          description TEXT,
          emoji TEXT,
          durationMinutes INTEGER NOT NULL,
          isAllDay INTEGER NOT NULL DEFAULT 0,
          location TEXT,
          calendarId TEXT REFERENCES calendars(id) ON DELETE SET NULL,
          color TEXT,
          reminders TEXT,
          tags TEXT,
          sortOrder INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS app_settings (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_events_calendar ON events(calendarId);
        CREATE INDEX IF NOT EXISTS idx_pause_windows_event ON pause_windows(eventId);
        CREATE INDEX IF NOT EXISTS idx_calendar_pause_windows ON calendar_pause_windows(calendarId);
      `);
    }
    if (version < 3) {
      db.execSync(`ALTER TABLE calendars ADD COLUMN defaults TEXT;`);
    }
    if (version < 4) {
      db.execSync(`ALTER TABLE events ADD COLUMN floating INTEGER NOT NULL DEFAULT 0;`);
    }
    if (version < 5) {
      db.execSync(`ALTER TABLE events ADD COLUMN skippedDates TEXT;`);
    }
    if (version < 6) {
      db.execSync(`ALTER TABLE events ADD COLUMN timeZone TEXT;`);
    }
    if (version < 7) {
      // Sync groundwork: when each record last changed (0 for rows from before this version) and
      // tombstones for deleted ones, so another copy can tell which side is newer (see models/Sync).
      db.execSync(`
        ALTER TABLE calendars ADD COLUMN updatedAt INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE events ADD COLUMN updatedAt INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE templates ADD COLUMN updatedAt INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE app_settings ADD COLUMN updatedAt INTEGER NOT NULL DEFAULT 0;
        CREATE TABLE IF NOT EXISTS tombstones (
          kind TEXT NOT NULL,
          id TEXT NOT NULL,
          deletedAt INTEGER NOT NULL,
          PRIMARY KEY (kind, id)
        );
        CREATE INDEX IF NOT EXISTS idx_calendars_updated ON calendars(updatedAt);
        CREATE INDEX IF NOT EXISTS idx_events_updated ON events(updatedAt);
        CREATE INDEX IF NOT EXISTS idx_templates_updated ON templates(updatedAt);
        CREATE INDEX IF NOT EXISTS idx_tombstones_deleted ON tombstones(deletedAt);
      `);
    }
    if (version < 8) {
      db.execSync(`
        ALTER TABLE events ADD COLUMN alarms TEXT;
        ALTER TABLE events ADD COLUMN alarmsInQuiet INTEGER NOT NULL DEFAULT 0;
      `);
    }
    if (version < 9) {
      db.execSync(`
        ALTER TABLE calendars ADD COLUMN fold TEXT;
        ALTER TABLE events ADD COLUMN alwaysShow INTEGER NOT NULL DEFAULT 0;
      `);
    }
    if (version < 10) {
      db.execSync(`ALTER TABLE calendars ADD COLUMN subscription TEXT;`);
    }
    db.execSync(`PRAGMA user_version = ${SCHEMA_VERSION};`);
  });
}

export const TABLES: Record<SyncKind, string> = { calendar: 'calendars', event: 'events', template: 'templates' };

let lastStamp = 0;

/**
 * The change time for a local edit: wall-clock ms, but always above any stamp already seen (here or
 * from another device), so an edit made after receiving a change counts as newer even if clocks differ.
 */
export function stampNow(): number {
  if (!lastStamp) {
    lastStamp =
      db.getFirstSync<Row>(
        `SELECT MAX(m) AS m FROM (
           SELECT MAX(updatedAt) AS m FROM calendars UNION ALL SELECT MAX(updatedAt) FROM events
           UNION ALL SELECT MAX(updatedAt) FROM templates UNION ALL SELECT MAX(updatedAt) FROM app_settings
           UNION ALL SELECT MAX(deletedAt) FROM tombstones)`,
      )?.m ?? 0;
  }
  lastStamp = Math.max(Date.now(), lastStamp + 1);
  return lastStamp;
}

export function observeStamp(at: number): void {
  if (!lastStamp) stampNow();
  lastStamp = Math.max(lastStamp, at);
}

const UPSERT_TOMBSTONE = 'ON CONFLICT(kind, id) DO UPDATE SET deletedAt = MAX(deletedAt, excluded.deletedAt)';

export function bury(kind: SyncKind, id: string, at: number): void {
  db.runSync(`INSERT INTO tombstones (kind, id, deletedAt) VALUES (?, ?, ?) ${UPSERT_TOMBSTONE}`, [kind, id, at]);
}

/** Tombstones every row of `kind` matching `where`; call it before deleting them. */
export function buryWhere(kind: SyncKind, where: string, params: SQLite.SQLiteBindValue[], at: number): void {
  db.runSync(
    `INSERT INTO tombstones (kind, id, deletedAt) SELECT ?, id, ? FROM ${TABLES[kind]} WHERE ${where} ${UPSERT_TOMBSTONE}`,
    [kind, at, ...params],
  );
}

export function unbury(kind: SyncKind, id: string): void {
  db.runSync('DELETE FROM tombstones WHERE kind = ? AND id = ?', [kind, id]);
}

export function groupPauseWindows(rows: Row[], key: string): Map<string, PauseWindow[]> {
  const map = new Map<string, PauseWindow[]>();
  for (const r of rows) {
    const list = map.get(r[key]) ?? [];
    list.push({ startDate: r.startDate, endDate: r.endDate });
    map.set(r[key], list);
  }
  return map;
}
