import { model, Schema, type Document, type Types } from "mongoose";

/**
 * HR details of one staff member, kept apart from the sign-in account (User) so that
 * sensitive data is never loaded with every request and never mixed into account edits.
 * One record per staff user; created on first save.
 */

export const GENDERS = ["female", "male", "other"] as const;
export type Gender = (typeof GENDERS)[number];

export const EMPLOYMENT_TYPES = ["permanent", "probation", "contract", "part_time"] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;
export type BloodGroup = (typeof BLOOD_GROUPS)[number];

/** Sensitive fields: stored encrypted, shown masked. */
export const SENSITIVE_FIELDS = ["bankAccountNumber", "pan", "uan", "esiNumber"] as const;
export type SensitiveField = (typeof SENSITIVE_FIELDS)[number];

export interface EncryptedValue {
  /** AES-256-GCM "iv:tag:ciphertext". */
  enc: string;
  /** Last four characters, for the masked display without decrypting. */
  last4: string;
}

export interface StaffAddress {
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  pincode?: string;
}

export interface EmergencyContact {
  name?: string;
  relation?: string;
  phone?: string;
}

export interface IStaffRecord extends Document {
  organizationId: Types.ObjectId;
  userId: Types.ObjectId;
  dateOfBirth?: Date;
  gender?: Gender;
  bloodGroup?: BloodGroup;
  address?: StaffAddress;
  emergencyContact?: EmergencyContact;
  qualification?: string;
  /** Years of experience before joining this school. */
  previousExperienceYears?: number;
  employmentType?: EmploymentType;
  bankAccountHolder?: string;
  bankName?: string;
  ifsc?: string;
  bankAccountNumber?: EncryptedValue;
  pan?: EncryptedValue;
  uan?: EncryptedValue;
  esiNumber?: EncryptedValue;
  updatedBy?: Types.ObjectId;
}

const encryptedValueSchema = new Schema<EncryptedValue>(
  { enc: { type: String, required: true }, last4: { type: String, required: true } },
  { _id: false }
);

const addressSchema = new Schema<StaffAddress>(
  {
    line1: { type: String, trim: true },
    line2: { type: String, trim: true },
    city: { type: String, trim: true },
    state: { type: String, trim: true },
    pincode: { type: String, trim: true }
  },
  { _id: false }
);

const emergencyContactSchema = new Schema<EmergencyContact>(
  {
    name: { type: String, trim: true },
    relation: { type: String, trim: true },
    phone: { type: String, trim: true }
  },
  { _id: false }
);

const staffRecordSchema = new Schema<IStaffRecord>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    dateOfBirth: { type: Date },
    gender: { type: String, enum: GENDERS },
    bloodGroup: { type: String, enum: BLOOD_GROUPS },
    address: { type: addressSchema },
    emergencyContact: { type: emergencyContactSchema },
    qualification: { type: String, trim: true },
    previousExperienceYears: { type: Number, min: 0, max: 60 },
    employmentType: { type: String, enum: EMPLOYMENT_TYPES },
    bankAccountHolder: { type: String, trim: true },
    bankName: { type: String, trim: true },
    ifsc: { type: String, trim: true, uppercase: true },
    bankAccountNumber: { type: encryptedValueSchema },
    pan: { type: encryptedValueSchema },
    uan: { type: encryptedValueSchema },
    esiNumber: { type: encryptedValueSchema },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" }
  },
  { timestamps: true }
);

staffRecordSchema.index({ userId: 1 }, { unique: true });
staffRecordSchema.index({ organizationId: 1, userId: 1 });

export const StaffRecord = model<IStaffRecord>("StaffRecord", staffRecordSchema);
