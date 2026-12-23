"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { Plus, Search, UserRoundPlus, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState, type JSX } from "react";

import { PageWrapper } from "@/components/layout/PageWrapper";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { TableSkeleton } from "@/components/ui/TableSkeleton";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { addDays, formatSchoolDate } from "@/lib/attendance";
import { cn } from "@/lib/utils";
import { SUBJECT_SUGGESTIONS } from "@/lib/staffOptions";
import type { ClassesResponse, SchoolClass } from "@/types/attendance";

const inputClass =
  "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20";

const apiError = (error: unknown, fallback: string): string =>
  isAxiosError<{ message?: string }>(error) ? (error.response?.data?.message ?? fallback) : fallback;

type Dialog =
  | { kind: "subject"; cls: SchoolClass }
  | { kind: "substitute"; cls: SchoolClass }
  | null;

const ClassesPage = (): JSX.Element => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const classesQuery = useQuery({
    queryKey: ["org-classes"],
    queryFn: async () => (await api.get<{ data: ClassesResponse }>("/api/org/classes")).data.data
  });
  const data = classesQuery.data;
  const teachers = data?.teachers ?? [];

  // Find a class, a teacher, or the classes still without a class teacher.
  const [search, setSearch] = useState("");
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);
  const unassignedCount = data ? data.classes.filter((c) => !c.classTeacher).length : 0;
  const shownClasses = useMemo(() => {
    const term = search.trim().toLowerCase().replace(/^class\s+/, "");
    return (data?.classes ?? []).filter((cls) => {
      if (onlyUnassigned && cls.classTeacher) return false;
      if (!term) return true;
      const names = [
        cls.label,
        cls.classTeacher?.name ?? "",
        ...cls.subjectTeachers.map((s) => `${s.teacher.name} ${s.subject}`),
        ...cls.substitutes.map((s) => s.teacher.name)
      ];
      return names.some((n) => n.toLowerCase().includes(term));
    });
  }, [data, search, onlyUnassigned]);

  const refresh = (): void => {
    void queryClient.invalidateQueries({ queryKey: ["org-classes"] });
    void queryClient.invalidateQueries({ queryKey: ["attendance-overview"] });
  };

  const run = useMutation({
    mutationFn: async (action: () => Promise<{ data: { message?: string } }>) => (await action()).data,
    onSuccess: (result) => {
      refresh();
      showToast("success", result.message ?? "Saved");
    },
    onError: (error) => showToast("error", apiError(error, "Could not save"))
  });

  const setClassTeacher = (cls: SchoolClass, teacherId: string): void =>
    run.mutate(() =>
      api.put("/api/org/classes/class-teacher", {
        grade: cls.grade,
        section: cls.section,
        teacherId: teacherId || null
      })
    );

  // Add subject teacher / assign substitute dialog
  const [dialog, setDialog] = useState<Dialog>(null);
  const [teacherId, setTeacherId] = useState("");
  const [subject, setSubject] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [reason, setReason] = useState("");
  const [dialogError, setDialogError] = useState<string | null>(null);

  // Bulk assign one teacher + one subject across multiple classes (e.g. Social to 5 classes)
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkTeacherId, setBulkTeacherId] = useState("");
  const [bulkSubject, setBulkSubject] = useState("");
  const [bulkClasses, setBulkClasses] = useState<string[]>([]);
  const [bulkError, setBulkError] = useState<string | null>(null);

  const openBulk = (): void => {
    setBulkTeacherId("");
    setBulkSubject("");
    setBulkClasses([]);
    setBulkError(null);
    setBulkOpen(true);
  };

  const bulkMutation = useMutation({
    mutationFn: async () => {
      const classes = bulkClasses.map((k) => {
        const [grade, section = ""] = k.split("\u0000");
        return { grade, section };
      });
      return (
        await api.post<{ message?: string }>("/api/org/classes/subject-teachers/bulk", {
          teacherId: bulkTeacherId,
          subject: bulkSubject,
          classes
        })
      ).data;
    },
    onSuccess: (res) => {
      showToast("success", res.message ?? "Subject teacher assigned");
      setBulkOpen(false);
      refresh();
    },
    onError: (error) => setBulkError(apiError(error, "Could not assign subject teacher"))
  });

  const openDialog = (next: Exclude<Dialog, null>): void => {
    setDialog(next);
    setTeacherId("");
    setSubject("");
    setFromDate(data?.today ?? "");
    setToDate(data?.today ?? "");
    setReason("");
    setDialogError(null);
  };

  const dialogMutation = useMutation({
    mutationFn: async () => {
      if (!dialog) return;
      const where = { grade: dialog.cls.grade, section: dialog.cls.section, teacherId };
      if (dialog.kind === "subject") {
        await api.post("/api/org/classes/subject-teachers", { ...where, subject });
      } else {
        await api.post("/api/org/classes/substitutes", { ...where, fromDate, toDate, reason });
      }
    },
    onSuccess: () => {
      showToast("success", dialog?.kind === "subject" ? "Subject teacher added" : "Substitute assigned");
      setDialog(null);
      refresh();
    },
    onError: (error) => setDialogError(apiError(error, "Could not save"))
  });

  const submitDialog = (): void => {
    if (!teacherId) return setDialogError("Choose a teacher");
    if (dialog?.kind === "subject" && !subject.trim()) return setDialogError("Enter the subject");
    if (dialog?.kind === "substitute" && (!fromDate || !toDate)) return setDialogError("Choose the dates");
    setDialogError(null);
    dialogMutation.mutate();
  };

  const dialogTeachers =
    dialog?.kind === "substitute"
      ? teachers.filter((t) => t._id !== dialog.cls.classTeacher?._id)
      : teachers;

  return (
    <PageWrapper
      title="Class teachers"
      subtitle={data ? `Academic year ${data.academicYear}` : undefined}
      action={
        teachers.length > 0 && (data?.classes.length ?? 0) > 0 ? (
          <Button variant="secondary" onClick={openBulk}>
            <Plus className="mr-1.5 h-4 w-4" />
            Bulk assign subject
          </Button>
        ) : undefined
      }
    >
      {classesQuery.isLoading ? (
        <TableSkeleton rows={6} />
      ) : !data ? (
        <p className="text-sm text-red-600">Could not load classes. Refresh to try again.</p>
      ) : (
        <div className="space-y-4">
          {teachers.length === 0 && (
            <Card>
              <p className="text-sm text-gray-700">
                No teachers yet. Add staff with the <strong>Teacher</strong> role in{" "}
                <Link href="/admin/staff/directory" className="font-medium text-primary underline">
                  Staff
                </Link>
                , then come back to assign classes.
              </p>
            </Card>
          )}
          {data.classes.length > 0 && (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <label className="relative block sm:w-72">
                <span className="sr-only">Search classes or teachers</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search class or teacher"
                  className={cn(inputClass, "pl-9")}
                />
              </label>
              <div className="flex gap-2" role="group" aria-label="Show classes">
                {[
                  { value: false, label: `All (${data.classes.length})` },
                  { value: true, label: `No class teacher (${unassignedCount})` }
                ].map((option) => (
                  <button
                    key={option.label}
                    type="button"
                    aria-pressed={onlyUnassigned === option.value}
                    onClick={() => setOnlyUnassigned(option.value)}
                    className={cn(
                      "whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold transition",
                      onlyUnassigned === option.value
                        ? "bg-gray-900 text-white"
                        : "border border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {data.classes.length > 0 && shownClasses.length === 0 && (
            <Card>
              <p className="text-sm text-gray-500">
                {onlyUnassigned && !search.trim()
                  ? "Every class has a class teacher."
                  : "No class or teacher matches your search."}
              </p>
            </Card>
          )}
          <div className="grid gap-4 xl:grid-cols-2">
            {shownClasses.map((cls) => (
              <Card key={cls.label} compact>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-bold text-gray-900">Class {cls.label}</h3>
                    <p className="text-sm text-gray-500">{cls.studentCount} active {cls.studentCount === 1 ? "student" : "students"}</p>
                  </div>
                </div>

                <label className="mt-3 block text-sm">
                  <span className="mb-1 block font-medium text-gray-700">Class teacher</span>
                  <select
                    value={cls.classTeacher?._id ?? ""}
                    onChange={(e) => setClassTeacher(cls, e.target.value)}
                    disabled={run.isPending}
                    className={inputClass}
                  >
                    <option value="">Not assigned</option>
                    {cls.classTeacher && !cls.classTeacher.isActive && (
                      <option value={cls.classTeacher._id}>{cls.classTeacher.name} (inactive)</option>
                    )}
                    {teachers.map((t) => (
                      <option key={t._id} value={t._id}>
                        {t.name}
                        {t.employeeId ? ` · ${t.employeeId}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                {cls.classTeacher && !cls.classTeacher.isActive && (
                  <p className="mt-1 text-xs text-amber-700">
                    This teacher is deactivated and cannot take attendance. Choose another.
                  </p>
                )}

                <div className="mt-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-gray-700">Subject teachers</span>
                    <Button variant="ghost" size="sm" onClick={() => openDialog({ kind: "subject", cls })} disabled={teachers.length === 0}>
                      <Plus className="mr-1 h-4 w-4" /> Add
                    </Button>
                  </div>
                  {cls.subjectTeachers.length === 0 ? (
                    <p className="text-xs text-gray-500">None yet</p>
                  ) : (
                    <ul className="mt-1 flex flex-wrap gap-2">
                      {cls.subjectTeachers.map((s) => (
                        <li
                          key={s._id}
                          className="inline-flex items-center gap-1 rounded-full bg-gray-100 py-1 pl-3 pr-1 text-xs text-gray-700"
                        >
                          <span>
                            <strong className="font-semibold">{s.subject}</strong> · {s.teacher.name}
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove ${s.teacher.name} for ${s.subject}`}
                            onClick={() => run.mutate(() => api.delete(`/api/org/classes/subject-teachers/${s._id}`))}
                            className="rounded-full p-1 text-gray-500 hover:bg-gray-200 hover:text-gray-900"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="mt-4 border-t border-gray-100 pt-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-gray-700">Substitute</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => openDialog({ kind: "substitute", cls })}
                      disabled={teachers.length === 0}
                    >
                      <UserRoundPlus className="mr-1 h-4 w-4" /> Assign
                    </Button>
                  </div>
                  {cls.substitutes.length === 0 ? (
                    <p className="text-xs text-gray-500">No cover planned</p>
                  ) : (
                    <ul className="mt-1 space-y-1">
                      {cls.substitutes.map((s) => (
                        <li key={s._id} className="flex items-center justify-between gap-2 rounded-lg bg-violet-50 px-3 py-2 text-xs text-violet-900">
                          <span>
                            <strong className="font-semibold">{s.teacher.name}</strong>{" "}
                            {s.fromDate === s.toDate
                              ? `on ${formatSchoolDate(s.fromDate, false)}`
                              : `${formatSchoolDate(s.fromDate, false)} – ${formatSchoolDate(s.toDate, false)}`}
                            {s.current && <span className="ml-1 rounded bg-violet-200 px-1.5 py-0.5 font-semibold">Now</span>}
                            {s.reason && <span className="block text-violet-700">{s.reason}</span>}
                          </span>
                          <button
                            type="button"
                            onClick={() => run.mutate(() => api.delete(`/api/org/classes/substitutes/${s._id}`))}
                            className="shrink-0 rounded-md px-2 py-1 font-medium text-violet-800 hover:bg-violet-100"
                          >
                            {s.current ? "End" : "Cancel"}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      <Modal
        isOpen={dialog !== null}
        title={
          dialog?.kind === "subject"
            ? `Add subject teacher · ${dialog.cls.label}`
            : `Assign substitute · ${dialog?.cls.label ?? ""}`
        }
        onClose={() => setDialog(null)}
        footer={
          <div className="flex w-full flex-wrap items-center justify-end gap-2.5">
            {dialogError && (
              <p role="alert" className="w-full text-sm text-red-600 sm:mr-auto sm:w-auto">
                {dialogError}
              </p>
            )}
            <Button variant="secondary" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button onClick={submitDialog} disabled={dialogMutation.isPending}>
              {dialogMutation.isPending ? "Saving…" : dialog?.kind === "subject" ? "Add" : "Assign"}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {dialog?.kind === "substitute" && (
            <p className="text-sm text-gray-600">
              The substitute can take {dialog.cls.label}&apos;s attendance on these days only. The class
              teacher stays the same.
            </p>
          )}
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-gray-700">Teacher</span>
            <select value={teacherId} onChange={(e) => setTeacherId(e.target.value)} className={inputClass}>
              <option value="">Choose a teacher</option>
              {dialogTeachers.map((t) => (
                <option key={t._id} value={t._id}>
                  {t.name}
                  {t.employeeId ? ` · ${t.employeeId}` : ""}
                </option>
              ))}
            </select>
          </label>
          {dialog?.kind === "subject" ? (
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-gray-700">Subject</span>
              <input
                list="subject-suggestions"
                value={subject}
                maxLength={60}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Mathematics"
                className={inputClass}
              />
              <datalist id="subject-suggestions">
                {SUBJECT_SUGGESTIONS.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </label>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="mb-1 block font-medium text-gray-700">From</span>
                  <input
                    type="date"
                    value={fromDate}
                    min={data?.today}
                    onChange={(e) => {
                      setFromDate(e.target.value);
                      if (toDate < e.target.value) setToDate(e.target.value);
                    }}
                    className={inputClass}
                  />
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block font-medium text-gray-700">To</span>
                  <input
                    type="date"
                    value={toDate}
                    min={fromDate || data?.today}
                    max={fromDate ? addDays(fromDate, 59) : undefined}
                    onChange={(e) => setToDate(e.target.value)}
                    className={inputClass}
                  />
                </label>
              </div>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-gray-700">Reason (optional)</span>
                <input
                  value={reason}
                  maxLength={200}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Class teacher on leave"
                  className={inputClass}
                />
              </label>
            </>
          )}
        </div>
      </Modal>
      <Modal
        isOpen={bulkOpen}
        onClose={() => setBulkOpen(false)}
        title="Assign subject teacher to multiple classes"
        size="large"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setBulkOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={
                bulkMutation.isPending ||
                !bulkTeacherId ||
                !bulkSubject.trim() ||
                bulkClasses.length === 0
              }
              onClick={() => bulkMutation.mutate()}
            >
              {bulkMutation.isPending
                ? "Assigning…"
                : `Assign to ${bulkClasses.length} ${bulkClasses.length === 1 ? "class" : "classes"}`}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {bulkError && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {bulkError}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-gray-700">Teacher</label>
              <select
                className={inputClass}
                value={bulkTeacherId}
                onChange={(e) => setBulkTeacherId(e.target.value)}
              >
                <option value="">Select teacher…</option>
                {teachers.map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-gray-700">Subject</label>
              <input
                list="bulk-subject-suggestions"
                className={inputClass}
                placeholder="e.g. Social Studies, Mathematics"
                value={bulkSubject}
                onChange={(e) => setBulkSubject(e.target.value)}
              />
              <datalist id="bulk-subject-suggestions">
                {SUBJECT_SUGGESTIONS.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-gray-700">
              Select classes ({bulkClasses.length} selected)
            </label>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {(data?.classes ?? []).map((cls) => {
                const k = `${cls.grade}\u0000${cls.section}`;
                const active = bulkClasses.includes(k);
                return (
                  <button
                    key={cls.label}
                    type="button"
                    onClick={() =>
                      setBulkClasses((prev) =>
                        prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]
                      )
                    }
                    className={cn(
                      "rounded-lg border px-2.5 py-2 text-xs font-semibold transition",
                      active
                        ? "border-primary bg-primary text-white"
                        : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                    )}
                  >
                    Class {cls.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </Modal>
    </PageWrapper>
  );
};

export default ClassesPage;
