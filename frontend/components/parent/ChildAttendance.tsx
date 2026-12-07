"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState, type JSX } from "react";

import { api } from "@/lib/api";
import { addMonths, formatMonth, STATUS_OPTIONS, statusOption } from "@/lib/attendance";
import { cn } from "@/lib/utils";
import type { AttendanceSessionKey, AttendanceStatus, ChildAttendanceMonth } from "@/types/attendance";

const DOT: Record<AttendanceStatus, string> = {
  present: "bg-emerald-500",
  absent: "bg-rose-500",
  late: "bg-amber-500",
  leave: "bg-sky-500"
};

const SESSION_ORDER: AttendanceSessionKey[] = ["day", "am", "pm"];

/** A child's attendance month for parents: the percentage, a calendar and the absent days. */
export const ChildAttendance = ({ studentId }: { studentId: string }): JSX.Element => {
  const [month, setMonth] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["parent-child-attendance", studentId, month ?? "current"],
    placeholderData: keepPreviousData,
    queryFn: async () =>
      (
        await api.get<{ data: ChildAttendanceMonth }>(`/api/parent/children/${studentId}/attendance`, {
          params: month ? { month } : {}
        })
      ).data.data
  });
  const data = query.data;

  if (query.isLoading) return <p className="text-sm text-gray-500">Loading attendance…</p>;
  if (!data) return <p className="text-sm text-red-600">Could not load attendance.</p>;

  const currentMonth = data.today.slice(0, 7);
  const [year, monthNumber] = data.month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const firstWeekday = new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay();
  const byDate = new Map(data.days.map((d) => [d.date, d.sessions]));
  const absentDays = data.days.filter((d) => Object.values(d.sessions).includes("absent"));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <button
          type="button"
          aria-label="Previous month"
          onClick={() => setMonth(addMonths(data.month, -1))}
          className="rounded-full bg-[#F4F5F6] p-2.5 text-[#141414] hover:bg-[#EBECEE]"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <p className="text-base font-bold text-[#141414]">{formatMonth(data.month)}</p>
        <button
          type="button"
          aria-label="Next month"
          disabled={data.month >= currentMonth}
          onClick={() => setMonth(addMonths(data.month, 1))}
          className="rounded-full bg-[#F4F5F6] p-2.5 text-[#141414] hover:bg-[#EBECEE] disabled:opacity-30"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      <div className="rounded-[20px] bg-[#F4F5F6] p-5">
        <p className="text-[13px] text-[#A1A1AA]">Attendance this month</p>
        <p
          className={cn(
            "mt-1 text-3xl font-extrabold tracking-tight",
            data.summary.percentage === null
              ? "text-[#A1A1AA]"
              : data.summary.percentage < 75
                ? "text-rose-600"
                : "text-emerald-700"
          )}
        >
          {data.summary.percentage === null ? "Not marked yet" : `${data.summary.percentage}%`}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {STATUS_OPTIONS.map((option) => (
            <span key={option.value} className={cn("rounded-full px-2.5 py-1 text-xs font-semibold", option.badge)}>
              {option.label} {data.summary[option.value]}
            </span>
          ))}
        </div>
      </div>

      <div className="rounded-[20px] border border-gray-100 bg-white p-4">
        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-[#A1A1AA]">
          {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </div>
        <div className="mt-1 grid grid-cols-7 gap-1">
          {Array.from({ length: firstWeekday }, (_, i) => (
            <span key={`blank-${i}`} />
          ))}
          {Array.from({ length: daysInMonth }, (_, i) => {
            const day = i + 1;
            const date = `${data.month}-${String(day).padStart(2, "0")}`;
            const sessions = byDate.get(date);
            const weekday = (firstWeekday + i) % 7;
            const off = data.weeklyOffDays.includes(weekday);
            const marks = sessions
              ? SESSION_ORDER.filter((k) => sessions[k]).map((k) => ({ key: k, status: sessions[k]! }))
              : [];
            const label = marks.length
              ? marks
                  .map((m) => `${data.sessionLabels[m.key]}: ${statusOption(m.status).label}`)
                  .join(", ")
              : off
                ? "Off day"
                : "Not marked";
            return (
              <div
                key={date}
                title={label}
                aria-label={`${day}: ${label}`}
                className={cn(
                  "flex aspect-square flex-col items-center justify-center rounded-lg text-xs",
                  date === data.today && "ring-2 ring-[#141414]",
                  off && !marks.length ? "text-[#C4C4C8]" : "text-[#3F3F46]"
                )}
              >
                <span>{day}</span>
                <span className="mt-0.5 flex h-1.5 gap-0.5">
                  {marks.map((m) => (
                    <span key={m.key} className={cn("h-1.5 w-1.5 rounded-full", DOT[m.status])} />
                  ))}
                </span>
              </div>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-3 border-t border-gray-100 pt-3 text-[11px] text-[#71717A]">
          {STATUS_OPTIONS.map((option) => (
            <span key={option.value} className="inline-flex items-center gap-1">
              <span className={cn("h-2 w-2 rounded-full", DOT[option.value])} />
              {option.label}
            </span>
          ))}
          {data.sessions.length > 1 && <span>Two dots: {data.sessions.map((s) => s.label).join(" / ")}</span>}
        </div>
      </div>

      {absentDays.length > 0 && (
        <div className="rounded-[20px] bg-rose-50 p-4">
          <p className="text-sm font-bold text-rose-800">Absent days</p>
          <ul className="mt-2 space-y-1 text-sm text-rose-900">
            {absentDays.map((d) => {
              const [, , dd] = d.date.split("-");
              const parts = SESSION_ORDER.filter((k) => d.sessions[k] === "absent").map((k) => data.sessionLabels[k]);
              return (
                <li key={d.date}>
                  {Number(dd)} {formatMonth(data.month).split(" ")[0]}
                  {data.sessions.length > 1 || parts.some((p) => p !== "Attendance") ? ` · ${parts.join(", ")}` : ""}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
};
