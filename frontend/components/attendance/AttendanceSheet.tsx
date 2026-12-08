"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { CheckCheck, Info, Lock } from "lucide-react";
import { useEffect, useMemo, useState, type JSX } from "react";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { TableSkeleton } from "@/components/ui/TableSkeleton";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { formatSchoolDate, formatTime, STATUS_OPTIONS, statusOption } from "@/lib/attendance";
import { cn } from "@/lib/utils";
import type {
  AttendanceMarkerRole,
  AttendanceSessionKey,
  AttendanceStatus,
  ClassSheet,
  StatusCounts
} from "@/types/attendance";

interface AttendanceSheetProps {
  grade: string;
  section: string;
  /** Omitted for "today", which the server works out in the school's time zone. */
  date?: string;
  session: AttendanceSessionKey | null;
  onSessionChange: (session: AttendanceSessionKey) => void;
}

const ROLE_LABEL: Record<AttendanceMarkerRole, string> = {
  classTeacher: "class teacher",
  substitute: "substitute",
  admin: "school admin"
};

const errorOf = (error: unknown): { message: string; code?: string } =>
  isAxiosError<{ message?: string; code?: string }>(error)
    ? { message: error.response?.data?.message ?? "Could not save attendance", code: error.response?.data?.code }
    : { message: "Could not save attendance" };

/**
 * One class's attendance for one session: everyone starts as Present, the teacher taps
 * the others, then saves. Read-only when the signed-in user may only view.
 */
export const AttendanceSheet = ({
  grade,
  section,
  date,
  session,
  onSessionChange
}: AttendanceSheetProps): JSX.Element => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const sheetKey = ["attendance-sheet", grade, section, date ?? "today", session ?? "default"];
  const sheetQuery = useQuery({
    queryKey: sheetKey,
    queryFn: async () =>
      (
        await api.get<{ data: ClassSheet }>("/api/attendance/class", {
          params: { grade, section, ...(date ? { date } : {}), ...(session ? { session } : {}) }
        })
      ).data.data
  });
  const sheet = sheetQuery.data;

  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>({});
  useEffect(() => {
    if (!sheet) return;
    setMarks(Object.fromEntries(sheet.students.map((s) => [s._id, s.status ?? "present"])));
  }, [sheet]);

  const counts = useMemo<StatusCounts>(() => {
    const result = { present: 0, absent: 0, late: 0, leave: 0 };
    for (const status of Object.values(marks)) result[status] += 1;
    return result;
  }, [marks]);

  const dirty = Boolean(sheet && sheet.students.some((s) => (s.status ?? "present") !== marks[s._id]));

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!sheet) throw new Error("Not loaded");
      return (
        await api.put<{ data: { counts: StatusCounts } }>("/api/attendance/class", {
          grade,
          section,
          date: sheet.date,
          session: sheet.session,
          entries: sheet.students.map((s) => ({ studentId: s._id, status: marks[s._id] ?? "present" }))
        })
      ).data.data;
    },
    onSuccess: (data) => {
      showToast(
        "success",
        data.counts.absent > 0
          ? `Attendance saved. ${data.counts.absent} absent; their parents are notified.`
          : "Attendance saved. Everyone is in."
      );
      void queryClient.invalidateQueries({ queryKey: ["attendance-sheet"] });
      void queryClient.invalidateQueries({ queryKey: ["my-classes"] });
      void queryClient.invalidateQueries({ queryKey: ["attendance-overview"] });
    },
    onError: (error) => {
      const { message, code } = errorOf(error);
      showToast("error", message);
      if (code === "STUDENTS_CHANGED") void sheetQuery.refetch();
    }
  });

  if (sheetQuery.isLoading) {
    return <TableSkeleton rows={6} />;
  }
  if (sheetQuery.isError || !sheet) {
    return (
      <Card>
        <p className="text-sm text-red-600">
          {isAxiosError<{ message?: string }>(sheetQuery.error)
            ? (sheetQuery.error.response?.data?.message ?? "Could not load the class")
            : "Could not load the class"}
        </p>
      </Card>
    );
  }

  const record = sheet.record;
  const editable = sheet.canEdit;

  return (
    <div className="space-y-4 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-gray-900">Class {sheet.class.label}</h2>
          <p className="text-sm text-gray-500">{formatSchoolDate(sheet.date)}</p>
        </div>
        {sheet.sessions.length > 1 && (
          <div className="inline-flex rounded-lg bg-gray-100 p-1" role="tablist" aria-label="Session">
            {sheet.sessions.map((s) => (
              <button
                key={s.key}
                type="button"
                role="tab"
                aria-selected={sheet.session === s.key}
                onClick={() => onSessionChange(s.key)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm font-medium transition",
                  sheet.session === s.key ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900"
                )}
              >
                {s.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {!editable && sheet.reason && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{sheet.reason}. You can view it only.</span>
        </div>
      )}
      <div className="flex items-start gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-600">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
        <span>
          {record
            ? `Marked by ${record.markedByName} (${ROLE_LABEL[record.markedByRole]}) at ${formatTime(record.markedAt)}` +
              (record.updatedByName && record.updatedAt
                ? `; last changed by ${record.updatedByName} at ${formatTime(record.updatedAt)}`
                : "")
            : sheet.prefilledFrom
              ? "Not marked yet. Started from this morning's marks; change anyone who has come or gone, then save."
              : editable
                ? "Not marked yet. Everyone starts as Present; tap the students who are not."
                : "Not marked yet."}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {STATUS_OPTIONS.map((option) => (
          <span key={option.value} className={cn("rounded-full px-2.5 py-1 text-xs font-semibold", option.badge)}>
            {option.label} {counts[option.value]}
          </span>
        ))}
        {editable && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            onClick={() => setMarks(Object.fromEntries(sheet.students.map((s) => [s._id, "present"])))}
          >
            <CheckCheck className="mr-1 h-4 w-4" />
            Mark all present
          </Button>
        )}
      </div>

      {sheet.students.length === 0 ? (
        <Card>
          <p className="text-sm text-gray-500">No active students in this class yet.</p>
        </Card>
      ) : (
        <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white">
          {sheet.students.map((student, index) => {
            const current = marks[student._id] ?? "present";
            return (
              <li key={student._id} className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-gray-900">
                    <span className="mr-2 text-gray-400">{index + 1}.</span>
                    {student.name}
                  </p>
                  <p className="text-xs text-gray-500">
                    {student.admissionNo ?? "No admission no."}
                    {!student.inClass && <span className="ml-2 text-amber-700">Left the class</span>}
                  </p>
                </div>
                <div
                  className="grid grid-cols-4 gap-1 rounded-lg bg-gray-100 p-1 sm:w-[300px]"
                  role="radiogroup"
                  aria-label={`Attendance for ${student.name}`}
                >
                  {STATUS_OPTIONS.map((option) => {
                    const selected = current === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={!editable}
                        onClick={() => setMarks((m) => ({ ...m, [student._id]: option.value }))}
                        className={cn(
                          "rounded-md px-1 py-2 text-xs font-semibold transition disabled:cursor-not-allowed",
                          selected ? option.active : "text-gray-600 hover:bg-white",
                          !editable && !selected && "opacity-50"
                        )}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {editable && sheet.students.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-gray-200 bg-white/95 px-4 py-3 backdrop-blur md:sticky md:bottom-4 md:rounded-xl md:border md:shadow-lg">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
            <p className="text-sm text-gray-600">
              {counts.absent > 0 ? `${counts.absent} absent` : "Everyone present"}
              {record && !dirty ? " · saved" : dirty && record ? " · unsaved changes" : ""}
            </p>
            <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending || (Boolean(record) && !dirty)}>
              {saveMutation.isPending ? "Saving…" : record ? "Save changes" : "Save attendance"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export const statusBadge = (status: AttendanceStatus): JSX.Element => {
  const option = statusOption(status);
  return <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", option.badge)}>{option.label}</span>;
};
