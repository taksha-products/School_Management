import type { StaffPermissions, StaffRole } from "@/lib/auth";

export type StaffStatus = "active" | "invited" | "inactive";

export interface StaffProfileView {
  employeeId: string | null;
  designation: string | null;
  department: string | null;
  joiningDate: string | null;
  phone: string | null;
}

export interface StaffMember {
  _id: string;
  name: string;
  email: string;
  staffRole: StaffRole;
  staffPermissions: StaffPermissions;
  staffProfile: StaffProfileView;
  isActive: boolean;
  status: StaffStatus;
  invitePending: boolean;
  invitedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string | null;
}

export interface StaffRoleTemplate {
  role: StaffRole;
  label: string;
  description: string;
  permissions: StaffPermissions;
}

/** Where a one-time invite or reset link was emailed. The link itself never reaches the admin. */
export interface LinkEmail {
  purpose: "invite" | "reset";
  to: string;
  expiresAt: string;
  sent: boolean;
  error: string | null;
}

export interface StaffListResponse {
  data: StaffMember[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface MyStaffProfile extends StaffMember {
  roleLabel: string;
  organizationName: string | null;
  details: StaffDetails;
  documents: StaffDocumentItem[];
}

export type Gender = "female" | "male" | "other";
export type EmploymentType = "permanent" | "probation" | "contract" | "part_time";
export type SensitiveField = "bankAccountNumber" | "pan" | "uan" | "esiNumber";
export type StaffDocumentCategory =
  | "appointment_letter"
  | "id_proof"
  | "address_proof"
  | "qualification"
  | "experience"
  | "other";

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

/** HR details. Bank account, PAN, UAN and ESI come masked ("••••1234"). */
export interface StaffDetails {
  dateOfBirth: string | null;
  gender: Gender | null;
  bloodGroup: string | null;
  address: StaffAddress | null;
  emergencyContact: EmergencyContact | null;
  qualification: string | null;
  previousExperienceYears: number | null;
  employmentType: EmploymentType | null;
  bankAccountHolder: string | null;
  bankName: string | null;
  ifsc: string | null;
  bankAccountNumber: string | null;
  pan: string | null;
  uan: string | null;
  esiNumber: string | null;
  updatedAt: string | null;
}

export interface StaffDocumentItem {
  _id: string;
  category: StaffDocumentCategory;
  title: string;
  fileName: string;
  mimeType: string;
  size: number;
  createdAt: string;
}

export interface StaffHistoryEntry {
  _id: string;
  action: "details.update" | "sensitive.view" | "document.upload" | "document.delete";
  fields: string[];
  note: string | null;
  actorName: string;
  createdAt: string;
}

export interface StaffFullProfile {
  staff: StaffMember;
  details: StaffDetails;
  documents: StaffDocumentItem[];
  history: StaffHistoryEntry[];
}
