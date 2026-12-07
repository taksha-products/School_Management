"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, type JSX } from "react";

import { AttendanceSheet } from "@/components/attendance/AttendanceSheet";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { classQuery } from "@/lib/attendance";
import type { AttendanceSessionKey } from "@/types/attendance";

const MarkAttendance = (): JSX.Element => {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const grade = params.get("grade") ?? "";
  const section = params.get("section") ?? "";
  const session = (params.get("session") as AttendanceSessionKey | null) ?? null;

  return (
    <PageWrapper
      title="Take attendance"
      action={
        <Link href="/staff/classes" className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900">
          <ArrowLeft className="h-4 w-4" /> My classes
        </Link>
      }
    >
      <AttendanceSheet
        grade={grade}
        section={section}
        session={session}
        onSessionChange={(next) =>
          router.replace(`${pathname}?${classQuery({ grade, section, session: next })}`)
        }
      />
    </PageWrapper>
  );
};

const MarkAttendancePage = (): JSX.Element => (
  <Suspense fallback={<p className="p-6 text-sm text-gray-500">Loading…</p>}>
    <MarkAttendance />
  </Suspense>
);

export default MarkAttendancePage;
