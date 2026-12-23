"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { ArrowLeft, Save } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type JSX } from "react";

import { PageWrapper } from "@/components/layout/PageWrapper";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { TableSkeleton } from "@/components/ui/TableSkeleton";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type {
  MarkAttendanceStatus,
  MarkSheetResponse,
  TeacherMarksClassesResponse
} from "@/types/marks";

interface DraftRow {
  studentId: string;
  name: string;
  admissionNo: string;
  marksInput: string;
  attendanceStatus: MarkAttendanceStatus;
  remarks: string;
}

const apiError = (error: unknown, fallback: string): string =>
  isAxiosError<{ message?: string }>(error) ? (error.response?.data?.message ?? fallback) : fallback;

const MarksEntryContent = (): JSX.Element => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const examId = searchParams.get("examId") ?? "";
  const grade = searchParams.get("grade") ?? "";
  const section = searchParams.get("section") ?? "";
  const subject = searchParams.get("subject") ?? "";

  const slotsQuery = useQuery({
    queryKey: ["staff-marks-classes", examId],
    queryFn: async () =>
      (
        await api.get<{ data: TeacherMarksClassesResponse }>(
          `/api/marks/my-classes?examId=${encodeURIComponent(examId)}`
        )
      ).data.data,
    enabled: Boolean(examId)
  });

  const sheetQuery = useQuery({
    queryKey: ["marks-sheet", examId, grade, section, subject],
    queryFn: async () =>
      (
        await api.get<{ data: MarkSheetResponse }>(
          `/api/marks/sheet?examId=${encodeURIComponent(examId)}&grade=${encodeURIComponent(grade)}&section=${encodeURIComponent(section)}&subject=${encodeURIComponent(subject)}`
        )
      ).data.data,
    enabled: Boolean(examId && grade && subject)
  });

  const sheet = sheetQuery.data;
  const [rows, setRows] = useState<DraftRow[]>([]);

  useEffect(() => {
    if (!sheet) return;
    setRows(
      sheet.rows.map((r) => ({
        studentId: r.studentId,
        name: r.name,
        admissionNo: r.admissionNo,
        marksInput: r.marksObtained !== null && r.marksObtained !== undefined ? String(r.marksObtained) : "",
        attendanceStatus: r.attendanceStatus,
        remarks: r.remarks
      }))
    );
  }, [sheet]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const entries = rows.map((r) => ({
        studentId: r.studentId,
        attendanceStatus: r.attendanceStatus,
        marksObtained:
          r.attendanceStatus === "present"
            ? r.marksInput.trim() === ""
              ? null
              : Number(r.marksInput)
            : null,
        remarks: r.remarks.trim()
      }));
      return (
        await api.put<{ message?: string }>("/api/marks/sheet", {
          examId,
          grade,
          section,
          subject,
          entries
        })
      ).data;
    },
    onSuccess: (res) => {
      showToast("success", res.message ?? "Marks saved");
      void queryClient.invalidateQueries({ queryKey: ["marks-sheet", examId, grade, section, subject] });
      void queryClient.invalidateQueries({ queryKey: ["staff-marks-classes", examId] });
    },
    onError: (error) => showToast("error", apiError(error, "Could not save marks"))
  });

  const slots = slotsQuery.data?.slots ?? [];
  const currentSlotKey = `${grade}\u0000${section}\u0000${subject}`;

  return (
    <PageWrapper
      title={sheet ? `${sheet.subject.name} · Class ${sheet.class.label}` : "Marks Entry"}
      subtitle={
        sheet
          ? `${sheet.exam.name} · Max ${sheet.subject.maxMarks} · Pass ${sheet.subject.passMarks}`
          : undefined
      }
      action={
        <div className="flex items-center gap-2">
          <Link
            href="/staff/marks"
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
          >
            <ArrowLeft className="h-4 w-4" />
            All Classes
          </Link>
          {sheet?.canWrite && (
            <Button disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
              <Save className="mr-1.5 h-4 w-4" />
              {saveMutation.isPending ? "Saving…" : "Save Marks"}
            </Button>
          )}
        </div>
      }
    >
      {/* Quick switcher between the teacher's assigned classes/subjects (e.g. 5 classes of Social) */}
      {slots.length > 1 && (
        <div className="mb-4 flex flex-wrap gap-1.5">
          {slots.map((s) => {
            const k = `${s.grade}\u0000${s.section}\u0000${s.subject}`;
            const active = k === currentSlotKey;
            return (
              <button
                key={k}
                type="button"
                onClick={() =>
                  router.push(
                    `/staff/marks/entry?examId=${encodeURIComponent(examId)}&grade=${encodeURIComponent(s.grade)}&section=${encodeURIComponent(s.section)}&subject=${encodeURIComponent(s.subject)}`
                  )
                }
                className={cn(
                  "rounded-lg border px-3 py-1.5 text-xs font-semibold transition",
                  active
                    ? "border-primary bg-primary text-white"
                    : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                )}
              >
                Class {s.label} · {s.subject} ({s.markedCount}/{s.studentCount})
              </button>
            );
          })}
        </div>
      )}

      {sheetQuery.isLoading ? (
        <TableSkeleton rows={8} />
      ) : !sheet || rows.length === 0 ? (
        <Card>
          <p className="text-sm text-gray-500">No active students found in this class.</p>
        </Card>
      ) : (
        <Card className="overflow-x-auto p-0" flush>
          <table className="min-w-full divide-y divide-gray-200 text-sm">
            <thead className="bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-4 py-3">#</th>
                <th className="px-4 py-3">Student</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Marks (/{sheet.subject.maxMarks})</th>
                <th className="px-4 py-3">Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 bg-white">
              {rows.map((row, idx) => {
                const num = row.marksInput.trim() === "" ? null : Number(row.marksInput);
                const invalid =
                  row.attendanceStatus === "present" &&
                  num !== null &&
                  (!Number.isFinite(num) || num < 0 || num > sheet.subject.maxMarks);

                return (
                  <tr key={row.studentId} className="hover:bg-gray-50/70">
                    <td className="px-4 py-2.5 text-gray-400">{idx + 1}</td>
                    <td className="px-4 py-2.5">
                      <p className="font-semibold text-gray-900">{row.name}</p>
                      {row.admissionNo && (
                        <p className="text-xs text-gray-400">{row.admissionNo}</p>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <select
                        disabled={!sheet.canWrite}
                        value={row.attendanceStatus}
                        onChange={(e) => {
                          const next = e.target.value as MarkAttendanceStatus;
                          setRows((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? {
                                    ...r,
                                    attendanceStatus: next,
                                    marksInput: next === "present" ? r.marksInput : ""
                                  }
                                : r
                            )
                          );
                        }}
                        className="rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium outline-none focus:border-primary"
                      >
                        <option value="present">Present</option>
                        <option value="absent">Absent</option>
                        <option value="exempt">Exempt</option>
                      </select>
                    </td>
                    <td className="px-4 py-2.5">
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        max={sheet.subject.maxMarks}
                        disabled={!sheet.canWrite || row.attendanceStatus !== "present"}
                        value={row.marksInput}
                        placeholder={row.attendanceStatus === "present" ? "0" : "—"}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, marksInput: e.target.value } : r))
                          )
                        }
                        className={cn(
                          "w-28 rounded-lg border px-3 py-1.5 text-sm font-semibold outline-none focus:ring-2",
                          invalid
                            ? "border-red-400 focus:border-red-500 focus:ring-red-200"
                            : "border-gray-300 focus:border-primary focus:ring-primary/20",
                          row.attendanceStatus !== "present" && "bg-gray-100 text-gray-400"
                        )}
                      />
                    </td>
                    <td className="px-4 py-2.5">
                      <input
                        type="text"
                        maxLength={200}
                        disabled={!sheet.canWrite}
                        value={row.remarks}
                        placeholder="Optional remark"
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, remarks: e.target.value } : r))
                          )
                        }
                        className="w-full min-w-[180px] rounded-lg border border-gray-300 px-3 py-1.5 text-sm outline-none focus:border-primary"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </PageWrapper>
  );
};

const StaffMarksEntryPage = (): JSX.Element => (
  <Suspense fallback={<TableSkeleton rows={6} />}>
    <MarksEntryContent />
  </Suspense>
);

export default StaffMarksEntryPage;
