"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { CheckCircle2, Eye, EyeOff, XCircle } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent, type JSX } from "react";

import { LOGIN_INPUT_CLASS, LoginShell } from "@/components/auth/LoginShell";
import { api } from "@/lib/api";
import { passwordChecks, passwordProblem } from "@/lib/passwordPolicy";
import { cn } from "@/lib/utils";

interface LinkInfo {
  name: string;
  email: string;
  purpose: "invite" | "reset";
  organizationName: string | null;
  expiresAt: string;
}

const errorMessage = (error: unknown, fallback: string): string =>
  isAxiosError<{ message?: string }>(error) ? (error.response?.data?.message ?? fallback) : fallback;

const SetPasswordForm = (): JSX.Element => {
  const token = useSearchParams().get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const linkQuery = useQuery({
    queryKey: ["password-link", token],
    enabled: token.length > 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () =>
      (await api.post<{ data: LinkInfo }>("/api/auth/password/link-info", { token })).data.data
  });

  const setMutation = useMutation({
    mutationFn: async () => api.post("/api/auth/password/set", { token, password }),
    onError: (error) => setFormError(errorMessage(error, "Could not set the password. Try again."))
  });

  const onSubmit = (event: FormEvent): void => {
    event.preventDefault();
    const problem = passwordProblem(password);
    if (problem) {
      setFormError(problem);
      return;
    }
    if (password !== confirm) {
      setFormError("The two passwords do not match");
      return;
    }
    setFormError(null);
    setMutation.mutate();
  };

  if (!token || linkQuery.isError) {
    return (
      <div className="text-center">
        <XCircle className="mx-auto h-10 w-10 text-red-500" aria-hidden />
        <h2 className="mt-4 text-[24px] font-semibold tracking-[-0.8px] text-[#171717]">
          This link can&apos;t be used
        </h2>
        <p className="mt-2 text-[14px] text-[#737373]">
          {token
            ? errorMessage(linkQuery.error, "It is invalid or has expired.")
            : "The link is incomplete. Open the full link you were sent."}{" "}
          Links work once and expire, so ask your school admin for a new one.
        </p>
        <Link
          href="/login"
          className="mt-6 inline-block text-sm font-medium text-[#F97316] hover:text-[#EA580C]"
        >
          Go to sign in
        </Link>
      </div>
    );
  }

  if (linkQuery.isLoading || !linkQuery.data) {
    return <p className="text-center text-sm text-[#737373]">Checking your link…</p>;
  }

  if (setMutation.isSuccess) {
    return (
      <div className="text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-green-600" aria-hidden />
        <h2 className="mt-4 text-[24px] font-semibold tracking-[-0.8px] text-[#171717]">
          Password set
        </h2>
        <p className="mt-2 text-[14px] text-[#737373]">
          Sign in with <span className="font-medium text-[#171717]">{linkQuery.data.email}</span> and
          your new password.
        </p>
        <Link
          href="/login"
          className="mt-6 flex h-[50px] w-full items-center justify-center rounded-[9px] bg-[#F97316] text-sm font-medium text-white transition hover:bg-[#EA580C]"
        >
          Go to sign in
        </Link>
      </div>
    );
  }

  const info = linkQuery.data;
  const checks = passwordChecks(password);

  return (
    <>
      <p className="text-[10px] font-medium uppercase tracking-[3px] text-[#737373]">
        {info.purpose === "invite" ? "Welcome" : "Password reset"}
      </p>
      <h2 className="mt-2 text-[26px] font-semibold leading-[1.1] tracking-[-1.2px] text-[#171717] md:text-[30px]">
        {info.purpose === "invite" ? `Hi ${info.name}, set your password` : "Choose a new password"}
      </h2>
      <p className="mt-2 text-[14px] leading-snug text-[#737373]">
        For <span className="font-medium text-[#171717]">{info.email}</span>
        {info.organizationName ? ` at ${info.organizationName}` : ""}.
      </p>

      <form className="mt-6 space-y-4" onSubmit={onSubmit} noValidate>
        <input type="email" value={info.email} autoComplete="username" readOnly hidden />
        <div>
          <label htmlFor="new-password" className="mb-2 block text-[13px] font-medium text-[#171717]">
            New password
          </label>
          <div className="relative">
            <input
              id="new-password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={cn(LOGIN_INPUT_CLASS, "pr-11")}
              placeholder="At least 8 characters"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#A3A3A3] hover:text-[#525252]"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
            </button>
          </div>
          <ul className="mt-2 space-y-1 text-xs">
            {checks.map((check) => (
              <li key={check.label} className={check.ok ? "text-green-700" : "text-[#737373]"}>
                {check.ok ? "✓" : "•"} {check.label}
              </li>
            ))}
          </ul>
        </div>

        <div>
          <label htmlFor="confirm-password" className="mb-2 block text-[13px] font-medium text-[#171717]">
            Confirm password
          </label>
          <input
            id="confirm-password"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className={LOGIN_INPUT_CLASS}
            placeholder="Type it again"
          />
        </div>

        {formError && (
          <p role="alert" className="text-sm text-red-600">
            {formError}
          </p>
        )}

        <button
          type="submit"
          disabled={setMutation.isPending}
          className="flex h-[50px] w-full items-center justify-center rounded-[9px] bg-[#F97316] text-sm font-medium text-white transition hover:bg-[#EA580C] disabled:cursor-not-allowed disabled:opacity-70 md:h-[52px]"
        >
          {setMutation.isPending ? "Saving…" : "Set password"}
        </button>
      </form>
    </>
  );
};

const SetPasswordPage = (): JSX.Element => (
  <LoginShell marketingLine="Set the password you will use to sign in to your school's portal.">
    <Suspense fallback={<p className="text-center text-sm text-[#737373]">Loading…</p>}>
      <SetPasswordForm />
    </Suspense>
  </LoginShell>
);

export default SetPasswordPage;
