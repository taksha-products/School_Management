import { Types } from "mongoose";

import { resolveAttendanceSettings, type AttendanceSettings } from "../config/attendance";
import { ClassAssignment } from "../models/ClassAssignment";
import { Organization } from "../models/Organization";
import { SubstituteAssignment } from "../models/SubstituteAssignment";
import { User } from "../models/User";
import { resolveAcademicYear } from "../utils/academicYear";
import { resolveOrgGradeConfig, type OrgGradeConfig } from "../utils/orgGradeConfig";

/**
 * Classes of a school and who may work with each one. A class is a grade plus a section;
 * the section is "" for a grade the school does not split into sections.
 */
export interface ClassRef {
  grade: string;
  section: string;
}

export const classLabel = ({ grade, section }: ClassRef): string =>
  section ? `${grade}-${section}` : grade;

/** Everything a request about classes needs to know about the school. */
export interface SchoolContext {
  orgId: Types.ObjectId;
  orgName: string;
  academicYear: string;
  gradeConfig: OrgGradeConfig;
  attendance: AttendanceSettings;
}

export const loadSchoolContext = async (orgId: string | Types.ObjectId): Promise<SchoolContext | null> => {
  const org = await Organization.findById(orgId)
    .select("name displayName institutionType grades currentAcademicYear attendance")
    .lean();
  if (!org) return null;
  return {
    orgId: new Types.ObjectId(String(org._id)),
    orgName: org.displayName || org.name,
    academicYear: resolveAcademicYear(org.currentAcademicYear),
    gradeConfig: resolveOrgGradeConfig(org),
    attendance: resolveAttendanceSettings(org.attendance)
  };
};

/** Every class the school has set up, in the order the school lists its grades. */
export const schoolClasses = (config: OrgGradeConfig): ClassRef[] =>
  config.grades.flatMap((grade) =>
      grade.sections.length > 0
        ? grade.sections.map((section) => ({ grade: grade.label, section }))
        : [{ grade: grade.label, section: "" }]
    );

/** Reads grade and section from a request; null unless they name one of the school's classes. */
export const parseClassRef = (
  config: OrgGradeConfig,
  grade: unknown,
  section: unknown
): ClassRef | null => {
  if (typeof grade !== "string") return null;
  const sectionText = typeof section === "string" ? section.trim() : "";
  const ref = { grade: grade.trim(), section: sectionText };
  return schoolClasses(config).some((c) => c.grade === ref.grade && c.section === ref.section)
    ? ref
    : null;
};

/** Mongo filter for the active students of a class. */
export const classStudentFilter = (orgId: Types.ObjectId, ref: ClassRef): Record<string, unknown> => ({
  organizationId: orgId,
  grade: ref.grade,
  section: ref.section ? ref.section : { $in: [null, ""] },
  status: "active"
});

/** True when the user is an active staff member with the Teacher role in this school. */
export const isActiveTeacher = async (orgId: Types.ObjectId, userId: string): Promise<boolean> =>
  Types.ObjectId.isValid(userId) &&
  Boolean(
    await User.exists({
      _id: userId,
      organizationId: orgId,
      role: "staff",
      staffRole: "teacher",
      isActive: true
    })
  );

export interface TeacherClassRole {
  classTeacher: boolean;
  /** Subjects the teacher takes in this class. */
  subjects: string[];
  /** The substitute assignment covering this class on the date, if any. */
  substituteUntil: string | null;
}

const emptyRole = (): TeacherClassRole => ({ classTeacher: false, subjects: [], substituteUntil: null });

export const hasAnyRole = (role: TeacherClassRole): boolean =>
  role.classTeacher || role.subjects.length > 0 || role.substituteUntil !== null;

/** Class teachers and the day's substitute may take attendance; subject teachers only view. */
export const canMarkAs = (role: TeacherClassRole): "classTeacher" | "substitute" | null =>
  role.classTeacher ? "classTeacher" : role.substituteUntil !== null ? "substitute" : null;

const key = (ref: ClassRef): string => `${ref.grade}\u0000${ref.section}`;

/**
 * Every class a teacher works with on a date: as class teacher or subject teacher this
 * academic year, or as the substitute covering the class that day.
 */
export const teacherClasses = async (
  ctx: SchoolContext,
  teacherId: string,
  date: string
): Promise<Map<string, ClassRef & TeacherClassRole>> => {
  const teacher = new Types.ObjectId(teacherId);
  const [assignments, substitutes] = await Promise.all([
    ClassAssignment.find({ organizationId: ctx.orgId, academicYear: ctx.academicYear, teacherId: teacher }).lean(),
    SubstituteAssignment.find({
      organizationId: ctx.orgId,
      teacherId: teacher,
      fromDate: { $lte: date },
      toDate: { $gte: date }
    }).lean()
  ]);

  const valid = new Set(schoolClasses(ctx.gradeConfig).map(key));
  const result = new Map<string, ClassRef & TeacherClassRole>();
  const entry = (ref: ClassRef): (ClassRef & TeacherClassRole) | null => {
    const k = key(ref);
    // A class the school has since removed from its grades is left out.
    if (!valid.has(k)) return null;
    let found = result.get(k);
    if (!found) {
      found = { grade: ref.grade, section: ref.section, ...emptyRole() };
      result.set(k, found);
    }
    return found;
  };

  for (const a of assignments) {
    const e = entry(a);
    if (!e) continue;
    if (a.kind === "classTeacher") e.classTeacher = true;
    else if (a.subject && !e.subjects.includes(a.subject)) e.subjects.push(a.subject);
  }
  for (const s of substitutes) {
    const e = entry(s);
    if (e && (!e.substituteUntil || s.toDate > e.substituteUntil)) e.substituteUntil = s.toDate;
  }
  return result;
};

/** The teacher's role in one class on a date (all false when they have none). */
export const teacherRoleInClass = async (
  ctx: SchoolContext,
  teacherId: string,
  ref: ClassRef,
  date: string
): Promise<TeacherClassRole> =>
  (await teacherClasses(ctx, teacherId, date)).get(key(ref)) ?? emptyRole();

/** Puts classes in the school's own order (as in schoolClasses). */
export const sortClasses = <T extends ClassRef>(config: OrgGradeConfig, classes: T[]): T[] => {
  const order = new Map(schoolClasses(config).map((ref, index) => [key(ref), index]));
  return [...classes].sort(
    (a, b) => (order.get(key(a)) ?? Number.MAX_SAFE_INTEGER) - (order.get(key(b)) ?? Number.MAX_SAFE_INTEGER)
  );
};
