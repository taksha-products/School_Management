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

export interface PasswordLink {
  purpose: "invite" | "reset";
  token: string;
  expiresAt: string;
}

export interface StaffListResponse {
  data: StaffMember[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface MyStaffProfile extends StaffMember {
  roleLabel: string;
  organizationName: string | null;
}
