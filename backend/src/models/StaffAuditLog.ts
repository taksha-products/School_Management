import { model, Schema, type Document, type Types } from "mongoose";

export const STAFF_AUDIT_ACTIONS = [
  "details.update",
  "sensitive.view",
  "document.upload",
  "document.delete"
] as const;
export type StaffAuditAction = (typeof STAFF_AUDIT_ACTIONS)[number];

/**
 * Who changed or looked at a staff member's HR details, and when. Records field names
 * only, never values, so the log itself holds nothing sensitive.
 */
export interface IStaffAuditLog extends Document {
  organizationId: Types.ObjectId;
  userId: Types.ObjectId;
  actorId: Types.ObjectId;
  actorName: string;
  action: StaffAuditAction;
  fields: string[];
  note?: string;
  createdAt: Date;
}

const staffAuditLogSchema = new Schema<IStaffAuditLog>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    actorId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    actorName: { type: String, required: true },
    action: { type: String, enum: STAFF_AUDIT_ACTIONS, required: true },
    fields: { type: [String], default: [] },
    note: { type: String }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

staffAuditLogSchema.index({ organizationId: 1, userId: 1, createdAt: -1 });

export const StaffAuditLog = model<IStaffAuditLog>("StaffAuditLog", staffAuditLogSchema);
