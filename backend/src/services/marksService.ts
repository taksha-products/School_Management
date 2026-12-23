import { Types } from "mongoose";

import { ClassAssignment } from "../models/ClassAssignment";
import { Exam, type IExam, type IExamSubject } from "../models/Exam";
import { Student } from "../models/Student";
import { StudentMark, type MarkAttendanceStatus } from "../models/StudentMark";
import {
  classLabel,
  classStudentFilter,
  type ClassRef,
  type SchoolContext
} from "./classAccess";

/** Standard Indian CBSE-style 9-point grade letter from percentage. */
export const computeGradeLetter = (
  marksObtained: number | null,
  maxMarks: number,
  attendanceStatus: MarkAttendanceStatus
): string => {
  if (attendanceStatus === "absent") return "AB";
  if (attendanceStatus === "exempt") return "EX";
  if (marksObtained === null || maxMarks <= 0) return "";
  const pct = (marksObtained / maxMarks) * 100;
  if (pct >= 91) return "A1";
  if (pct >= 81) return "A2";
  if (pct >= 71) return "B1";
  if (pct >= 61) return "B2";
  if (pct >= 51) return "C1";
  if (pct >= 41) return "C2";
  if (pct >= 33) return "D";
  return "E";
};

export interface SubjectSpec {
  name: string;
  maxMarks: number;
  passMarks: number;
}

/** Resolves a subject's max/pass marks from the exam config, falling back to exam defaults. */
export const resolveExamSubject = (exam: Pick<IExam, "subjects" | "defaultMaxMarks" | "defaultPassMarks">, subjectName: string): SubjectSpec => {
  const clean = subjectName.trim();
  const match = (exam.subjects ?? []).find(
    (s: IExamSubject) => s.name.trim().toLowerCase() === clean.toLowerCase()
  );
  if (match) {
    return {
      name: match.name.trim(),
      maxMarks: match.maxMarks,
      passMarks: match.passMarks
    };
  }
  return {
    name: clean,
    maxMarks: exam.defaultMaxMarks,
    passMarks: exam.defaultPassMarks
  };
};

export interface TeacherMarkAccess {
  canEdit: boolean;
  canViewSummary: boolean;
  isClassTeacher: boolean;
  assignedSubjects: string[];
}

/**
 * Checks whether a user (orgAdmin or teacher) can enter marks for (class, subject)
 * and whether they can view the full class summary.
 */
export const checkMarksAccess = async (params: {
  ctx: SchoolContext;
  userId: string;
  role: string;
  ref: ClassRef;
  subject?: string;
}): Promise<TeacherMarkAccess> => {
  if (params.role === "orgAdmin" || params.role === "superAdmin") {
    return { canEdit: true, canViewSummary: true, isClassTeacher: false, assignedSubjects: [] };
  }

  const assignments = await ClassAssignment.find({
    organizationId: params.ctx.orgId,
    academicYear: params.ctx.academicYear,
    grade: params.ref.grade,
    section: params.ref.section,
    teacherId: new Types.ObjectId(params.userId)
  }).lean();

  const isClassTeacher = assignments.some((a) => a.kind === "classTeacher");
  const assignedSubjects = assignments
    .filter((a) => a.kind === "subjectTeacher" && a.subject)
    .map((a) => a.subject!.trim());

  if (!params.subject) {
    return {
      canEdit: isClassTeacher || assignedSubjects.length > 0,
      canViewSummary: isClassTeacher,
      isClassTeacher,
      assignedSubjects
    };
  }

  const target = params.subject.trim().toLowerCase();
  const matchesSubject = assignedSubjects.some((s) => s.toLowerCase() === target);

  return {
    canEdit: isClassTeacher || matchesSubject,
    canViewSummary: isClassTeacher,
    isClassTeacher,
    assignedSubjects
  };
};

export interface TeacherMarkSlot {
  grade: string;
  section: string;
  label: string;
  subject: string;
  isClassTeacher: boolean;
  studentCount: number;
  markedCount: number;
}

/**
 * Lists every (class, subject) slot a teacher can enter marks for in a given exam.
 * - Subject teachers get one slot per assigned (class, subject) — e.g. Social across 5 classes.
 * - Class teachers get all subjects configured on the exam for their class (plus any subject assignments).
 */
export const getTeacherMarkSlots = async (params: {
  ctx: SchoolContext;
  teacherId: string;
  exam: IExam;
}): Promise<{ slots: TeacherMarkSlot[]; classTeacherClasses: Array<ClassRef & { label: string }> }> => {
  const assignments = await ClassAssignment.find({
    organizationId: params.ctx.orgId,
    academicYear: params.ctx.academicYear,
    teacherId: new Types.ObjectId(params.teacherId)
  }).lean();

  const applicable = new Set(params.exam.applicableGrades);
  const examSubjects = (params.exam.subjects ?? [])
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((s) => s.name.trim());

  const slotMap = new Map<string, { grade: string; section: string; subject: string; isClassTeacher: boolean }>();
  const classTeacherClassesMap = new Map<string, ClassRef & { label: string }>();

  for (const a of assignments) {
    if (applicable.size > 0 && !applicable.has(a.grade)) continue;
    const clsKey = `${a.grade}\u0000${a.section}`;

    if (a.kind === "classTeacher") {
      classTeacherClassesMap.set(clsKey, {
        grade: a.grade,
        section: a.section,
        label: classLabel({ grade: a.grade, section: a.section })
      });
      for (const subj of examSubjects) {
        const k = `${clsKey}\u0000${subj.toLowerCase()}`;
        slotMap.set(k, { grade: a.grade, section: a.section, subject: subj, isClassTeacher: true });
      }
    } else if (a.kind === "subjectTeacher" && a.subject) {
      const subj = a.subject.trim();
      const k = `${clsKey}\u0000${subj.toLowerCase()}`;
      const existing = slotMap.get(k);
      slotMap.set(k, {
        grade: a.grade,
        section: a.section,
        subject: existing?.subject ?? subj,
        isClassTeacher: existing?.isClassTeacher ?? false
      });
    }
  }

  const slotsRaw = Array.from(slotMap.values());
  if (slotsRaw.length === 0) {
    return { slots: [], classTeacherClasses: Array.from(classTeacherClassesMap.values()) };
  }

  // Count students per unique class and marks per (class, subject)
  const uniqueClasses = Array.from(
    new Map(slotsRaw.map((s) => [`${s.grade}\u0000${s.section}`, { grade: s.grade, section: s.section }])).values()
  );

  const [studentCounts, markCounts] = await Promise.all([
    Promise.all(
      uniqueClasses.map(async (ref) => ({
        key: `${ref.grade}\u0000${ref.section}`,
        count: await Student.countDocuments(classStudentFilter(params.ctx.orgId, ref))
      }))
    ),
    StudentMark.aggregate<{ _id: { grade: string; section: string; subject: string }; count: number }>([
      {
        $match: {
          organizationId: params.ctx.orgId,
          examId: params.exam._id
        }
      },
      {
        $group: {
          _id: { grade: "$grade", section: "$section", subject: "$subject" },
          count: { $sum: 1 }
        }
      }
    ])
  ]);

  const studentCountMap = new Map(studentCounts.map((c) => [c.key, c.count]));
  const markCountMap = new Map(
    markCounts.map((m) => [
      `${m._id.grade}\u0000${m._id.section}\u0000${m._id.subject.toLowerCase()}`,
      m.count
    ])
  );

  const slots: TeacherMarkSlot[] = slotsRaw
    .map((s) => {
      const clsKey = `${s.grade}\u0000${s.section}`;
      return {
        grade: s.grade,
        section: s.section,
        label: classLabel({ grade: s.grade, section: s.section }),
        subject: s.subject,
        isClassTeacher: s.isClassTeacher,
        studentCount: studentCountMap.get(clsKey) ?? 0,
        markedCount: markCountMap.get(`${clsKey}\u0000${s.subject.toLowerCase()}`) ?? 0
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }) || a.subject.localeCompare(b.subject));

  return {
    slots,
    classTeacherClasses: Array.from(classTeacherClassesMap.values()).sort((a, b) =>
      a.label.localeCompare(b.label, undefined, { numeric: true })
    )
  };
};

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

/**
 * Builds published exam results for one student (used by parent portal & mobile app,
 * and also by admin/teacher student report card when includeDrafts=true).
 */
export const buildStudentMarksReport = async (params: {
  organizationId: string | Types.ObjectId;
  studentId: string | Types.ObjectId;
  academicYear: string;
  publishedOnly: boolean;
}): Promise<PublishedExamResult[]> => {
  const orgId = new Types.ObjectId(String(params.organizationId));
  const studentObjId = new Types.ObjectId(String(params.studentId));

  const examFilter: Record<string, unknown> = {
    organizationId: orgId,
    academicYear: params.academicYear
  };
  if (params.publishedOnly) {
    examFilter.status = { $in: ["published", "locked"] };
  }

  const exams = await Exam.find(examFilter).sort({ createdAt: 1 }).lean();
  if (exams.length === 0) return [];

  const examIds = exams.map((e) => e._id);
  const marks = await StudentMark.find({
    organizationId: orgId,
    studentId: studentObjId,
    examId: { $in: examIds }
  }).lean();

  const marksByExam = new Map<string, typeof marks>();
  for (const m of marks) {
    const k = String(m.examId);
    const list = marksByExam.get(k) ?? [];
    list.push(m);
    marksByExam.set(k, list);
  }

  const results: PublishedExamResult[] = [];
  for (const exam of exams) {
    const rows = marksByExam.get(String(exam._id)) ?? [];
    if (rows.length === 0) continue;

    const subjectOrder = new Map(
      (exam.subjects ?? []).map((s, idx) => [s.name.trim().toLowerCase(), s.order ?? idx])
    );

    const subjects: PublishedExamSubjectRow[] = rows
      .map((r) => {
        const passed =
          r.attendanceStatus === "exempt"
            ? null
            : r.attendanceStatus === "absent"
              ? false
              : r.marksObtained !== null && r.marksObtained >= r.passMarks;
        return {
          subject: r.subject,
          marksObtained: r.marksObtained,
          maxMarks: r.maxMarks,
          passMarks: r.passMarks,
          attendanceStatus: r.attendanceStatus,
          gradeLetter: r.gradeLetter,
          passed,
          remarks: r.remarks
        };
      })
      .sort((a, b) => {
        const oa = subjectOrder.get(a.subject.toLowerCase()) ?? 999;
        const ob = subjectOrder.get(b.subject.toLowerCase()) ?? 999;
        return oa - ob || a.subject.localeCompare(b.subject);
      });

    let totalObtained = 0;
    let totalMax = 0;
    let passedAll = true;
    for (const s of subjects) {
      if (s.attendanceStatus === "exempt") continue;
      totalMax += s.maxMarks;
      if (s.attendanceStatus === "present" && s.marksObtained !== null) {
        totalObtained += s.marksObtained;
      }
      if (s.passed === false) {
        passedAll = false;
      }
    }

    const percentage = totalMax > 0 ? Math.round((totalObtained / totalMax) * 1000) / 10 : 0;
    const overallGrade = computeGradeLetter(totalObtained, totalMax, "present");

    results.push({
      examId: String(exam._id),
      examName: exam.name,
      examType: exam.type,
      term: exam.term,
      startDate: exam.startDate,
      endDate: exam.endDate,
      publishedAt: exam.publishedAt ? exam.publishedAt.toISOString() : undefined,
      totalObtained,
      totalMax,
      percentage,
      overallGrade,
      passedAll,
      subjects
    });
  }

  return results;
};
