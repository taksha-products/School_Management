"use client";

import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, ChevronRight, Circle } from "lucide-react";
import Link from "next/link";
import type { JSX } from "react";

import { PageWrapper } from "@/components/layout/PageWrapper";
import { Card } from "@/components/ui/Card";
import { TableSkeleton } from "@/components/ui/TableSkeleton";
import { api } from "@/lib/api";
import { classQuery, formatSchoolDate } from "@/lib/attendance";
import { cn } from "@/lib/utils";
import type { MyClass, MyClassesResponse } from "@/types/attendance";

const roleText = (c: MyClass): string => {
  const parts: string[] = [];
  if (c.classTeacher) parts.push("Class teacher");
  if (c.substituteUntil) parts.push("Substitute");
  if (c.subjects.length > 0) parts.push(c.subjects.join(", "));
  return parts.join(" · ");
};

/** The classes a teacher works with today, and whether each session is marked. */
const MyClassesPage = (): JSX.Element => {
  const classesQuery = useQuery({
    queryKey: ["my-classes"],
    queryFn: async () => (await api.get<{ data: MyClassesResponse }>("/api/attendance/my-classes")).data.data
  });
  const data = classesQuery.data;

  return (
    <PageWrapper title="My Classes" subtitle={data ? formatSchoolDate(data.date) : undefined}>
      {classesQuery.isLoading ? (
        <TableSkeleton rows={3} />
      ) : !data ? (
        <p className="text-sm text-red-600">Could not load your classes. Refresh to try again.</p>
      ) : data.classes.length === 0 ? (
        <Card>
          <h3 className="font-semibold text-gray-900">No classes yet</h3>
          <p className="mt-1 text-sm text-gray-500">
            Your school admin hasn&apos;t assigned you a class. Once they do, it shows up here.
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {data.offDay && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Today is a weekly off day, so attendance is not taken.
            </p>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            {data.classes.map((c) => (
              <Card key={c.label} compact>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-bold text-gray-900">Class {c.label}</h3>
                    <p className="text-sm text-gray-500">{roleText(c)}</p>
                    {c.substituteUntil && (
                      <p className="mt-1 inline-block rounded-full bg-violet-50 px-2 py-0.5 text-xs font-semibold text-violet-700">
                        Covering until {formatSchoolDate(c.substituteUntil, false)}
                      </p>
                    )}
                  </div>
                  <span className="text-sm text-gray-500">{c.studentCount} {c.studentCount === 1 ? "student" : "students"}</span>
                </div>
                <div className="mt-3 space-y-2">
                  {c.sessions.map((s) => (
                    <Link
                      key={s.key}
                      href={`/staff/classes/mark?${classQuery({ grade: c.grade, section: c.section, session: s.key })}`}
                      className={cn(
                        "flex items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition hover:bg-gray-50",
                        s.marked ? "border-emerald-200" : "border-gray-200"
                      )}
                    >
                      {s.marked ? (
                        <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                      ) : (
                        <Circle className="h-5 w-5 shrink-0 text-gray-300" />
                      )}
                      <span className="flex-1">
                        <span className="font-medium text-gray-900">
                          {data.sessions.length > 1 ? s.label : "Attendance"}
                        </span>
                        <span className="block text-xs text-gray-500">
                          {s.marked
                            ? `${s.absent ?? 0} absent · marked by ${s.markedByName}`
                            : c.canMark && !data.offDay
                              ? "Not marked yet"
                              : "Not marked yet · view only"}
                        </span>
                      </span>
                      <ChevronRight className="h-4 w-4 text-gray-400" />
                    </Link>
                  ))}
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}
    </PageWrapper>
  );
};

export default MyClassesPage;
