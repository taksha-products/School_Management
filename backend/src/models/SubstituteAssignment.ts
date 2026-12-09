import { model, Schema, type Document, type Types } from "mongoose";

/**
 * A teacher covering a class from one date to another (inclusive, "YYYY-MM-DD" in the
 * school's time zone), e.g. while the class teacher is on leave. On those days the
 * substitute can take the class's attendance; afterwards the access simply stops.
 */
export interface ISubstituteAssignment extends Document {
  organizationId: Types.ObjectId;
  academicYear: string;
  grade: string;
  section: string;
  teacherId: Types.ObjectId;
  fromDate: string;
  toDate: string;
  reason?: string;
  createdBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const substituteAssignmentSchema = new Schema<ISubstituteAssignment>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    academicYear: { type: String, required: true },
    grade: { type: String, required: true, trim: true },
    section: { type: String, default: "", trim: true },
    teacherId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    fromDate: { type: String, required: true },
    toDate: { type: String, required: true },
    reason: { type: String, trim: true, maxlength: 200 },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" }
  },
  { timestamps: true }
);

substituteAssignmentSchema.index({ organizationId: 1, grade: 1, section: 1, toDate: 1 });
substituteAssignmentSchema.index({ organizationId: 1, teacherId: 1, toDate: 1 });

export const SubstituteAssignment = model<ISubstituteAssignment>(
  "SubstituteAssignment",
  substituteAssignmentSchema
);
