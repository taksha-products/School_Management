"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState, type JSX } from "react";

import { PageWrapper } from "@/components/layout/PageWrapper";
import { Card } from "@/components/ui/Card";
import { api } from "@/lib/api";
import { addDays, classQuery, formatSchoolDate } from "@/lib/attendance";
import { cn } from "@/lib/utils";
import type { OverviewClass, OverviewResponse } from "@/types/attendance";

type SessionRow = OverviewClass["sessions"][number];

const SessionCell = ({ cls, session, date }: { cls: OverviewClass; session: SessionRow; date: string }): JSX.Element => (
  <Link
    href={`/admin/attendance/mark?${classQuery({ grade: cls.grade, section: cls.section, date, session: session.key })}`}
    className={cn(
      "block rounded-lg border px-3 py-2 text-xs transition hover:bg-gray-50",
      session.marked ? "border-emerald-200 bg-emerald-50/50" : "border-gray-200"
    )}
  >
    {session.marked && session.counts ? (
      <>
        <span className="font-semibold text-emerald-800">Marked</span>
        <span className="ml-2 text-gray-700">
          {session.counts.present + session.counts.late} in ·{" "}
          <span className={session.counts.absent ? "font-semibold text-rose-700" : ""}>
            {session.counts.absent} absent
          </span>
          {session.counts.leave ? ` · ${session.counts.leave} on leave` : ""}
        </span>
        <span className="block text-gray-500">by {session.markedByName}</span>
      </>
    ) : (
      <span className="font-semibold text-gray-500">Not marked · open</span>
    )}
  </Link>
);

/** Which classes have taken attendance on a day, with the day's counts. */
const AttendanceOverviewPage = (): JSX.Element => {
  const [date, setDate] = useState<string | null>(null);

  const overviewQuery = useQuery({
    queryKey: ["attendance-overview", date ?? "today"],
    placeholderData: keepPreviousData,
    queryFn: async () =>
      (
        await api.get<{ data: OverviewResponse }>("/api/attendance/overview", {
          params: date ? { date } : {}
        })
      ).data.data
  });
  const data = overviewQuery.data;
  const shownDate = data?.date ?? date ?? "";
  const sessionsTotal = data ? data.classes.length * data.sessions.length : 0;
  const sessionsMarked = data
    ? data.classes.reduce((sum, c) => sum + c.sessions.filter((s) => s.marked).length, 0)
    : 0;
  const absentTotal = data
    ? data.classes.reduce((sum, c) => sum + c.sessions.reduce((n, s) => n + (s.counts?.absent ?? 0), 0), 0)
    : 0;

  return (
    <PageWrapper title="Attendance" subtitle="Which classes have marked attendance, and who is absent">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-label="Previous day"
          onClick={() => shownDate && setDate(addDays(shownDate, -1))}
          className="rounded-lg border border-gray-200 bg-white p-2 hover:bg-gray-50"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <input
          type="date"
          value={shownDate}
          max={data?.today}
          onChange={(e) => e.target.value && setDate(e.target.value)}
          className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
          aria-label="Date"
        />
        <button
          type="button"
          aria-label="Next day"
          disabled={!data || shownDate >= data.today}
          onClick={() => shownDate && setDate(addDays(shownDate, 1))}
          className="rounded-lg border border-gray-200 bg-white p-2 hover:bg-gray-50 disabled:opacity-40"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
        {data && shownDate !== data.today && (
          <button type="button" onClick={() => setDate(null)} className="text-sm font-medium text-primary hover:underline">
            Today
          </button>
        )}
      </div>

      {overviewQuery.isLoading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : !data ? (
        <p className="text-sm text-red-600">Could not load attendance. Refresh to try again.</p>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="p-4">
              <p className="text-xs uppercase tracking-wide text-gray-500">Day</p>
              <p className="mt-1 font-semibold text-gray-900">{formatSchoolDate(data.date)}</p>
              {data.offDay && <p className="text-xs text-amber-700">Weekly off day</p>}
            </Card>
            <Card className="p-4">
              <p className="text-xs uppercase tracking-wide text-gray-500">Marked</p>
              <p className="mt-1 text-2xl font-bold text-gray-900">
                {sessionsMarked}
                <span className="text-base font-medium text-gray-500"> / {sessionsTotal}</span>
              </p>
              <p className="text-xs text-gray-500">{data.sessions.length > 1 ? "class sessions" : "classes"}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs uppercase tracking-wide text-gray-500">Absent</p>
              <p className={cn("mt-1 text-2xl font-bold", absentTotal ? "text-rose-700" : "text-gray-900")}>
                {absentTotal}
              </p>
              <p className="text-xs text-gray-500">across marked {data.sessions.length > 1 ? "sessions" : "classes"}</p>
            </Card>
          </div>

          {data.classes.length === 0 ? (
            <Card>
              <p className="text-sm text-gray-500">No classes are set up for this school yet.</p>
            </Card>
          ) : (
            <>
              {/* Phones: one card per class */}
              <div className="space-y-3 md:hidden">
                {data.classes.map((cls) => (
                  <Card key={cls.label} className="p-4">
                    <div className="mb-2 flex items-baseline justify-between gap-2">
                      <h3 className="font-bold text-gray-900">Class {cls.label}</h3>
                      <span className="text-xs text-gray-500">{cls.studentCount} {cls.studentCount === 1 ? "student" : "students"}</span>
                    </div>
                    <p className="mb-2 text-xs text-gray-500">
                      {cls.classTeacher ?? "No class teacher"}
                      {cls.substitute && <span className="text-violet-700"> · substitute {cls.substitute}</span>}
                    </p>
                    <div className="space-y-2">
                      {cls.sessions.map((s) => (
                        <div key={s.key}>
                          {data.sessions.length > 1 && <p className="mb-1 text-xs font-medium text-gray-600">{s.label}</p>}
                          <SessionCell cls={cls} session={s} date={data.date} />
                        </div>
                      ))}
                    </div>
                  </Card>
                ))}
              </div>

              {/* Larger screens: a table */}
              <Card className="hidden overflow-x-auto p-0 md:block">
                <table className="w-full min-w-[720px] text-sm">
                  <thead className="border-b border-gray-100 text-left text-xs uppercase tracking-wide text-gray-500">
                    <tr>
                      <th className="whitespace-nowrap px-4 py-3">Class</th>
                      <th className="whitespace-nowrap px-4 py-3">Class teacher</th>
                      {data.sessions.map((s) => (
                        <th key={s.key} className="whitespace-nowrap px-4 py-3">
                          {data.sessions.length > 1 ? s.label : "Attendance"}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {data.classes.map((cls) => (
                      <tr key={cls.label} className="align-top">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-gray-900">{cls.label}</p>
                          <p className="text-xs text-gray-500">{cls.studentCount} {cls.studentCount === 1 ? "student" : "students"}</p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-gray-900">{cls.classTeacher ?? <span className="text-gray-400">Not assigned</span>}</p>
                          {cls.substitute && <p className="text-xs text-violet-700">Substitute: {cls.substitute}</p>}
                        </td>
                        {cls.sessions.map((s) => (
                          <td key={s.key} className="px-4 py-3">
                            <SessionCell cls={cls} session={s} date={data.date} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            </>
          )}
        </div>
      )}
    </PageWrapper>
  );
};

export default AttendanceOverviewPage;
