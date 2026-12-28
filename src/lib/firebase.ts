import { initializeApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';

export const firebaseConfig = {
  apiKey: 'AIzaSyAftsL7x19_F6NO-0dTy5xlDWCPfJjRlgA',
  authDomain: 'studylog-ae935.firebaseapp.com',
  projectId: 'studylog-ae935',
  storageBucket: 'studylog-ae935.firebasestorage.app',
  messagingSenderId: '184227466587',
  appId: '1:184227466587:web:25d50489e1e20f007f1e7e',
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
} as const;

export type OperationTypeValue = (typeof OperationType)[keyof typeof OperationType];

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationTypeValue;
  path: string | null;
  projectId: string;
}

export function extractFirestoreCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && typeof (error as { code: unknown }).code === 'string') {
    return (error as { code: string }).code;
  }
  return '';
}

export function formatFriendlyFirestoreError(error: unknown): string {
  const code = extractFirestoreCode(error);
  const raw = error instanceof Error ? error.message : String(error);

  if (code === 'permission-denied' || raw.includes('Missing or insufficient permissions')) {
    return 'Firestore blocked access. Open Firebase Console (studylog-ae935) → Firestore Database → Rules, publish the rules from firestore.rules, and retry.';
  }
  if (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    raw.toLowerCase().includes('client is offline') ||
    raw.toLowerCase().includes('failed to fetch') ||
    raw.toLowerCase().includes('network')
  ) {
    return 'You appear to be offline or the connection dropped. Nothing was confirmed as saved—reconnect and try again.';
  }
  if (code === 'resource-exhausted' || raw.toLowerCase().includes('quota exceeded')) {
    return 'Firebase free-tier daily quota was reached. Quota resets tomorrow.';
  }
  if (code === 'not-found') {
    return 'Firestore database not found. Make sure Firestore Database is created in studylog-ae935.';
  }
  return raw || 'A database error occurred. Please try again.';
}

export function logFirestoreError(
  error: unknown,
  operationType: OperationTypeValue,
  path: string | null,
): void {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    projectId: firebaseConfig.projectId,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
}

export const FIRESTORE_RULES_SNIPPET = `rules_version = '2';

service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if false;
    }

    function isValidId(id) {
      return id is string && id.size() > 0 && id.size() <= 128 && id.matches('^[a-zA-Z0-9_\\\\-]+$');
    }

    function isValidDateKey(val) {
      return val is string && val.size() == 10 && val.matches('^\\\\d{4}-\\\\d{2}-\\\\d{2}$');
    }

    function isValidIso(val) {
      return val is string && val.size() >= 10 && val.size() <= 40;
    }

    function isValidSubjectForRoom(roomId, subject) {
      return (roomId == 'vortyx' && subject in ['Physics', 'Chemistry', 'Math'])
        || (roomId == 'vyraxia' && subject in ['Physics', 'Chemistry', 'Biology']);
    }

    function isValidRoom(data, roomId) {
      return roomId in ['vortyx', 'vyraxia']
        && data.keys().hasAll(['id', 'displayName', 'subjects', 'codeSalt', 'codeHash', 'createdAt'])
        && data.keys().hasOnly(['id', 'displayName', 'subjects', 'codeSalt', 'codeHash', 'createdAt'])
        && data.id == roomId
        && data.displayName is string && data.displayName.size() > 0 && data.displayName.size() <= 40
        && data.subjects is list && data.subjects.size() == 3
        && data.codeSalt is string && data.codeSalt.size() == 32 && data.codeSalt.matches('^[a-f0-9]+$')
        && data.codeHash is string && data.codeHash.size() == 64 && data.codeHash.matches('^[a-f0-9]+$')
        && isValidIso(data.createdAt);
    }

    function isValidQuest(data) {
      return data.keys().hasAll(['roomId', 'dateKey', 'title', 'subject', 'tag', 'completed', 'completedAt', 'createdAt', 'updatedAt'])
        && data.keys().hasOnly(['roomId', 'dateKey', 'title', 'subject', 'tag', 'completed', 'completedAt', 'createdAt', 'updatedAt'])
        && data.roomId in ['vortyx', 'vyraxia']
        && isValidDateKey(data.dateKey)
        && data.title is string && data.title.size() > 0 && data.title.size() <= 140
        && (data.subject == null || isValidSubjectForRoom(data.roomId, data.subject))
        && (data.tag == null || (data.tag is string && data.tag.size() <= 32))
        && data.completed is bool
        && (data.completedAt == null || isValidIso(data.completedAt))
        && isValidIso(data.createdAt)
        && isValidIso(data.updatedAt);
    }

    function isValidSession(data) {
      return data.keys().hasAll(['roomId', 'dateKey', 'subject', 'durationSeconds', 'note', 'source', 'createdAt', 'updatedAt'])
        && data.keys().hasOnly(['roomId', 'dateKey', 'subject', 'durationSeconds', 'note', 'source', 'createdAt', 'updatedAt'])
        && data.roomId in ['vortyx', 'vyraxia']
        && isValidDateKey(data.dateKey)
        && isValidSubjectForRoom(data.roomId, data.subject)
        && data.durationSeconds is int && data.durationSeconds > 0 && data.durationSeconds <= 86400
        && (data.note == null || (data.note is string && data.note.size() <= 160))
        && data.source in ['timer', 'manual']
        && isValidIso(data.createdAt)
        && isValidIso(data.updatedAt);
    }

    match /rooms/{roomId} {
      allow get: if roomId in ['vortyx', 'vyraxia'];
      allow list: if false;
      allow create: if isValidId(roomId) && isValidRoom(request.resource.data, roomId);
      allow update, delete: if false;
    }

    match /quests/{questId} {
      allow get: if isValidId(questId);
      allow list: if request.query.limit <= 600;
      allow create: if isValidId(questId) && isValidQuest(request.resource.data);
      allow update: if isValidId(questId)
        && isValidQuest(request.resource.data)
        && request.resource.data.roomId == resource.data.roomId
        && request.resource.data.createdAt == resource.data.createdAt
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['title', 'subject', 'tag', 'completed', 'completedAt', 'updatedAt']);
      allow delete: if isValidId(questId);
    }

    match /sessions/{sessionId} {
      allow get: if isValidId(sessionId);
      allow list: if request.query.limit <= 600;
      allow create: if isValidId(sessionId) && isValidSession(request.resource.data);
      allow update: if isValidId(sessionId)
        && isValidSession(request.resource.data)
        && request.resource.data.roomId == resource.data.roomId
        && request.resource.data.createdAt == resource.data.createdAt
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['subject', 'durationSeconds', 'note', 'dateKey', 'updatedAt']);
      allow delete: if isValidId(sessionId);
    }
  }
}`;
