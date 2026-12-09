"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useEffect, useMemo, useState, type JSX } from "react";

import { PageWrapper } from "@/components/layout/PageWrapper";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { TableSkeleton } from "@/components/ui/TableSkeleton";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { formatMonth } from "@/lib/attendance";
import { downloadFromApi } from "@/lib/fileDownload";
import { cn } from "@/lib/utils";
import type {
  AttendanceSettings,
  ClassesResponse,
  SummaryResponse,
} from "@/types/attendance";

const percentClass = (value: number | null): string =>
  value === null
    ? "text-gray-400"
    : value < 75
      ? "text-rose-700"
      : value < 90
        ? "text-amber-700"
        : "text-emerald-700";

/** Each student's attendance in a class over a month, with an Excel download. */
const AttendanceSummaryPage = (): JSX.Element => {
  const { showToast } = useToast();

  const classesQuery = useQuery({
    queryKey: ["org-classes"],
    queryFn: async () =>
      (await api.get<{ data: ClassesResponse }>("/api/org/classes")).data.data,
  });
  const settingsQuery = useQuery({
    queryKey: ["attendance-settings"],
    queryFn: async () =>
      (await api.get<{ data: AttendanceSettings }>("/api/attendance/settings"))
        .data.data,
  });
  const classes = useMemo(
    () => classesQuery.data?.classes ?? [],
    [classesQuery.data],
  );

  const [classKey, setClassKey] = useState("");
  const [month, setMonth] = useState("");
  useEffect(() => {
    if (!classKey && classes.length > 0) setClassKey(classes[0]!.label);
  }, [classKey, classes]);
  useEffect(() => {
    if (!month && settingsQuery.data)
      setMonth(settingsQuery.data.today.slice(0, 7));
  }, [month, settingsQuery.data]);

  const selected = classes.find((c) => c.label === classKey);
  const params =
    selected && month
      ? { grade: selected.grade, section: selected.section, month }
      : null;

  const summaryQuery = useQuery({
    queryKey: ["attendance-summary", params],
    enabled: Boolean(params),
    placeholderData: keepPreviousData,
    queryFn: async () =>
      (
        await api.get<{ data: SummaryResponse }>("/api/attendance/summary", {
          params: params!,
        })
      ).data.data,
  });
  const summary = summaryQuery.data;

  const [downloading, setDownloading] = useState(false);
  const download = async (): Promise<void> => {
    if (!params || !selected) return;
    setDownloading(true);
    try {
      await downloadFromApi(
        "/api/attendance/summary/export",
        `attendance_${selected.label}_${month}.xlsx`,
        params,
      );
    } catch {
      showToast("error", "Could not download the file");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <PageWrapper
      title="Monthly attendance"
      subtitle="Each student's attendance for a month"
    >
      <div className="flex flex-wrap gap-2">
        <select
          value={classKey}
          onChange={(e) => setClassKey(e.target.value)}
          className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
          aria-label="Class"
        >
          {classes.map((c) => (
            <option key={c.label} value={c.label}>
              Class {c.label}
            </option>
          ))}
        </select>
        <input
          type="month"
          value={month}
          max={settingsQuery.data?.today.slice(0, 7)}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
          className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
          aria-label="Month"
        />
        <Button
          variant="secondary"
          className="ml-auto"
          onClick={() => void download()}
          disabled={!params || downloading}
        >
          <Download className="mr-1.5 h-4 w-4" />
          {downloading ? "Preparing…" : "Excel"}
        </Button>
      </div>

      {!summary ? (
        summaryQuery.isError ? (
          <p className="text-sm text-red-600">Could not load the summary. Refresh to try again.</p>
        ) : (
          <TableSkeleton rows={6} />
        )
      ) : (
        <Card flush>
          <div className="border-b border-gray-100 px-4 py-3 text-sm text-gray-600">
            Class {summary.class.label} · {formatMonth(summary.month)} ·{" "}
            {summary.sessionsMarked === 0
              ? "no attendance marked yet"
              : `${summary.sessionsMarked} ${summary.sessionsMarked === 1 ? "sheet" : "sheets"} marked`}
          </div>
          {summary.students.length === 0 ? (
            <p className="px-4 py-6 text-sm text-gray-500">
              No students in this class.
            </p>
          ) : (
            <>
              {/* Phones: one line per student, with the percentage always in view */}
              <ul className="divide-y divide-gray-100 md:hidden">
                {summary.students.map((s) => (
                  <li
                    key={s._id}
                    className="flex items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-gray-900">
                        {s.name}
                      </p>
                      <p className="text-xs text-gray-500">
                        Present {s.present} · Late {s.late} ·{" "}
                        <span
                          className={cn(
                            s.absent > 0 && "font-semibold text-rose-700",
                          )}
                        >
                          Absent {s.absent}
                        </span>{" "}
                        · Leave {s.leave}
                        {!s.inClass && (
                          <span className="ml-1 text-amber-700">
                            · Left the class
                          </span>
                        )}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 text-lg font-bold",
                        percentClass(s.percentage),
                      )}
                    >
                      {s.percentage === null ? "—" : `${s.percentage}%`}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[560px] text-sm">
                  <thead className="text-left text-xs uppercase tracking-wide text-gray-500">
                    <tr>
                      <th className="px-4 py-2">Student</th>
                      <th className="px-3 py-2 text-right">Present</th>
                      <th className="px-3 py-2 text-right">Late</th>
                      <th className="px-3 py-2 text-right">Absent</th>
                      <th className="px-3 py-2 text-right">Leave</th>
                      <th className="px-4 py-2 text-right">Attendance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {summary.students.map((s) => (
                      <tr key={s._id}>
                        <td className="px-4 py-2.5">
                          <p className="font-medium text-gray-900">{s.name}</p>
                          <p className="text-xs text-gray-500">
                            {s.admissionNo ?? "—"}
                            {!s.inClass && (
                              <span className="ml-2 text-amber-700">
                                Left the class
                              </span>
                            )}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 text-right">{s.present}</td>
                        <td className="px-3 py-2.5 text-right">{s.late}</td>
                        <td
                          className={cn(
                            "px-3 py-2.5 text-right",
                            s.absent > 0 && "font-semibold text-rose-700",
                          )}
                        >
                          {s.absent}
                        </td>
                        <td className="px-3 py-2.5 text-right">{s.leave}</td>
                        <td
                          className={cn(
                            "px-4 py-2.5 text-right font-semibold",
                            percentClass(s.percentage),
                          )}
                        >
                          {s.percentage === null ? "—" : `${s.percentage}%`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <p className="border-t border-gray-100 px-4 py-2 text-xs text-gray-500">
            Present and late count as attended. Absent and on leave do not.
          </p>
        </Card>
      )}
    </PageWrapper>
  );
};

export default AttendanceSummaryPage;
