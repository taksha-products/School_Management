"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { Plus, Trash2 } from "lucide-react";
import { useState, type Dispatch, type SetStateAction } from "react";

import { useAcademicYear, useAcademicYearState } from "@/hooks/useAcademicYear";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { FEE_HEAD_PRESETS } from "@/lib/constants";
import { useOrgConfig } from "@/hooks/useOrgConfig";
import { api } from "@/lib/api";
import type { FeeHead, FeeStructure } from "@/types/schoolFees";

const emptyHead = (
  frequency: FeeHead["frequency"] = "monthly",
  dueDay = 10
): FeeHead => ({
  name: "",
  amount: 0,
  frequency,
  dueDay,
  category: "academic"
});

/** Default anchor due date for an AY like 2026-27 → 2026-04-10 (Indian AY start). */
const defaultDueDateForYear = (academicYear: string): string => {
  const startYear = academicYear.slice(0, 4);
  if (!/^\d{4}$/.test(startYear)) {
    return "";
  }
  return `${startYear}-04-10`;
};

const dueDayFromIsoDate = (isoDate: string): number => {
  const day = Number(isoDate.slice(8, 10));
  if (!Number.isFinite(day) || day < 1) {
    return 10;
  }
  return Math.min(day, 28);
};

const isoDateFromStructure = (structure: FeeStructure): string => {
  if (structure.dueDate) {
    return structure.dueDate.slice(0, 10);
  }
  const day = structure.feeHeads[0]?.dueDay ?? 10;
  const startYear = structure.academicYear.slice(0, 4);
  return `${startYear}-04-${String(Math.min(day, 28)).padStart(2, "0")}`;
};

const FeeStructureForm = ({
  name,
  setName,
  academicYear,
  setAcademicYear,
  grades,
  setGrades,
  frequency,
  setFrequency,
  dueDate,
  setDueDate,
  feeHeads,
  setFeeHeads,
  gradeFilterOptions
}: {
  name: string;
  setName: (v: string) => void;
  academicYear: string;
  setAcademicYear: (v: string) => void;
  grades: string[];
  setGrades: Dispatch<SetStateAction<string[]>>;
  frequency: FeeHead["frequency"];
  setFrequency: (v: FeeHead["frequency"]) => void;
  dueDate: string;
  setDueDate: (v: string) => void;
  feeHeads: FeeHead[];
  setFeeHeads: Dispatch<SetStateAction<FeeHead[]>>;
  gradeFilterOptions: string[];
}): JSX.Element => {
  const applyFrequency = (nextFrequency: FeeHead["frequency"]): void => {
    setFrequency(nextFrequency);
    setFeeHeads((heads) => heads.map((head) => ({ ...head, frequency: nextFrequency })));
  };

  const applyDueDate = (nextDueDate: string): void => {
    setDueDate(nextDueDate);
    const dueDay = dueDayFromIsoDate(nextDueDate);
    setFeeHeads((heads) => heads.map((head) => ({ ...head, dueDay })));
  };

  const addPresetHeads = (): void => {
    const dueDay = dueDayFromIsoDate(dueDate);
    setFeeHeads(
      FEE_HEAD_PRESETS.map((p) => ({
        name: p.name,
        amount: p.name === "Tuition Fee" ? 5000 : 1500,
        frequency,
        dueDay,
        category: p.category
      }))
    );
  };

  return (
    <div className="max-h-[70vh] space-y-3 overflow-y-auto pr-1">
      <input
        placeholder="Structure name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="w-full rounded border px-3 py-2 text-sm"
      />
      <input
        value={academicYear}
        onChange={(e) => {
          const nextYear = e.target.value;
          setAcademicYear(nextYear);
          if (!dueDate || dueDate.startsWith(academicYear.slice(0, 4))) {
            applyDueDate(defaultDueDateForYear(nextYear));
          }
        }}
        className="w-full rounded border px-3 py-2 text-sm"
      />
      <div>
        <p className="mb-1 text-sm text-slate-600">Billing frequency (whole structure)</p>
        <select
          value={frequency}
          onChange={(e) => applyFrequency(e.target.value as FeeHead["frequency"])}
          className="w-full rounded border px-3 py-2 text-sm"
        >
          <option value="monthly">Monthly</option>
          <option value="quarterly">Quarterly</option>
          <option value="annual">Annual</option>
          <option value="oneTime">One time</option>
        </select>
        <p className="mt-1 text-xs text-slate-500">
          Applies to every fee head in this structure (e.g. all monthly).
        </p>
      </div>
      <div>
        <p className="mb-1 text-sm text-slate-600">Due date (whole structure)</p>
        <input
          type="date"
          value={dueDate}
          onChange={(e) => applyDueDate(e.target.value)}
          className="w-full rounded border px-3 py-2 text-sm"
        />
        <p className="mt-1 text-xs text-slate-500">
          Actual due date for this academic year. Monthly bills use this day each month; annual /
          one-time use this date as-is.
        </p>
      </div>
      <div>
        <p className="mb-1 text-sm text-slate-600">Applicable grades</p>
        <div className="flex flex-wrap gap-2">
          {gradeFilterOptions.map((g) => (
            <label key={g} className="flex items-center gap-1 text-sm">
              <input
                type="checkbox"
                checked={grades.includes(g)}
                onChange={(e) => {
                  setGrades((prev) =>
                    e.target.checked ? [...prev, g] : prev.filter((x) => x !== g)
                  );
                }}
              />
              {g}
            </label>
          ))}
        </div>
      </div>
      <div className="flex gap-2">
        <Button className="px-3 py-1.5 text-xs" variant="secondary" onClick={addPresetHeads}>
          Load common heads
        </Button>
        <Button
          className="px-3 py-1.5 text-xs"
          variant="secondary"
          onClick={() =>
            setFeeHeads((h) => [...h, emptyHead(frequency, dueDayFromIsoDate(dueDate))])
          }
        >
          <Plus className="h-4 w-4" /> Add row
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-[520px] w-full text-xs">
          <thead>
            <tr className="text-left text-slate-500">
              <th>Name</th>
              <th>Amount</th>
              <th>Category</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {feeHeads.map((head, idx) => (
              <tr key={idx} className="border-t">
                <td className="p-1">
                  <input
                    value={head.name}
                    placeholder="e.g. Tuition"
                    onChange={(e) => {
                      const next = [...feeHeads];
                      next[idx] = { ...next[idx], name: e.target.value };
                      setFeeHeads(next);
                    }}
                    className="w-full rounded border px-1 py-1"
                  />
                </td>
                <td className="p-1">
                  <input
                    type="number"
                    value={head.amount}
                    onChange={(e) => {
                      const next = [...feeHeads];
                      next[idx] = { ...next[idx], amount: Number(e.target.value) };
                      setFeeHeads(next);
                    }}
                    className="w-24 rounded border px-1 py-1"
                  />
                </td>
                <td className="p-1">
                  <select
                    value={head.category}
                    onChange={(e) => {
                      const next = [...feeHeads];
                      next[idx] = {
                        ...next[idx],
                        category: e.target.value as FeeHead["category"]
                      };
                      setFeeHeads(next);
                    }}
                    className="rounded border px-1 py-1"
                  >
                    <option value="academic">academic</option>
                    <option value="facility">facility</option>
                    <option value="exam">exam</option>
                    <option value="other">other</option>
                  </select>
                </td>
                <td className="p-1">
                  <button
                    type="button"
                    onClick={() => setFeeHeads((h) => h.filter((_, i) => i !== idx))}
                  >
                    <Trash2 className="h-4 w-4 text-rose-500" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

const FeeStructurePage = (): JSX.Element => {
  const orgAcademicYear = useAcademicYear();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const { gradeFilterOptions } = useOrgConfig();
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [academicYear, setAcademicYear] = useAcademicYearState();
  const [grades, setGrades] = useState<string[]>([]);
  const [frequency, setFrequency] = useState<FeeHead["frequency"]>("monthly");
  const [dueDate, setDueDate] = useState(() => defaultDueDateForYear(orgAcademicYear));
  const [feeHeads, setFeeHeads] = useState<FeeHead[]>([
    emptyHead("monthly", dueDayFromIsoDate(defaultDueDateForYear(orgAcademicYear)))
  ]);

  const structuresQuery = useQuery({
    queryKey: ["fee-structures"],
    queryFn: async () =>
      (await api.get<{ data: FeeStructure[] }>("/api/fee-structure")).data.data
  });

  const resetForm = (): void => {
    const nextDueDate = defaultDueDateForYear(orgAcademicYear);
    setSelectedId(null);
    setName("");
    setAcademicYear(orgAcademicYear);
    setGrades([]);
    setFrequency("monthly");
    setDueDate(nextDueDate);
    setFeeHeads([emptyHead("monthly", dueDayFromIsoDate(nextDueDate))]);
  };

  const openCreate = (): void => {
    resetForm();
    setModalOpen(true);
  };

  const openEdit = (structure: FeeStructure): void => {
    const structureFrequency = structure.feeHeads[0]?.frequency ?? "monthly";
    const structureDueDate = isoDateFromStructure(structure);
    const dueDay = dueDayFromIsoDate(structureDueDate);
    setSelectedId(structure._id);
    setName(structure.name);
    setAcademicYear(structure.academicYear);
    setGrades(structure.applicableGrades.length ? structure.applicableGrades : []);
    setFrequency(structureFrequency);
    setDueDate(structureDueDate);
    setFeeHeads(
      structure.feeHeads.map((head) => ({
        ...head,
        frequency: structureFrequency,
        dueDay
      }))
    );
    setModalOpen(true);
  };

  const closeModal = (): void => {
    setModalOpen(false);
    resetForm();
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!dueDate) {
        throw new Error("Due date is required");
      }
      const dueDay = dueDayFromIsoDate(dueDate);
      const payload = {
        name,
        academicYear,
        dueDate,
        applicableGrades: grades,
        feeHeads: feeHeads.map((head) => ({ ...head, frequency, dueDay }))
      };
      if (selectedId) {
        return api.put(`/api/fee-structure/${selectedId}`, payload);
      }
      return api.post("/api/fee-structure", payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["fee-structures"] });
      closeModal();
      showToast("success", "Fee structure saved");
    },
    onError: (error: unknown) => {
      const message =
        error instanceof Error && error.message === "Due date is required"
          ? "Pick a due date for this academic year"
          : "Failed to save fee structure";
      showToast("error", message);
    }
  });

  const structures = structuresQuery.data ?? [];

  return (
    <PageWrapper
      title="Fee Structure"
      action={
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/bulk/assign-fees">
            <Button variant="secondary">Assign to students</Button>
          </Link>
          <Button onClick={openCreate}>Create Fee Structure</Button>
        </div>
      }
    >
      {structuresQuery.isLoading ? (
        <p className="text-sm text-slate-500">Loading fee structures...</p>
      ) : structures.length === 0 ? (
        <Card>
          <p className="py-8 text-center text-sm text-slate-500">
            No fee structures yet. Create one to get started.
          </p>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {structures.map((structure) => (
            <Card
              key={structure._id}
              className="cursor-pointer transition hover:border-primary hover:shadow-md"
              onClick={() => openEdit(structure)}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-slate-900">{structure.name}</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    {structure.academicYear} · {structure.feeHeads.length} fee heads
                    {structure.feeHeads[0]?.frequency
                      ? ` · ${structure.feeHeads[0].frequency}`
                      : ""}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Due{" "}
                    {structure.dueDate
                      ? structure.dueDate.slice(0, 10)
                      : `day ${structure.feeHeads[0]?.dueDay ?? 10}`}
                    {" · "}
                    {structure.applicableGrades.length
                      ? `Grades ${structure.applicableGrades.join(", ")}`
                      : "All grades"}
                  </p>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                    structure.isActive
                      ? "bg-emerald-100 text-emerald-700"
                      : "bg-gray-100 text-gray-600"
                  }`}
                >
                  {structure.isActive ? "Active" : "Inactive"}
                </span>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        isOpen={modalOpen}
        title={selectedId ? "Edit Fee Structure" : "Create Fee Structure"}
        onClose={closeModal}
        size="xl"
        footer={
          <>
            <Button variant="secondary" onClick={closeModal}>
              Cancel
            </Button>
            <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
              {saveMutation.isPending
                ? "Saving..."
                : selectedId
                  ? "Save Structure"
                  : "Create Fee Structure"}
            </Button>
          </>
        }
      >
        <FeeStructureForm
          name={name}
          setName={setName}
          academicYear={academicYear}
          setAcademicYear={setAcademicYear}
          grades={grades}
          setGrades={setGrades}
          frequency={frequency}
          setFrequency={setFrequency}
          dueDate={dueDate}
          setDueDate={setDueDate}
          feeHeads={feeHeads}
          setFeeHeads={setFeeHeads}
          gradeFilterOptions={gradeFilterOptions.filter((g) => g !== "All")}
        />
      </Modal>
    </PageWrapper>
  );
};

export default FeeStructurePage;
