import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url)).slice(0, -1);
const require = createRequire(`${root}/package.json`);
const ts = require('typescript');
const { addDays, startOfDay, endOfDay, addMinutes } = require('date-fns');
const mod = (p) => import(pathToFileURL(`${root}/${p}`).href);
const { expandEvent } = await mod('src/services/occurrences.ts');
const { atMinutes, parseTimestamp } = await mod('src/utils/dates.ts');
const { parseICS, toICS } = await mod('src/services/ical.ts');
const { Store } = await mod('server/src/store.ts');
const { CalendarAgent } = await mod('server/src/agent.ts');
const calendar = { id: 'c', name: 'Personal', color: '#123456', sortOrder: 0, pauseWindows: [] };
const event = (patch = {}) => ({ id: 'e', title: 'Event', startDate: '2026-03-01T00:00:00.000', endDate: '2026-03-01T23:59:59.999', isAllDay: true, floating: true, calendarId: 'c', recurrenceRule: 'FREQ=DAILY;COUNT=40', pauseWindows: [], skippedDates: [], reminders: [], tags: [], ...patch });
const findings = [];
function found(name, evidence) { findings.push({ name, evidence }); console.log(`PASS regression ${findings.length}: ${JSON.stringify(evidence)}`); }

process.env.TZ = 'Europe/Berlin';
const dst = expandEvent(event(), calendar, new Date(2026, 2, 29), new Date(2026, 2, 30));
const transition = dst.find((o) => o.start.getDate() === 29);
assert.equal(transition.end.getDate(), 29);
found('Recurring all-day event spills into next date at DST', { start: transition.start.toString(), end: transition.end.toString() });

const tapped = atMinutes(new Date(2026, 2, 29), 9 * 60);
assert.equal(tapped.getHours(), 9);
found('Time-grid 09:00 tap becomes 10:00 on DST day', tapped.toString());

const store = new Store(':memory:');
const agent = new CalendarAgent(store);
store.write([{ kind: 'calendar', id: calendar.id, record: calendar }], 'test', 'seed');
const created = agent.createEvent({ title: 'Five sessions', start: '2026-11-01T09:00', calendar: 'c', repeat: 'FREQ=DAILY;COUNT=5' });
agent.updateEvent({ eventId: created.created.eventId, occurrenceDate: '2026-11-03', scope: 'following', title: 'Renamed sessions' });
const count = agent.findEvents({ from: '2026-11-01', to: '2026-11-15', limit: 100 });
assert.equal(count.total, 5);
found('Updating following removes COUNT', { expectedTotal: 5, actualTotal: count.total });

const utc = parseICS('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:utc-series\r\nSUMMARY:UTC series\r\nDTSTART:20260301T090000Z\r\nDTEND:20260301T100000Z\r\nRRULE:FREQ=DAILY;COUNT=40\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n', 540).events[0];
const utcExpanded = expandEvent(utc, calendar, new Date('2026-03-30T00:00:00Z'), new Date('2026-03-31T00:00:00Z'));
assert.equal(utcExpanded[0].start.toISOString(), '2026-03-30T09:00:00.000Z');
found('UTC ICS series changes its UTC hour after DST', { importedTimeZone: utc.timeZone, expected: '2026-03-30T09:00:00.000Z', actual: utcExpanded[0].start.toISOString() });

const rdate = parseICS('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:rdate-series\r\nSUMMARY:Extra date\r\nDTSTART:20261101T090000\r\nDTEND:20261101T100000\r\nRDATE:20261103T090000,20261105T090000\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n', 540);
const rdateCount = rdate.events.flatMap((e) => expandEvent(e, calendar, new Date(2026,10,1), new Date(2026,10,10))).length;
assert.equal(rdateCount, 3);
found('ICS RDATE additional occurrences are dropped', { expected: 3, actual: rdateCount, skipped: rdate.skipped });

function loadCommonJs(relative, dependencies = {}, globals = {}) {
  const source = ts.transpileModule(readFileSync(`${root}/${relative}`, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  const resolveLocal = (name) => {
    if (name in dependencies) return dependencies[name];
    if (name === './syncEqual') return loadCommonJs('src/services/syncEqual.ts', dependencies, globals);
    if (name === './databaseSchema') return loadCommonJs('src/services/databaseSchema.ts', dependencies, globals);
    return require(name);
  };
  vm.runInNewContext(source, { exports, require: resolveLocal, console, Date, URL, Buffer, setTimeout, clearTimeout, AbortController, ...globals }, { filename: relative });
  return exports;
}
const storage = new Map();
const db = loadCommonJs('src/services/database.web.ts', {}, { window: { localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) } } });
db.saveCalendar(calendar);
const bulkSource = readFileSync(`${root}/src/screens/calendar/useEventActions.ts`, 'utf8').replace(/\r\n/g, '\n');
const start = bulkSource.indexOf('(plain: Event[], repeating: RepeatItem[], choices: RepeatDeleteChoice[]) => {');
const stop = bulkSource.indexOf('\n    },\n    [deleteEvents, saveEvents, showToast]', start);
assert(start > 0 && stop > start);
const fnTs = `const apply = ${bulkSource.slice(start, stop + 6).replace(/,$/, '')};`;
const fnJs = ts.transpileModule(fnTs, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const recurring = event({ isAllDay: false, floating: false, startDate: '2026-11-01T09:00:00Z', endDate: '2026-11-01T10:00:00Z', recurrenceRule: 'FREQ=DAILY;COUNT=5' });
db.saveEvent(recurring);
const { occurrenceDayKey } = await mod('src/services/eventTimes.ts');
const { parseDayKey, dayKey } = await mod('src/utils/dates.ts');
const { endRuleBefore } = await mod('src/utils/recurrence.ts');
vm.runInNewContext(`${fnJs}\napply([], [{event, day: new Date(2026,10,2)}, {event, day: new Date(2026,10,3)}], ['this','this']);`, { event: recurring, Date, Map, Set, occurrenceDayKey, parseTimestamp, parseDayKey, dayKey, endRuleBefore, saveEvents: db.saveEvents, deleteEvents: db.deleteEvents, showToast: () => {} });
const after = db.loadEvents().filter((e) => e.id === 'e');
const bulkCount = after.flatMap((e) => expandEvent(e, calendar, new Date(2026,10,1), new Date(2026,10,7))).length;
assert.equal(bulkCount, 3);
found('Web bulk deletion duplicates series instead of merging skips', { skippedDates: after.map((e) => e.skippedDates), expectedOccurrences: 3, actualOccurrences: bulkCount });

const { DatabaseSync } = require('node:sqlite');
const sqlite = new DatabaseSync(':memory:');
const nativeDb = loadCommonJs('src/services/database.ts', {'expo-sqlite': {openDatabaseSync: () => ({
  execSync: (sql) => sqlite.exec(sql),
  runSync: (sql, params=[]) => sqlite.prepare(sql).run(...params),
  getFirstSync: (sql, params=[]) => sqlite.prepare(sql).get(...params),
  getAllSync: (sql, params=[]) => sqlite.prepare(sql).all(...params),
  withTransactionSync: (fn) => { sqlite.exec('BEGIN'); try { fn(); sqlite.exec('COMMIT'); } catch (e) { sqlite.exec('ROLLBACK'); throw e; } },
})}});
nativeDb.initDatabase(); nativeDb.saveCalendar(calendar); nativeDb.saveEvent(recurring);
vm.runInNewContext(`${fnJs}\napply([], [{event, day: new Date(2026,10,2)}, {event, day: new Date(2026,10,3)}], ['this','this']);`, { event: recurring, Date, Map, Set, occurrenceDayKey, parseTimestamp, parseDayKey, dayKey, endRuleBefore, saveEvents: nativeDb.saveEvents, deleteEvents: nativeDb.deleteEvents, showToast: () => {} });
assert.deepEqual([...nativeDb.loadEvents()[0].skippedDates], ['2026-11-02', '2026-11-03']);
found('Native bulk delete loses first skipped date', nativeDb.loadEvents()[0].skippedDates);

const permissionStub = { remindersSupported: false };
const notifications = loadCommonJs('src/services/notifications.ts', { '../../modules/opencal-notifications': permissionStub, '../utils/dates': await mod('src/utils/dates.ts'), '../utils/format': await mod('src/utils/format.ts'), './focus': await mod('src/services/focus.ts'), './occurrences': await mod('src/services/occurrences.ts') });
const prefs = { enabled: true, mutedCalendarIds: [], horizonDays: 30, focusWindows: [], allDayTime: 540, sound: true };
const dayEvent = event({ recurrenceRule: undefined, startDate: '2026-03-29T00:00:00.000', endDate: '2026-03-29T23:59:59.999', reminders: [0] });
const reminder = notifications.planReminders([dayEvent], {c:calendar}, prefs, new Date(2026,2,28,12));
assert.equal(reminder[0].date.getHours(), 9);
found('All-day reminder configured 09:00 fires 10:00 on DST day', reminder[0].date.toString());

// Exercise main.ts's actual request handler with in-memory storage and a response recorder.
let handler;
class MemoryStore extends Store { constructor() { super(':memory:'); } }
loadCommonJs('server/src/main.ts', {
  'node:fs': { mkdirSync: () => {} },
  'node:http': { createServer: (fn) => { handler = fn; return { listen: () => {}, close: () => {}, closeAllConnections: () => {} }; } },
  './agent.ts': { CalendarAgent },
  './mcp.ts': await mod('server/src/mcp.ts'),
  './store.ts': { ...await mod('server/src/store.ts'), Store: MemoryStore },
}, { process: { env: { OPENCAL_API_KEY: 'test-key-only-for-local-review' }, on: () => {}, exit: () => { throw Error('unexpected exit'); } } });
const preflight = await new Promise((resolve) => {
  const res = { status: null, headers: {}, setHeader(k,v) { this.headers[k]=v; }, writeHead(status, headers) { this.status = status; Object.assign(this.headers,headers); return this; }, end(body) { resolve({ status: this.status, headers: this.headers, body }); } };
  handler({ method: 'OPTIONS', url: '/api/sync', headers: { origin: 'http://localhost:8081', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,content-type' } }, res);
});
assert.equal(preflight.status, 204);
assert.equal(preflight.headers['Access-Control-Allow-Origin'], 'http://localhost:8081');
assert.match(preflight.headers['Access-Control-Allow-Headers'], /Authorization/);
found('Web sync preflight is rejected and lacks CORS headers', preflight);

const withDefaults = { ...calendar, id: 'defaults', name: 'Defaults', defaults: { recurrenceRule: 'FREQ=DAILY;COUNT=3', reminders: [5] } };
store.write([{ kind: 'calendar', id: withDefaults.id, record: withDefaults }], 'test', 'calendar defaults');
const defaultEvent = agent.createEvent({ title: 'Use defaults', start: '2026-11-01T09:00', calendar: 'defaults' }).created;
assert.equal(defaultEvent.repeat, 'FREQ=DAILY;COUNT=3');
found('Agent-created events omit calendar default repeat', { expectedRepeat: withDefaults.defaults.recurrenceRule, actualRepeat: defaultEvent.repeat ?? null, inheritedReminders: defaultEvent.reminders });

// A shared timestamp must have one deterministic winner, but server/client currently keep opposite versions.
const tieStore = new Store(':memory:');
const tieEvent = { ...recurring, id: 'tie', title: 'Server version' };
const empty = () => ({ calendars: [], events: [], templates: [], settings: [], deletions: [] });
tieStore.push({ ...empty(), calendars: [{record:calendar,updatedAt:100}], events: [{record:tieEvent,updatedAt:200}] });
db.applyChanges({ ...empty(), events: [{record:{...tieEvent,title:'Client version'},updatedAt:200}] });
tieStore.push(db.getChangesSince(-1));
db.applyChanges(tieStore.pull(0));
const clientTie = db.loadEvents().find((e)=>e.id==='tie');
assert.equal(clientTie.title, 'Server version');
assert.equal(tieStore.get('event','tie').title, 'Server version');
found('Equal-stamped conflicting edits never converge', {client:clientTie.title,server:tieStore.get('event','tie').title});

const connectStorage = new Map();
const connectDb = loadCommonJs('src/services/database.web.ts', {}, { window: { localStorage: { getItem: (k) => connectStorage.get(k) ?? null, setItem: (k,v) => connectStorage.set(k,v) } } });
connectDb.saveCalendar({...calendar,id:'custom-empty',name:'My custom empty calendar'});
const remote = new Store(':memory:');
remote.write([{kind:'calendar',id:'server-calendar',record:{...calendar,id:'server-calendar',name:'Remote'}}], 'test','seed remote');
const sync = loadCommonJs('src/services/sync.ts', {'./database':connectDb}, {fetch: async (url, options) => {
  if(url.endsWith('/api/health')) return {json:async()=>({app:'opencal',serverId:remote.serverId})};
  const body=JSON.parse(options.body);
  remote.push(body.changes);
  const cursor=body.serverId===remote.serverId?body.cursor:0;
  return {ok:true,status:200,json:async()=>({serverId:remote.serverId,cursor:remote.cursor,changes:remote.pull(cursor)})};
}});
await sync.connect({url:'https://review.example',apiKey:'fixture-only'});
assert(connectDb.loadCalendars().some((c)=>c.id==='custom-empty'));
found('Connecting event-free device deletes custom empty calendars', {remaining:connectDb.loadCalendars().map((c)=>c.name), tombstones:connectDb.getChangesSince(-1).deletions});

const rejected = parseICS('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:secondly\r\nDTSTART:20260101T090000\r\nRRULE:FREQ=SECONDLY\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n',540);
assert.equal(rejected.events.length,0); assert.equal(rejected.skipped,1);
// Replaying the server winner must not trigger another reload on either platform.
assert.equal(db.applyChanges(tieStore.pull(0)), 0);
nativeDb.applyChanges(tieStore.pull(0));
assert.equal(nativeDb.loadEvents(['tie'])[0].title, 'Server version');
assert.equal(nativeDb.applyChanges(tieStore.pull(0)), 0);
// A counted series splits correctly west of UTC too, including excluded positions.
process.env.TZ = 'America/New_York';
const west = agent.createEvent({ title:'West', start:'2026-11-01T09:00', calendar:'c', repeat:'FREQ=DAILY;COUNT=5' }).created;
agent.updateEvent({eventId:west.eventId,occurrenceDate:'2026-11-03',scope:'following',title:'West changed'});
assert.equal(agent.findEvents({from:'2026-11-01',to:'2026-11-15',query:'West'}).total,5);
const foldedGrid = atMinutes(new Date(2026,10,1),540);
assert.equal(foldedGrid.getHours(),9);
const combined = parseICS('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:combined\r\nDTSTART:20261101T090000\r\nRRULE:FREQ=DAILY;COUNT=3\r\nRDATE:20261102T090000,20261105T090000\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n',540);
assert.equal(combined.events.length,2);
// Prompt dismissal is explicit; a repeated tap must not answer the next queued prompt.
const prompts = await mod('src/utils/confirm.ts');
const confirmOne = prompts.confirmAsync('Delete?', 'Fixture', 'Delete', true);
const firstPrompt = prompts.getPrompt();
prompts.notify('Notice', 'Second queued prompt');
prompts.answerPrompt(firstPrompt.id, false);
assert.equal(await confirmOne, false);
const notice = prompts.getPrompt();
prompts.answerPrompt(firstPrompt.id, true);
assert.equal(prompts.getPrompt().id, notice.id);
prompts.answerPrompt(notice.id, true);
assert.equal(prompts.getPrompt(), null);

// Execute the editor's actual deletion handler for each scope and repeated presses.
const editorSource = readFileSync(`${root}/src/screens/EventEditScreen.tsx`, 'utf8').replace(/\r\n/g, '\n');
const deletionStart = editorSource.indexOf('  const removeRepeat =');
const deletionEnd = editorSource.indexOf('  const saveAsStamp', deletionStart);
const deletionJs = ts.transpileModule(editorSource.slice(deletionStart, deletionEnd), {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
for (const choice of ['this','following','all']) {
  let savedEvent; let deletedId; let closes=0;
  vm.runInNewContext(`${deletionJs}\nremoveRepeat(choice); removeRepeat(choice);`, {
    choice, existing:recurring, selectedStart:parseTimestamp('2026-11-03T09:00:00Z'), removed:{current:false},
    setDeletingRepeat:()=>{}, occurrenceDayKey, parseTimestamp, parseDayKey, endRuleBefore,
    saveEvent:(e)=>{savedEvent=e;}, deleteEvent:(id)=>{deletedId=id;}, navigation:{goBack:()=>{closes++;}},
  });
  assert.equal(closes,1);
  if(choice==='this') assert.deepEqual([...savedEvent.skippedDates],['2026-11-03']);
  if(choice==='following') assert.match(savedEvent.recurrenceRule,/UNTIL=20261102T235959Z/);
  if(choice==='all') assert.equal(deletedId,recurring.id);
}
// Invitations by email: the calendar part of a Google invite (quoted-printable, emoji title), an
// invite.ics attachment in base64, and a "share event" email that only has schema.org markup.
const { parseInvite } = await mod('src/services/invite.ts');
const inviteIcs = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nMETHOD:REQUEST\r\nBEGIN:VEVENT\r\nDTSTART;TZID=Asia/Jerusalem:20261105T081500\r\nDTEND;TZID=Asia/Jerusalem:20261105T090000\r\nUID:abc123@google.com\r\nSUMMARY:English 🇬🇧\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
const qp = inviteIcs.replace(/=/g, '=3D').replace('English 🇬🇧', 'English =F0=9F=87=AC=F0=9F=87=A7');
const inviteMail = ['MIME-Version: 1.0', 'Subject: Invitation', 'Content-Type: multipart/mixed; boundary="outer"', '', '--outer',
  'Content-Type: multipart/alternative; boundary="inner"', '', '--inner', 'Content-Type: text/plain; charset="UTF-8"', '', 'You are invited', '--inner',
  'Content-Type: text/calendar; charset="UTF-8"; method=REQUEST', 'Content-Transfer-Encoding: quoted-printable', '', qp, '--inner--', '--outer--', ''].join('\r\n');
const invited = parseInvite(inviteMail, 540).events;
assert.equal(invited.length, 1);
assert.equal(invited[0].title, 'English 🇬🇧');
assert.equal(invited[0].startDate, '2026-11-05T06:15:00.000Z');
assert.equal(invited[0].id, 'ics-abc123@google.com');
const attached = ['MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary=b', '', '--b', 'Content-Type: application/ics; name="invite.ics"',
  'Content-Disposition: attachment; filename="invite.ics"', 'Content-Transfer-Encoding: base64', '', Buffer.from(inviteIcs).toString('base64').replace(/.{76}/g, '$&\r\n'), '--b--'].join('\r\n');
assert.equal(parseInvite(attached, 540).events[0].title, 'English 🇬🇧');
const shareHtml = '<span itemscope itemtype="http://schema.org/EmailMessage"><p itemprop="description">See you there</p></span><span itemprop="object" itemscope itemtype="http://schema.org/Event"><span itemprop="publisher" itemscope itemtype="http://schema.org/Organization"><meta itemprop="name" content="Google Calendar"/></span><meta itemprop="eventId/googleCalendar" content="344bvph3"/><span itemprop="name">Picnic &amp; games</span><time itemprop="startDate" datetime="20261114"></time><time itemprop="endDate" datetime="20261115"></time></span>';
const shareMail = ['MIME-Version: 1.0', 'Content-Type: multipart/alternative; boundary="s"', '', '--s', 'Content-Type: text/html; charset="UTF-8"',
  'Content-Transfer-Encoding: quoted-printable', '', shareHtml.replace(/=/g, '=3D'), '--s--'].join('\r\n');
const shared = parseInvite(shareMail, 540).events[0];
assert.equal(shared.title, 'Picnic & games');
assert.equal(shared.isAllDay, true);
assert.equal(shared.id, 'ics-344bvph3@google.com');
assert.equal(shared.description, 'See you there');
assert.equal(new Date(shared.startDate).getDate(), 14);
assert.equal(new Date(shared.endDate).getDate(), 14);
assert.equal(parseInvite('MIME-Version: 1.0\r\nContent-Type: text/plain\r\n\r\nHello', 540), null);
assert.equal(parseInvite(inviteIcs, 540).events.length, 1);
// Share event → the receiver opens the file: a PUBLISH invite that comes back as the same event.
const sharedOut = { id: 'evt-share', title: 'Dinner, at 8', startDate: '2026-11-20T18:00:00.000Z', endDate: '2026-11-20T20:00:00.000Z', isAllDay: false, floating: false, timeZone: 'Asia/Jerusalem', calendarId: 'c1', pauseWindows: [], reminders: [], tags: [] };
const sharedIcs = toICS([sharedOut], {}, { name: sharedOut.title, allDayTime: 540, method: 'PUBLISH' });
assert.match(sharedIcs, /\r\nMETHOD:PUBLISH\r\n/);
const received = parseInvite(sharedIcs, 540).events;
assert.deepEqual(received.map((e) => [e.id, e.title, e.startDate, e.endDate, e.timeZone]), [['evt-share', 'Dinner, at 8', sharedOut.startDate, sharedOut.endDate, 'Asia/Jerusalem']]);

// Rules that can never match (Feb 30, Apr 31) used to make rrule search to year 9999 on every year visited.
{
  const { nextOccurrence } = await mod('src/services/occurrences.ts');
  for (const rule of ['FREQ=MONTHLY;BYMONTH=2,4;BYMONTHDAY=31', 'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30', 'FREQ=YEARLY;INTERVAL=4;BYMONTH=2;BYMONTHDAY=29']) {
    const impossible = event({ id: `never-${rule}`, recurrenceRule: rule, startDate: '2025-01-01T09:00:00.000', endDate: '2025-01-01T10:00:00.000', isAllDay: false });
    const t0 = performance.now();
    for (let y = 2026; y < 2030; y++) expandEvent(impossible, calendar, new Date(y, 5, 1), new Date(y, 6, 13));
    assert.equal(nextOccurrence(impossible, calendar, new Date(2026, 0, 1)), null);
    const ms = performance.now() - t0;
    assert.ok(ms < 100, `${rule} took ${ms.toFixed(0)} ms`);
    const ics = parseICS(`BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:never\r\nSUMMARY:Never\r\nDTSTART:20250101T090000\r\nDTEND:20250101T100000\r\nRRULE:${rule}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`, 540);
    assert.equal(ics.events.length, 1);
    assert.equal(ics.events[0].recurrenceRule, undefined);
  }
  // Rare but possible rules still repeat.
  const leap = event({ id: 'leap', recurrenceRule: 'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29', startDate: '2025-01-01T09:00:00.000', endDate: '2025-01-01T10:00:00.000', isAllDay: false });
  assert.equal(nextOccurrence(leap, calendar, new Date(2026, 0, 1))?.start.getFullYear(), 2028);
  assert.equal(expandEvent(event({ id: 'm31', recurrenceRule: 'FREQ=MONTHLY;BYMONTHDAY=31', isAllDay: false, startDate: '2026-01-31T09:00:00.000', endDate: '2026-01-31T10:00:00.000' }), calendar, new Date(2026, 0, 1), new Date(2027, 0, 1)).length, 7);
  found('Never-matching repeat rules stall rendering', 'expand + nextOccurrence fast, imported as one-off');
}

// Many events sharing a UID, or one series with many overrides, used to parse in quadratic time.
{
  const ve = (uid, extra, d) => `BEGIN:VEVENT\r\nUID:${uid}\r\nSUMMARY:x\r\nDTSTART:${d}\r\nDTEND:${d.replace('T09', 'T10')}\r\n${extra}END:VEVENT\r\n`;
  const day = (i) => new Date(Date.UTC(2026, 0, 1) + i * 86400000).toISOString().slice(0, 10).replace(/-/g, '') + 'T090000';
  const wrap = (b) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${b}END:VCALENDAR\r\n`;
  const n = 4000;
  let t0 = performance.now();
  const dups = parseICS(wrap(ve('same-dup3@x', '', day(0)) + Array.from({ length: n }, (_, i) => ve('same', '', day(i))).join('')), 540).events;
  const dupMs = performance.now() - t0;
  const ids = dups.map((e) => e.id);
  assert.equal(new Set(ids).size, n + 1);
  assert.deepEqual(ids.slice(0, 4), ['ics-same-dup3@x', 'ics-same', 'ics-same-dup2', 'ics-same-dup3']);
  assert.equal(ids.at(-1), `ics-same-dup${n}`);
  t0 = performance.now();
  const series = parseICS(wrap(ve('m', 'RRULE:FREQ=DAILY\r\n', day(0)) + Array.from({ length: n }, (_, i) => ve('m', `RECURRENCE-ID:${day(n - i)}\r\n`, day(n - i))).join('')), 540).events;
  const overrideMs = performance.now() - t0;
  assert.equal(series[0].skippedDates.length, n);
  assert.deepEqual(series[0].skippedDates, [...series[0].skippedDates].sort());
  assert.ok(dupMs < 500 && overrideMs < 500, `dups ${dupMs.toFixed(0)} ms, overrides ${overrideMs.toFixed(0)} ms`);
  found('parseICS slows sharply with many duplicate UIDs', { dupMs: Math.round(dupMs), overrideMs: Math.round(overrideMs) });
}

// Monthly and yearly series that started long ago are fast-forwarded like daily and weekly ones,
// with the same dates as walking from the start.
{
  const { createRuleAt, fastForwardRule } = await mod('src/utils/recurrence.ts');
  const rules = ['FREQ=MONTHLY', 'FREQ=MONTHLY;BYMONTHDAY=31', 'FREQ=MONTHLY;INTERVAL=7;BYDAY=-1FR', 'FREQ=MONTHLY;BYDAY=MO,TU;BYSETPOS=2', 'FREQ=MONTHLY;INTERVAL=13;BYDAY=2SU',
    'FREQ=YEARLY', 'FREQ=YEARLY;INTERVAL=3', 'FREQ=YEARLY;BYMONTH=3,9;BYDAY=2SU', 'FREQ=YEARLY;BYWEEKNO=20;BYDAY=MO', 'FREQ=YEARLY;BYYEARDAY=100,-1', 'FREQ=MONTHLY;UNTIL=20270615T000000Z'];
  let compared = 0;
  for (const r of rules) for (const s of ['1990-01-31T09:30:00Z', '2004-02-29T23:15:00Z', '2015-07-15T12:00:00Z']) {
    const rule = createRuleAt(r, new Date(s));
    for (const y of [2026, 2027]) {
      const from = Date.UTC(y, 0, 1), to = new Date(Date.UTC(y + 1, 0, 1) - 1);
      assert.deepEqual(fastForwardRule(rule, from).between(new Date(from), to, true), rule.between(new Date(from), to, true), `${r} from ${s} in ${y}`);
      compared++;
    }
  }
  const old = Array.from({ length: 200 }, (_, i) => event({ id: `old-${i}`, recurrenceRule: 'FREQ=MONTHLY;BYDAY=-1FR', startDate: '1990-01-15T09:00:00.000', endDate: '1990-01-15T10:00:00.000', isAllDay: false }));
  const t0 = performance.now();
  for (const e of old) expandEvent(e, calendar, new Date(2026, 10, 1), new Date(2026, 11, 13));
  const ms = performance.now() - t0;
  assert.ok(ms < 150, `200 monthly series from 1990 took ${ms.toFixed(0)} ms`);
  found('Monthly and yearly series walk every period since they started', { compared, ms: Math.round(ms) });
}

// dayKey and toFloatingISO are built by hand instead of with date-fns format; they must match it.
{
  const { format } = require('date-fns');
  const { dayKey, toFloatingISO } = await mod('src/utils/dates.ts');
  let compared = 0;
  for (let t = Date.UTC(1969, 0, 1); t < Date.UTC(2071, 0, 1); t += 86400000 * 3 + 3600000 * 5 + 61001) {
    const d = new Date(t);
    assert.equal(dayKey(d), format(d, 'yyyy-MM-dd'));
    assert.equal(toFloatingISO(d), format(d, "yyyy-MM-dd'T'HH:mm:ss.SSS"));
    compared++;
  }
  assert.equal(dayKey(new Date(987, 0, 5)), '0987-01-05');
  found('dayKey through date-fns format dominated drawing the views', { compared });
}

// Plain daily and weekly rules are worked out directly instead of through rrule; the dates must match.
{
  const { createRuleAt, ruleBetween } = await mod('src/utils/recurrence.ts');
  let seed = 7, compared = 0;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const D = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
  for (let i = 0; i < 1500; i++) {
    const parts = [`FREQ=${rnd(2) ? 'WEEKLY' : 'DAILY'}`];
    if (rnd(2)) parts.push(`INTERVAL=${1 + rnd(5)}`);
    if (rnd(2)) parts.push(`WKST=${D[rnd(7)]}`);
    if (rnd(3)) parts.push('BYDAY=' + [...new Set(Array.from({ length: 1 + rnd(4) }, () => D[rnd(7)]))].join(','));
    if (rnd(3) === 0) parts.push(`UNTIL=${2025 + rnd(4)}${String(1 + rnd(12)).padStart(2, '0')}${String(1 + rnd(28)).padStart(2, '0')}T${String(rnd(24)).padStart(2, '0')}0000Z`);
    if (rnd(8) === 0) parts.push(`BYHOUR=${rnd(24)}`);
    const y0 = 1965 + rnd(65);
    const rule = createRuleAt(parts.join(';'), new Date(Date.UTC(y0, rnd(12), 1 + rnd(28), rnd(24), rnd(4) * 15, rnd(2) * 30)));
    const y = [y0, y0 + 1, 2026, 2027][rnd(4)];
    const from = new Date(Date.UTC(y, 0, 1)), to = new Date(Date.UTC(y + 1, 0, 1) - 1);
    assert.deepEqual(ruleBetween(rule, from, to), rule.between(from, to, true), `${parts.join(';')} in ${y}`);
    compared++;
  }
  found('Weekly and daily repeats walk rrule period by period', { compared });
}

// A time typed on its own in New event belongs to the day on screen; a day in the text wins, and on today a passed time means tomorrow.
{
  const { parseEventText } = await mod('src/services/naturalLanguage.ts');
  const now = new Date(2026, 11, 29, 15), shown = new Date(2027, 0, 5, 9);
  const at = (text, day) => { const { start, end } = parseEventText(text, now, day); return [dayKey(start), start.getHours(), (end - start) / 3600000]; };
  assert.deepEqual(at('Dentist 7pm', shown), ['2027-01-05', 19, 1]);
  assert.deepEqual(at('Exam 9am to 11am', shown), ['2027-01-05', 9, 2]);
  assert.deepEqual(at('Dentist tomorrow 7pm', shown), ['2026-12-30', 19, 1]);
  assert.deepEqual(at('Dentist Fri 7pm', shown), ['2027-01-01', 19, 1]);
  assert.deepEqual(at('Dentist 9am', now), ['2026-12-30', 9, 1]);
  assert.deepEqual(at('Call 11:45pm', undefined), ['2026-12-29', 23, 1]);
  assert.deepEqual(at('Run this evening', shown).slice(0, 1), ['2026-12-29']);
  assert.deepEqual(at('Run 7pm this evening', shown).slice(0, 1), ['2026-12-29']);
  found('A time without a day went to today instead of the day on screen', at('Dentist 7pm', shown));
}

console.log('All regression assertions passed, including themed prompt queue and editor deletion scopes');
