"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { ClipboardCheck, IndianRupee, Users } from "lucide-react";

import { useAcademicYear } from "@/hooks/useAcademicYear";
import { KpiStatCard } from "@/components/dashboard/KpiStatCard";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { Card } from "@/components/ui/Card";
import { canDo, getUser } from "@/lib/auth";
import { api } from "@/lib/api";
import { formatINR } from "@/lib/utils";
import type { DashboardSummary } from "@/types";
import type { MyClassesResponse } from "@/types/attendance";
import type { OutstandingStudent } from "@/types/schoolFees";

/** A teacher's classes today: how many still need attendance, with a link to mark them. */
const TodaysClassesCard = (): JSX.Element => {
  const classesQuery = useQuery({
    queryKey: ["my-classes"],
    queryFn: async () => (await api.get<{ data: MyClassesResponse }>("/api/attendance/my-classes")).data.data
  });
  const data = classesQuery.data;
  const name = getUser()?.name;

  if (classesQuery.isLoading) {
    return (
      <Card>
        <p className="text-sm text-gray-500">Loading your classes…</p>
      </Card>
    );
  }

  const classes = data?.classes ?? [];
  const toMark = data
    ? classes.filter((c) => c.canMark && !data.offDay && c.sessions.some((s) => !s.marked)).length
    : 0;

  return (
    <Card>
      <h3 className="font-semibold text-gray-900">Welcome{name ? `, ${name}` : ""}</h3>
      {!data ? (
        <p className="mt-2 text-sm text-red-600">Could not load your classes. Refresh to try again.</p>
      ) : classes.length === 0 ? (
        <p className="mt-2 text-sm text-gray-600">
          Your school admin hasn&apos;t assigned you a class yet. Once they do, you can take attendance
          from My Classes.
        </p>
      ) : (
        <>
          <p className="mt-2 text-sm text-gray-600">
            {data.offDay
              ? "Today is a weekly off day, so attendance is not taken."
              : toMark === 0
                ? "Attendance is done for all your classes today."
                : classes.length === 1
                  ? `Class ${classes[0].label} needs attendance today.`
                  : toMark === classes.length
                    ? `${classes.length === 2 ? "Both" : `All ${classes.length}`} of your classes need attendance today.`
                    : `${toMark} of your ${classes.length} classes ${toMark === 1 ? "needs" : "need"} attendance today.`}
          </p>
          <Link
            href="/staff/classes"
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-white transition hover:opacity-90"
          >
            <ClipboardCheck className="h-4 w-4" />
            Open My Classes
          </Link>
        </>
      )}
    </Card>
  );
};

const StaffDashboardPage = (): JSX.Element => {
  const isTeacher = getUser()?.staffRole === "teacher";
  const orgAcademicYear = useAcademicYear();
  const month = new Date().toISOString().slice(0, 7);

  const summaryQuery = useQuery({
    queryKey: ["staff-summary", month],
    queryFn: async () =>
      (
        await api.get<{ data: DashboardSummary }>("/api/reports/summary", {
          params: { month, academicYear: orgAcademicYear }
        })
      ).data.data,
    enabled: canDo("canViewReports")
  });

  const outstandingQuery = useQuery({
    queryKey: ["staff-outstanding"],
    queryFn: async () =>
      (
        await api.get<{ data: OutstandingStudent[] }>("/api/school-fees/outstanding", {
          params: { academicYear: orgAcademicYear, page: 1, limit: 5 }
        })
      ).data.data,
    enabled: canDo("canCollectFees")
  });

  return (
    <PageWrapper title="Staff Dashboard" subtitle="Your daily overview">
      {canDo("canViewReports") && (
        <div className="grid gap-4 sm:grid-cols-2">
          <KpiStatCard
            label="Students"
            icon={Users}
            value={summaryQuery.data?.totalStudents ?? 0}
          />
          <KpiStatCard
            label="Fees collected"
            icon={IndianRupee}
            value={formatINR(summaryQuery.data?.totalFeesCollected ?? 0)}
          />
        </div>
      )}
      {canDo("canCollectFees") && (
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-semibold text-gray-900">Top outstanding (school fees)</h3>
            <Link href="/staff/school-fees" className="text-sm text-primary hover:underline">
              Collect fees
            </Link>
          </div>
          <ul className="space-y-2 text-sm">
            {(outstandingQuery.data ?? []).map((row) => (
              <li key={row.studentId} className="flex justify-between border-b border-gray-100 py-2">
                <span className="text-gray-700">
                  {row.studentName} · Grade {row.grade}
                </span>
                <span className="font-semibold text-red-600">{formatINR(row.balance)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {isTeacher && <TodaysClassesCard />}
      {!isTeacher &&
        !canDo("canViewReports") &&
        !canDo("canCollectFees") &&
        !canDo("canManageStudents") &&
        !canDo("canManageBuses") && (
          <Card>
            <h3 className="font-semibold text-gray-900">
              Welcome{getUser()?.name ? `, ${getUser()?.name}` : ""}
            </h3>
            <p className="mt-2 text-sm text-gray-600">
              Your account is ready. You can update your details in{" "}
              <Link href="/staff/profile" className="text-primary hover:underline">
                My Profile
              </Link>
              .
            </p>
          </Card>
        )}
    </PageWrapper>
  );
};

export default StaffDashboardPage;
