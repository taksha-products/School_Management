"use client";

import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, ChevronRight, ClipboardEdit } from "lucide-react";
import Link from "next/link";
import { useState, type JSX } from "react";

import { PageWrapper } from "@/components/layout/PageWrapper";
import { Card } from "@/components/ui/Card";
import { TableSkeleton } from "@/components/ui/TableSkeleton";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { TeacherMarksClassesResponse } from "@/types/marks";

const StaffMarksPage = (): JSX.Element => {
  const [selectedExamId, setSelectedExamId] = useState<string>("");

  const query = useQuery({
    queryKey: ["staff-marks-classes", selectedExamId],
    queryFn: async () => {
      const qs = selectedExamId ? `?examId=${encodeURIComponent(selectedExamId)}` : "";
      return (await api.get<{ data: TeacherMarksClassesResponse }>(`/api/marks/my-classes${qs}`))
        .data.data;
    }
  });

  const data = query.data;
  const activeExamId = selectedExamId || data?.selectedExamId || "";
  const activeExam = data?.exams.find((e) => e._id === activeExamId) ?? null;

  return (
    <PageWrapper
      title="Marks"
      subtitle={data ? `Academic Year ${data.academicYear}` : undefined}
    >
      {query.isLoading ? (
        <TableSkeleton rows={4} />
      ) : !data || data.exams.length === 0 ? (
        <Card>
          <h3 className="font-semibold text-gray-900">No exams open yet</h3>
          <p className="mt-1 text-sm text-gray-500">
            When your school admin opens an exam (FA 1, SA 1, etc.), your assigned classes and subjects will appear here.
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {data.exams.map((exam) => {
              const active = exam._id === activeExamId;
              return (
                <button
                  key={exam._id}
                  type="button"
                  onClick={() => setSelectedExamId(exam._id)}
                  className={cn(
                    "rounded-full border px-4 py-1.5 text-sm font-semibold transition",
                    active
                      ? "border-primary bg-primary text-white"
                      : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                  )}
                >
                  {exam.name}
                  <span className={cn("ml-1.5 text-xs", active ? "text-white/80" : "text-gray-400")}>
                    ({exam.type})
                  </span>
                </button>
              );
            })}
          </div>

          {activeExam && activeExam.status !== "open" && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              {activeExam.name} is currently <strong>{activeExam.status}</strong> — view only.
            </p>
          )}

          {data.slots.length === 0 ? (
            <Card>
              <h3 className="font-semibold text-gray-900">No assigned classes for this exam</h3>
              <p className="mt-1 text-sm text-gray-500">
                Ask your school admin to assign your class or subject in Classes &amp; Teachers.
              </p>
            </Card>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {data.slots.map((slot) => {
                const done = slot.studentCount > 0 && slot.markedCount >= slot.studentCount;
                const href = `/staff/marks/entry?examId=${encodeURIComponent(activeExamId)}&grade=${encodeURIComponent(slot.grade)}&section=${encodeURIComponent(slot.section)}&subject=${encodeURIComponent(slot.subject)}`;
                return (
                  <Link key={`${slot.label}-${slot.subject}`} href={href}>
                    <Card
                      compact
                      className={cn(
                        "flex h-full flex-col justify-between gap-3 transition hover:border-primary/40 hover:shadow-sm",
                        done && "border-emerald-200"
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                            {slot.subject}
                          </p>
                          <h3 className="mt-0.5 text-lg font-bold text-gray-900">
                            Class {slot.label}
                          </h3>
                          <p className="text-xs text-gray-500">
                            {slot.isClassTeacher ? "Class teacher" : "Subject teacher"}
                          </p>
                        </div>
                        {done ? (
                          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                        ) : (
                          <ClipboardEdit className="h-5 w-5 shrink-0 text-gray-400" />
                        )}
                      </div>

                      <div className="flex items-center justify-between border-t border-gray-100 pt-2.5 text-xs">
                        <span className={cn("font-semibold", done ? "text-emerald-700" : "text-gray-600")}>
                          {slot.markedCount} / {slot.studentCount} marked
                        </span>
                        <span className="inline-flex items-center gap-0.5 font-semibold text-primary">
                          {activeExam?.status === "open" ? "Enter marks" : "View marks"}
                          <ChevronRight className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </Card>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      )}
    </PageWrapper>
  );
};

export default StaffMarksPage;
