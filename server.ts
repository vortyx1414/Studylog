import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response, type NextFunction } from 'express';
import {
  FIELD_LIMITS,
  ROOM_PROFILES,
  type DaySummary,
  type LeaderboardEntry,
  type LeaderboardResponse,
  type MonthSummary,
  type PeriodDayPoint,
  type QuestItem,
  type RoomId,
  type StudySession,
  type SubjectName,
  type WeekSummary,
} from './src/shared/types.ts';
import {
  getISTDateKey,
  getISTMonthKey,
  getMonthDateKeys,
  getWeekDateKeys,
  isValidDateKey,
  isValidMonthKey,
} from './src/shared/ist.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

const ROOM_IDS: RoomId[] = ['vortyx', 'vyraxia'];
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const UNLOCK_WINDOW_MS = 10 * 60 * 1000;
const UNLOCK_MAX_ATTEMPTS = 25;

interface StoredCodeHash {
  salt: string;
  hash: string;
}

interface PersistedStore {
  version: 1;
  codeHashes: Partial<Record<RoomId, StoredCodeHash>>;
  quests: QuestItem[];
  sessions: StudySession[];
}

interface ActiveSession {
  tokenHash: string;
  roomId: RoomId;
  expiresAt: number;
}

interface AuthedRequest extends Request {
  roomId?: RoomId;
  tokenHash?: string;
}

function hashSecret(code: string, saltHex?: string): StoredCodeHash {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(code, salt, 32).toString('hex');
  return { salt, hash: derived };
}

function verifySecret(code: string, stored: StoredCodeHash): boolean {
  try {
    const expected = Buffer.from(stored.hash, 'hex');
    const actual = crypto.scryptSync(code, stored.salt, 32);
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function loadStore(): PersistedStore {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedStore>;
      if (parsed && Array.isArray(parsed.quests) && Array.isArray(parsed.sessions)) {
        return {
          version: 1,
          codeHashes: parsed.codeHashes && typeof parsed.codeHashes === 'object' ? parsed.codeHashes : {},
          quests: parsed.quests,
          sessions: parsed.sessions,
        };
      }
    }
  } catch (err) {
    console.error('Failed to read store.json, starting clean:', err);
  }
  return {
    version: 1,
    codeHashes: {},
    quests: [],
    sessions: [],
  };
}

function persistStore(nextStore: PersistedStore): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpPath = path.resolve(DATA_DIR, `store.${process.pid}.${Date.now()}.tmp`);
  fs.writeFileSync(tmpPath, JSON.stringify(nextStore, null, 2), 'utf-8');
  fs.renameSync(tmpPath, STORE_PATH);
}

const store: PersistedStore = loadStore();
const activeSessions = new Map<string, ActiveSession>();
const unlockAttempts = new Map<string, number[]>();

function getEnvRoomCodes(): { vortyx: string; vyraxia: string } | null {
  const vortyx = (process.env.VORTYX_ROOM_CODE || '').trim();
  const vyraxia = (process.env.VYRAXIA_ROOM_CODE || '').trim();
  if (vortyx.length >= FIELD_LIMITS.roomCodeMin && vyraxia.length >= FIELD_LIMITS.roomCodeMin && vortyx !== vyraxia) {
    return { vortyx, vyraxia };
  }
  return null;
}

let cachedEnvHashes: Partial<Record<RoomId, StoredCodeHash>> | null = null;

function getEffectiveCodeHashes(): Partial<Record<RoomId, StoredCodeHash>> {
  const envCodes = getEnvRoomCodes();
  if (envCodes) {
    if (!cachedEnvHashes) {
      cachedEnvHashes = {
        vortyx: hashSecret(envCodes.vortyx),
        vyraxia: hashSecret(envCodes.vyraxia),
      };
    }
    return cachedEnvHashes;
  }
  return store.codeHashes;
}

function isConfigured(): boolean {
  const hashes = getEffectiveCodeHashes();
  return Boolean(hashes.vortyx && hashes.vyraxia);
}

function pruneExpiredSessions(): void {
  const now = Date.now();
  for (const [key, session] of activeSessions.entries()) {
    if (session.expiresAt <= now) {
      activeSessions.delete(key);
    }
  }
}

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const list = (unlockAttempts.get(ip) || []).filter((ts) => now - ts < UNLOCK_WINDOW_MS);
  if (list.length >= UNLOCK_MAX_ATTEMPTS) {
    unlockAttempts.set(ip, list);
    return false;
  }
  list.push(now);
  unlockAttempts.set(ip, list);
  return true;
}

function isRoomId(value: unknown): value is RoomId {
  return value === 'vortyx' || value === 'vyraxia';
}

function isValidSubjectForRoom(roomId: RoomId, subject: unknown): subject is SubjectName {
  if (typeof subject !== 'string') return false;
  return ROOM_PROFILES[roomId].subjects.includes(subject as SubjectName);
}

function emptySubjectSeconds(roomId: RoomId): Record<string, number> {
  const out: Record<string, number> = {};
  for (const subject of ROOM_PROFILES[roomId].subjects) {
    out[subject] = 0;
  }
  return out;
}

function buildDaySummary(roomId: RoomId, dateKey: string): DaySummary {
  const quests = store.quests
    .filter((q) => q.roomId === roomId && q.dateKey === dateKey)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const sessions = store.sessions
    .filter((s) => s.roomId === roomId && s.dateKey === dateKey)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const subjectSeconds = emptySubjectSeconds(roomId);
  let totalSeconds = 0;
  for (const s of sessions) {
    totalSeconds += s.durationSeconds;
    subjectSeconds[s.subject] = (subjectSeconds[s.subject] || 0) + s.durationSeconds;
  }

  return {
    roomId,
    dateKey,
    quests,
    sessions,
    questsTotal: quests.length,
    questsCompleted: quests.filter((q) => q.completed).length,
    totalSeconds,
    subjectSeconds,
  };
}

function buildRangeStats(roomId: RoomId, dateKeys: string[]): {
  totalSeconds: number;
  questsTotal: number;
  questsCompleted: number;
  activeDays: number;
  subjectSeconds: Record<string, number>;
  days: PeriodDayPoint[];
} {
  const keySet = new Set(dateKeys);
  const byDate = new Map<string, PeriodDayPoint>();
  for (const k of dateKeys) {
    byDate.set(k, { dateKey: k, totalSeconds: 0, questsTotal: 0, questsCompleted: 0 });
  }

  const subjectSeconds = emptySubjectSeconds(roomId);
  let totalSeconds = 0;
  let questsTotal = 0;
  let questsCompleted = 0;

  for (const q of store.quests) {
    if (q.roomId === roomId && keySet.has(q.dateKey)) {
      questsTotal += 1;
      const point = byDate.get(q.dateKey);
      if (point) point.questsTotal += 1;
      if (q.completed) {
        questsCompleted += 1;
        if (point) point.questsCompleted += 1;
      }
    }
  }

  for (const s of store.sessions) {
    if (s.roomId === roomId && keySet.has(s.dateKey)) {
      totalSeconds += s.durationSeconds;
      subjectSeconds[s.subject] = (subjectSeconds[s.subject] || 0) + s.durationSeconds;
      const point = byDate.get(s.dateKey);
      if (point) point.totalSeconds += s.durationSeconds;
    }
  }

  const days = dateKeys.map((k) => byDate.get(k)!);
  const activeDays = days.filter((d) => d.totalSeconds > 0 || d.questsCompleted > 0).length;

  return {
    totalSeconds,
    questsTotal,
    questsCompleted,
    activeDays,
    subjectSeconds,
    days,
  };
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  pruneExpiredSessions();
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Room session required. Please unlock your room.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (!token || token.length > 256) {
    res.status(401).json({ error: 'Invalid session token.' });
    return;
  }
  const tokenHash = hashToken(token);
  const session = activeSessions.get(tokenHash);
  if (!session || session.expiresAt <= Date.now()) {
    activeSessions.delete(tokenHash);
    res.status(401).json({ error: 'Your session expired. Please unlock your room again.' });
    return;
  }
  req.roomId = session.roomId;
  req.tokenHash = tokenHash;
  next();
}

function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '64kb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, todayKey: getISTDateKey() });
});

// Auth status (exposes zero room data)
app.get('/api/auth/status', (_req, res) => {
  res.json({
    configured: isConfigured(),
    managedByEnv: Boolean(getEnvRoomCodes()),
  });
});

// First-run setup (locks permanently once configured)
app.post('/api/auth/setup', (req, res) => {
  if (getEnvRoomCodes()) {
    res.status(409).json({ error: 'Room codes are managed by environment secrets.' });
    return;
  }
  if (isConfigured()) {
    res.status(409).json({ error: 'Room codes have already been configured.' });
    return;
  }
  const vortyxCode = typeof req.body?.vortyxCode === 'string' ? req.body.vortyxCode.trim() : '';
  const vyraxiaCode = typeof req.body?.vyraxiaCode === 'string' ? req.body.vyraxiaCode.trim() : '';

  if (
    vortyxCode.length < FIELD_LIMITS.roomCodeMin ||
    vortyxCode.length > FIELD_LIMITS.roomCodeMax ||
    vyraxiaCode.length < FIELD_LIMITS.roomCodeMin ||
    vyraxiaCode.length > FIELD_LIMITS.roomCodeMax
  ) {
    res.status(400).json({
      error: `Each room code must be between ${FIELD_LIMITS.roomCodeMin} and ${FIELD_LIMITS.roomCodeMax} characters.`,
    });
    return;
  }
  if (vortyxCode === vyraxiaCode) {
    res.status(400).json({ error: 'Vortyx and Vyraxia must use different room codes.' });
    return;
  }

  store.codeHashes = {
    vortyx: hashSecret(vortyxCode),
    vyraxia: hashSecret(vyraxiaCode),
  };
  persistStore(store);

  res.status(201).json({ configured: true });
});

// Unlock a room using a room code
app.post('/api/auth/unlock', (req, res) => {
  const clientIp = req.ip || 'unknown';
  if (!checkRateLimit(clientIp)) {
    res.status(429).json({ error: 'Too many attempts. Please wait a few minutes and try again.' });
    return;
  }
  if (!isConfigured()) {
    res.status(409).json({ error: 'Room codes have not been set up yet.' });
    return;
  }

  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!code || code.length > FIELD_LIMITS.roomCodeMax) {
    res.status(401).json({ error: 'Invalid room code.' });
    return;
  }

  const hashes = getEffectiveCodeHashes();
  let matchedRoom: RoomId | null = null;
  for (const id of ROOM_IDS) {
    const entry = hashes[id];
    if (entry && verifySecret(code, entry)) {
      matchedRoom = id;
    }
  }

  if (!matchedRoom) {
    res.status(401).json({ error: 'Invalid room code. Please check your code and try again.' });
    return;
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  activeSessions.set(tokenHash, {
    tokenHash,
    roomId: matchedRoom,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });

  const profile = ROOM_PROFILES[matchedRoom];
  const partnerProfile = ROOM_PROFILES[profile.partnerId];

  res.json({
    token: rawToken,
    roomId: matchedRoom,
    profile,
    partnerProfile,
    todayKey: getISTDateKey(),
  });
});

// Lock / logout
app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
  if (req.tokenHash) {
    activeSessions.delete(req.tokenHash);
  }
  res.json({ ok: true });
});

// Session check
app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const roomId = req.roomId!;
  const profile = ROOM_PROFILES[roomId];
  res.json({
    roomId,
    profile,
    partnerProfile: ROOM_PROFILES[profile.partnerId],
    todayKey: getISTDateKey(),
  });
});

// Day summary (own or partner read-only)
app.get('/api/day', requireAuth, (req: AuthedRequest, res) => {
  const requestedRoom = req.query.room;
  const targetRoom: RoomId = isRoomId(requestedRoom) ? requestedRoom : req.roomId!;
  const dateParam = typeof req.query.date === 'string' ? req.query.date : getISTDateKey();
  if (!isValidDateKey(dateParam)) {
    res.status(400).json({ error: 'Invalid IST date format. Use YYYY-MM-DD.' });
    return;
  }
  res.json(buildDaySummary(targetRoom, dateParam));
});

// Create quest (strictly scoped to caller's own room)
app.post('/api/quests', requireAuth, (req: AuthedRequest, res) => {
  const roomId = req.roomId!;
  const title = sanitizeString(req.body?.title, FIELD_LIMITS.questTitleMax);
  if (!title) {
    res.status(400).json({ error: 'Quest title is required.' });
    return;
  }

  const rawDate = typeof req.body?.dateKey === 'string' ? req.body.dateKey : getISTDateKey();
  if (!isValidDateKey(rawDate)) {
    res.status(400).json({ error: 'Invalid IST date.' });
    return;
  }

  let subject: SubjectName | null = null;
  if (req.body?.subject !== null && req.body?.subject !== undefined && req.body?.subject !== '') {
    if (!isValidSubjectForRoom(roomId, req.body.subject)) {
      res.status(400).json({ error: `Subject must be one of: ${ROOM_PROFILES[roomId].subjects.join(', ')}.` });
      return;
    }
    subject = req.body.subject;
  }

  const rawTag = sanitizeString(req.body?.tag, FIELD_LIMITS.questTagMax);
  const nowIso = new Date().toISOString();

  const quest: QuestItem = {
    id: crypto.randomUUID(),
    roomId,
    dateKey: rawDate,
    title,
    subject,
    tag: rawTag || null,
    completed: false,
    completedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  store.quests.push(quest);
  persistStore(store);
  res.status(201).json(quest);
});

// Carry over unfinished quests from another date (strictly scoped to caller's room)
app.post('/api/quests/carry-over', requireAuth, (req: AuthedRequest, res) => {
  const roomId = req.roomId!;
  const fromDate = typeof req.body?.fromDate === 'string' ? req.body.fromDate : '';
  const toDate = typeof req.body?.toDate === 'string' ? req.body.toDate : getISTDateKey();
  if (!isValidDateKey(fromDate) || !isValidDateKey(toDate) || fromDate === toDate) {
    res.status(400).json({ error: 'Invalid dates for carry-over.' });
    return;
  }

  const existingTitles = new Set(
    store.quests
      .filter((q) => q.roomId === roomId && q.dateKey === toDate)
      .map((q) => q.title.toLowerCase()),
  );

  const candidates = store.quests.filter(
    (q) =>
      q.roomId === roomId &&
      q.dateKey === fromDate &&
      !q.completed &&
      !existingTitles.has(q.title.toLowerCase()),
  );

  const nowIso = new Date().toISOString();
  const created: QuestItem[] = [];
  for (const prev of candidates.slice(0, 25)) {
    const nextQuest: QuestItem = {
      id: crypto.randomUUID(),
      roomId,
      dateKey: toDate,
      title: prev.title,
      subject: prev.subject,
      tag: prev.tag,
      completed: false,
      completedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    store.quests.push(nextQuest);
    created.push(nextQuest);
  }

  if (created.length > 0) {
    persistStore(store);
  }

  res.status(201).json({ copied: created });
});

// Update quest (strict ownership check)
app.patch('/api/quests/:id', requireAuth, (req: AuthedRequest, res) => {
  const roomId = req.roomId!;
  const questId = req.params.id;
  const quest = store.quests.find((q) => q.id === questId);
  if (!quest) {
    res.status(404).json({ error: 'Quest not found.' });
    return;
  }
  if (quest.roomId !== roomId) {
    res.status(403).json({ error: 'You cannot edit your partner’s quests.' });
    return;
  }

  if (req.body?.title !== undefined) {
    const title = sanitizeString(req.body.title, FIELD_LIMITS.questTitleMax);
    if (!title) {
      res.status(400).json({ error: 'Quest title cannot be empty.' });
      return;
    }
    quest.title = title;
  }

  if (req.body?.subject !== undefined) {
    if (req.body.subject === null || req.body.subject === '') {
      quest.subject = null;
    } else if (isValidSubjectForRoom(roomId, req.body.subject)) {
      quest.subject = req.body.subject;
    } else {
      res.status(400).json({ error: `Subject must be one of: ${ROOM_PROFILES[roomId].subjects.join(', ')}.` });
      return;
    }
  }

  if (req.body?.tag !== undefined) {
    const tag = sanitizeString(req.body.tag, FIELD_LIMITS.questTagMax);
    quest.tag = tag || null;
  }

  if (typeof req.body?.completed === 'boolean') {
    quest.completed = req.body.completed;
    quest.completedAt = req.body.completed ? new Date().toISOString() : null;
  }

  quest.updatedAt = new Date().toISOString();
  persistStore(store);
  res.json(quest);
});

// Delete quest (strict ownership check)
app.delete('/api/quests/:id', requireAuth, (req: AuthedRequest, res) => {
  const roomId = req.roomId!;
  const questId = req.params.id;
  const index = store.quests.findIndex((q) => q.id === questId);
  if (index === -1) {
    res.status(404).json({ error: 'Quest not found.' });
    return;
  }
  if (store.quests[index].roomId !== roomId) {
    res.status(403).json({ error: 'You cannot delete your partner’s quests.' });
    return;
  }
  store.quests.splice(index, 1);
  persistStore(store);
  res.json({ ok: true });
});

// Create study session (strict ownership check)
app.post('/api/sessions', requireAuth, (req: AuthedRequest, res) => {
  const roomId = req.roomId!;
  if (!isValidSubjectForRoom(roomId, req.body?.subject)) {
    res.status(400).json({ error: `Subject must be one of: ${ROOM_PROFILES[roomId].subjects.join(', ')}.` });
    return;
  }

  const durationSeconds = Math.round(Number(req.body?.durationSeconds));
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > FIELD_LIMITS.maxSessionSeconds) {
    res.status(400).json({ error: 'Duration must be between 1 second and 24 hours.' });
    return;
  }

  const rawDate = typeof req.body?.dateKey === 'string' ? req.body.dateKey : getISTDateKey();
  if (!isValidDateKey(rawDate)) {
    res.status(400).json({ error: 'Invalid IST date.' });
    return;
  }

  const source: 'timer' | 'manual' = req.body?.source === 'timer' ? 'timer' : 'manual';
  const note = sanitizeString(req.body?.note, FIELD_LIMITS.sessionNoteMax);
  const nowIso = new Date().toISOString();

  const session: StudySession = {
    id: crypto.randomUUID(),
    roomId,
    dateKey: rawDate,
    subject: req.body.subject,
    durationSeconds,
    note: note || null,
    source,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  store.sessions.push(session);
  persistStore(store);
  res.status(201).json(session);
});

// Update study session (strict ownership check)
app.patch('/api/sessions/:id', requireAuth, (req: AuthedRequest, res) => {
  const roomId = req.roomId!;
  const sessionId = req.params.id;
  const session = store.sessions.find((s) => s.id === sessionId);
  if (!session) {
    res.status(404).json({ error: 'Study session not found.' });
    return;
  }
  if (session.roomId !== roomId) {
    res.status(403).json({ error: 'You cannot edit your partner’s study logs.' });
    return;
  }

  if (req.body?.subject !== undefined) {
    if (!isValidSubjectForRoom(roomId, req.body.subject)) {
      res.status(400).json({ error: `Subject must be one of: ${ROOM_PROFILES[roomId].subjects.join(', ')}.` });
      return;
    }
    session.subject = req.body.subject;
  }

  if (req.body?.durationSeconds !== undefined) {
    const durationSeconds = Math.round(Number(req.body.durationSeconds));
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > FIELD_LIMITS.maxSessionSeconds) {
      res.status(400).json({ error: 'Duration must be between 1 second and 24 hours.' });
      return;
    }
    session.durationSeconds = durationSeconds;
  }

  if (req.body?.note !== undefined) {
    const note = sanitizeString(req.body.note, FIELD_LIMITS.sessionNoteMax);
    session.note = note || null;
  }

  if (req.body?.dateKey !== undefined) {
    if (typeof req.body.dateKey !== 'string' || !isValidDateKey(req.body.dateKey)) {
      res.status(400).json({ error: 'Invalid IST date.' });
      return;
    }
    session.dateKey = req.body.dateKey;
  }

  session.updatedAt = new Date().toISOString();
  persistStore(store);
  res.json(session);
});

// Delete study session (strict ownership check)
app.delete('/api/sessions/:id', requireAuth, (req: AuthedRequest, res) => {
  const roomId = req.roomId!;
  const sessionId = req.params.id;
  const index = store.sessions.findIndex((s) => s.id === sessionId);
  if (index === -1) {
    res.status(404).json({ error: 'Study session not found.' });
    return;
  }
  if (store.sessions[index].roomId !== roomId) {
    res.status(403).json({ error: 'You cannot delete your partner’s study logs.' });
    return;
  }
  store.sessions.splice(index, 1);
  persistStore(store);
  res.json({ ok: true });
});

// Scoped Week Stats
app.get('/api/stats/week', requireAuth, (req: AuthedRequest, res) => {
  const requestedRoom = req.query.room;
  const targetRoom: RoomId = isRoomId(requestedRoom) ? requestedRoom : req.roomId!;
  const anchorDate = typeof req.query.date === 'string' ? req.query.date : getISTDateKey();
  if (!isValidDateKey(anchorDate)) {
    res.status(400).json({ error: 'Invalid IST date.' });
    return;
  }
  const { startDate, endDate, dateKeys } = getWeekDateKeys(anchorDate);
  const stats = buildRangeStats(targetRoom, dateKeys);
  const payload: WeekSummary = {
    roomId: targetRoom,
    anchorDate,
    startDate,
    endDate,
    ...stats,
  };
  res.json(payload);
});

// Scoped Month Stats
app.get('/api/stats/month', requireAuth, (req: AuthedRequest, res) => {
  const requestedRoom = req.query.room;
  const targetRoom: RoomId = isRoomId(requestedRoom) ? requestedRoom : req.roomId!;
  const monthKey = typeof req.query.month === 'string' ? req.query.month : getISTMonthKey();
  if (!isValidMonthKey(monthKey)) {
    res.status(400).json({ error: 'Invalid month format. Use YYYY-MM.' });
    return;
  }
  const { dateKeys } = getMonthDateKeys(monthKey);
  const stats = buildRangeStats(targetRoom, dateKeys);
  const payload: MonthSummary = {
    roomId: targetRoom,
    monthKey,
    ...stats,
  };
  res.json(payload);
});

// Leaderboard comparison (side-by-side Vortyx vs Vyraxia)
app.get('/api/leaderboard', requireAuth, (req: AuthedRequest, res) => {
  const periodParam = req.query.period;
  const period: 'day' | 'week' | 'month' =
    periodParam === 'week' || periodParam === 'month' ? periodParam : 'day';
  const anchorDate = typeof req.query.date === 'string' ? req.query.date : getISTDateKey();
  if (!isValidDateKey(anchorDate)) {
    res.status(400).json({ error: 'Invalid IST date.' });
    return;
  }

  let startDate = anchorDate;
  let endDate = anchorDate;
  let dateKeys = [anchorDate];

  if (period === 'week') {
    const wk = getWeekDateKeys(anchorDate);
    startDate = wk.startDate;
    endDate = wk.endDate;
    dateKeys = wk.dateKeys;
  } else if (period === 'month') {
    const mk = getISTMonthKey(anchorDate);
    const mo = getMonthDateKeys(mk);
    startDate = mo.startDate;
    endDate = mo.endDate;
    dateKeys = mo.dateKeys;
  }

  const entries: Record<RoomId, LeaderboardEntry> = {
    vortyx: {
      roomId: 'vortyx',
      name: ROOM_PROFILES.vortyx.name,
      subjects: ROOM_PROFILES.vortyx.subjects,
      totalSeconds: 0,
      questsTotal: 0,
      questsCompleted: 0,
      activeDays: 0,
      subjectSeconds: {},
    },
    vyraxia: {
      roomId: 'vyraxia',
      name: ROOM_PROFILES.vyraxia.name,
      subjects: ROOM_PROFILES.vyraxia.subjects,
      totalSeconds: 0,
      questsTotal: 0,
      questsCompleted: 0,
      activeDays: 0,
      subjectSeconds: {},
    },
  };

  for (const id of ROOM_IDS) {
    const stats = buildRangeStats(id, dateKeys);
    entries[id] = {
      roomId: id,
      name: ROOM_PROFILES[id].name,
      subjects: ROOM_PROFILES[id].subjects,
      totalSeconds: stats.totalSeconds,
      questsTotal: stats.questsTotal,
      questsCompleted: stats.questsCompleted,
      activeDays: stats.activeDays,
      subjectSeconds: stats.subjectSeconds,
    };
  }

  const payload: LeaderboardResponse = {
    period,
    anchorDate,
    startDate,
    endDate,
    entries,
  };
  res.json(payload);
});

// Unknown API routes return clean JSON 404
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Endpoint not found.' });
});

// Clean JSON error handler for malformed request bodies
app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, next: NextFunction) => {
  if (err && (err.type === 'entity.parse.failed' || err.status === 400)) {
    res.status(400).json({ error: 'Invalid request body.' });
    return;
  }
  next(err);
});

// Mount Vite in dev or serve dist/ in production
async function startServer(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          const base = path.basename(filePath);
          if (base === 'sw.js' || base === 'manifest.webmanifest' || base === 'index.html' || base.startsWith('registerSW')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Studylog server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
