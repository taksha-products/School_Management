"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, type JSX } from "react";

import { AttendanceSheet } from "@/components/attendance/AttendanceSheet";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { classQuery } from "@/lib/attendance";
import type { AttendanceSessionKey } from "@/types/attendance";

/** The admin views or corrects one class's attendance on any day up to today. */
const AdminMarkAttendance = (): JSX.Element => {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const grade = params.get("grade") ?? "";
  const section = params.get("section") ?? "";
  const date = params.get("date") ?? undefined;
  const session = (params.get("session") as AttendanceSessionKey | null) ?? null;

  return (
    <PageWrapper title="Class attendance">
      {/* In the body, not the header: on phones the admin header has no room beside its icons. */}
      <Link
        href="/admin/attendance"
        className="-mb-3 inline-flex w-fit items-center gap-1 text-sm text-gray-600 hover:text-gray-900"
      >
        <ArrowLeft className="h-4 w-4" /> All classes
      </Link>
      <AttendanceSheet
        grade={grade}
        section={section}
        date={date}
        session={session}
        onSessionChange={(next) =>
          router.replace(
            `${pathname}?${classQuery({ grade, section, ...(date ? { date } : {}), session: next })}`
          )
        }
      />
    </PageWrapper>
  );
};

const AdminMarkAttendancePage = (): JSX.Element => (
  <Suspense fallback={<p className="p-6 text-sm text-gray-500">Loading…</p>}>
    <AdminMarkAttendance />
  </Suspense>
);

export default AdminMarkAttendancePage;
