"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { ArrowRight, BookOpen, Palette, PencilRuler, School } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useState, type JSX } from "react";

import { ParentBrandHeader } from "@/components/parent/ParentBrandHeader";
import { PastelDecor } from "@/components/parent/PastelDecor";
import { useAcademicYear } from "@/hooks/useAcademicYear";
import { bootstrapSession, getUser } from "@/lib/auth";
import { api } from "@/lib/api";
import { INK, pastelAt } from "@/lib/pastel";
import { formatINR } from "@/lib/utils";
import type { Student } from "@/types";

const CARD_ICONS: LucideIcon[] = [BookOpen, PencilRuler, School, Palette];

type DayStatus = "present" | "absent" | "late" | "leave";
type ParentChild = Student & { attendanceToday?: { date: string; status: DayStatus | null } };

/** Today's attendance chip; nothing until the class has been marked. */
const TODAY_CHIP: Record<DayStatus, { text: string; bg: string; fg: string }> = {
  present: { text: "Present today", bg: "#DCF3E3", fg: "#1F6B3A" },
  late: { text: "Late today", bg: "#FDF0D5", fg: "#8A5A00" },
  absent: { text: "Absent today", bg: "#FDE7EB", fg: "#BE123C" },
  leave: { text: "On leave today", bg: "#DFEFFB", fg: "#1D5F8C" }
};

const ParentDashboardPage = (): JSX.Element => {
  const [firstName, setFirstName] = useState("Parent");

  useEffect(() => {
    void bootstrapSession().then((user) => {
      const name = user?.name ?? getUser()?.name ?? "Parent";
      setFirstName(name.split(" ")[0] ?? "Parent");
    });
  }, []);

  const childrenQuery = useQuery({
    queryKey: ["parent-children"],
    queryFn: async () =>
      (await api.get<{ data: ParentChild[] }>("/api/parent/children")).data.data
  });

  const children = childrenQuery.data ?? [];

  return (
    <div>
      <ParentBrandHeader firstName={firstName} />

      {childrenQuery.isLoading ? (
        <p className="py-10 text-center text-sm text-[#71717A]">Loading children…</p>
      ) : children.length === 0 ? (
        <p className="py-10 text-center text-[15px] text-[#71717A]">
          No children linked to this account.
        </p>
      ) : (
        <div className="flex flex-col gap-3 md:grid md:grid-cols-2 md:gap-4">
          {children.map((child, index) => (
            <ChildBalanceCard key={child._id} child={child} index={index} />
          ))}
        </div>
      )}
    </div>
  );
};

const ChildBalanceCard = ({ child, index }: { child: ParentChild; index: number }): JSX.Element => {
  const orgAcademicYear = useAcademicYear();
  const pastel = pastelAt(index);
  const Icon = CARD_ICONS[index % CARD_ICONS.length]!;
  const todayStatus = child.attendanceToday?.status;
  const today = todayStatus ? TODAY_CHIP[todayStatus] : null;

  const feesQuery = useQuery({
    queryKey: ["parent-child-fees", child._id, orgAcademicYear],
    queryFn: async () =>
      (
        await api.get<{ data: { summary: { outstandingBalance: number } } }>(
          `/api/parent/children/${child._id}/fees`,
          { params: { academicYear: child.academicYear || orgAcademicYear } }
        )
      ).data.data
  });

  const due = feesQuery.data?.summary.outstandingBalance ?? 0;
  const amountLabel = feesQuery.isLoading
    ? "…"
    : feesQuery.isError
      ? "Fees unavailable"
      : due > 0
        ? `${formatINR(due)} due`
        : "All fees paid";

  return (
    <Link
      href={`/parent/child/${child._id}`}
      className="relative flex h-44 flex-col justify-end overflow-hidden rounded-[20px] p-[18px] transition hover:opacity-95 active:opacity-90 md:h-48 md:shadow-sm md:hover:shadow-md"
      style={{ backgroundColor: pastel.bg }}
    >
      <PastelDecor pastel={pastel} icon={Icon} />

      <span className="absolute left-[18px] top-4 flex flex-wrap items-center gap-1.5">
        <span className="rounded-full bg-white/70 px-2.5 py-1 text-xs font-semibold text-[#3F3F46]">
          Grade {child.grade}
        </span>
        {today && (
          <span
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold"
            style={{ backgroundColor: today.bg, color: today.fg }}
          >
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: today.fg }} aria-hidden />
            {today.text}
          </span>
        )}
      </span>

      <div className="relative z-10 max-w-[62%]">
        <p className="truncate text-[19px] font-bold tracking-tight" style={{ color: INK }}>
          {child.name}
        </p>
        <p
          className="mt-0.5 text-[15px] font-bold"
          style={{ color: due > 0 ? "#DC2626" : "#2E7349" }}
        >
          {amountLabel}
        </p>
        <span className="mt-1 inline-flex items-center gap-1.5 text-[15px] text-[#52525B]">
          View fees
          <ArrowRight className="h-3.5 w-3.5" />
        </span>
      </div>
    </Link>
  );
};

export default ParentDashboardPage;
