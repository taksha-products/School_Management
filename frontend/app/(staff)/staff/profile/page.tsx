"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { useEffect, useState, type FormEvent, type JSX } from "react";

import { PageWrapper } from "@/components/layout/PageWrapper";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { applyLoginUser, type ApiUserPayload } from "@/lib/auth";
import { passwordChecks, passwordProblem } from "@/lib/passwordPolicy";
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
      </div>
    </PageWrapper>
  );
};

export default ProfilePage;
