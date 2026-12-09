"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import {
  ArrowLeft,
  Download,
  Eye,
  EyeOff,
  FileText,
  History,
  Landmark,
  Pencil,
  Trash2,
  Upload,
  UserRound,
  BriefcaseBusiness
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState, type JSX, type ReactNode } from "react";

import { PageWrapper } from "@/components/layout/PageWrapper";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ChoiceSelect } from "@/components/ui/ChoiceSelect";
import { Modal } from "@/components/ui/Modal";
import { TableSkeleton } from "@/components/ui/TableSkeleton";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import {
  BLOOD_GROUPS,
  DOCUMENT_CATEGORY_LABELS,
  EMPLOYMENT_TYPE_LABELS,
  GENDER_LABELS,
  INDIAN_STATES,
  describeHistory,
  formatAddress,
  formatDateTime,
  formatDay,
  formatFileSize,
  formatMobile,
  openStaffDocument,
  serviceLength,
  yearsSince
} from "@/lib/staffDetails";
import { DEPARTMENT_GROUPS, JOB_TITLE_GROUPS } from "@/lib/staffOptions";
import type {
  SensitiveField,
  StaffDocumentCategory,
  StaffDocumentItem,
  StaffFullProfile,
  StaffRoleTemplate
} from "@/types/staff";

type Section = "personal" | "employment" | "bank";
type FormValues = Record<string, string>;

const SENSITIVE: { field: SensitiveField; label: string; placeholder: string; hint: string }[] = [
  { field: "bankAccountNumber", label: "Account number", placeholder: "9 to 18 digits", hint: "" },
  { field: "pan", label: "PAN", placeholder: "ABCDE1234F", hint: "" },
  { field: "uan", label: "UAN (PF)", placeholder: "12 digits", hint: "Universal Account Number from EPFO" },
  { field: "esiNumber", label: "ESI number", placeholder: "10 digits", hint: "ESIC insurance number, if covered" }
];

const inputClass =
  "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20";

const apiError = (error: unknown, fallback: string): string =>
  isAxiosError<{ message?: string }>(error) ? (error.response?.data?.message ?? fallback) : fallback;

const Detail = ({ label, children }: { label: string; children: ReactNode }): JSX.Element => (
  <div className="min-w-0">
    <dt className="text-xs text-gray-500">{label}</dt>
    <dd className="mt-0.5 break-words text-sm text-gray-900">{children || <span className="text-gray-400">—</span>}</dd>
  </div>
);

const SectionCard = ({
  title,
  icon,
  onEdit,
  children
}: {
  title: string;
  icon: ReactNode;
  onEdit?: () => void;
  children: ReactNode;
}): JSX.Element => (
  <Card compact>
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold text-gray-900">
        {icon}
        {title}
      </h2>
      {onEdit && (
        <button
          type="button"
          onClick={onEdit}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-100"
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
        </button>
      )}
    </div>
    {children}
  </Card>
);

const Field = ({
  label,
  hint,
  children,
  wide
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  wide?: boolean;
}): JSX.Element => (
  <label className={`block text-sm ${wide ? "sm:col-span-2" : ""}`}>
    <span className="mb-1 block font-medium text-gray-700">{label}</span>
    {children}
    {hint && <span className="mt-1 block text-xs text-gray-500">{hint}</span>}
  </label>
);

const StaffProfilePage = (): JSX.Element => {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const queryKey = ["org-staff", "profile", id];

  const profileQuery = useQuery({
    queryKey,
    queryFn: async () =>
      (await api.get<{ data: StaffFullProfile }>(`/api/org/staff/${id}/details`)).data.data
  });
  const rolesQuery = useQuery({
    queryKey: ["org-staff-roles"],
    staleTime: Infinity,
    queryFn: async () =>
      (await api.get<{ data: StaffRoleTemplate[] }>("/api/org/staff/roles")).data.data
  });

  const [section, setSection] = useState<Section | null>(null);
  const [form, setForm] = useState<FormValues>({});
  const [cleared, setCleared] = useState<Partial<Record<SensitiveField, boolean>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<Partial<Record<SensitiveField, string>>>({});
  const [uploadOpen, setUploadOpen] = useState(false);
  const [upload, setUpload] = useState<{ category: StaffDocumentCategory | ""; title: string; file: File | null }>({
    category: "",
    title: "",
    file: null
  });
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<StaffDocumentItem | null>(null);

  const profile = profileQuery.data;
  const set = (key: string) => (value: string) => setForm((f) => ({ ...f, [key]: value }));
  const setFromEvent =
    (key: string) =>
    (e: { target: { value: string } }): void =>
      set(key)(e.target.value);

  const openSection = (next: Section): void => {
    if (!profile) return;
    const d = profile.details;
    const p = profile.staff.staffProfile;
    const values: Record<Section, FormValues> = {
      personal: {
        dateOfBirth: d.dateOfBirth?.slice(0, 10) ?? "",
        gender: d.gender ?? "",
        bloodGroup: d.bloodGroup ?? "",
        line1: d.address?.line1 ?? "",
        line2: d.address?.line2 ?? "",
        city: d.address?.city ?? "",
        state: d.address?.state ?? "",
        pincode: d.address?.pincode ?? "",
        ecName: d.emergencyContact?.name ?? "",
        ecRelation: d.emergencyContact?.relation ?? "",
        ecPhone: d.emergencyContact?.phone ?? ""
      },
      employment: {
        designation: p.designation ?? "",
        department: p.department ?? "",
        joiningDate: p.joiningDate?.slice(0, 10) ?? "",
        employmentType: d.employmentType ?? "",
        qualification: d.qualification ?? "",
        previousExperienceYears: d.previousExperienceYears?.toString() ?? ""
      },
      bank: {
        bankAccountHolder: d.bankAccountHolder ?? profile.staff.name,
        bankName: d.bankName ?? "",
        ifsc: d.ifsc ?? "",
        bankAccountNumber: "",
        pan: "",
        uan: "",
        esiNumber: ""
      }
    };
    setForm(values[next]);
    setCleared({});
    setFormError(null);
    setSection(next);
  };

  const refresh = (): Promise<void> => queryClient.invalidateQueries({ queryKey: ["org-staff"] });

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!profile || !section) return null;
      if (section === "personal") {
        return api.put(`/api/org/staff/${id}/details`, {
          dateOfBirth: form.dateOfBirth,
          gender: form.gender,
          bloodGroup: form.bloodGroup,
          address: {
            line1: form.line1,
            line2: form.line2,
            city: form.city,
            state: form.state,
            pincode: form.pincode
          },
          emergencyContact: { name: form.ecName, relation: form.ecRelation, phone: form.ecPhone }
        });
      }
      if (section === "employment") {
        const p = profile.staff.staffProfile;
        const accountChanged =
          form.designation !== (p.designation ?? "") ||
          form.department !== (p.department ?? "") ||
          form.joiningDate !== (p.joiningDate?.slice(0, 10) ?? "");
        if (accountChanged) {
          // The account's profile is replaced as a whole, so the other fields go with it.
          await api.put(`/api/org/staff/${id}`, {
            staffProfile: {
              employeeId: p.employeeId ?? "",
              phone: p.phone ?? "",
              designation: form.designation,
              department: form.department,
              joiningDate: form.joiningDate
            }
          });
        }
        return api.put(`/api/org/staff/${id}/details`, {
          employmentType: form.employmentType,
          qualification: form.qualification,
          previousExperienceYears: form.previousExperienceYears
        });
      }
      const body: Record<string, string> = {
        bankAccountHolder: form.bankAccountHolder,
        bankName: form.bankName,
        ifsc: form.ifsc
      };
      for (const { field } of SENSITIVE) {
        if (cleared[field]) body[field] = "";
        else if (form[field]?.trim()) body[field] = form[field].trim();
      }
      return api.put(`/api/org/staff/${id}/details`, body);
    },
    onSuccess: async () => {
      await refresh();
      setRevealed({});
      setSection(null);
      showToast("success", "Details saved");
    },
    onError: (error) => setFormError(apiError(error, "Could not save. Please try again."))
  });

  const revealMutation = useMutation({
    mutationFn: async (field: SensitiveField) =>
      (await api.post<{ data: { field: SensitiveField; value: string } }>(`/api/org/staff/${id}/details/reveal`, { field }))
        .data.data,
    onSuccess: async (data) => {
      setRevealed((r) => ({ ...r, [data.field]: data.value }));
      await queryClient.invalidateQueries({ queryKey });
    },
    onError: (error) => showToast("error", apiError(error, "Could not show the number"))
  });

  const uploadMutation = useMutation({
    mutationFn: async () => {
      const body = new FormData();
      body.append("category", upload.category);
      body.append("title", upload.title);
      if (upload.file) body.append("file", upload.file);
      return api.post(`/api/org/staff/${id}/documents`, body);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey });
      setUploadOpen(false);
      showToast("success", "Document uploaded");
    },
    onError: (error) => setUploadError(apiError(error, "Could not upload. Please try again."))
  });

  const deleteMutation = useMutation({
    mutationFn: async (doc: StaffDocumentItem) => api.delete(`/api/org/staff/${id}/documents/${doc._id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey });
      setConfirmDelete(null);
      showToast("success", "Document deleted");
    },
    onError: (error) => showToast("error", apiError(error, "Could not delete the document"))
  });

  const openDoc = (doc: StaffDocumentItem, download: boolean): void => {
    openStaffDocument(`/api/org/staff/${id}/documents/${doc._id}/file${download ? "?download=1" : ""}`, doc.fileName, download).catch(
      (error: unknown) => showToast("error", apiError(error, "Could not open the document"))
    );
  };

  const submitUpload = (): void => {
    if (!upload.category) {
      setUploadError("Choose what kind of document this is");
      return;
    }
    if (!upload.file) {
      setUploadError("Choose a file");
      return;
    }
    if (upload.file.size > 5 * 1024 * 1024) {
      setUploadError("The file is too large. The limit is 5 MB.");
      return;
    }
    setUploadError(null);
    uploadMutation.mutate();
  };

  if (profileQuery.isLoading) {
    return (
      <PageWrapper title="Staff profile">
        <TableSkeleton rows={6} />
      </PageWrapper>
    );
  }

  if (!profile) {
    return (
      <PageWrapper title="Staff profile">
        <Card>
          <p className="text-sm text-red-600">
            {isAxiosError(profileQuery.error) && profileQuery.error.response?.status === 404
              ? "This staff member was not found."
              : "Could not load this profile. Refresh to try again."}
          </p>
          <Link href="/admin/staff/directory" className="mt-3 inline-block text-sm font-medium text-primary underline">
            Back to staff
          </Link>
        </Card>
      </PageWrapper>
    );
  }

  const { staff, details, documents, history } = profile;
  const roleLabel = rolesQuery.data?.find((t) => t.role === staff.staffRole)?.label ?? staff.staffRole;
  const age = yearsSince(details.dateOfBirth);
  const service = serviceLength(staff.staffProfile.joiningDate);
  const subtitle = [roleLabel, staff.staffProfile.employeeId, staff.staffProfile.designation]
    .filter(Boolean)
    .join(" · ");

  const sensitiveValue = (field: SensitiveField): JSX.Element | null => {
    const masked = details[field];
    if (!masked) return null;
    const full = revealed[field];
    return (
      <span className="inline-flex items-center gap-2">
        <span className="font-mono tracking-wide">{full ?? masked}</span>
        <button
          type="button"
          onClick={() =>
            full ? setRevealed((r) => ({ ...r, [field]: undefined })) : revealMutation.mutate(field)
          }
          disabled={revealMutation.isPending}
          className="inline-flex items-center gap-1 rounded px-1 text-xs font-medium text-primary hover:underline"
          aria-label={full ? "Hide" : "Show full number"}
        >
          {full ? <EyeOff className="h-3.5 w-3.5" aria-hidden /> : <Eye className="h-3.5 w-3.5" aria-hidden />}
          {full ? "Hide" : "Show"}
        </button>
      </span>
    );
  };

  return (
    <PageWrapper
      title={staff.name}
      subtitle={subtitle}
      action={
        <Link
          href="/admin/staff/directory"
          className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden /> All staff
        </Link>
      }
    >
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <SectionCard
            title="Personal"
            icon={<UserRound className="h-4 w-4 text-gray-500" aria-hidden />}
            onEdit={() => openSection("personal")}
          >
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
              <Detail label="Date of birth">
                {details.dateOfBirth && `${formatDay(details.dateOfBirth)}${age !== null ? ` (${age} yrs)` : ""}`}
              </Detail>
              <Detail label="Gender">{details.gender && GENDER_LABELS[details.gender]}</Detail>
              <Detail label="Blood group">{details.bloodGroup}</Detail>
              <div className="col-span-2 sm:col-span-3">
                <Detail label="Address">{formatAddress(details.address)}</Detail>
              </div>
              <div className="col-span-2 sm:col-span-3">
                <Detail label="Emergency contact">
                  {details.emergencyContact &&
                    [
                      details.emergencyContact.name,
                      details.emergencyContact.relation && `(${details.emergencyContact.relation})`,
                      formatMobile(details.emergencyContact.phone)
                    ]
                      .filter(Boolean)
                      .join(" ")}
                </Detail>
              </div>
            </dl>
          </SectionCard>

          <SectionCard
            title="Employment"
            icon={<BriefcaseBusiness className="h-4 w-4 text-gray-500" aria-hidden />}
            onEdit={() => openSection("employment")}
          >
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
              <Detail label="Job title">{staff.staffProfile.designation}</Detail>
              <Detail label="Department">{staff.staffProfile.department}</Detail>
              <Detail label="Employment type">
                {details.employmentType && EMPLOYMENT_TYPE_LABELS[details.employmentType]}
              </Detail>
              <Detail label="Joining date">{formatDay(staff.staffProfile.joiningDate)}</Detail>
              <Detail label="Service here">{service}</Detail>
              <Detail label="Experience before joining">
                {details.previousExperienceYears !== null &&
                  `${details.previousExperienceYears} year${details.previousExperienceYears === 1 ? "" : "s"}`}
              </Detail>
              <div className="col-span-2 sm:col-span-3">
                <Detail label="Qualification">{details.qualification}</Detail>
              </div>
            </dl>
          </SectionCard>

          <SectionCard
            title="Bank and statutory"
            icon={<Landmark className="h-4 w-4 text-gray-500" aria-hidden />}
            onEdit={() => openSection("bank")}
          >
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
              <Detail label="Account holder">{details.bankAccountHolder}</Detail>
              <Detail label="Bank">{details.bankName}</Detail>
              <Detail label="IFSC">{details.ifsc}</Detail>
              {SENSITIVE.map(({ field, label }) => (
                <Detail key={field} label={label}>
                  {sensitiveValue(field)}
                </Detail>
              ))}
            </dl>
            <p className="mt-3 text-xs text-gray-500">
              Stored encrypted. Only school admins can see or change these, and every look at a
              full number is recorded in the history.
            </p>
          </SectionCard>
        </div>

        <div className="space-y-4">
          <Card compact>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-gray-900">{staff.email}</p>
                <p className="text-sm text-gray-600">{formatMobile(staff.staffProfile.phone) ?? "No mobile number"}</p>
              </div>
              {staff.status === "invited" ? (
                <span className="whitespace-nowrap rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-700">
                  Invite pending
                </span>
              ) : (
                <Badge status={staff.status} className="whitespace-nowrap" />
              )}
            </div>
            <p className="mt-2 text-xs text-gray-500">
              Last sign-in: {staff.lastLoginAt ? formatDateTime(staff.lastLoginAt) : "never"}
            </p>
            <p className="mt-2 text-xs text-gray-500">
              Name, email, role and access are changed from{" "}
              <Link href="/admin/staff/directory" className="font-medium text-primary underline">
                the staff list
              </Link>
              .
            </p>
          </Card>

          <SectionCard title="Documents" icon={<FileText className="h-4 w-4 text-gray-500" aria-hidden />}>
            {documents.length === 0 ? (
              <p className="text-sm text-gray-500">No documents yet.</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {documents.map((doc) => (
                  <li key={doc._id} className="flex items-start justify-between gap-2 py-2">
                    <button type="button" onClick={() => openDoc(doc, false)} className="min-w-0 text-left">
                      <span className="block truncate text-sm font-medium text-gray-900 hover:text-primary hover:underline">
                        {doc.title}
                      </span>
                      <span className="block text-xs text-gray-500">
                        {DOCUMENT_CATEGORY_LABELS[doc.category]} · {formatFileSize(doc.size)} · {formatDay(doc.createdAt)}
                      </span>
                    </button>
                    <div className="flex shrink-0 gap-0.5">
                      <button
                        type="button"
                        onClick={() => openDoc(doc, true)}
                        className="rounded p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900"
                        aria-label={`Download ${doc.title}`}
                      >
                        <Download className="h-4 w-4" aria-hidden />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(doc)}
                        className="rounded p-1.5 text-gray-500 hover:bg-red-50 hover:text-red-600"
                        aria-label={`Delete ${doc.title}`}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <Button
              variant="secondary"
              size="sm"
              className="mt-3 w-full"
              onClick={() => {
                setUpload({ category: "", title: "", file: null });
                setUploadError(null);
                setUploadOpen(true);
              }}
            >
              <Upload className="mr-2 h-4 w-4" aria-hidden /> Upload document
            </Button>
          </SectionCard>

          <SectionCard title="History" icon={<History className="h-4 w-4 text-gray-500" aria-hidden />}>
            {history.length === 0 ? (
              <p className="text-sm text-gray-500">No changes yet.</p>
            ) : (
              <ol className="space-y-2.5">
                {history.map((entry) => (
                  <li key={entry._id} className="text-sm">
                    <p className="text-gray-800">{describeHistory(entry)}</p>
                    <p className="text-xs text-gray-500">
                      {entry.actorName} · {formatDateTime(entry.createdAt)}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </SectionCard>
        </div>
      </div>

      {/* Edit one section */}
      <Modal
        isOpen={section !== null}
        title={
          section === "personal"
            ? "Personal details"
            : section === "employment"
              ? "Employment details"
              : "Bank and statutory details"
        }
        onClose={() => setSection(null)}
        size="large"
        footer={
          <div className="flex w-full flex-wrap items-center justify-end gap-2.5">
            {formError && (
              <p role="alert" className="w-full text-sm text-red-600 sm:mr-auto sm:w-auto">
                {formError}
              </p>
            )}
            <Button variant="secondary" onClick={() => setSection(null)}>
              Cancel
            </Button>
            <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
              {saveMutation.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        }
      >
        <div className="-mr-2 max-h-[60vh] overflow-y-auto pr-2">
          {section === "personal" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Date of birth">
                <input type="date" value={form.dateOfBirth} onChange={setFromEvent("dateOfBirth")} className={inputClass} />
              </Field>
              <Field label="Gender">
                <select value={form.gender} onChange={setFromEvent("gender")} className={inputClass}>
                  <option value="">Not set</option>
                  {Object.entries(GENDER_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Blood group">
                <select value={form.bloodGroup} onChange={setFromEvent("bloodGroup")} className={inputClass}>
                  <option value="">Not set</option>
                  {BLOOD_GROUPS.map((group) => (
                    <option key={group} value={group}>
                      {group}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="hidden sm:block" />
              <Field label="Address line 1" wide>
                <input value={form.line1} onChange={setFromEvent("line1")} placeholder="House, street" className={inputClass} />
              </Field>
              <Field label="Address line 2" wide>
                <input value={form.line2} onChange={setFromEvent("line2")} placeholder="Area, landmark" className={inputClass} />
              </Field>
              <Field label="City / town">
                <input value={form.city} onChange={setFromEvent("city")} className={inputClass} />
              </Field>
              <Field label="State">
                <input value={form.state} onChange={setFromEvent("state")} list="indian-states" className={inputClass} />
                <datalist id="indian-states">
                  {INDIAN_STATES.map((state) => (
                    <option key={state} value={state} />
                  ))}
                </datalist>
              </Field>
              <Field label="PIN code">
                <input inputMode="numeric" maxLength={7} value={form.pincode} onChange={setFromEvent("pincode")} className={inputClass} />
              </Field>
              <div className="hidden sm:block" />
              <p className="pt-2 text-xs font-semibold uppercase tracking-wide text-gray-500 sm:col-span-2">
                Emergency contact
              </p>
              <Field label="Name">
                <input value={form.ecName} onChange={setFromEvent("ecName")} className={inputClass} />
              </Field>
              <Field label="Relation">
                <input value={form.ecRelation} onChange={setFromEvent("ecRelation")} placeholder="Spouse, parent…" className={inputClass} />
              </Field>
              <Field label="Mobile number">
                <input inputMode="tel" value={form.ecPhone} onChange={setFromEvent("ecPhone")} placeholder="10-digit mobile" className={inputClass} />
              </Field>
            </div>
          )}

          {section === "employment" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="block text-sm">
                <span className="mb-1 block font-medium text-gray-700">Job title</span>
                <ChoiceSelect
                  ariaLabel="Job title"
                  value={form.designation ?? ""}
                  onChange={set("designation")}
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
                  value={form.department ?? ""}
                  onChange={set("department")}
                  groups={DEPARTMENT_GROUPS}
                  placeholder="Select department"
                  otherPlaceholder="Type the department"
                  className={inputClass}
                />
              </div>
              <Field label="Employment type">
                <select value={form.employmentType} onChange={setFromEvent("employmentType")} className={inputClass}>
                  <option value="">Not set</option>
                  {Object.entries(EMPLOYMENT_TYPE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Joining date">
                <input type="date" value={form.joiningDate} onChange={setFromEvent("joiningDate")} className={inputClass} />
              </Field>
              <Field label="Qualification" wide>
                <input
                  value={form.qualification}
                  onChange={setFromEvent("qualification")}
                  placeholder="e.g. M.Sc Mathematics, B.Ed"
                  className={inputClass}
                />
              </Field>
              <Field label="Experience before joining (years)">
                <input
                  type="number"
                  min={0}
                  max={60}
                  step={0.5}
                  value={form.previousExperienceYears}
                  onChange={setFromEvent("previousExperienceYears")}
                  className={inputClass}
                />
              </Field>
            </div>
          )}

          {section === "bank" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Account holder name">
                <input value={form.bankAccountHolder} onChange={setFromEvent("bankAccountHolder")} className={inputClass} />
              </Field>
              <Field label="Bank name">
                <input value={form.bankName} onChange={setFromEvent("bankName")} placeholder="e.g. Canara Bank" className={inputClass} />
              </Field>
              <Field label="IFSC" hint="11 characters, printed on the cheque book">
                <input
                  value={form.ifsc}
                  onChange={(e) => set("ifsc")(e.target.value.toUpperCase())}
                  maxLength={11}
                  placeholder="SBIN0001234"
                  className={`${inputClass} font-mono uppercase`}
                />
              </Field>
              <div className="hidden sm:block" />
              {SENSITIVE.map(({ field, label, placeholder, hint }) => {
                const saved = profile.details[field];
                const isCleared = Boolean(cleared[field]);
                return (
                  <Field
                    key={field}
                    label={label}
                    hint={
                      isCleared
                        ? "Will be removed when you save."
                        : saved
                          ? `Saved: ${saved}. Leave blank to keep it, or type a new one.`
                          : hint || undefined
                    }
                  >
                    <div className="flex gap-2">
                      <input
                        value={form[field]}
                        onChange={(e) => {
                          set(field)(e.target.value);
                          setCleared((c) => ({ ...c, [field]: false }));
                        }}
                        placeholder={saved ? "Leave blank to keep" : placeholder}
                        autoComplete="off"
                        disabled={isCleared}
                        className={`${inputClass} font-mono uppercase disabled:bg-gray-50`}
                      />
                      {saved && (
                        <button
                          type="button"
                          onClick={() => {
                            setCleared((c) => ({ ...c, [field]: !isCleared }));
                            set(field)("");
                          }}
                          className="shrink-0 rounded-md px-2 text-xs font-medium text-gray-600 hover:bg-gray-100"
                        >
                          {isCleared ? "Undo" : "Remove"}
                        </button>
                      )}
                    </div>
                  </Field>
                );
              })}
            </div>
          )}
        </div>
      </Modal>

      {/* Upload a document */}
      <Modal
        isOpen={uploadOpen}
        title="Upload document"
        onClose={() => setUploadOpen(false)}
        footer={
          <div className="flex w-full flex-wrap items-center justify-end gap-2.5">
            {uploadError && (
              <p role="alert" className="w-full text-sm text-red-600 sm:mr-auto sm:w-auto">
                {uploadError}
              </p>
            )}
            <Button variant="secondary" onClick={() => setUploadOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submitUpload} disabled={uploadMutation.isPending}>
              {uploadMutation.isPending ? "Uploading…" : "Upload"}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Field label="Kind of document *">
            <select
              value={upload.category}
              onChange={(e) => setUpload((u) => ({ ...u, category: e.target.value as StaffDocumentCategory }))}
              className={inputClass}
            >
              <option value="">Select…</option>
              {Object.entries(DOCUMENT_CATEGORY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Title" hint="Optional. The file name is used if left blank.">
            <input
              value={upload.title}
              onChange={(e) => setUpload((u) => ({ ...u, title: e.target.value }))}
              maxLength={100}
              placeholder="e.g. Appointment letter 2026"
              className={inputClass}
            />
          </Field>
          <Field label="File *" hint="PDF, JPG, PNG or WebP, up to 5 MB.">
            <input
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              onChange={(e) => setUpload((u) => ({ ...u, file: e.target.files?.[0] ?? null }))}
              className="block w-full text-sm text-gray-700 file:mr-3 file:rounded-md file:border-0 file:bg-gray-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-gray-700 hover:file:bg-gray-200"
            />
          </Field>
        </div>
      </Modal>

      {/* Delete a document */}
      <Modal
        isOpen={confirmDelete !== null}
        title="Delete document?"
        onClose={() => setConfirmDelete(null)}
        footer={
          confirmDelete ? (
            <>
              <Button variant="secondary" onClick={() => setConfirmDelete(null)}>
                Cancel
              </Button>
              <Button variant="danger" disabled={deleteMutation.isPending} onClick={() => deleteMutation.mutate(confirmDelete)}>
                Delete
              </Button>
            </>
          ) : null
        }
      >
        {confirmDelete && (
          <p className="text-sm text-gray-700">
            <span className="font-medium">{confirmDelete.title}</span> will be deleted for good. This
            can&apos;t be undone.
          </p>
        )}
      </Modal>
    </PageWrapper>
  );
};

export default StaffProfilePage;
