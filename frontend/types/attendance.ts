export type AttendanceStatus = "present" | "absent" | "late" | "leave";
export type AttendanceSessionKey = "day" | "am" | "pm";
export type AttendanceMarkerRole = "classTeacher" | "substitute" | "admin";

export interface AttendanceSessionInfo {
  key: AttendanceSessionKey;
  label: string;
}

export interface AttendanceSettings {
  sessionsPerDay: 1 | 2;
  /** Set while a change of mode waits for its first day (YYYY-MM-DD). */
  sessionsPerDayFrom: string | null;
  previousSessionsPerDay: 1 | 2 | null;
  morningLabel: string;
  afternoonLabel: string;
  weeklyOffDays: number[];
  sessions: AttendanceSessionInfo[];
  today: string;
  academicYear?: string;
}

export interface StatusCounts {
  present: number;
  absent: number;
  late: number;
  leave: number;
}

export interface RecordMeta {
  markedByName: string;
  markedByRole: AttendanceMarkerRole;
  markedAt: string;
  updatedByName: string | null;
  updatedByRole: AttendanceMarkerRole | null;
  updatedAt: string | null;
}

export interface SheetStudent {
  _id: string;
  name: string;
  admissionNo: string | null;
  inClass: boolean;
  status: AttendanceStatus | null;
}

export interface ClassSheet {
  class: { grade: string; section: string; label: string };
  date: string;
  today: string;
  session: AttendanceSessionKey;
  sessions: AttendanceSessionInfo[];
  offDay: boolean;
  canEdit: boolean;
  reason: string | null;
  markAs: AttendanceMarkerRole | null;
  record: RecordMeta | null;
  prefilledFrom: "am" | null;
  students: SheetStudent[];
}

export interface MyClass {
  grade: string;
  section: string;
  label: string;
  classTeacher: boolean;
  subjects: string[];
  substituteUntil: string | null;
  canMark: boolean;
  studentCount: number;
  sessions: Array<AttendanceSessionInfo & { marked: boolean; markedByName: string | null; absent: number | null }>;
}

export interface MyClassesResponse {
  date: string;
  today: string;
  offDay: boolean;
  sessions: AttendanceSessionInfo[];
  classes: MyClass[];
}

export interface TeacherRef {
  _id: string;
  name: string;
  isActive: boolean;
}

export interface SchoolClass {
  grade: string;
  section: string;
  label: string;
  studentCount: number;
  classTeacher: TeacherRef | null;
  subjectTeachers: Array<{ _id: string; subject: string; teacher: TeacherRef }>;
  substitutes: Array<{
    _id: string;
    teacher: TeacherRef;
    fromDate: string;
    toDate: string;
    reason: string | null;
    current: boolean;
  }>;
}

export interface ClassesResponse {
  academicYear: string;
  today: string;
  classes: SchoolClass[];
  teachers: Array<{ _id: string; name: string; employeeId: string | null }>;
}

export interface OverviewClass {
  grade: string;
  section: string;
  label: string;
  studentCount: number;
  classTeacher: string | null;
  substitute: string | null;
  sessions: Array<
    AttendanceSessionInfo & { marked: boolean; markedByName: string | null; counts: StatusCounts | null }
  >;
}

export interface OverviewResponse {
  date: string;
  today: string;
  offDay: boolean;
  sessions: AttendanceSessionInfo[];
  classes: OverviewClass[];
}

export interface StudentSummary {
  _id: string;
  name: string;
  admissionNo: string | null;
  inClass: boolean;
  marked: number;
  present: number;
  absent: number;
  late: number;
  leave: number;
  percentage: number | null;
}

export interface SummaryResponse {
  class: { grade: string; section: string; label: string };
  month: string;
  sessionsMarked: number;
  students: StudentSummary[];
}

export interface ChildAttendanceMonth {
  month: string;
  today: string;
  sessions: AttendanceSessionInfo[];
  sessionLabels: Record<AttendanceSessionKey, string>;
  weeklyOffDays: number[];
  days: Array<{ date: string; sessions: Partial<Record<AttendanceSessionKey, AttendanceStatus>> }>;
  summary: StatusCounts & { marked: number; percentage: number | null };
}
