import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  FIELD_LIMITS,
  ROOM_PROFILES,
  type AuthStatusResponse,
  type DaySummary,
  type LeaderboardEntry,
  type LeaderboardResponse,
  type MonthSummary,
  type PeriodDayPoint,
  type QuestItem,
  type RoomId,
  type StudySession,
  type SubjectName,
  type UnlockResponse,
  type WeekSummary,
} from '../shared/types.ts';
import {
  getISTDateKey,
  getISTMonthKey,
  getMonthDateKeys,
  getWeekDateKeys,
  isValidDateKey,
  isValidMonthKey,
} from '../shared/ist.ts';
import {
  db,
  formatFriendlyFirestoreError,
  logFirestoreError,
  OperationType,
} from './firebase.ts';

// Active session lives strictly in JS memory (never localStorage/sessionStorage).
let memoryToken: string | null = null;
let memoryRoomId: RoomId | null = null;
let onUnauthorizedHandler: (() => void) | null = null;

const ROOM_IDS: RoomId[] = ['vortyx', 'vyraxia'];
const PBKDF2_ITERATIONS = 100000;

interface StoredRoomDoc {
  id: RoomId;
  displayName: string;
  subjects: SubjectName[];
  codeSalt: string;
  codeHash: string;
  createdAt: string;
}

export function setAuthToken(token: string | null): void {
  memoryToken = token;
  if (!token) {
    memoryRoomId = null;
  }
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorizedHandler = handler;
}

export class ApiError extends Error {
  status: number;
  offline: boolean;
  constructor(message: string, status: number, offline = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.offline = offline;
  }
}

const FIRESTORE_READ_TIMEOUT_MS = 12000;
const FIRESTORE_WRITE_TIMEOUT_MS = 12000;

export function isBrowserOnline(): boolean {
  return typeof navigator !== 'undefined' ? navigator.onLine : true;
}

function assertOnline(actionLabel: string): void {
  if (!isBrowserOnline()) {
    throw new ApiError(
      `You are offline. ${actionLabel} could not be completed until you reconnect.`,
      503,
      true,
    );
  }
}

async function withFirestoreTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<T> {
  let timerId: number | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timerId = window.setTimeout(() => {
      reject(new ApiError(timeoutMessage, 504, true));
    }, timeoutMs);
  });

  // Prevent unhandled rejections if the underlying Firestore promise settles after timeout.
  promise.catch(() => {});

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timerId !== undefined) {
      window.clearTimeout(timerId);
    }
  }
}

function requireRoomSession(): RoomId {
  if (!memoryToken || !memoryRoomId) {
    if (onUnauthorizedHandler) onUnauthorizedHandler();
    throw new ApiError('Your session expired. Please unlock your room again.', 401);
  }
  return memoryRoomId;
}

function isValidSubjectForRoom(roomId: RoomId, subject: unknown): subject is SubjectName {
  if (typeof subject !== 'string') return false;
  return ROOM_PROFILES[roomId].subjects.includes(subject as SubjectName);
}

function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.length % 2 === 0 ? hex : `0${hex}`;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function randomHex(byteCount: number): string {
  const buf = new Uint8Array(byteCount);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

async function hashRoomCode(code: string, saltHex?: string): Promise<{ salt: string; hash: string }> {
  const salt = saltHex || randomHex(16);
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(code),
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: hexToBytes(salt) as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );
  return { salt, hash: bytesToHex(new Uint8Array(derived)) };
}

async function verifyRoomCode(code: string, saltHex: string, expectedHashHex: string): Promise<boolean> {
  try {
    const computed = await hashRoomCode(code, saltHex);
    return timingSafeEqualBytes(hexToBytes(computed.hash), hexToBytes(expectedHashHex));
  } catch {
    return false;
  }
}

function emptySubjectSeconds(roomId: RoomId): Record<string, number> {
  const out: Record<string, number> = {};
  for (const subject of ROOM_PROFILES[roomId].subjects) {
    out[subject] = 0;
  }
  return out;
}

function mapQuestDoc(id: string, data: Record<string, unknown>): QuestItem {
  return {
    id,
    roomId: (data.roomId === 'vyraxia' ? 'vyraxia' : 'vortyx') as RoomId,
    dateKey: typeof data.dateKey === 'string' ? data.dateKey : '',
    title: typeof data.title === 'string' ? data.title : '',
    subject: typeof data.subject === 'string' ? (data.subject as SubjectName) : null,
    tag: typeof data.tag === 'string' ? data.tag : null,
    completed: Boolean(data.completed),
    completedAt: typeof data.completedAt === 'string' ? data.completedAt : null,
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
  };
}

function mapSessionDoc(id: string, data: Record<string, unknown>): StudySession {
  return {
    id,
    roomId: (data.roomId === 'vyraxia' ? 'vyraxia' : 'vortyx') as RoomId,
    dateKey: typeof data.dateKey === 'string' ? data.dateKey : '',
    subject: (typeof data.subject === 'string' ? data.subject : 'Physics') as SubjectName,
    durationSeconds: typeof data.durationSeconds === 'number' ? data.durationSeconds : 0,
    note: typeof data.note === 'string' ? data.note : null,
    source: data.source === 'timer' ? 'timer' : 'manual',
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
  };
}

// Single-field dateKey range queries work out of the box on new Firestore databases
// with zero manual composite indexes required, and stay tiny for a 2-user couple's app.
async function fetchQuestsForDate(dateKey: string): Promise<QuestItem[]> {
  assertOnline('Loading quests');
  try {
    const q = query(collection(db, 'quests'), where('dateKey', '==', dateKey), limit(150));
    const snap = await withFirestoreTimeout(
      getDocs(q),
      FIRESTORE_READ_TIMEOUT_MS,
      'Connection dropped while loading quests. Reconnect and try again.',
    );
    return snap.docs.map((d) => mapQuestDoc(d.id, d.data() as Record<string, unknown>));
  } catch (err) {
    if (err instanceof ApiError) throw err;
    logFirestoreError(err, OperationType.LIST, 'quests');
    throw new ApiError(formatFriendlyFirestoreError(err), 500, !isBrowserOnline());
  }
}

async function fetchSessionsForDate(dateKey: string): Promise<StudySession[]> {
  assertOnline('Loading study sessions');
  try {
    const q = query(collection(db, 'sessions'), where('dateKey', '==', dateKey), limit(150));
    const snap = await withFirestoreTimeout(
      getDocs(q),
      FIRESTORE_READ_TIMEOUT_MS,
      'Connection dropped while loading study sessions. Reconnect and try again.',
    );
    return snap.docs.map((d) => mapSessionDoc(d.id, d.data() as Record<string, unknown>));
  } catch (err) {
    if (err instanceof ApiError) throw err;
    logFirestoreError(err, OperationType.LIST, 'sessions');
    throw new ApiError(formatFriendlyFirestoreError(err), 500, !isBrowserOnline());
  }
}

async function fetchQuestsForRange(startDate: string, endDate: string): Promise<QuestItem[]> {
  assertOnline('Loading quest history');
  try {
    const q = query(
      collection(db, 'quests'),
      where('dateKey', '>=', startDate),
      where('dateKey', '<=', endDate),
      limit(600),
    );
    const snap = await withFirestoreTimeout(
      getDocs(q),
      FIRESTORE_READ_TIMEOUT_MS,
      'Connection dropped while loading quest history. Reconnect and try again.',
    );
    return snap.docs.map((d) => mapQuestDoc(d.id, d.data() as Record<string, unknown>));
  } catch (err) {
    if (err instanceof ApiError) throw err;
    logFirestoreError(err, OperationType.LIST, 'quests');
    throw new ApiError(formatFriendlyFirestoreError(err), 500, !isBrowserOnline());
  }
}

async function fetchSessionsForRange(startDate: string, endDate: string): Promise<StudySession[]> {
  assertOnline('Loading study history');
  try {
    const q = query(
      collection(db, 'sessions'),
      where('dateKey', '>=', startDate),
      where('dateKey', '<=', endDate),
      limit(600),
    );
    const snap = await withFirestoreTimeout(
      getDocs(q),
      FIRESTORE_READ_TIMEOUT_MS,
      'Connection dropped while loading study history. Reconnect and try again.',
    );
    return snap.docs.map((d) => mapSessionDoc(d.id, d.data() as Record<string, unknown>));
  } catch (err) {
    if (err instanceof ApiError) throw err;
    logFirestoreError(err, OperationType.LIST, 'sessions');
    throw new ApiError(formatFriendlyFirestoreError(err), 500, !isBrowserOnline());
  }
}

function buildRangeStatsFromRecords(
  roomId: RoomId,
  dateKeys: string[],
  allQuests: QuestItem[],
  allSessions: StudySession[],
): {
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

  for (const q of allQuests) {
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

  for (const s of allSessions) {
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

export const api = {
  async getAuthStatus(): Promise<AuthStatusResponse> {
    assertOnline('Checking room status');
    try {
      const [vSnap, ySnap] = await withFirestoreTimeout(
        Promise.all([
          getDoc(doc(db, 'rooms', 'vortyx')),
          getDoc(doc(db, 'rooms', 'vyraxia')),
        ]),
        FIRESTORE_READ_TIMEOUT_MS,
        'Connection dropped while reaching Firebase Firestore. Reconnect and retry.',
      );
      return {
        configured: vSnap.exists() && ySnap.exists(),
        managedByEnv: false,
      };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      logFirestoreError(err, OperationType.GET, 'rooms');
      throw new ApiError(formatFriendlyFirestoreError(err), 500, !isBrowserOnline());
    }
  },

  async setupRoomCodes(vortyxCode: string, vyraxiaCode: string): Promise<{ configured: boolean }> {
    assertOnline('Saving room codes');
    const vTrim = vortyxCode.trim();
    const yTrim = vyraxiaCode.trim();

    if (
      vTrim.length < FIELD_LIMITS.roomCodeMin ||
      vTrim.length > FIELD_LIMITS.roomCodeMax ||
      yTrim.length < FIELD_LIMITS.roomCodeMin ||
      yTrim.length > FIELD_LIMITS.roomCodeMax
    ) {
      throw new ApiError(
        `Each room code must be between ${FIELD_LIMITS.roomCodeMin} and ${FIELD_LIMITS.roomCodeMax} characters.`,
        400,
      );
    }
    if (vTrim === yTrim) {
      throw new ApiError('Vortyx and Vyraxia must use different room codes.', 400);
    }

    const status = await api.getAuthStatus();
    if (status.configured) {
      throw new ApiError('Room codes have already been configured.', 409);
    }

    const [vHashed, yHashed] = await Promise.all([
      hashRoomCode(vTrim),
      hashRoomCode(yTrim),
    ]);
    const nowIso = new Date().toISOString();

    const vDoc: StoredRoomDoc = {
      id: 'vortyx',
      displayName: ROOM_PROFILES.vortyx.name,
      subjects: ROOM_PROFILES.vortyx.subjects,
      codeSalt: vHashed.salt,
      codeHash: vHashed.hash,
      createdAt: nowIso,
    };

    const yDoc: StoredRoomDoc = {
      id: 'vyraxia',
      displayName: ROOM_PROFILES.vyraxia.name,
      subjects: ROOM_PROFILES.vyraxia.subjects,
      codeSalt: yHashed.salt,
      codeHash: yHashed.hash,
      createdAt: nowIso,
    };

    try {
      await withFirestoreTimeout(
        Promise.all([
          setDoc(doc(db, 'rooms', 'vortyx'), vDoc),
          setDoc(doc(db, 'rooms', 'vyraxia'), yDoc),
        ]),
        FIRESTORE_WRITE_TIMEOUT_MS,
        'Connection dropped before room codes were confirmed as saved. Reconnect and retry.',
      );
      return { configured: true };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      logFirestoreError(err, OperationType.WRITE, 'rooms');
      throw new ApiError(formatFriendlyFirestoreError(err), 500, !isBrowserOnline());
    }
  },

  async unlock(code: string): Promise<UnlockResponse> {
    assertOnline('Unlocking your room');
    const trimmed = code.trim();
    if (!trimmed || trimmed.length > FIELD_LIMITS.roomCodeMax) {
      throw new ApiError('Invalid room code.', 401);
    }

    let snaps;
    try {
      snaps = await withFirestoreTimeout(
        Promise.all(ROOM_IDS.map((id) => getDoc(doc(db, 'rooms', id)))),
        FIRESTORE_READ_TIMEOUT_MS,
        'Connection dropped while verifying your room code. Reconnect and try again.',
      );
    } catch (err) {
      if (err instanceof ApiError) throw err;
      logFirestoreError(err, OperationType.GET, 'rooms');
      throw new ApiError(formatFriendlyFirestoreError(err), 500, !isBrowserOnline());
    }

    if (!snaps.every((s) => s.exists())) {
      throw new ApiError('Room codes have not been set up yet.', 409);
    }

    let matchedRoom: RoomId | null = null;
    for (let i = 0; i < ROOM_IDS.length; i++) {
      const data = snaps[i].data() as Partial<StoredRoomDoc>;
      if (typeof data.codeSalt === 'string' && typeof data.codeHash === 'string') {
        const ok = await verifyRoomCode(trimmed, data.codeSalt, data.codeHash);
        if (ok) {
          matchedRoom = ROOM_IDS[i];
        }
      }
    }

    if (!matchedRoom) {
      throw new ApiError('Invalid room code. Please check your code and try again.', 401);
    }

    const token = randomHex(32);
    memoryToken = token;
    memoryRoomId = matchedRoom;

    const profile = ROOM_PROFILES[matchedRoom];
    return {
      token,
      roomId: matchedRoom,
      profile,
      partnerProfile: ROOM_PROFILES[profile.partnerId],
      todayKey: getISTDateKey(),
    };
  },

  async logout(): Promise<{ ok: boolean }> {
    memoryToken = null;
    memoryRoomId = null;
    return { ok: true };
  },

  async getDay(dateKey: string, room?: RoomId): Promise<DaySummary> {
    const callerRoom = requireRoomSession();
    const targetRoom: RoomId = room === 'vortyx' || room === 'vyraxia' ? room : callerRoom;
    if (!isValidDateKey(dateKey)) {
      throw new ApiError('Invalid IST date format. Use YYYY-MM-DD.', 400);
    }

    const [allQuests, allSessions] = await Promise.all([
      fetchQuestsForDate(dateKey),
      fetchSessionsForDate(dateKey),
    ]);

    const quests = allQuests
      .filter((q) => q.roomId === targetRoom)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    const sessions = allSessions
      .filter((s) => s.roomId === targetRoom)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const subjectSeconds = emptySubjectSeconds(targetRoom);
    let totalSeconds = 0;
    for (const s of sessions) {
      totalSeconds += s.durationSeconds;
      subjectSeconds[s.subject] = (subjectSeconds[s.subject] || 0) + s.durationSeconds;
    }

    return {
      roomId: targetRoom,
      dateKey,
      quests,
      sessions,
      questsTotal: quests.length,
      questsCompleted: quests.filter((q) => q.completed).length,
      totalSeconds,
      subjectSeconds,
    };
  },

  async createQuest(input: {
    title: string;
    subject: SubjectName | null;
    tag: string | null;
    dateKey: string;
  }): Promise<QuestItem> {
    const roomId = requireRoomSession();
    assertOnline('Adding this quest');
    const title = sanitizeString(input.title, FIELD_LIMITS.questTitleMax);
    if (!title) {
      throw new ApiError('Quest title is required.', 400);
    }
    if (!isValidDateKey(input.dateKey)) {
      throw new ApiError('Invalid IST date.', 400);
    }
    let subject: SubjectName | null = null;
    if (input.subject !== null && input.subject !== undefined) {
      if (!isValidSubjectForRoom(roomId, input.subject)) {
        throw new ApiError(`Subject must be one of: ${ROOM_PROFILES[roomId].subjects.join(', ')}.`, 400);
      }
      subject = input.subject;
    }
    const tag = sanitizeString(input.tag, FIELD_LIMITS.questTagMax) || null;
    const nowIso = new Date().toISOString();

    const payload = {
      roomId,
      dateKey: input.dateKey,
      title,
      subject,
      tag,
      completed: false,
      completedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    try {
      const ref = await withFirestoreTimeout(
        addDoc(collection(db, 'quests'), payload),
        FIRESTORE_WRITE_TIMEOUT_MS,
        'Connection dropped before this quest was confirmed as saved. Reconnect and try again.',
      );
      return { id: ref.id, ...payload };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      logFirestoreError(err, OperationType.CREATE, 'quests');
      throw new ApiError(formatFriendlyFirestoreError(err), 500, !isBrowserOnline());
    }
  },

  async carryOverQuests(fromDate: string, toDate: string): Promise<{ copied: QuestItem[] }> {
    const roomId = requireRoomSession();
    assertOnline('Carrying over quests');
    if (!isValidDateKey(fromDate) || !isValidDateKey(toDate) || fromDate === toDate) {
      throw new ApiError('Invalid dates for carry-over.', 400);
    }

    const [prevAll, todayAll] = await Promise.all([
      fetchQuestsForDate(fromDate),
      fetchQuestsForDate(toDate),
    ]);

    const existingTitles = new Set(
      todayAll
        .filter((q) => q.roomId === roomId)
        .map((q) => q.title.toLowerCase()),
    );

    const candidates = prevAll
      .filter(
        (q) =>
          q.roomId === roomId &&
          !q.completed &&
          !existingTitles.has(q.title.toLowerCase()),
      )
      .slice(0, 25);

    if (candidates.length === 0) {
      return { copied: [] };
    }

    const nowIso = new Date().toISOString();
    const copied: QuestItem[] = [];
    const batch = writeBatch(db);

    for (const prev of candidates) {
      const newRef = doc(collection(db, 'quests'));
      const payload = {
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
      batch.set(newRef, payload);
      copied.push({ id: newRef.id, ...payload });
    }

    try {
      await withFirestoreTimeout(
        batch.commit(),
        FIRESTORE_WRITE_TIMEOUT_MS,
        'Connection dropped before carried-over quests were confirmed. Reconnect and refresh before retrying.',
      );
      return { copied };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      logFirestoreError(err, OperationType.WRITE, 'quests');
      throw new ApiError(formatFriendlyFirestoreError(err), 500, !isBrowserOnline());
    }
  },

  async updateQuest(
    id: string,
    patch: Partial<Pick<QuestItem, 'title' | 'subject' | 'tag' | 'completed'>>,
  ): Promise<QuestItem> {
    const roomId = requireRoomSession();
    assertOnline('Updating this quest');
    const ref = doc(db, 'quests', id);

    let snap;
    try {
      snap = await withFirestoreTimeout(
        getDoc(ref),
        FIRESTORE_READ_TIMEOUT_MS,
        'Connection dropped while checking this quest. Reconnect and try again.',
      );
    } catch (err) {
      if (err instanceof ApiError) throw err;
      logFirestoreError(err, OperationType.GET, `quests/${id}`);
      throw new ApiError(formatFriendlyFirestoreError(err), 500, !isBrowserOnline());
    }

    if (!snap.exists()) {
      throw new ApiError('Quest not found.', 404);
    }
    const existing = mapQuestDoc(snap.id, snap.data() as Record<string, unknown>);
    if (existing.roomId !== roomId) {
      throw new ApiError('You cannot edit your partner’s quests.', 403);
    }

    const updates: Record<string, unknown> = {
      updatedAt: new Date().toISOString(),
    };

    if (patch.title !== undefined) {
      const title = sanitizeString(patch.title, FIELD_LIMITS.questTitleMax);
      if (!title) throw new ApiError('Quest title cannot be empty.', 400);
      updates.title = title;
    }

    if (patch.subject !== undefined) {
      if (patch.subject === null) {
        updates.subject = null;
      } else if (isValidSubjectForRoom(roomId, patch.subject)) {
        updates.subject = patch.subject;
      } else {
        throw new ApiError(`Subject must be one of: ${ROOM_PROFILES[roomId].subjects.join(', ')}.`, 400);
      }
    }

    if (patch.tag !== undefined) {
      updates.tag = sanitizeString(patch.tag, FIELD_LIMITS.questTagMax) || null;
    }

    if (typeof patch.completed === 'boolean') {
      updates.completed = patch.completed;
      updates.completedAt = patch.completed ? new Date().toISOString() : null;
    }

    try {
      await withFirestoreTimeout(
        updateDoc(ref, updates),
        FIRESTORE_WRITE_TIMEOUT_MS,
        'Connection dropped before this quest update was confirmed. Reconnect and try again.',
      );
      return { ...existing, ...updates } as QuestItem;
    } catch (err) {
      if (err instanceof ApiError) throw err;
      logFirestoreError(err, OperationType.UPDATE, `quests/${id}`);
      throw new ApiError(formatFriendlyFirestoreError(err), 500, !isBrowserOnline());
    }
  },

  async deleteQuest(id: string): Promise<{ ok: boolean }> {
    const roomId = requireRoomSession();
    assertOnline('Deleting this quest');
    const ref = doc(db, 'quests', id);

    try {
      const snap = await withFirestoreTimeout(
        getDoc(ref),
        FIRESTORE_READ_TIMEOUT_MS,
        'Connection dropped while checking this quest. Reconnect and try again.',
      );
      if (!snap.exists()) {
        throw new ApiError('Quest not found.', 404);
      }
      if ((snap.data() as Record<string, unknown>).roomId !== roomId) {
        throw new ApiError('You cannot delete your partner’s quests.', 403);
      }
      await withFirestoreTimeout(
        deleteDoc(ref),
        FIRESTORE_WRITE_TIMEOUT_MS,
        'Connection dropped before this quest deletion was confirmed. Reconnect and try again.',
      );
      return { ok: true };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      logFirestoreError(err, OperationType.DELETE, `quests/${id}`);
      throw new ApiError(formatFriendlyFirestoreError(err), 500, !isBrowserOnline());
    }
  },

  async createSession(input: {
    subject: SubjectName;
    durationSeconds: number;
    note: string | null;
    source: 'timer' | 'manual';
    dateKey: string;
  }): Promise<StudySession> {
    const roomId = requireRoomSession();
    assertOnline('Saving this study session');
    if (!isValidSubjectForRoom(roomId, input.subject)) {
      throw new ApiError(`Subject must be one of: ${ROOM_PROFILES[roomId].subjects.join(', ')}.`, 400);
    }
    const durationSeconds = Math.round(Number(input.durationSeconds));
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > FIELD_LIMITS.maxSessionSeconds) {
      throw new ApiError('Duration must be between 1 second and 24 hours.', 400);
    }
    if (!isValidDateKey(input.dateKey)) {
      throw new ApiError('Invalid IST date.', 400);
    }

    const note = sanitizeString(input.note, FIELD_LIMITS.sessionNoteMax) || null;
    const source: 'timer' | 'manual' = input.source === 'timer' ? 'timer' : 'manual';
    const nowIso = new Date().toISOString();

    const payload = {
      roomId,
      dateKey: input.dateKey,
      subject: input.subject,
      durationSeconds,
      note,
      source,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    try {
      const ref = await withFirestoreTimeout(
        addDoc(collection(db, 'sessions'), payload),
        FIRESTORE_WRITE_TIMEOUT_MS,
        'Connection dropped before this study session was confirmed as saved. Your time is still kept here—reconnect and save again.',
      );
      return { id: ref.id, ...payload };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      logFirestoreError(err, OperationType.CREATE, 'sessions');
      throw new ApiError(formatFriendlyFirestoreError(err), 500, !isBrowserOnline());
    }
  },

  async updateSession(
    id: string,
    patch: Partial<Pick<StudySession, 'subject' | 'durationSeconds' | 'note' | 'dateKey'>>,
  ): Promise<StudySession> {
    const roomId = requireRoomSession();
    assertOnline('Updating this study session');
    const ref = doc(db, 'sessions', id);

    let snap;
    try {
      snap = await withFirestoreTimeout(
        getDoc(ref),
        FIRESTORE_READ_TIMEOUT_MS,
        'Connection dropped while checking this study session. Reconnect and try again.',
      );
    } catch (err) {
      if (err instanceof ApiError) throw err;
      logFirestoreError(err, OperationType.GET, `sessions/${id}`);
      throw new ApiError(formatFriendlyFirestoreError(err), 500, !isBrowserOnline());
    }

    if (!snap.exists()) {
      throw new ApiError('Study session not found.', 404);
    }
    const existing = mapSessionDoc(snap.id, snap.data() as Record<string, unknown>);
    if (existing.roomId !== roomId) {
      throw new ApiError('You cannot edit your partner’s study logs.', 403);
    }

    const updates: Record<string, unknown> = {
      updatedAt: new Date().toISOString(),
    };

    if (patch.subject !== undefined) {
      if (!isValidSubjectForRoom(roomId, patch.subject)) {
        throw new ApiError(`Subject must be one of: ${ROOM_PROFILES[roomId].subjects.join(', ')}.`, 400);
      }
      updates.subject = patch.subject;
    }

    if (patch.durationSeconds !== undefined) {
      const durationSeconds = Math.round(Number(patch.durationSeconds));
      if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > FIELD_LIMITS.maxSessionSeconds) {
        throw new ApiError('Duration must be between 1 second and 24 hours.', 400);
      }
      updates.durationSeconds = durationSeconds;
    }

    if (patch.note !== undefined) {
      updates.note = sanitizeString(patch.note, FIELD_LIMITS.sessionNoteMax) || null;
    }

    if (patch.dateKey !== undefined) {
      if (!isValidDateKey(patch.dateKey)) {
        throw new ApiError('Invalid IST date.', 400);
      }
      updates.dateKey = patch.dateKey;
    }

    try {
      await withFirestoreTimeout(
        updateDoc(ref, updates),
        FIRESTORE_WRITE_TIMEOUT_MS,
        'Connection dropped before this study session update was confirmed. Reconnect and try again.',
      );
      return { ...existing, ...updates } as StudySession;
    } catch (err) {
      if (err instanceof ApiError) throw err;
      logFirestoreError(err, OperationType.UPDATE, `sessions/${id}`);
      throw new ApiError(formatFriendlyFirestoreError(err), 500, !isBrowserOnline());
    }
  },

  async deleteSession(id: string): Promise<{ ok: boolean }> {
    const roomId = requireRoomSession();
    assertOnline('Deleting this study session');
    const ref = doc(db, 'sessions', id);

    try {
      const snap = await withFirestoreTimeout(
        getDoc(ref),
        FIRESTORE_READ_TIMEOUT_MS,
        'Connection dropped while checking this study session. Reconnect and try again.',
      );
      if (!snap.exists()) {
        throw new ApiError('Study session not found.', 404);
      }
      if ((snap.data() as Record<string, unknown>).roomId !== roomId) {
        throw new ApiError('You cannot delete your partner’s study logs.', 403);
      }
      await withFirestoreTimeout(
        deleteDoc(ref),
        FIRESTORE_WRITE_TIMEOUT_MS,
        'Connection dropped before this deletion was confirmed. Reconnect and try again.',
      );
      return { ok: true };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      logFirestoreError(err, OperationType.DELETE, `sessions/${id}`);
      throw new ApiError(formatFriendlyFirestoreError(err), 500, !isBrowserOnline());
    }
  },

  async getWeekStats(dateKey: string, room?: RoomId): Promise<WeekSummary> {
    const callerRoom = requireRoomSession();
    const targetRoom: RoomId = room === 'vortyx' || room === 'vyraxia' ? room : callerRoom;
    if (!isValidDateKey(dateKey)) {
      throw new ApiError('Invalid IST date.', 400);
    }
    const { startDate, endDate, dateKeys } = getWeekDateKeys(dateKey);
    const [allQuests, allSessions] = await Promise.all([
      fetchQuestsForRange(startDate, endDate),
      fetchSessionsForRange(startDate, endDate),
    ]);
    const stats = buildRangeStatsFromRecords(targetRoom, dateKeys, allQuests, allSessions);
    return {
      roomId: targetRoom,
      anchorDate: dateKey,
      startDate,
      endDate,
      ...stats,
    };
  },

  async getMonthStats(monthKey: string, room?: RoomId): Promise<MonthSummary> {
    const callerRoom = requireRoomSession();
    const targetRoom: RoomId = room === 'vortyx' || room === 'vyraxia' ? room : callerRoom;
    if (!isValidMonthKey(monthKey)) {
      throw new ApiError('Invalid month format. Use YYYY-MM.', 400);
    }
    const { startDate, endDate, dateKeys } = getMonthDateKeys(monthKey);
    const [allQuests, allSessions] = await Promise.all([
      fetchQuestsForRange(startDate, endDate),
      fetchSessionsForRange(startDate, endDate),
    ]);
    const stats = buildRangeStatsFromRecords(targetRoom, dateKeys, allQuests, allSessions);
    return {
      roomId: targetRoom,
      monthKey,
      ...stats,
    };
  },

  async getLeaderboard(period: 'day' | 'week' | 'month', dateKey: string): Promise<LeaderboardResponse> {
    requireRoomSession();
    if (!isValidDateKey(dateKey)) {
      throw new ApiError('Invalid IST date.', 400);
    }

    let startDate = dateKey;
    let endDate = dateKey;
    let dateKeys = [dateKey];

    if (period === 'week') {
      const wk = getWeekDateKeys(dateKey);
      startDate = wk.startDate;
      endDate = wk.endDate;
      dateKeys = wk.dateKeys;
    } else if (period === 'month') {
      const mo = getMonthDateKeys(getISTMonthKey(dateKey));
      startDate = mo.startDate;
      endDate = mo.endDate;
      dateKeys = mo.dateKeys;
    }

    const [allQuests, allSessions] =
      period === 'day'
        ? await Promise.all([fetchQuestsForDate(dateKey), fetchSessionsForDate(dateKey)])
        : await Promise.all([
            fetchQuestsForRange(startDate, endDate),
            fetchSessionsForRange(startDate, endDate),
          ]);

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
      const stats = buildRangeStatsFromRecords(id, dateKeys, allQuests, allSessions);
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

    return {
      period,
      anchorDate: dateKey,
      startDate,
      endDate,
      entries,
    };
  },
};
