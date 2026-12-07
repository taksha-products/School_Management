import { model, Schema, type Document, type Types } from "mongoose";

export type PasswordTokenPurpose = "invite" | "reset";

/**
 * One-time link for setting a password: an invite for a new staff member, or a reset an
 * admin issues. Only the SHA-256 hash of the token is stored; the raw token lives only in
 * the link. Expired rows are removed by MongoDB's TTL monitor.
 */
export interface IPasswordToken extends Document {
  userId: Types.ObjectId;
  organizationId: Types.ObjectId | null;
  purpose: PasswordTokenPurpose;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdBy: Types.ObjectId | null;
  createdAt: Date;
}

const passwordTokenSchema = new Schema<IPasswordToken>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", default: null },
    purpose: { type: String, enum: ["invite", "reset"], required: true },
    tokenHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

passwordTokenSchema.index({ tokenHash: 1 }, { unique: true });
passwordTokenSchema.index({ userId: 1, purpose: 1 });
passwordTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const PasswordToken = model<IPasswordToken>("PasswordToken", passwordTokenSchema);
