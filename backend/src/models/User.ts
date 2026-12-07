import { model, Schema, type Document, type Types } from "mongoose";

export type UserRole = "superAdmin" | "orgAdmin" | "staff" | "parent";

export interface StaffPermissions {
  canCollectFees: boolean;
  canManageStudents: boolean;
  canViewReports: boolean;
  canManageBuses: boolean;
}

/** Job role of a staff member. It fills in default permissions; "custom" means hand-picked. */
export const STAFF_ROLES = ["teacher", "accountant", "office", "transport", "custom"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export interface StaffProfile {
  employeeId?: string;
  designation?: string;
  department?: string;
  joiningDate?: Date;
  phone?: string;
}

export interface IUser extends Document {
  name: string;
  email: string;
  /** Normalized 10-digit Indian mobile; required for parent phone-OTP login. */
  phone?: string;
  passwordHash: string;
  role: UserRole;
  organizationId: Types.ObjectId | null;
  staffPermissions?: StaffPermissions;
  parentStudentIds?: Types.ObjectId[];
  isActive: boolean;
  twoFactorSecret?: string;
  twoFactorEnabled: boolean;
  twoFactorVerifiedAt?: Date;
  backupCodes?: string[];
  staffRole?: StaffRole;
  staffProfile?: StaffProfile;
  /**
   * Raised whenever a user's access must change at once (permissions, role, deactivation,
   * password). Access tokens carry the value they were issued with; a mismatch rejects them.
   */
  sessionVersion: number;
  /** Set when an admin invited the user without a password; cleared state = passwordSetAt. */
  invitedAt?: Date;
  passwordSetAt?: Date;
  lastLoginAt?: Date;
}

const staffPermissionsSchema = new Schema<StaffPermissions>(
  {
    canCollectFees: { type: Boolean, default: false },
    canManageStudents: { type: Boolean, default: false },
    canViewReports: { type: Boolean, default: false },
    canManageBuses: { type: Boolean, default: false }
  },
  { _id: false }
);

const staffProfileSchema = new Schema<StaffProfile>(
  {
    employeeId: { type: String, trim: true },
    designation: { type: String, trim: true },
    department: { type: String, trim: true },
    joiningDate: { type: Date },
    /**
     * Contact number. Kept here, not in the top-level `phone`, because that one is unique per
     * school for parent OTP login, and a teacher may also be a parent at the same school.
     */
    phone: { type: String, trim: true }
  },
  { _id: false }
);

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, lowercase: true },
    phone: { type: String, trim: true },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ["superAdmin", "orgAdmin", "staff", "parent"],
      required: true
    },
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", default: null },
    staffPermissions: { type: staffPermissionsSchema },
    parentStudentIds: [{ type: Schema.Types.ObjectId, ref: "Student" }],
    isActive: { type: Boolean, default: true },
    twoFactorSecret: { type: String, select: false },
    twoFactorEnabled: { type: Boolean, default: false },
    twoFactorVerifiedAt: { type: Date },
    backupCodes: { type: [String], select: false },
    staffRole: { type: String, enum: STAFF_ROLES },
    staffProfile: { type: staffProfileSchema },
    sessionVersion: { type: Number, default: 0 },
    invitedAt: { type: Date },
    passwordSetAt: { type: Date },
    lastLoginAt: { type: Date }
  },
  { timestamps: true }
);

userSchema.index({ email: 1 }, { unique: true });
/** Parent/staff phone is unique per organization (not globally). */
userSchema.index(
  { organizationId: 1, phone: 1 },
  {
    unique: true,
    partialFilterExpression: { phone: { $type: "string" }, organizationId: { $type: "objectId" } }
  }
);
userSchema.index({ organizationId: 1, role: 1 });
userSchema.index({ organizationId: 1, isActive: 1 });
userSchema.index({ organizationId: 1, role: 1, phone: 1 });
userSchema.index({ parentStudentIds: 1 });
/** Employee IDs are unique within a school when set. */
userSchema.index(
  { organizationId: 1, "staffProfile.employeeId": 1 },
  {
    unique: true,
    partialFilterExpression: {
      "staffProfile.employeeId": { $type: "string" },
      organizationId: { $type: "objectId" }
    }
  }
);

export const User = model<IUser>("User", userSchema);
