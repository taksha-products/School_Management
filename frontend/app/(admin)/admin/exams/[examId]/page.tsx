"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState, type JSX } from "react";

import { PageWrapper } from "@/components/layout/PageWrapper";
import { Card } from "@/components/ui/Card";
import { TableSkeleton } from "@/components/ui/TableSkeleton";
import { api } from "@/lib/api";
import type { ClassesResponse } from "@/types/attendance";
import type { ClassSummaryResponse } from "@/types/marks";

const AdminExamDetailPage = (): JSX.Element => {
  const params = useParams<{ examId: string }>();
  const examId = params.examId;

  const classesQuery = useQuery({
    queryKey: ["org-classes"],
    queryFn: async () => (await api.get<{ data: ClassesResponse }>("/api/org/classes")).data.data
  });

  const classes = classesQuery.data?.classes ?? [];
  const [selectedKey, setSelectedKey] = useState("");

  useEffect(() => {
    if (!selectedKey && classes.length > 0) {
      setSelectedKey(`${classes[0].grade}\u0000${classes[0].section}`);
    }
  }, [classes, selectedKey]);

  const [grade, section = ""] = selectedKey ? selectedKey.split("\u0000") : ["", ""];

  const summaryQuery = useQuery({
    queryKey: ["exam-class-summary", examId, grade, section],
    queryFn: async () =>
      (
        await api.get<{ data: ClassSummaryResponse }>(
          `/api/marks/class-summary?examId=${encodeURIComponent(examId)}&grade=${encodeURIComponent(grade)}&section=${encodeURIComponent(section)}`
        )
      ).data.data,
    enabled: Boolean(examId && grade)
  });

  const summary = summaryQuery.data;

  return (
    <PageWrapper
      title={summary ? `${summary.exam.name} · Class Summary` : "Exam Marks"}
      subtitle={summary ? `${summary.exam.academicYear} · Status: ${summary.exam.status}` : undefined}
      action={
        <Link
          href="/admin/exams"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-gray-600 hover:text-gray-900"
        >
          <ArrowLeft className="h-4 w-4" />
          All Exams
        </Link>
      }
    >
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="text-sm font-semibold text-gray-700">Class:</label>
        <select
          className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium outline-none focus:border-primary"
          value={selectedKey}
          onChange={(e) => setSelectedKey(e.target.value)}
        >
          {classes.map((c) => (
            <option key={c.label} value={`${c.grade}\u0000${c.section}`}>
              Class {c.label}
            </option>
          ))}
        </select>
      </div>

      {summaryQuery.isLoading ? (
        <TableSkeleton rows={6} />
      ) : !summary || summary.rows.length === 0 ? (
        <Card>
          <p className="text-sm text-gray-500">No students found in this class.</p>
        </Card>
      ) : (
        <Card className="overflow-x-auto p-0" flush>
          <table className="min-w-full divide-y divide-gray-200 text-sm">
            <thead className="bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-4 py-3">Student</th>
                {summary.subjects.map((subj) => (
                  <th key={subj} className="px-3 py-3 text-center">
                    {subj}
                  </th>
                ))}
                <th className="px-3 py-3 text-right">Total</th>
                <th className="px-3 py-3 text-right">%</th>
                <th className="px-3 py-3 text-center">Grade</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 bg-white">
              {summary.rows.map((row) => (
                <tr key={row.studentId} className="hover:bg-gray-50/70">
                  <td className="px-4 py-2.5">
                    <p className="font-semibold text-gray-900">{row.name}</p>
                    {row.admissionNo && (
                      <p className="text-xs text-gray-400">{row.admissionNo}</p>
                    )}
                  </td>
                  {summary.subjects.map((subj) => {
                    const cell = row.bySubject[subj];
                    return (
                      <td key={subj} className="px-3 py-2.5 text-center">
                        {!cell ? (
                          <span className="text-gray-300">—</span>
                        ) : cell.attendanceStatus === "absent" ? (
                          <span className="rounded bg-red-50 px-1.5 py-0.5 text-xs font-semibold text-red-600">
                            AB
                          </span>
                        ) : cell.attendanceStatus === "exempt" ? (
                          <span className="rounded bg-gray-100 px-1.5 py-0.5 text-xs font-semibold text-gray-600">
                            EX
                          </span>
                        ) : (
                          <span className="font-medium text-gray-900">
                            {cell.marksObtained}
                            <span className="text-xs text-gray-400">/{cell.maxMarks}</span>
                          </span>
                        )}
                      </td>
                    );
                  })}
                  <td className="px-3 py-2.5 text-right font-semibold text-gray-900">
                    {row.totalMax > 0 ? `${row.totalObtained}/${row.totalMax}` : "—"}
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold text-gray-900">
                    {row.totalMax > 0 ? `${row.percentage}%` : "—"}
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    {row.overallGrade ? (
                      <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-bold text-gray-800">
                        {row.overallGrade}
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </PageWrapper>
  );
};

export default AdminExamDetailPage;
