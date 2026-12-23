"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Bus as BusIcon, MapPin, Moon, School, Sun } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { Bus, Student, StudentTransportRecord } from "@/types";

/** The school is the fixed end of every trip (morning drop-off, evening pickup). */
const DEFAULT_SCHOOL_LABEL = "School";

const inputClass =
  "box-border h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:bg-slate-50 disabled:text-slate-500";

interface Props {
  student: Student | null;
  isOpen: boolean;
  onClose: () => void;
}

const FormField = ({
  label,
  required,
  hint,
  children
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: ReactNode;
}): JSX.Element => (
  <div className="grid gap-1.5">
    <label className="text-sm font-medium text-slate-700">
      {label}
      {required ? <span className="ml-0.5 text-rose-500">*</span> : null}
    </label>
    {children}
    {hint ? <p className="text-xs text-slate-500">{hint}</p> : null}
  </div>
);

/** One leg of the day: morning (home → school) or evening (school → home). */
const TripRow = ({
  icon,
  title,
  from,
  to,
  tone
}: {
  icon: ReactNode;
  title: string;
  from: string;
  to: string;
  tone: "morning" | "evening";
}): JSX.Element => (
  <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5">
    <div
      className={cn(
        "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
        tone === "morning" ? "bg-amber-50 text-amber-600" : "bg-indigo-50 text-indigo-600"
      )}
    >
      {icon}
    </div>
    <div className="min-w-0 flex-1">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{title}</p>
      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-sm text-slate-900">
        <span className="font-medium">{from}</span>
        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden />
        <span className="font-medium">{to}</span>
      </div>
    </div>
  </div>
);

const Stat = ({ label, value }: { label: string; value: string }): JSX.Element => (
  <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5">
    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
    <p className="mt-0.5 text-sm font-semibold text-slate-900">{value}</p>
  </div>
);

export const StudentTransportModal = ({ student, isOpen, onClose }: Props): JSX.Element | null => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [mode, setMode] = useState<"view" | "register" | "change">("view");
  const [busId, setBusId] = useState("");
  /** Student's stop: morning pickup and (by default) evening drop. */
  const [studentStop, setStudentStop] = useState("");
  const [sameDropStop, setSameDropStop] = useState(true);
  const [customDropStop, setCustomDropStop] = useState("");
  const [monthlyFee, setMonthlyFee] = useState(1500);
  const [effectiveFrom, setEffectiveFrom] = useState(new Date().toISOString().slice(0, 10));

  const transportQuery = useQuery({
    queryKey: ["transport-student", student?._id],
    enabled: isOpen && !!student?._id,
    queryFn: async () =>
      (
        await api.get<{
          data: { current: StudentTransportRecord | null; history: StudentTransportRecord[] };
        }>(`/api/transport/student/${student!._id}`)
      ).data.data
  });

  const busesQuery = useQuery({
    queryKey: ["buses-compact"],
    enabled: isOpen,
    queryFn: async () => (await api.get<{ data: Bus[] }>("/api/buses")).data.data
  });

  useEffect(() => {
    if (!isOpen) {
      setMode("view");
      setBusId("");
      setStudentStop("");
      setSameDropStop(true);
      setCustomDropStop("");
      setMonthlyFee(1500);
      setEffectiveFrom(new Date().toISOString().slice(0, 10));
    }
  }, [isOpen]);

  const eveningDropStop = sameDropStop ? studentStop : customDropStop;

  const registerMutation = useMutation({
    mutationFn: async () => {
      if (!student) return;
      return api.post("/api/transport", {
        studentId: student._id,
        busId,
        monthlyTransportFee: monthlyFee,
        pickupStop: studentStop.trim() || undefined,
        dropStop: eveningDropStop.trim() || undefined,
        effectiveFrom,
        academicYear: student.academicYear
      });
    },
    onSuccess: (res) => {
      const warning = (res?.data as { warning?: string })?.warning;
      queryClient.invalidateQueries({ queryKey: ["students"] });
      queryClient.invalidateQueries({ queryKey: ["transport-student", student?._id] });
      queryClient.invalidateQueries({ queryKey: ["buses-compact"] });
      showToast("success", warning ?? "Transport registered");
      setMode("view");
    },
    onError: (err: unknown) => {
      const message =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
        "Failed to register transport";
      showToast("error", message);
    }
  });

  const changeMutation = useMutation({
    mutationFn: async () => {
      const current = transportQuery.data?.current;
      if (!current || !student) return;
      return api.put(`/api/transport/${current._id}`, {
        busId,
        monthlyTransportFee: monthlyFee,
        pickupStop: studentStop.trim() || undefined,
        dropStop: eveningDropStop.trim() || undefined,
        effectiveFrom
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["students"] });
      queryClient.invalidateQueries({ queryKey: ["transport-student", student?._id] });
      queryClient.invalidateQueries({ queryKey: ["buses-compact"] });
      showToast("success", "Transport updated");
      setMode("view");
    },
    onError: () => showToast("error", "Failed to update transport")
  });

  const deactivateMutation = useMutation({
    mutationFn: async () => {
      const current = transportQuery.data?.current;
      if (!current) return;
      return api.put(`/api/transport/${current._id}/deactivate`, {
        effectiveTo: new Date().toISOString()
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["students"] });
      queryClient.invalidateQueries({ queryKey: ["transport-student", student?._id] });
      showToast("success", "Student removed from bus");
      setMode("view");
    },
    onError: () => showToast("error", "Failed to remove transport")
  });

  const current = transportQuery.data?.current;
  const history = transportQuery.data?.history ?? [];

  const selectedBus = useMemo(
    () => (busesQuery.data ?? []).find((bus) => bus._id === busId),
    [busesQuery.data, busId]
  );

  const routeStops = useMemo(
    () => [...(selectedBus?.stops ?? [])].sort((a, b) => a.order - b.order),
    [selectedBus]
  );
  const hasRouteStops = routeStops.length > 0;
  const schoolLabel = selectedBus?.routeSource?.trim() || DEFAULT_SCHOOL_LABEL;

  const handleStopChange = (stopName: string): void => {
    setStudentStop(stopName);
    const match = routeStops.find((stop) => stop.name === stopName);
    if (match) {
      setMonthlyFee(match.fareFromSource);
    }
  };

  const handleBusChange = (nextBusId: string): void => {
    setBusId(nextBusId);
    const nextBus = (busesQuery.data ?? []).find((bus) => bus._id === nextBusId);
    const stops = [...(nextBus?.stops ?? [])].sort((a, b) => a.order - b.order);
    setSameDropStop(true);
    setCustomDropStop("");
    if (stops[0]) {
      setStudentStop(stops[0].name);
      setMonthlyFee(stops[0].fareFromSource);
    } else {
      setStudentStop("");
      setMonthlyFee(1500);
    }
  };

  const startChange = (record: StudentTransportRecord): void => {
    const pickup = record.pickupStop?.trim() ?? "";
    const drop = record.dropStop?.trim() ?? "";
    // Older records stored "School" (or nothing) as the drop: treat as same as pickup.
    const dropIsDifferent =
      drop !== "" && drop.toLowerCase() !== pickup.toLowerCase() && drop.toLowerCase() !== "school";
    setBusId(typeof record.busId === "string" ? record.busId : record.busId._id);
    setStudentStop(pickup);
    setSameDropStop(!dropIsDifferent);
    setCustomDropStop(dropIsDifferent ? drop : "");
    setMonthlyFee(record.monthlyTransportFee);
    setMode("change");
  };

  const currentBusId =
    current && typeof current.busId !== "string" ? current.busId._id : current?.busId;

  const additionalSeats =
    mode === "change" && busId && currentBusId && busId === currentBusId ? 0 : 1;

  const busCapacityExceeded = !!(
    selectedBus &&
    selectedBus.capacity > 0 &&
    (selectedBus.activeStudentCount ?? 0) + additionalSeats > selectedBus.capacity
  );

  if (!student) {
    return null;
  }

  const currentBus =
    current && typeof current.busId !== "string" ? current.busId : null;
  const currentBusFull = (busesQuery.data ?? []).find((bus) => bus._id === currentBusId);
  const currentSchoolLabel = currentBusFull?.routeSource?.trim() || DEFAULT_SCHOOL_LABEL;

  const busOptionLabel = (bus: Bus): string => {
    if (bus.routeSource && bus.routeDestination) {
      return `${bus.busNumber} — ${bus.routeSource} → ${bus.routeDestination}`;
    }
    return `${bus.busNumber} — ${bus.routeName}`;
  };

  const isFormMode = mode === "register" || (mode === "change" && !!current);
  const isSaving = registerMutation.isPending || changeMutation.isPending;
  const canSave =
    !!busId &&
    (!hasRouteStops || !!studentStop) &&
    (sameDropStop || !!customDropStop.trim()) &&
    !busCapacityExceeded &&
    !isSaving;

  const seatCount = (selectedBus?.activeStudentCount ?? 0) + additionalSeats;
  const seatPercent = selectedBus?.capacity
    ? Math.min(100, Math.round((seatCount / selectedBus.capacity) * 100))
    : 0;

  const transportForm = (
    <div className="grid gap-5">
      <FormField label="Bus" required>
        <select
          value={busId}
          onChange={(e) => handleBusChange(e.target.value)}
          className={inputClass}
        >
          <option value="">Select bus</option>
          {(busesQuery.data ?? []).map((bus) => (
            <option key={bus._id} value={bus._id}>
              {busOptionLabel(bus)}
            </option>
          ))}
        </select>
      </FormField>

      {selectedBus && (
        <div className="grid gap-1.5">
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <BusIcon className="h-3.5 w-3.5" aria-hidden />
              Seats {seatCount}/{selectedBus.capacity}
            </span>
            {busCapacityExceeded && (
              <span className="font-semibold text-red-700">Bus is full</span>
            )}
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className={cn(
                "h-full rounded-full transition-all",
                busCapacityExceeded ? "bg-red-500" : "bg-primary"
              )}
              style={{ width: `${seatPercent}%` }}
            />
          </div>
          {busCapacityExceeded && (
            <p className="text-xs text-red-700">
              Choose another bus or free up seats first.
            </p>
          )}
        </div>
      )}

      <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
        <FormField
          label="Student's stop"
          required={hasRouteStops}
          hint="Used for the morning pickup and the evening drop. The school is fixed."
        >
          {hasRouteStops ? (
            <select
              value={studentStop}
              onChange={(e) => handleStopChange(e.target.value)}
              className={inputClass}
            >
              <option value="">Select stop</option>
              {routeStops.map((stop) => (
                <option key={`${stop.order}-${stop.name}`} value={stop.name}>
                  {stop.order}. {stop.name} — ₹{stop.fareFromSource.toLocaleString("en-IN")}/mo
                </option>
              ))}
            </select>
          ) : (
            <input
              value={studentStop}
              onChange={(e) => setStudentStop(e.target.value)}
              placeholder="e.g. Forum Mall"
              className={inputClass}
            />
          )}
        </FormField>

        <div className="grid gap-2">
          <TripRow
            tone="morning"
            icon={<Sun className="h-4 w-4" aria-hidden />}
            title="Morning pickup"
            from={studentStop || "Student's stop"}
            to={schoolLabel}
          />
          <TripRow
            tone="evening"
            icon={<Moon className="h-4 w-4" aria-hidden />}
            title="Evening drop"
            from={schoolLabel}
            to={eveningDropStop || "Student's stop"}
          />
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={!sameDropStop}
            onChange={(e) => setSameDropStop(!e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary/30"
          />
          Evening drop is at a different stop
        </label>

        {!sameDropStop && (
          <FormField label="Evening drop stop" required>
            {hasRouteStops ? (
              <select
                value={customDropStop}
                onChange={(e) => setCustomDropStop(e.target.value)}
                className={inputClass}
              >
                <option value="">Select stop</option>
                {routeStops.map((stop) => (
                  <option key={`drop-${stop.order}-${stop.name}`} value={stop.name}>
                    {stop.order}. {stop.name}
                  </option>
                ))}
              </select>
            ) : (
              <input
                value={customDropStop}
                onChange={(e) => setCustomDropStop(e.target.value)}
                placeholder="Drop stop"
                className={inputClass}
              />
            )}
          </FormField>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <FormField
          label="Monthly fee (₹)"
          hint={hasRouteStops ? "Auto-filled from the stop's fare. You can override." : undefined}
        >
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">
              ₹
            </span>
            <input
              type="number"
              min={0}
              value={monthlyFee}
              onChange={(e) => setMonthlyFee(Number(e.target.value))}
              placeholder="Monthly fee"
              className={cn(inputClass, "pl-7")}
            />
          </div>
        </FormField>
        <FormField label="Effective from">
          <input
            type="date"
            value={effectiveFrom}
            onChange={(e) => setEffectiveFrom(e.target.value)}
            className={inputClass}
          />
        </FormField>
      </div>
    </div>
  );

  const formFooter = (
    <>
      <Button variant="secondary" onClick={() => setMode("view")} disabled={isSaving}>
        Cancel
      </Button>
      <Button
        onClick={() => (mode === "register" ? registerMutation.mutate() : changeMutation.mutate())}
        disabled={!canSave}
      >
        {isSaving ? "Saving…" : mode === "register" ? "Register" : "Save changes"}
      </Button>
    </>
  );

  const currentPickup = current?.pickupStop?.trim() || "—";
  const currentDrop = current?.dropStop?.trim();
  const currentEveningDrop =
    !currentDrop || currentDrop.toLowerCase() === "school" ? currentPickup : currentDrop;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Transport — ${student.name}`}
      size="large"
      footer={isFormMode ? formFooter : undefined}
    >
      {transportQuery.isLoading ? (
        <p className="text-sm text-slate-500">Loading transport details...</p>
      ) : current ? (
        mode === "view" ? (
          <div className="grid gap-5">
            <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                <BusIcon className="h-5 w-5" aria-hidden />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">
                  {currentBus?.busNumber}
                  {currentBusFull?.routeNumber ? ` · ${currentBusFull.routeNumber}` : ""}
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-sm text-slate-600">
                  <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  {currentBusFull?.routeSource && currentBusFull.routeDestination
                    ? `${currentBusFull.routeSource} → ${currentBusFull.routeDestination}`
                    : currentBus?.routeName}
                </p>
              </div>
            </div>

            <div className="grid gap-2">
              <TripRow
                tone="morning"
                icon={<Sun className="h-4 w-4" aria-hidden />}
                title="Morning pickup"
                from={currentPickup}
                to={currentSchoolLabel}
              />
              <TripRow
                tone="evening"
                icon={<Moon className="h-4 w-4" aria-hidden />}
                title="Evening drop"
                from={currentSchoolLabel}
                to={currentEveningDrop}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Stat
                label="Monthly fee"
                value={`₹${current.monthlyTransportFee.toLocaleString("en-IN")}`}
              />
              <Stat
                label="Since"
                value={new Date(current.effectiveFrom).toLocaleDateString("en-IN")}
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => startChange(current)}>
                Change bus / stop
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  if (
                    window.confirm(
                      `Student will be removed from ${currentBus?.busNumber} from today. Their pending fees for this month will remain.`
                    )
                  ) {
                    deactivateMutation.mutate();
                  }
                }}
              >
                Remove from bus
              </Button>
            </div>
          </div>
        ) : (
          transportForm
        )
      ) : mode === "register" ? (
        transportForm
      ) : (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-500">
            <School className="h-5 w-5" aria-hidden />
          </div>
          <div>
            <p className="text-sm font-medium text-slate-800">Not registered for bus transport</p>
            <p className="mt-1 text-xs text-slate-500">
              Pick a bus and the student&apos;s stop. Morning pickup and evening drop use that stop;
              the school is fixed.
            </p>
          </div>
          <Button onClick={() => setMode("register")}>Register for bus</Button>
        </div>
      )}

      {history.length > 0 && (
        <div className="mt-6 border-t border-slate-100 pt-4">
          <p className="mb-2 text-sm font-medium text-slate-700">Transport history</p>
          <ul className="space-y-2 text-sm text-slate-600">
            {history.map((record) => {
              const bus = typeof record.busId !== "string" ? record.busId : null;
              return (
                <li
                  key={record._id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2"
                >
                  <span className="font-medium text-slate-800">
                    {bus?.busNumber}
                    {record.pickupStop ? ` · ${record.pickupStop}` : ""}
                  </span>
                  <span className="text-xs text-slate-500">
                    ₹{record.monthlyTransportFee.toLocaleString("en-IN")}/mo ·{" "}
                    {new Date(record.effectiveFrom).toLocaleDateString("en-IN")}
                    {record.effectiveTo
                      ? ` – ${new Date(record.effectiveTo).toLocaleDateString("en-IN")}`
                      : record.status === "active"
                        ? " (current)"
                        : ""}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Modal>
  );
};
