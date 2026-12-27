export type RoomId = 'vortyx' | 'vyraxia';

export type SubjectName = 'Physics' | 'Chemistry' | 'Math' | 'Biology';

export interface RoomProfile {
  id: RoomId;
  name: string;
  partnerId: RoomId;
  subjects: SubjectName[];
  accentHex: string;
  accentSoftHex: string;
  accentBorderHex: string;
  avatarUrl: string;
}

export const ROOM_PROFILES: Record<RoomId, RoomProfile> = {
  vortyx: {
    id: 'vortyx',
    name: 'Vortyx',
    partnerId: 'vyraxia',
    subjects: ['Physics', 'Chemistry', 'Math'],
    accentHex: '#2C4A7C',
    accentSoftHex: '#EEF2F8',
    accentBorderHex: '#CAD5E8',
    avatarUrl: '/src/assets/images/avatar_vortyx_1798392231394.jpg',
  },
  vyraxia: {
    id: 'vyraxia',
    name: 'Vyraxia',
    partnerId: 'vortyx',
    subjects: ['Physics', 'Chemistry', 'Biology'],
    accentHex: '#9E4260',
    accentSoftHex: '#FBF0F3',
    accentBorderHex: '#E8CAD4',
    avatarUrl: '/src/assets/images/avatar_vyraxia_1798392232014.jpg',
  },
};

export const SUBJECT_COLORS: Record<SubjectName, string> = {
  Physics: '#2C4A7C',
  Chemistry: '#2D6A4F',
  Math: '#B4691E',
  Biology: '#9E4260',
};

export const ASSET_URLS = {
  roomGateDesk: '/src/assets/images/room_gate_desk_1798392231076.jpg',
  exportPastel: '/src/assets/images/export_theme_pastel_1798392229902.jpg',
  exportStarry: '/src/assets/images/export_theme_starry_1798392231233.jpg',
};

export const FIELD_LIMITS = {
  questTitleMax: 140,
  questTagMax: 32,
  sessionNoteMax: 160,
  roomCodeMin: 4,
  roomCodeMax: 64,
  maxSessionSeconds: 24 * 3600,
};

export interface QuestItem {
  id: string;
  roomId: RoomId;
  dateKey: string; // YYYY-MM-DD in IST
  title: string;
  subject: SubjectName | null;
  tag: string | null;
  completed: boolean;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StudySession {
  id: string;
  roomId: RoomId;
  dateKey: string; // YYYY-MM-DD in IST
  subject: SubjectName;
  durationSeconds: number;
  note: string | null;
  source: 'timer' | 'manual';
  createdAt: string;
  updatedAt: string;
}

export interface DaySummary {
  roomId: RoomId;
  dateKey: string;
  quests: QuestItem[];
  sessions: StudySession[];
  questsTotal: number;
  questsCompleted: number;
  totalSeconds: number;
  subjectSeconds: Record<string, number>;
}

export interface PeriodDayPoint {
  dateKey: string;
  totalSeconds: number;
  questsTotal: number;
  questsCompleted: number;
}

export interface WeekSummary {
  roomId: RoomId;
  anchorDate: string;
  startDate: string;
  endDate: string;
  totalSeconds: number;
  questsTotal: number;
  questsCompleted: number;
  activeDays: number;
  subjectSeconds: Record<string, number>;
  days: PeriodDayPoint[];
}

export interface MonthSummary {
  roomId: RoomId;
  monthKey: string; // YYYY-MM
  totalSeconds: number;
  questsTotal: number;
  questsCompleted: number;
  activeDays: number;
  subjectSeconds: Record<string, number>;
  days: PeriodDayPoint[];
}

export interface LeaderboardEntry {
  roomId: RoomId;
  name: string;
  subjects: SubjectName[];
  totalSeconds: number;
  questsTotal: number;
  questsCompleted: number;
  activeDays: number;
  subjectSeconds: Record<string, number>;
}

export interface LeaderboardResponse {
  period: 'day' | 'week' | 'month';
  anchorDate: string;
  startDate: string;
  endDate: string;
  entries: Record<RoomId, LeaderboardEntry>;
}

export interface AuthStatusResponse {
  configured: boolean;
  managedByEnv: boolean;
}

export interface UnlockResponse {
  token: string;
  roomId: RoomId;
  profile: RoomProfile;
  partnerProfile: RoomProfile;
  todayKey: string;
}

export interface ActiveTimerDraft {
  subject: SubjectName;
  elapsedSeconds: number;
  running: boolean;
  startedAtMs: number | null;
  dateKey: string;
}
