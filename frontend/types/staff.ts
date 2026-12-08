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
}
