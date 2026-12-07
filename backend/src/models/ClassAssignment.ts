import { model, Schema, type Document, type Types } from "mongoose";

/**
 * A teacher's link to one class (grade + section) for one academic year: either the class
 * teacher (one per class) or a subject teacher (any number). Section is "" for a grade
 * without sections.
 */
export const CLASS_ASSIGNMENT_KINDS = ["classTeacher", "subjectTeacher"] as const;
export type ClassAssignmentKind = (typeof CLASS_ASSIGNMENT_KINDS)[number];

export interface IClassAssignment extends Document {
  organizationId: Types.ObjectId;
  academicYear: string;
  grade: string;
  section: string;
  teacherId: Types.ObjectId;
  kind: ClassAssignmentKind;
  /** Set for subject teachers, e.g. "Mathematics". */
  subject?: string;
  createdBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const classAssignmentSchema = new Schema<IClassAssignment>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    academicYear: { type: String, required: true },
    grade: { type: String, required: true, trim: true },
    section: { type: String, default: "", trim: true },
    teacherId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    kind: { type: String, enum: CLASS_ASSIGNMENT_KINDS, required: true },
    subject: { type: String, trim: true, maxlength: 60 },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" }
  },
  { timestamps: true }
);

// One class teacher per class per year.
classAssignmentSchema.index(
  { organizationId: 1, academicYear: 1, grade: 1, section: 1 },
  { unique: true, partialFilterExpression: { kind: "classTeacher" } }
);
// The same teacher is not added twice for the same subject in a class.
classAssignmentSchema.index(
  { organizationId: 1, academicYear: 1, grade: 1, section: 1, teacherId: 1, subject: 1 },
  { unique: true, partialFilterExpression: { kind: "subjectTeacher" } }
);
classAssignmentSchema.index({ organizationId: 1, academicYear: 1, teacherId: 1 });

export const ClassAssignment = model<IClassAssignment>("ClassAssignment", classAssignmentSchema);
