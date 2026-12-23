import { model, Schema, type Document, type Types } from "mongoose";

export const MARK_ATTENDANCE_STATUSES = ["present", "absent", "exempt"] as const;
export type MarkAttendanceStatus = (typeof MARK_ATTENDANCE_STATUSES)[number];

export interface IStudentMark extends Document {
  organizationId: Types.ObjectId;
  academicYear: string;
  examId: Types.ObjectId;
  studentId: Types.ObjectId;
  grade: string;
  section: string;
  subject: string;
  marksObtained: number | null;
  maxMarks: number;
  passMarks: number;
  attendanceStatus: MarkAttendanceStatus;
  gradeLetter: string;
  remarks?: string;
  enteredBy: Types.ObjectId;
  updatedBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const studentMarkSchema = new Schema<IStudentMark>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    academicYear: { type: String, required: true, trim: true },
    examId: { type: Schema.Types.ObjectId, ref: "Exam", required: true },
    studentId: { type: Schema.Types.ObjectId, ref: "Student", required: true },
    grade: { type: String, required: true, trim: true },
    section: { type: String, default: "", trim: true },
    subject: { type: String, required: true, trim: true, maxlength: 80 },
    marksObtained: { type: Number, default: null, min: 0 },
    maxMarks: { type: Number, required: true, min: 1 },
    passMarks: { type: Number, required: true, min: 0 },
    attendanceStatus: {
      type: String,
      enum: MARK_ATTENDANCE_STATUSES,
      default: "present"
    },
    gradeLetter: { type: String, default: "", trim: true, maxlength: 10 },
    remarks: { type: String, trim: true, maxlength: 200 },
    enteredBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", required: true }
  },
  { timestamps: true }
);

studentMarkSchema.index(
  { organizationId: 1, examId: 1, studentId: 1, subject: 1 },
  { unique: true }
);
studentMarkSchema.index({ organizationId: 1, examId: 1, grade: 1, section: 1, subject: 1 });
studentMarkSchema.index({ organizationId: 1, academicYear: 1, studentId: 1 });

export const StudentMark = model<IStudentMark>("StudentMark", studentMarkSchema);
