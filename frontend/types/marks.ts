export type ExamType = "FA" | "SA" | "UNIT_TEST" | "TERM" | "OTHER";
export type ExamStatus = "draft" | "open" | "published" | "locked";
export type MarkAttendanceStatus = "present" | "absent" | "exempt";

export interface ExamSubject {
  name: string;
  maxMarks: number;
  passMarks: number;
  order?: number;
}

export interface ExamItem {
  _id: string;
  academicYear: string;
  name: string;
  type: ExamType;
  term?: string;
  applicableGrades: string[];
  defaultMaxMarks: number;
  defaultPassMarks: number;
  subjects: ExamSubject[];
  startDate?: string;
  endDate?: string;
  status: ExamStatus;
  publishedAt?: string;
  stats?: { entries: number; studentsMarked: number };
}

export interface ExamsListResponse {
  academicYear: string;
  grades: string[];
  exams: ExamItem[];
}

export interface TeacherMarkSlot {
  grade: string;
  section: string;
  label: string;
  subject: string;
  isClassTeacher: boolean;
  studentCount: number;
  markedCount: number;
}

export interface TeacherMarksClassesResponse {
  academicYear: string;
  exams: Array<{
    _id: string;
    name: string;
    type: ExamType;
    term?: string;
    status: ExamStatus;
    defaultMaxMarks: number;
    defaultPassMarks: number;
  }>;
  selectedExamId: string | null;
  slots: TeacherMarkSlot[];
  classTeacherClasses: Array<{ grade: string; section: string; label: string }>;
}

export interface MarkSheetRow {
  studentId: string;
  name: string;
  admissionNo: string;
  marksObtained: number | null;
  attendanceStatus: MarkAttendanceStatus;
  gradeLetter: string;
  remarks: string;
}

export interface MarkSheetResponse {
  exam: {
    _id: string;
    name: string;
    type: ExamType;
    status: ExamStatus;
    academicYear: string;
  };
  class: { grade: string; section: string; label: string };
  subject: { name: string; maxMarks: number; passMarks: number };
  canWrite: boolean;
  rows: MarkSheetRow[];
}

export interface ClassSummaryResponse {
  exam: {
    _id: string;
    name: string;
    type: ExamType;
    status: ExamStatus;
    academicYear: string;
  };
  class: { grade: string; section: string; label: string };
  classes: Array<{ grade: string; section: string; label: string }>;
  subjects: string[];
  rows: Array<{
    studentId: string;
    name: string;
    admissionNo: string;
    bySubject: Record<
      string,
      {
        marksObtained: number | null;
        maxMarks: number;
        attendanceStatus: MarkAttendanceStatus;
        gradeLetter: string;
      } | null
    >;
    totalObtained: number;
    totalMax: number;
    percentage: number;
    overallGrade: string;
  }>;
}

export interface PublishedExamSubjectRow {
  subject: string;
  marksObtained: number | null;
  maxMarks: number;
  passMarks: number;
  attendanceStatus: MarkAttendanceStatus;
  gradeLetter: string;
  passed: boolean | null;
  remarks?: string;
}

export interface PublishedExamResult {
  examId: string;
  examName: string;
  examType: string;
  term?: string;
  startDate?: string;
  endDate?: string;
  publishedAt?: string;
  totalObtained: number;
  totalMax: number;
  percentage: number;
  overallGrade: string;
  passedAll: boolean;
  subjects: PublishedExamSubjectRow[];
}

export interface ChildMarksResponse {
  academicYear: string;
  exams: PublishedExamResult[];
}
