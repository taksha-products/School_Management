import { model, Schema, type Document, type Types } from "mongoose";

export const STAFF_DOCUMENT_CATEGORIES = [
  "appointment_letter",
  "id_proof",
  "address_proof",
  "qualification",
  "experience",
  "other"
] as const;
export type StaffDocumentCategory = (typeof STAFF_DOCUMENT_CATEGORIES)[number];

/**
 * A file kept on a staff member's record (appointment letter, ID proof, certificates).
 * The bytes live in the database with the record, so they are backed up with it and need
 * no separate storage on the server. `data` is never loaded unless downloading.
 */
export interface IStaffDocument extends Document {
  organizationId: Types.ObjectId;
  userId: Types.ObjectId;
  category: StaffDocumentCategory;
  title: string;
  fileName: string;
  mimeType: string;
  size: number;
  data: Buffer;
  uploadedBy: Types.ObjectId;
  createdAt: Date;
}

const staffDocumentSchema = new Schema<IStaffDocument>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    category: { type: String, enum: STAFF_DOCUMENT_CATEGORIES, required: true },
    title: { type: String, required: true, trim: true },
    fileName: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    data: { type: Buffer, required: true, select: false },
    uploadedBy: { type: Schema.Types.ObjectId, ref: "User", required: true }
  },
  { timestamps: true }
);

staffDocumentSchema.index({ organizationId: 1, userId: 1, createdAt: -1 });

export const StaffDocument = model<IStaffDocument>("StaffDocument", staffDocumentSchema);
