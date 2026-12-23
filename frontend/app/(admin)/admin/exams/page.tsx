"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { ChevronRight, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState, type JSX } from "react";

import { PageWrapper } from "@/components/layout/PageWrapper";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { TableSkeleton } from "@/components/ui/TableSkeleton";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { SUBJECT_SUGGESTIONS } from "@/lib/staffOptions";
import { cn } from "@/lib/utils";
import type {
  ExamItem,
  ExamStatus,
  ExamSubject,
  ExamType,
  ExamsListResponse
} from "@/types/marks";

const inputClass =
  "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20";

const STATUS_STYLE: Record<ExamStatus, string> = {
  draft: "bg-gray-100 text-gray-700",
  open: "bg-blue-50 text-blue-700",
  published: "bg-emerald-50 text-emerald-700",
  locked: "bg-amber-50 text-amber-800"
};

const TYPE_OPTIONS: Array<{ value: ExamType; label: string; defaultMax: number; defaultPass: number }> = [
  { value: "FA", label: "FA (Formative Assessment)", defaultMax: 25, defaultPass: 9 },
  { value: "SA", label: "SA (Summative Assessment)", defaultMax: 100, defaultPass: 35 },
  { value: "UNIT_TEST", label: "Unit Test", defaultMax: 20, defaultPass: 7 },
  { value: "TERM", label: "Term Exam", defaultMax: 80, defaultPass: 28 },
  { value: "OTHER", label: "Other", defaultMax: 50, defaultPass: 18 }
];

const DEFAULT_SUBJECTS = ["English", "Mathematics", "Science", "Social Studies", "Hindi"];

const apiError = (error: unknown, fallback: string): string =>
  isAxiosError<{ message?: string }>(error) ? (error.response?.data?.message ?? fallback) : fallback;

const AdminExamsPage = (): JSX.Element => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const examsQuery = useQuery({
    queryKey: ["admin-exams"],
    queryFn: async () => (await api.get<{ data: ExamsListResponse }>("/api/exams")).data.data
  });

  const data = examsQuery.data;
  const grades = data?.grades ?? [];

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ExamItem | null>(null);
  const [name, setName] = useState("");
  const [type, setType] = useState<ExamType>("FA");
  const [term, setTerm] = useState("Term 1");
  const [defaultMaxMarks, setDefaultMaxMarks] = useState("25");
  const [defaultPassMarks, setDefaultPassMarks] = useState("9");
  const [selectedGrades, setSelectedGrades] = useState<string[]>([]);
  const [subjects, setSubjects] = useState<ExamSubject[]>([]);
  const [newSubject, setNewSubject] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const openCreate = (): void => {
    setEditing(null);
    setName("");
    setType("FA");
    setTerm("Term 1");
    setDefaultMaxMarks("25");
    setDefaultPassMarks("9");
    setSelectedGrades(grades);
    setSubjects(DEFAULT_SUBJECTS.map((s) => ({ name: s, maxMarks: 25, passMarks: 9 })));
    setNewSubject("");
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (exam: ExamItem): void => {
    setEditing(exam);
    setName(exam.name);
    setType(exam.type);
    setTerm(exam.term ?? "");
    setDefaultMaxMarks(String(exam.defaultMaxMarks));
    setDefaultPassMarks(String(exam.defaultPassMarks));
    setSelectedGrades(exam.applicableGrades.length > 0 ? exam.applicableGrades : grades);
    setSubjects(exam.subjects.map((s) => ({ ...s })));
    setNewSubject("");
    setFormError(null);
    setModalOpen(true);
  };

  const handleTypeChange = (nextType: ExamType): void => {
    setType(nextType);
    if (!editing) {
      const preset = TYPE_OPTIONS.find((t) => t.value === nextType);
      if (preset) {
        setDefaultMaxMarks(String(preset.defaultMax));
        setDefaultPassMarks(String(preset.defaultPass));
        setSubjects((prev) =>
          prev.map((s) => ({ ...s, maxMarks: preset.defaultMax, passMarks: preset.defaultPass }))
        );
      }
    }
  };

  const addSubject = (): void => {
    const clean = newSubject.trim();
    if (!clean) return;
    if (subjects.some((s) => s.name.toLowerCase() === clean.toLowerCase())) return;
    setSubjects((prev) => [
      ...prev,
      {
        name: clean,
        maxMarks: Number(defaultMaxMarks) || 25,
        passMarks: Number(defaultPassMarks) || 9
      }
    ]);
    setNewSubject("");
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name: name.trim(),
        type,
        term: term.trim() || undefined,
        defaultMaxMarks: Number(defaultMaxMarks),
        defaultPassMarks: Number(defaultPassMarks),
        applicableGrades: selectedGrades,
        subjects
      };
      if (editing) {
        return (await api.put<{ message?: string }>(`/api/exams/${editing._id}`, payload)).data;
      }
      return (await api.post<{ message?: string }>("/api/exams", payload)).data;
    },
    onSuccess: (res) => {
      showToast("success", res.message ?? "Exam saved");
      setModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["admin-exams"] });
    },
    onError: (error) => setFormError(apiError(error, "Could not save exam"))
  });

  const statusMutation = useMutation({
    mutationFn: async ({ examId, status }: { examId: string; status: ExamStatus }) =>
      (await api.patch<{ message?: string }>(`/api/exams/${examId}/status`, { status })).data,
    onSuccess: (res) => {
      showToast("success", res.message ?? "Status updated");
      void queryClient.invalidateQueries({ queryKey: ["admin-exams"] });
    },
    onError: (error) => showToast("error", apiError(error, "Could not update status"))
  });

  const deleteMutation = useMutation({
    mutationFn: async (examId: string) =>
      (await api.delete<{ message?: string }>(`/api/exams/${examId}`)).data,
    onSuccess: (res) => {
      showToast("success", res.message ?? "Exam deleted");
      void queryClient.invalidateQueries({ queryKey: ["admin-exams"] });
    },
    onError: (error) => showToast("error", apiError(error, "Could not delete exam"))
  });

  return (
    <PageWrapper
      title="Exams & Marks"
      subtitle={data ? `Academic Year ${data.academicYear}` : undefined}
      action={
        <Button onClick={openCreate}>
          <Plus className="mr-1.5 h-4 w-4" />
          New Exam
        </Button>
      }
    >
      {examsQuery.isLoading ? (
        <TableSkeleton rows={4} />
      ) : !data || data.exams.length === 0 ? (
        <Card>
          <h3 className="font-semibold text-gray-900">No exams yet</h3>
          <p className="mt-1 text-sm text-gray-500">
            Create exams like FA 1, FA 2, SA 1, or SA 2 so teachers can upload marks for their assigned classes.
          </p>
          <div className="mt-4">
            <Button onClick={openCreate}>
              <Plus className="mr-1.5 h-4 w-4" />
              Create first exam
            </Button>
          </div>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.exams.map((exam) => (
            <Card key={exam._id} className="flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-bold text-gray-900">{exam.name}</h3>
                      <span className="rounded-md bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-700">
                        {exam.type}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-gray-500">
                      {exam.term ? `${exam.term} · ` : ""}
                      Max {exam.defaultMaxMarks} · Pass {exam.defaultPassMarks}
                      {exam.stats ? ` · ${exam.stats.studentsMarked} students marked` : ""}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize",
                      STATUS_STYLE[exam.status]
                    )}
                  >
                    {exam.status}
                  </span>
                </div>

                {exam.subjects.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {exam.subjects.map((s) => (
                      <span
                        key={s.name}
                        className="rounded-md border border-gray-200 bg-gray-50 px-2 py-0.5 text-xs text-gray-700"
                      >
                        {s.name} ({s.maxMarks})
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3">
                <div className="flex flex-wrap gap-1.5">
                  {exam.status === "draft" && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => statusMutation.mutate({ examId: exam._id, status: "open" })}
                    >
                      Open for teachers
                    </Button>
                  )}
                  {exam.status === "open" && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => statusMutation.mutate({ examId: exam._id, status: "published" })}
                    >
                      Publish to parents
                    </Button>
                  )}
                  {exam.status === "published" && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => statusMutation.mutate({ examId: exam._id, status: "open" })}
                    >
                      Re-open
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => openEdit(exam)}>
                    Edit
                  </Button>
                  {(exam.stats?.entries ?? 0) === 0 && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => deleteMutation.mutate(exam._id)}
                    >
                      <Trash2 className="h-4 w-4 text-red-500" />
                    </Button>
                  )}
                </div>

                <Link
                  href={`/admin/exams/${exam._id}`}
                  className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
                >
                  View marks
                  <ChevronRight className="h-4 w-4" />
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit ${editing.name}` : "Create Exam"}
        size="large"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={saveMutation.isPending || !name.trim()}
              onClick={() => saveMutation.mutate()}
            >
              {saveMutation.isPending ? "Saving…" : editing ? "Save changes" : "Create exam"}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {formError && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {formError}
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-gray-700">Exam Name</label>
              <input
                className={inputClass}
                placeholder="e.g. FA 1, FA 2, SA 1, SA 2"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-gray-700">Exam Type</label>
              <select
                className={inputClass}
                value={type}
                onChange={(e) => handleTypeChange(e.target.value as ExamType)}
              >
                {TYPE_OPTIONS.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-gray-700">Term (optional)</label>
              <input
                className={inputClass}
                placeholder="Term 1 / Term 2 / Annual"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-700">Default Max</label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  className={inputClass}
                  value={defaultMaxMarks}
                  onChange={(e) => setDefaultMaxMarks(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-700">Default Pass</label>
                <input
                  type="number"
                  min={0}
                  max={1000}
                  className={inputClass}
                  value={defaultPassMarks}
                  onChange={(e) => setDefaultPassMarks(e.target.value)}
                />
              </div>
            </div>
          </div>

          {grades.length > 0 && (
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-gray-700">
                Applicable Grades
              </label>
              <div className="flex flex-wrap gap-1.5">
                {grades.map((g) => {
                  const active = selectedGrades.includes(g);
                  return (
                    <button
                      key={g}
                      type="button"
                      onClick={() =>
                        setSelectedGrades((prev) =>
                          prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]
                        )
                      }
                      className={cn(
                        "rounded-lg border px-2.5 py-1 text-xs font-semibold transition",
                        active
                          ? "border-primary bg-primary text-white"
                          : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                      )}
                    >
                      {g}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-gray-700">
              Subjects & Max Marks
            </label>
            <div className="space-y-2">
              {subjects.map((s, idx) => (
                <div key={s.name} className="grid grid-cols-[1fr_80px_80px_32px] items-center gap-2">
                  <input
                    className={inputClass}
                    value={s.name}
                    onChange={(e) =>
                      setSubjects((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row))
                      )
                    }
                  />
                  <input
                    type="number"
                    min={1}
                    className={inputClass}
                    value={s.maxMarks}
                    onChange={(e) =>
                      setSubjects((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, maxMarks: Number(e.target.value) || 0 } : row
                        )
                      )
                    }
                  />
                  <input
                    type="number"
                    min={0}
                    className={inputClass}
                    value={s.passMarks}
                    onChange={(e) =>
                      setSubjects((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, passMarks: Number(e.target.value) || 0 } : row
                        )
                      )
                    }
                  />
                  <button
                    type="button"
                    onClick={() => setSubjects((prev) => prev.filter((_, i) => i !== idx))}
                    className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
            <div className="mt-2 flex gap-2">
              <input
                list="exam-subject-suggestions"
                className={inputClass}
                placeholder="Add subject (e.g. Social, Kannada, Computer)…"
                value={newSubject}
                onChange={(e) => setNewSubject(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addSubject();
                  }
                }}
              />
              <datalist id="exam-subject-suggestions">
                {SUBJECT_SUGGESTIONS.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
              <Button type="button" variant="secondary" onClick={addSubject}>
                Add
              </Button>
            </div>
          </div>
        </div>
      </Modal>
    </PageWrapper>
  );
};

export default AdminExamsPage;
