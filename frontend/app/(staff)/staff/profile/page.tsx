"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { FileText } from "lucide-react";
import { useEffect, useState, type FormEvent, type JSX } from "react";

import { PageWrapper } from "@/components/layout/PageWrapper";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { applyLoginUser, type ApiUserPayload } from "@/lib/auth";
import { passwordChecks, passwordProblem } from "@/lib/passwordPolicy";
import {
  DOCUMENT_CATEGORY_LABELS,
  EMPLOYMENT_TYPE_LABELS,
  GENDER_LABELS,
  formatAddress,
  formatDay,
  formatFileSize,
  formatMobile,
  openStaffDocument
} from "@/lib/staffDetails";
import type { MyStaffProfile } from "@/types/staff";

const inputClass =
  "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20";

const apiError = (error: unknown, fallback: string): string =>
  isAxiosError<{ message?: string }>(error) ? (error.response?.data?.message ?? fallback) : fallback;

const PERMISSION_LABELS: Record<string, string> = {
  canCollectFees: "Collect fees",
  canManageStudents: "Manage students",
  canViewReports: "View reports",
  canManageBuses: "Manage buses"
};

const Detail = ({ label, value }: { label: string; value: string | null | undefined }): JSX.Element => (
  <div>
    <dt className="text-xs uppercase tracking-wide text-gray-500">{label}</dt>
    <dd className="mt-0.5 text-sm text-gray-900">{value || "—"}</dd>
  </div>
);

const ProfilePage = (): JSX.Element => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const profileQuery = useQuery({
    queryKey: ["staff-me"],
    queryFn: async () => (await api.get<{ data: MyStaffProfile }>("/api/staff/me")).data.data
  });
  const profile = profileQuery.data;

  const [phone, setPhone] = useState("");
  useEffect(() => {
    setPhone(profile?.staffProfile.phone ?? "");
  }, [profile?.staffProfile.phone]);

  const phoneMutation = useMutation({
    mutationFn: async () => (await api.put<{ data: MyStaffProfile }>("/api/staff/me", { phone })).data.data,
    onSuccess: (data) => {
      queryClient.setQueryData(["staff-me"], data);
      showToast("success", "Mobile number saved");
    },
    onError: (error) => showToast("error", apiError(error, "Could not save the number"))
  });

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const passwordMutation = useMutation({
    mutationFn: async () =>
      (
        await api.post<{ user?: ApiUserPayload | null }>("/api/auth/password/change", {
          currentPassword,
          newPassword
        })
      ).data,
    onSuccess: (data) => {
      if (data.user) {
        applyLoginUser(data.user);
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      showToast("success", "Password changed. Your other devices were signed out.");
    },
    onError: (error) => setPasswordError(apiError(error, "Could not change the password"))
  });

  const submitPassword = (event: FormEvent): void => {
    event.preventDefault();
    const problem = passwordProblem(newPassword);
    if (!currentPassword) {
      setPasswordError("Enter your current password");
      return;
    }
    if (problem) {
      setPasswordError(problem);
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("The new passwords do not match");
      return;
    }
    setPasswordError(null);
    passwordMutation.mutate();
  };

  if (profileQuery.isLoading) {
    return (
      <PageWrapper title="My Profile">
        <p className="text-sm text-gray-500">Loading…</p>
      </PageWrapper>
    );
  }

  if (!profile) {
    return (
      <PageWrapper title="My Profile">
        <p className="text-sm text-red-600">Could not load your profile. Refresh to try again.</p>
      </PageWrapper>
    );
  }

  const details = profile.details;
  const openDoc = (docId: string, fileName: string): void => {
    openStaffDocument(`/api/staff/me/documents/${docId}/file`, fileName, false).catch((error: unknown) =>
      showToast("error", apiError(error, "Could not open the document"))
    );
  };

  const allowed = Object.entries(profile.staffPermissions)
    .filter(([, value]) => value)
    .map(([key]) => PERMISSION_LABELS[key] ?? key);

  return (
    <PageWrapper title="My Profile" subtitle={profile.organizationName ?? undefined}>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h3 className="font-semibold text-gray-900">{profile.name}</h3>
          <p className="text-sm text-gray-500">{profile.email}</p>
          <dl className="mt-4 grid grid-cols-2 gap-4">
            <Detail label="Role" value={profile.roleLabel} />
            <Detail label="Employee ID" value={profile.staffProfile.employeeId} />
            <Detail label="Job title" value={profile.staffProfile.designation} />
            <Detail label="Department" value={profile.staffProfile.department} />
            <Detail
              label="Joining date"
              value={
                profile.staffProfile.joiningDate
                  ? new Date(profile.staffProfile.joiningDate).toLocaleDateString("en-IN", {
                      day: "numeric",
                      month: "short",
                      year: "numeric"
                    })
                  : null
              }
            />
            <Detail label="Access" value={allowed.length ? allowed.join(", ") : "Dashboard only"} />
          </dl>
          <p className="mt-4 text-xs text-gray-500">
            Your school admin manages these details. Ask them if something is wrong.
          </p>

          <form
            className="mt-6 border-t border-gray-100 pt-4"
            onSubmit={(e) => {
              e.preventDefault();
              phoneMutation.mutate();
            }}
          >
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-gray-700">Mobile number</span>
              <div className="flex gap-2">
                <input
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit mobile"
                  className={inputClass}
                />
                <Button type="submit" disabled={phoneMutation.isPending}>
                  Save
                </Button>
              </div>
            </label>
          </form>
        </Card>

        <Card>
          <h3 className="font-semibold text-gray-900">Change password</h3>
          <p className="mt-1 text-sm text-gray-500">You stay signed in here; other devices are signed out.</p>
          <form className="mt-4 space-y-3" onSubmit={submitPassword} noValidate>
            <input type="email" value={profile.email} autoComplete="username" readOnly hidden />
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-gray-700">Current password</span>
              <input
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className={inputClass}
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-gray-700">New password</span>
              <input
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className={inputClass}
              />
            </label>
            <ul className="space-y-1 text-xs">
              {passwordChecks(newPassword).map((check) => (
                <li key={check.label} className={check.ok ? "text-green-700" : "text-gray-500"}>
                  {check.ok ? "✓" : "•"} {check.label}
                </li>
              ))}
            </ul>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-gray-700">Confirm new password</span>
              <input
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className={inputClass}
              />
            </label>
            {passwordError && (
              <p role="alert" className="text-sm text-red-600">
                {passwordError}
              </p>
            )}
            <Button type="submit" disabled={passwordMutation.isPending}>
              {passwordMutation.isPending ? "Changing…" : "Change password"}
            </Button>
          </form>
        </Card>

        {details && (
          <Card>
            <h3 className="font-semibold text-gray-900">Personal and employment</h3>
            <dl className="mt-4 grid grid-cols-2 gap-4">
              <Detail label="Date of birth" value={formatDay(details.dateOfBirth)} />
              <Detail label="Gender" value={details.gender ? GENDER_LABELS[details.gender] : null} />
              <Detail label="Blood group" value={details.bloodGroup} />
              <Detail
                label="Employment type"
                value={details.employmentType ? EMPLOYMENT_TYPE_LABELS[details.employmentType] : null}
              />
              <Detail label="Qualification" value={details.qualification} />
              <Detail
                label="Experience before joining"
                value={
                  details.previousExperienceYears !== null
                    ? `${details.previousExperienceYears} year${details.previousExperienceYears === 1 ? "" : "s"}`
                    : null
                }
              />
              <div className="col-span-2">
                <Detail label="Address" value={formatAddress(details.address)} />
              </div>
              <div className="col-span-2">
                <Detail
                  label="Emergency contact"
                  value={
                    details.emergencyContact
                      ? [
                          details.emergencyContact.name,
                          details.emergencyContact.relation && `(${details.emergencyContact.relation})`,
                          formatMobile(details.emergencyContact.phone)
                        ]
                          .filter(Boolean)
                          .join(" ")
                      : null
                  }
                />
              </div>
            </dl>
          </Card>
        )}

        {details && (
          <Card>
            <h3 className="font-semibold text-gray-900">Bank and statutory</h3>
            <p className="mt-1 text-xs text-gray-500">Used for salary. Numbers are partly hidden for your safety.</p>
            <dl className="mt-4 grid grid-cols-2 gap-4">
              <Detail label="Account holder" value={details.bankAccountHolder} />
              <Detail label="Bank" value={details.bankName} />
              <Detail label="IFSC" value={details.ifsc} />
              <Detail label="Account number" value={details.bankAccountNumber} />
              <Detail label="PAN" value={details.pan} />
              <Detail label="UAN (PF)" value={details.uan} />
              <Detail label="ESI number" value={details.esiNumber} />
            </dl>

            <h3 className="mt-6 border-t border-gray-100 pt-4 font-semibold text-gray-900">My documents</h3>
            {profile.documents.length === 0 ? (
              <p className="mt-2 text-sm text-gray-500">No documents on your record yet.</p>
            ) : (
              <ul className="mt-2 divide-y divide-gray-100">
                {profile.documents.map((doc) => (
                  <li key={doc._id}>
                    <button
                      type="button"
                      onClick={() => openDoc(doc._id, doc.fileName)}
                      className="flex w-full items-start gap-2 py-2 text-left"
                    >
                      <FileText className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" aria-hidden />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-gray-900 hover:text-primary hover:underline">
                          {doc.title}
                        </span>
                        <span className="block text-xs text-gray-500">
                          {DOCUMENT_CATEGORY_LABELS[doc.category]} · {formatFileSize(doc.size)}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>
    </PageWrapper>
  );
};

export default ProfilePage;
