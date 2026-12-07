"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { Copy, KeyRound, Mail, Pencil, Power, Search, UserPlus } from "lucide-react";
import { useEffect, useMemo, useState, type JSX } from "react";

import { PageWrapper } from "@/components/layout/PageWrapper";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ChoiceSelect } from "@/components/ui/ChoiceSelect";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import type { StaffPermissions, StaffRole } from "@/lib/auth";
import { DEPARTMENT_GROUPS, JOB_TITLE_GROUPS } from "@/lib/staffOptions";
import type {
  PasswordLink,
  StaffListResponse,
  StaffMember,
  StaffRoleTemplate,
  StaffStatus
} from "@/types/staff";

const PAGE_SIZE = 20;

const PERMISSION_FIELDS: {
  key: keyof StaffPermissions;
  label: string;
  hint: string;
}[] = [
  {
    key: "canCollectFees",
    label: "Collect fees",
    hint: "School and bus fee collection"
  },
  {
    key: "canManageStudents",
    label: "Manage students",
    hint: "Add and edit student records"
  },
  {
    key: "canViewReports",
    label: "View reports",
    hint: "Collections and dues reports"
  },
  {
    key: "canManageBuses",
    label: "Manage buses",
    hint: "Buses, transport and live tracking"
  }
];

const NO_PERMISSIONS: StaffPermissions = {
  canCollectFees: false,
  canManageStudents: false,
  canViewReports: false,
  canManageBuses: false
};

interface StaffForm {
  name: string;
  email: string;
  staffRole: StaffRole;
  staffPermissions: StaffPermissions;
  employeeId: string;
  designation: string;
  department: string;
  phone: string;
  joiningDate: string;
}

const emptyForm = (templates: StaffRoleTemplate[]): StaffForm => ({
  name: "",
  email: "",
  staffRole: "teacher",
  staffPermissions: {
    ...(templates.find((t) => t.role === "teacher")?.permissions ?? NO_PERMISSIONS)
  },
  employeeId: "",
  designation: "",
  department: "",
  phone: "",
  joiningDate: ""
});

const formFromStaff = (staff: StaffMember): StaffForm => ({
  name: staff.name,
  email: staff.email,
  staffRole: staff.staffRole,
  staffPermissions: { ...staff.staffPermissions },
  employeeId: staff.staffProfile.employeeId ?? "",
  designation: staff.staffProfile.designation ?? "",
  department: staff.staffProfile.department ?? "",
  phone: staff.staffProfile.phone ?? "",
  joiningDate: staff.staffProfile.joiningDate ? staff.staffProfile.joiningDate.slice(0, 10) : ""
});

const formPayload = (form: StaffForm) => ({
  name: form.name,
  email: form.email,
  staffRole: form.staffRole,
  staffPermissions: form.staffPermissions,
  staffProfile: {
    employeeId: form.employeeId,
    designation: form.designation,
    department: form.department,
    phone: form.phone,
    joiningDate: form.joiningDate
  }
});

const apiError = (error: unknown, fallback: string): string =>
  isAxiosError<{ message?: string }>(error)
    ? (error.response?.data?.message ?? fallback)
    : fallback;

const formatDate = (value: string | null): string =>
  value
    ? new Date(value).toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric"
      })
    : "—";

const linkUrl = (link: PasswordLink): string =>
  `${window.location.origin}/set-password?token=${encodeURIComponent(link.token)}`;

const statusBadge = (status: StaffStatus): JSX.Element => {
  if (status === "invited") {
    // Badge has no amber variant, and its default grey would win over extra classes.
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-700">
        Invite pending
      </span>
    );
  }
  return <Badge status={status} className="whitespace-nowrap" />;
};

/** 9876543210 -> 98765 43210 */
const formatPhone = (phone: string | null): string =>
  phone && /^\d{10}$/.test(phone) ? `${phone.slice(0, 5)} ${phone.slice(5)}` : (phone ?? "—");

const inputClass =
  "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20";

const StaffPage = (): JSX.Element => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);

  const [editing, setEditing] = useState<StaffMember | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<StaffForm | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [shownLink, setShownLink] = useState<{
    staff: StaffMember;
    link: PasswordLink;
  } | null>(null);
  const [confirmToggle, setConfirmToggle] = useState<StaffMember | null>(null);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(id);
  }, [searchInput]);

  const rolesQuery = useQuery({
    queryKey: ["org-staff-roles"],
    staleTime: Infinity,
    queryFn: async () =>
      (await api.get<{ data: StaffRoleTemplate[] }>("/api/org/staff/roles")).data.data
  });
  const templates = useMemo(() => rolesQuery.data ?? [], [rolesQuery.data]);
  const roleLabel = (role: StaffRole): string =>
    templates.find((t) => t.role === role)?.label ?? role;

  const staffQuery = useQuery({
    queryKey: ["org-staff", { search, roleFilter, statusFilter, page }],
    placeholderData: keepPreviousData,
    queryFn: async () =>
      (
        await api.get<StaffListResponse>("/api/org/staff", {
          params: {
            search: search || undefined,
            role: roleFilter || undefined,
            status: statusFilter || undefined,
            page,
            limit: PAGE_SIZE
          }
        })
      ).data
  });

  // The ID the backend gives a new staff member when the Employee ID box is left blank.
  // Under the "org-staff" key so refreshing the list after a save refreshes it too.
  const nextIdQuery = useQuery({
    queryKey: ["org-staff", "next-employee-id"],
    enabled: formOpen && !editing,
    queryFn: async () =>
      (await api.get<{ data: { employeeId: string } }>("/api/org/staff/next-employee-id")).data.data
        .employeeId
  });

  const refreshList = (): Promise<void> =>
    queryClient.invalidateQueries({ queryKey: ["org-staff"] });

  const saveMutation = useMutation({
    mutationFn: async (values: StaffForm) =>
      editing
        ? (
            await api.put<{ data: StaffMember }>(
              `/api/org/staff/${editing._id}`,
              formPayload(values)
            )
          ).data
        : (
            await api.post<{
              data: { staff: StaffMember; link: PasswordLink };
            }>("/api/org/staff", formPayload(values))
          ).data,
    onSuccess: async (result) => {
      await refreshList();
      setFormOpen(false);
      if (!editing && "link" in result.data) {
        setShownLink(result.data);
        showToast("success", "Staff member added");
      } else {
        showToast("success", "Staff member updated");
      }
    },
    onError: (error) => setFormError(apiError(error, "Could not save. Please try again."))
  });

  const linkMutation = useMutation({
    mutationFn: async ({ staff, purpose }: { staff: StaffMember; purpose: "invite" | "reset" }) =>
      (
        await api.post<{ data: { staff: StaffMember; link: PasswordLink } }>(
          `/api/org/staff/${staff._id}/link`,
          { purpose }
        )
      ).data.data,
    onSuccess: async (data) => {
      await refreshList();
      setShownLink(data);
    },
    onError: (error) => showToast("error", apiError(error, "Could not create the link"))
  });

  const statusMutation = useMutation({
    mutationFn: async (staff: StaffMember) =>
      api.put(`/api/org/staff/${staff._id}/status`, {
        isActive: !staff.isActive
      }),
    onSuccess: async (_data, staff) => {
      await refreshList();
      setConfirmToggle(null);
      showToast(
        "success",
        staff.isActive
          ? `${staff.name} was deactivated and signed out`
          : `${staff.name} can sign in again`
      );
    },
    onError: (error) => showToast("error", apiError(error, "Could not change the status"))
  });

  const openAdd = (): void => {
    setEditing(null);
    setForm(emptyForm(templates));
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (staff: StaffMember): void => {
    setEditing(staff);
    setForm(formFromStaff(staff));
    setFormError(null);
    setFormOpen(true);
  };

  const changeRole = (role: StaffRole): void => {
    setForm((current) =>
      current
        ? {
            ...current,
            staffRole: role,
            staffPermissions: {
              ...(templates.find((t) => t.role === role)?.permissions ?? NO_PERMISSIONS)
            }
          }
        : current
    );
  };

  const submitForm = (): void => {
    if (!form) return;
    if (!form.name.trim() || !form.email.trim()) {
      setFormError("Name and email are required");
      return;
    }
    if (form.phone.trim() && !/^(\+?91)?[6-9]\d{9}$/.test(form.phone.replace(/[\s-]/g, ""))) {
      setFormError("Enter a valid 10-digit Indian mobile number");
      return;
    }
    setFormError(null);
    saveMutation.mutate(form);
  };

  const copyLink = async (link: PasswordLink): Promise<void> => {
    try {
      await navigator.clipboard.writeText(linkUrl(link));
      showToast("success", "Link copied");
    } catch {
      showToast("error", "Could not copy. Select the link and copy it by hand.");
    }
  };

  const renderActions = (staff: StaffMember): JSX.Element => (
    <>
      <button
        type="button"
        onClick={() => openEdit(staff)}
        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-100"
      >
        <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
      </button>
      {staff.isActive && (
        <button
          type="button"
          disabled={linkMutation.isPending}
          onClick={() =>
            linkMutation.mutate({
              staff,
              purpose: staff.invitePending ? "invite" : "reset"
            })
          }
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-50"
        >
          {staff.invitePending ? (
            <>
              <Mail className="h-3.5 w-3.5" aria-hidden /> Invite link
            </>
          ) : (
            <>
              <KeyRound className="h-3.5 w-3.5" aria-hidden /> Reset password
            </>
          )}
        </button>
      )}
      <button
        type="button"
        onClick={() => setConfirmToggle(staff)}
        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium hover:bg-gray-100 ${
          staff.isActive ? "text-red-600" : "text-green-700"
        }`}
      >
        <Power className="h-3.5 w-3.5" aria-hidden /> {staff.isActive ? "Deactivate" : "Activate"}
      </button>
    </>
  );

  const rows = staffQuery.data?.data ?? [];
  const pagination = staffQuery.data?.pagination;
  const selectedTemplate = templates.find((t) => t.role === form?.staffRole);

  return (
    <PageWrapper
      title="Staff"
      subtitle="Staff accounts, roles and sign-in"
      action={
        <Button onClick={openAdd} disabled={rolesQuery.isLoading}>
          <UserPlus className="mr-2 h-4 w-4" aria-hidden />
          Add staff
        </Button>
      }
    >
      <Card>
        <div className="mb-4 grid gap-3 md:grid-cols-[1fr_180px_180px]">
          <label className="relative block">
            <span className="sr-only">Search staff</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
              aria-hidden
            />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search name, email, phone or employee ID"
              className={`${inputClass} pl-9`}
            />
          </label>
          <select
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
            className={inputClass}
          >
            <option value="">All roles</option>
            {templates.map((t) => (
              <option key={t.role} value={t.role}>
                {t.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className={inputClass}
          >
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="invited">Invite pending</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>

        {staffQuery.isError ? (
          <p className="py-8 text-center text-sm text-red-600">
            Could not load staff. Refresh to try again.
          </p>
        ) : staffQuery.isLoading ? (
          <p className="py-8 text-center text-sm text-gray-500">Loading staff…</p>
        ) : rows.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm text-gray-600">
              {search || roleFilter || statusFilter
                ? "No staff match these filters."
                : "No staff yet."}
            </p>
            {!search && !roleFilter && !statusFilter && (
              <Button className="mt-4" onClick={openAdd}>
                Add your first staff member
              </Button>
            )}
          </div>
        ) : (
          <>
            <ul className="divide-y divide-gray-100 md:hidden">
              {rows.map((staff) => (
                <li key={staff._id} className="py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-gray-900">{staff.name}</p>
                      <p className="truncate text-xs text-gray-500">{staff.email}</p>
                    </div>
                    {statusBadge(staff.status)}
                  </div>
                  <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-gray-600">
                    <div>
                      <dt className="sr-only">Role</dt>
                      <dd>{roleLabel(staff.staffRole)}</dd>
                    </div>
                    <div>
                      <dt className="sr-only">Employee ID</dt>
                      <dd>{staff.staffProfile.employeeId ?? "No employee ID"}</dd>
                    </div>
                    <div>
                      <dt className="sr-only">Phone</dt>
                      <dd>{formatPhone(staff.staffProfile.phone)}</dd>
                    </div>
                    <div>
                      <dt className="sr-only">Last sign-in</dt>
                      <dd>Last sign-in: {formatDate(staff.lastLoginAt)}</dd>
                    </div>
                  </dl>
                  <div className="-ml-2 mt-2 flex flex-wrap gap-1">{renderActions(staff)}</div>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[880px] text-sm">
                <thead className="whitespace-nowrap text-left text-xs uppercase tracking-wide text-gray-500">
                  <tr>
                    <th className="px-2 py-2">Name</th>
                    <th className="px-2 py-2">Role</th>
                    <th className="px-2 py-2">Employee ID</th>
                    <th className="px-2 py-2">Phone</th>
                    <th className="px-2 py-2">Status</th>
                    <th className="px-2 py-2">Last sign-in</th>
                    <th className="px-2 py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((staff) => (
                    <tr key={staff._id} className="border-t border-gray-100 align-top">
                      <td className="px-2 py-3">
                        <p className="font-medium text-gray-900">{staff.name}</p>
                        <p className="text-xs text-gray-500">{staff.email}</p>
                        {staff.staffProfile.designation && (
                          <p className="text-xs text-gray-500">{staff.staffProfile.designation}</p>
                        )}
                      </td>
                      <td className="px-2 py-3">{roleLabel(staff.staffRole)}</td>
                      <td className="whitespace-nowrap px-2 py-3">
                        {staff.staffProfile.employeeId ?? "—"}
                      </td>
                      <td className="whitespace-nowrap px-2 py-3">
                        {formatPhone(staff.staffProfile.phone)}
                      </td>
                      <td className="px-2 py-3">{statusBadge(staff.status)}</td>
                      <td className="whitespace-nowrap px-2 py-3 text-gray-600">
                        {formatDate(staff.lastLoginAt)}
                      </td>
                      <td className="px-2 py-3">
                        <div className="flex justify-end gap-1 whitespace-nowrap">
                          {renderActions(staff)}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {pagination && pagination.totalPages > 1 && (
          <div className="mt-4 flex items-center justify-between text-sm text-gray-600">
            <span>
              Page {pagination.page} of {pagination.totalPages} · {pagination.total} staff
            </span>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Add / edit */}
      <Modal
        isOpen={formOpen && form !== null}
        title={editing ? `Edit ${editing.name}` : "Add staff member"}
        onClose={() => setFormOpen(false)}
        size="large"
        footer={
          <div className="flex w-full flex-wrap items-center justify-end gap-2.5">
            {formError && (
              <p role="alert" className="w-full text-sm text-red-600 sm:mr-auto sm:w-auto">
                {formError}
              </p>
            )}
            <Button variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submitForm} disabled={saveMutation.isPending}>
              {saveMutation.isPending
                ? "Saving…"
                : editing
                  ? "Save changes"
                  : "Add and create invite link"}
            </Button>
          </div>
        }
      >
        {form && (
          <div className="-mr-2 max-h-[60vh] space-y-5 overflow-y-auto pr-2">
            <section className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-gray-700">Full name *</span>
                <input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className={inputClass}
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-gray-700">
                  Email (used to sign in) *
                </span>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className={inputClass}
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-gray-700">Mobile number</span>
                <input
                  inputMode="tel"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="10-digit mobile"
                  className={inputClass}
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-gray-700">Employee ID</span>
                <input
                  value={form.employeeId}
                  onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
                  placeholder={
                    editing ? "" : nextIdQuery.data ? `${nextIdQuery.data} (automatic)` : "Automatic"
                  }
                  maxLength={100}
                  className={inputClass}
                />
                {!editing && (
                  <span className="mt-1 block text-xs text-gray-500">
                    Leave blank to number it automatically, or type your own.
                  </span>
                )}
              </label>
              <div className="block text-sm">
                <span className="mb-1 block font-medium text-gray-700">Job title</span>
                <ChoiceSelect
                  ariaLabel="Job title"
                  value={form.designation}
                  onChange={(designation) => setForm({ ...form, designation })}
                  groups={JOB_TITLE_GROUPS}
                  placeholder="Select job title"
                  otherPlaceholder="Type the job title"
                  className={inputClass}
                />
              </div>
              <div className="block text-sm">
                <span className="mb-1 block font-medium text-gray-700">Department</span>
                <ChoiceSelect
                  ariaLabel="Department"
                  value={form.department}
                  onChange={(department) => setForm({ ...form, department })}
                  groups={DEPARTMENT_GROUPS}
                  placeholder="Select department"
                  otherPlaceholder="Type the department"
                  className={inputClass}
                />
              </div>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-gray-700">Joining date</span>
                <input
                  type="date"
                  value={form.joiningDate}
                  onChange={(e) => setForm({ ...form, joiningDate: e.target.value })}
                  className={inputClass}
                />
              </label>
            </section>

            <section>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-gray-700">Role *</span>
                <select
                  value={form.staffRole}
                  onChange={(e) => changeRole(e.target.value as StaffRole)}
                  className={inputClass}
                >
                  {templates.map((t) => (
                    <option key={t.role} value={t.role}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
              {selectedTemplate && (
                <p className="mt-1 text-xs text-gray-500">{selectedTemplate.description}</p>
              )}

              <fieldset className="mt-3 rounded-lg border border-gray-200 p-3">
                <legend className="px-1 text-xs font-medium text-gray-600">
                  What this person can do
                </legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {PERMISSION_FIELDS.map((field) => (
                    <label key={field.key} className="flex items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={form.staffPermissions[field.key]}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            staffPermissions: {
                              ...form.staffPermissions,
                              [field.key]: e.target.checked
                            }
                          })
                        }
                      />
                      <span>
                        <span className="font-medium text-gray-800">{field.label}</span>
                        <span className="block text-xs text-gray-500">{field.hint}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              {editing && (
                <p className="mt-2 text-xs text-gray-500">
                  Changes to role or permissions apply to {editing.name} right away. Changing the
                  email signs them out.
                </p>
              )}
            </section>
          </div>
        )}
      </Modal>

      {/* Invite / reset link */}
      <Modal
        isOpen={shownLink !== null}
        title={shownLink?.link.purpose === "invite" ? "Invite link" : "Password reset link"}
        onClose={() => setShownLink(null)}
        footer={
          shownLink ? (
            <>
              <a
                href={`https://wa.me/${shownLink.staff.staffProfile.phone ? `91${shownLink.staff.staffProfile.phone}` : ""}?text=${encodeURIComponent(
                  `Hi ${shownLink.staff.name}, use this link to ${
                    shownLink.link.purpose === "invite" ? "set up" : "reset"
                  } your school portal password: ${linkUrl(shownLink.link)}`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Share on WhatsApp
              </a>
              <Button onClick={() => void copyLink(shownLink.link)}>
                <Copy className="mr-2 h-4 w-4" aria-hidden /> Copy link
              </Button>
            </>
          ) : null
        }
      >
        {shownLink && (
          <div className="space-y-4 text-sm">
            <p className="text-gray-700">
              Send this link to <span className="font-medium">{shownLink.staff.name}</span>. They
              open it to{" "}
              {shownLink.link.purpose === "invite" ? "set their password" : "choose a new password"}
              , then sign in with <span className="font-medium">{shownLink.staff.email}</span>.
            </p>
            <div className="break-all rounded-lg border border-gray-200 bg-gray-50 p-3 font-mono text-xs text-gray-800">
              {linkUrl(shownLink.link)}
            </div>
            <p className="text-xs text-gray-500">
              Works once, until {formatDate(shownLink.link.expiresAt)}{" "}
              {new Date(shownLink.link.expiresAt).toLocaleTimeString("en-IN", {
                hour: "2-digit",
                minute: "2-digit"
              })}
              . Creating a new link cancels this one. Share it only with this person.
            </p>
          </div>
        )}
      </Modal>

      {/* Activate / deactivate confirmation */}
      <Modal
        isOpen={confirmToggle !== null}
        title={confirmToggle?.isActive ? "Deactivate staff member?" : "Activate staff member?"}
        onClose={() => setConfirmToggle(null)}
        footer={
          confirmToggle ? (
            <>
              <Button variant="secondary" onClick={() => setConfirmToggle(null)}>
                Cancel
              </Button>
              <Button
                variant={confirmToggle.isActive ? "danger" : "primary"}
                disabled={statusMutation.isPending}
                onClick={() => statusMutation.mutate(confirmToggle)}
              >
                {confirmToggle.isActive ? "Deactivate" : "Activate"}
              </Button>
            </>
          ) : null
        }
      >
        {confirmToggle && (
          <div className="space-y-4 text-sm">
            <p className="text-gray-700">
              {confirmToggle.isActive
                ? `${confirmToggle.name} will be signed out on every device right away and won't be able to sign in. Their records stay; you can activate them again later.`
                : `${confirmToggle.name} will be able to sign in again with their existing password.`}
            </p>
          </div>
        )}
      </Modal>
    </PageWrapper>
  );
};

export default StaffPage;
