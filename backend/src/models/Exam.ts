import { model, Schema, type Document, type Types } from "mongoose";

export const EXAM_TYPES = ["FA", "SA", "UNIT_TEST", "TERM", "OTHER"] as const;
export type ExamType = (typeof EXAM_TYPES)[number];

export const EXAM_STATUSES = ["draft", "open", "published", "locked"] as const;
export type ExamStatus = (typeof EXAM_STATUSES)[number];

export interface IExamSubject {
  name: string;
  maxMarks: number;
  passMarks: number;
  order: number;
}

export interface IExam extends Document {
  organizationId: Types.ObjectId;
  academicYear: string;
  name: string;
  type: ExamType;
  term?: string;
  applicableGrades: string[];
  defaultMaxMarks: number;
  defaultPassMarks: number;
  subjects: IExamSubject[];
  startDate?: string;
  endDate?: string;
  status: ExamStatus;
  publishedAt?: Date;
  createdBy?: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const examSubjectSchema = new Schema<IExamSubject>(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    maxMarks: { type: Number, required: true, min: 1, max: 1000 },
    passMarks: { type: Number, required: true, min: 0, max: 1000 },
    order: { type: Number, default: 0 }
  },
  { _id: false }
);

const examSchema = new Schema<IExam>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    academicYear: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    type: { type: String, enum: EXAM_TYPES, default: "FA" },
    term: { type: String, trim: true, maxlength: 40 },
    applicableGrades: { type: [String], default: [] },
    defaultMaxMarks: { type: Number, required: true, min: 1, max: 1000, default: 25 },
    defaultPassMarks: { type: Number, required: true, min: 0, max: 1000, default: 9 },
    subjects: { type: [examSubjectSchema], default: [] },
    startDate: { type: String, trim: true },
    endDate: { type: String, trim: true },
    status: { type: String, enum: EXAM_STATUSES, default: "open" },
    publishedAt: { type: Date },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" }
  },
  { timestamps: true }
);

examSchema.index({ organizationId: 1, academicYear: 1, name: 1 }, { unique: true });
examSchema.index({ organizationId: 1, academicYear: 1, status: 1 });

export const Exam = model<IExam>("Exam", examSchema);
