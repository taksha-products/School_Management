"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { useEffect, useState, type JSX } from "react";

import { PageWrapper } from "@/components/layout/PageWrapper";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { formatSchoolDate, WEEKDAYS } from "@/lib/attendance";
import { cn } from "@/lib/utils";
import type { AttendanceSettings } from "@/types/attendance";

const inputClass =
  "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20";

// Monday first, as schools write their week.
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

const AttendanceSettingsPage = (): JSX.Element => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const settingsQuery = useQuery({
    queryKey: ["attendance-settings"],
    queryFn: async () => (await api.get<{ data: AttendanceSettings }>("/api/attendance/settings")).data.data
  });

  const [sessionsPerDay, setSessionsPerDay] = useState<1 | 2>(1);
  const [morningLabel, setMorningLabel] = useState("Morning");
  const [afternoonLabel, setAfternoonLabel] = useState("Afternoon");
  const [offDays, setOffDays] = useState<number[]>([0]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const s = settingsQuery.data;
    if (!s) return;
    setSessionsPerDay(s.sessionsPerDay);
    setMorningLabel(s.morningLabel);
    setAfternoonLabel(s.afternoonLabel);
    setOffDays(s.weeklyOffDays);
  }, [settingsQuery.data]);

  const saveMutation = useMutation({
    mutationFn: async () =>
      (
        await api.put<{ data: AttendanceSettings }>("/api/attendance/settings", {
          sessionsPerDay,
          morningLabel,
          afternoonLabel,
          weeklyOffDays: offDays
        })
      ).data.data,
    onSuccess: (data) => {
      queryClient.setQueryData(["attendance-settings"], data);
      void queryClient.invalidateQueries({ queryKey: ["attendance-overview"] });
      setError(null);
      showToast(
        "success",
        data.sessionsPerDayFrom && data.sessionsPerDayFrom > data.today
          ? `Saved. The change starts on ${formatSchoolDate(data.sessionsPerDayFrom)}`
          : "Attendance settings saved"
      );
    },
    onError: (e) =>
      setError(
        isAxiosError<{ message?: string }>(e) ? (e.response?.data?.message ?? "Could not save") : "Could not save"
      )
  });

  const saved = settingsQuery.data;
  const pending =
    saved?.sessionsPerDayFrom && saved.sessionsPerDayFrom > saved.today
      ? { mode: saved.sessionsPerDay, from: saved.sessionsPerDayFrom }
      : null;

  const toggleDay = (day: number): void =>
    setOffDays((days) => (days.includes(day) ? days.filter((d) => d !== day) : [...days, day]));

  return (
    <PageWrapper title="Attendance settings" subtitle="How teachers take attendance in your school">
      {settingsQuery.isLoading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : (
        <div className="max-w-2xl space-y-4">
          <Card>
            <h3 className="font-semibold text-gray-900">How often</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {(
                [
                  [1, "Once a day", "The class teacher marks attendance once each morning."],
                  [2, "Twice a day", "Marked in the morning and again after lunch."]
                ] as const
              ).map(([value, title, hint]) => (
                <label
                  key={value}
                  className={cn(
                    "flex cursor-pointer gap-3 rounded-lg border p-3",
                    sessionsPerDay === value ? "border-primary bg-primary/5" : "border-gray-200 hover:bg-gray-50"
                  )}
                >
                  <input
                    type="radio"
                    name="sessionsPerDay"
                    checked={sessionsPerDay === value}
                    onChange={() => setSessionsPerDay(value)}
                    className="mt-1"
                  />
                  <span>
                    <span className="block text-sm font-medium text-gray-900">{title}</span>
                    <span className="block text-xs text-gray-500">{hint}</span>
                  </span>
                </label>
              ))}
            </div>
            {pending && (
              <p className="mt-3 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
                {pending.mode === 2 ? "Twice a day" : "Once a day"} starts on {formatSchoolDate(pending.from)}.
                Until then teachers mark {pending.mode === 2 ? "once a day" : "twice a day"}.
              </p>
            )}
            {sessionsPerDay === 2 && (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="mb-1 block font-medium text-gray-700">First session name</span>
                  <input
                    value={morningLabel}
                    maxLength={30}
                    onChange={(e) => setMorningLabel(e.target.value)}
                    className={inputClass}
                  />
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block font-medium text-gray-700">Second session name</span>
                  <input
                    value={afternoonLabel}
                    maxLength={30}
                    onChange={(e) => setAfternoonLabel(e.target.value)}
                    className={inputClass}
                  />
                </label>
              </div>
            )}
          </Card>

          <Card>
            <h3 className="font-semibold text-gray-900">Weekly off days</h3>
            <p className="mt-1 text-sm text-gray-500">
              No attendance on these days. You can still record a special working day from the
              attendance page.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {WEEK_ORDER.map((day) => {
                const off = offDays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={off}
                    onClick={() => toggleDay(day)}
                    className={cn(
                      "rounded-full border px-3 py-1.5 text-sm font-medium transition",
                      off ? "border-gray-800 bg-gray-800 text-white" : "border-gray-300 text-gray-700 hover:bg-gray-50"
                    )}
                  >
                    {WEEKDAYS[day]!.slice(0, 3)}
                  </button>
                );
              })}
            </div>
          </Card>

          <div className="flex flex-wrap items-center justify-end gap-3">
            {error && (
              <p role="alert" className="mr-auto text-sm text-red-600">
                {error}
              </p>
            )}
            <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
              {saveMutation.isPending ? "Saving…" : "Save settings"}
            </Button>
          </div>
          <p className="text-xs text-gray-500">
            Switching between once and twice a day starts from tomorrow, so today&apos;s attendance
            stays as it is. Days already marked keep their attendance.
          </p>
        </div>
      )}
    </PageWrapper>
  );
};

export default AttendanceSettingsPage;
