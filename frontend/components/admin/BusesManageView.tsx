"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AxiosError } from "axios";
import { ArrowRight, MapPin, Plus, Trash2 } from "lucide-react";
import { useEffect, useState, type JSX, type ReactNode } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { z } from "zod";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { TableSkeleton } from "@/components/ui/TableSkeleton";
import { useToast } from "@/components/ui/Toast";
import { useFeatureEnabled } from "@/hooks/useOrgFeatures";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { Bus, BusTracker, BusTrackerStatus, StudentTransportRecord } from "@/types";

const fieldClass =
  "box-border h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm leading-normal text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-primary focus:ring-2 focus:ring-primary/20";

const Field = ({
  label,
  htmlFor,
  hint,
  error,
  optional,
  children
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  optional?: boolean;
  children: ReactNode;
}): JSX.Element => (
  <div className="grid grid-rows-[auto_auto_1.25rem] items-start gap-1.5">
    <label
      htmlFor={htmlFor}
      className="flex min-h-5 items-center text-sm font-medium leading-5 text-slate-700"
    >
      {label}
      {optional ? (
        <span className="ml-1 font-normal text-slate-400">(optional)</span>
      ) : (
        <span className="ml-0.5 text-rose-500">*</span>
      )}
    </label>
    <div className="min-h-10">{children}</div>
    <div className="min-h-5">
      {error ? (
        <p className="text-xs leading-5 text-rose-500">{error}</p>
      ) : hint ? (
        <p className="text-xs leading-5 text-slate-500">{hint}</p>
      ) : null}
    </div>
  </div>
);

const Section = ({
  title,
  description,
  children
}: {
  title: string;
  description?: string;
  children: ReactNode;
}): JSX.Element => (
  <section className="grid gap-3 border-b border-slate-100 pb-5 last:border-b-0 last:pb-0">
    <div>
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      {description ? <p className="mt-0.5 text-xs text-slate-500">{description}</p> : null}
    </div>
    {children}
  </section>
);

/** Mirrors the API rule: 3-64 chars of letters, digits and . _ : - */
const TRACKER_ID_PATTERN = /^[A-Za-z0-9._:-]{3,64}$/;

const stopSchema = z.object({
  name: z.string().trim().min(1, "Stop name is required").max(100),
  fareFromSource: z.coerce.number().min(0, "Fare must be ≥ 0")
});

const DEFAULT_SOURCE = "School";
const DEFAULT_STOP = { name: "", fareFromSource: 1500 };

const busSchema = z
  .object({
    busNumber: z.string().min(1, "Bus number is required"),
    routeSource: z.string().trim().min(1, "Source is required").max(100),
    routeDestination: z.string().trim().max(100).optional(),
    routeNumber: z.string().trim().max(20, "At most 20 characters").optional(),
    driverName: z.string().min(1, "Driver name is required"),
    driverPhone: z.string().min(10, "Enter a valid phone"),
    capacity: z.coerce.number().min(1),
    status: z.enum(["active", "inactive"]),
    stops: z.array(stopSchema).min(1, "Add at least one stop").max(50, "At most 50 stops"),
    trackerId: z
      .string()
      .trim()
      .refine((value) => value === "" || TRACKER_ID_PATTERN.test(value), {
        message: "Use 3-64 letters, digits, dots, dashes, colons or underscores"
      })
      .optional()
  })
  .superRefine((values, ctx) => {
    const lastStop = values.stops[values.stops.length - 1]?.name?.trim();
    if (!lastStop) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Last stop becomes the destination — enter a stop name",
        path: ["stops", values.stops.length - 1, "name"]
      });
    }
  });

type BusForm = z.infer<typeof busSchema>;

const emptyFormValues = (): BusForm => ({
  busNumber: "",
  routeSource: DEFAULT_SOURCE,
  routeDestination: "",
  routeNumber: "",
  driverName: "",
  driverPhone: "",
  capacity: 40,
  status: "active",
  stops: [{ ...DEFAULT_STOP }],
  trackerId: ""
});

const composeRouteName = (source: string, destination: string): string =>
  `${source.trim()} – ${destination.trim()}`;

interface ApiErrorBody {
  message?: string;
  errors?: Array<{ message?: string }>;
}

const extractErrorMessage = (error: unknown, fallback: string): string => {
  const body = (error as AxiosError<ApiErrorBody>).response?.data;
  return body?.errors?.[0]?.message ?? body?.message ?? fallback;
};

const TRACKER_LABELS: Record<BusTrackerStatus, { label: string; className: string }> = {
  none: { label: "No tracker", className: "bg-gray-100 text-gray-500" },
  pending: { label: "Pending", className: "bg-yellow-100 text-yellow-700" },
  synced: { label: "Registered", className: "bg-green-100 text-green-700" },
  failed: { label: "Sync failed", className: "bg-red-100 text-red-700" },
  disabled: { label: "Disabled", className: "bg-gray-100 text-gray-500" }
};

const TrackerBadge = ({ tracker }: { tracker?: BusTracker }): JSX.Element => {
  const status = tracker?.status ?? "none";
  const { label, className } = TRACKER_LABELS[status];
  return (
    <div className="flex flex-col gap-0.5">
      <Badge className={cn("w-fit", className)} title={tracker?.error ?? undefined}>
        {label}
      </Badge>
      {tracker?.trackerId && (
        <span className="font-mono text-xs text-slate-500">{tracker.trackerId}</span>
      )}
    </div>
  );
};

const formatRouteLabel = (bus: Bus): string => {
  if (bus.routeSource && bus.routeDestination) {
    return `${bus.routeSource} → ${bus.routeDestination}`;
  }
  return bus.routeName;
};

export const BusesManageView = (): JSX.Element => {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const gpsEnabled = useFeatureEnabled("gpsTracking");
  const [open, setOpen] = useState(false);
  const [editingBus, setEditingBus] = useState<Bus | null>(null);
  const [viewBus, setViewBus] = useState<Bus | null>(null);

  const busStudentsQuery = useQuery({
    queryKey: ["bus-students", viewBus?._id],
    enabled: !!viewBus,
    queryFn: async () =>
      (
        await api.get<{ data: StudentTransportRecord[] }>(
          `/api/transport/bus/${viewBus!._id}/students`
        )
      ).data.data
  });

  const form = useForm<BusForm>({
    resolver: zodResolver(busSchema),
    defaultValues: emptyFormValues()
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "stops"
  });

  const routeSource = form.watch("routeSource");
  const watchedStops = form.watch("stops");
  const lastStopName = (watchedStops?.[watchedStops.length - 1]?.name ?? "").trim();
  const routeDestination = lastStopName;

  useEffect(() => {
    form.setValue("routeDestination", lastStopName, { shouldValidate: false, shouldDirty: true });
  }, [form, lastStopName]);

  const busesQuery = useQuery({
    queryKey: ["buses"],
    queryFn: async () => (await api.get<{ data: Bus[] }>("/api/buses")).data.data
  });

  const mutation = useMutation({
    mutationFn: async (payload: BusForm) => {
      const { trackerId, stops, ...rest } = payload;
      const destination =
        stops[stops.length - 1]?.name.trim() || payload.routeDestination?.trim() || "";
      const routeName = composeRouteName(payload.routeSource, destination);
      const busFields = {
        ...rest,
        routeDestination: destination,
        routeName,
        stops: stops.map((stop, index) => ({
          name: stop.name.trim(),
          order: index + 1,
          fareFromSource: Number(stop.fareFromSource)
        }))
      };
      const body = gpsEnabled ? { ...busFields, trackerId: trackerId ?? "" } : busFields;
      if (editingBus) {
        return api.put<{ data: Bus }>(`/api/buses/${editingBus._id}`, body);
      }
      return api.post<{ data: Bus }>("/api/buses", body);
    },
    onSuccess: (response) => {
      setOpen(false);
      setEditingBus(null);
      form.reset(emptyFormValues());
      queryClient.invalidateQueries({ queryKey: ["buses"] });
      queryClient.invalidateQueries({ queryKey: ["buses-compact"] });
      queryClient.invalidateQueries({ queryKey: ["live-buses"] });

      const tracker = response.data.data?.tracker;
      if (tracker?.status === "failed") {
        showToast(
          "info",
          "Bus saved, but the GPS tracker could not be registered yet. Use Retry in the list."
        );
        return;
      }
      showToast("success", "Bus saved");
    },
    onError: (error) => showToast("error", extractErrorMessage(error, "Failed to save bus"))
  });

  const retryMutation = useMutation({
    mutationFn: async (busId: string) =>
      api.post<{ data: { tracker: BusTracker } }>(`/api/buses/${busId}/tracker/sync`),
    onSuccess: (response) => {
      queryClient.invalidateQueries({ queryKey: ["buses"] });
      const status = response.data.data.tracker.status;
      showToast(
        status === "synced" ? "success" : "error",
        status === "synced" ? "Tracker registered" : "Tracker sync failed again"
      );
    },
    onError: (error) => showToast("error", extractErrorMessage(error, "Could not retry sync"))
  });

  const openCreate = (): void => {
    setEditingBus(null);
    form.reset(emptyFormValues());
    setOpen(true);
  };

  const openEdit = (bus: Bus): void => {
    setEditingBus(bus);
    let source = bus.routeSource?.trim() || DEFAULT_SOURCE;
    let destination = bus.routeDestination ?? "";
    if ((!bus.routeSource || !bus.routeDestination) && bus.routeName) {
      const parts = bus.routeName.split(/\s*[–—-]\s*/);
      if (parts.length >= 2) {
        if (!bus.routeSource) source = parts[0]?.trim() || DEFAULT_SOURCE;
        if (!bus.routeDestination) destination = parts.slice(1).join(" - ").trim();
      }
    }
    const existingStops = (bus.stops ?? [])
      .slice()
      .sort((a, b) => a.order - b.order)
      .map((stop) => ({
        name: stop.name,
        fareFromSource: stop.fareFromSource
      }));
    const stops =
      existingStops.length > 0
        ? existingStops
        : [{ name: destination || "", fareFromSource: 1500 }];
    form.reset({
      busNumber: bus.busNumber,
      routeSource: source || DEFAULT_SOURCE,
      routeDestination: stops[stops.length - 1]?.name ?? destination,
      routeNumber: bus.routeNumber ?? "",
      driverName: bus.driverName,
      driverPhone: bus.driverPhone,
      capacity: bus.capacity,
      status: bus.status,
      stops,
      trackerId: bus.tracker?.trackerId ?? ""
    });
    setOpen(true);
  };

  const removeStop = (index: number): void => {
    if (fields.length <= 1) {
      showToast("info", "At least one stop is required — it is the route destination");
      return;
    }
    remove(index);
  };

  return (
    <>
      <div className="mb-3 flex justify-end">
        <Button onClick={openCreate}>Add Bus</Button>
      </div>
      <Card>
        {busesQuery.isLoading ? (
          <TableSkeleton />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-[820px] w-full text-sm">
              <thead className="text-left text-slate-500">
                <tr>
                  <th>Bus Number</th>
                  <th>Route no.</th>
                  <th>Route</th>
                  <th>Stops</th>
                  <th>Driver</th>
                  <th>Capacity</th>
                  <th>Student Count</th>
                  <th>Status</th>
                  {gpsEnabled && <th>GPS tracker</th>}
                  <th />
                </tr>
              </thead>
              <tbody>
                {(busesQuery.data ?? []).map((bus) => (
                  <tr key={bus._id} className="border-t border-slate-100">
                    <td className="py-2">{bus.busNumber}</td>
                    <td className="font-semibold">{bus.routeNumber || "—"}</td>
                    <td>{formatRouteLabel(bus)}</td>
                    <td>{bus.stops?.length ?? 0}</td>
                    <td>{bus.driverName}</td>
                    <td>{bus.capacity}</td>
                    <td>{bus.activeStudentCount ?? 0}</td>
                    <td className="capitalize">{bus.status}</td>
                    {gpsEnabled && (
                      <td>
                        <TrackerBadge tracker={bus.tracker} />
                      </td>
                    )}
                    <td className="space-x-2">
                      <Button variant="secondary" onClick={() => setViewBus(bus)}>
                        View Students
                      </Button>
                      {gpsEnabled &&
                        (bus.tracker?.status === "failed" || bus.tracker?.status === "pending") && (
                          <Button
                            variant="secondary"
                            disabled={retryMutation.isPending}
                            onClick={() => retryMutation.mutate(bus._id)}
                          >
                            Retry sync
                          </Button>
                        )}
                      <Button variant="secondary" onClick={() => openEdit(bus)}>
                        Edit
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        isOpen={!!viewBus}
        onClose={() => setViewBus(null)}
        title={viewBus ? `Students on ${viewBus.busNumber}` : "Bus students"}
      >
        {busStudentsQuery.isLoading ? (
          <TableSkeleton rows={4} />
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-slate-500">
              <tr>
                <th>Name</th>
                <th>Grade</th>
                <th>Pickup Stop</th>
                <th>Monthly Fee</th>
                <th>Since</th>
              </tr>
            </thead>
            <tbody>
              {(busStudentsQuery.data ?? []).map((record) => {
                const student = typeof record.studentId === "string" ? null : record.studentId;
                return (
                  <tr key={record._id} className="border-t border-slate-100">
                    <td className="py-2">{student?.name ?? "—"}</td>
                    <td>{student?.grade ?? "—"}</td>
                    <td>{record.pickupStop ?? "—"}</td>
                    <td>₹{record.monthlyTransportFee.toLocaleString("en-IN")}</td>
                    <td>{new Date(record.effectiveFrom).toLocaleDateString("en-IN")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Modal>

      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title={editingBus ? "Edit Bus" : "Add Bus"}
        size="xl"
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="bus-form" disabled={mutation.isPending}>
              {mutation.isPending ? "Saving…" : editingBus ? "Save changes" : "Save bus"}
            </Button>
          </>
        }
      >
        <form
          id="bus-form"
          className="grid gap-6 lg:grid-cols-2"
          onSubmit={form.handleSubmit((v) => mutation.mutate(v))}
        >
          <div className="grid gap-5">
            <Section title="Vehicle" description="Identify the bus and how it appears in the system.">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label="Bus number"
                  htmlFor="busNumber"
                  error={form.formState.errors.busNumber?.message}
                >
                  <input
                    id="busNumber"
                    placeholder="e.g. BUS-12"
                    {...form.register("busNumber")}
                    className={fieldClass}
                  />
                </Field>
                <Field
                  label="Route number"
                  htmlFor="routeNumber"
                  optional
                  hint="Shown on the live map and to parents."
                  error={form.formState.errors.routeNumber?.message}
                >
                  <input
                    id="routeNumber"
                    placeholder="e.g. R5"
                    autoComplete="off"
                    {...form.register("routeNumber")}
                    className={fieldClass}
                  />
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label="Seat capacity"
                  htmlFor="capacity"
                  error={form.formState.errors.capacity?.message}
                >
                  <input
                    id="capacity"
                    type="number"
                    min={1}
                    {...form.register("capacity")}
                    className={fieldClass}
                  />
                </Field>
                <Field label="Status" htmlFor="status">
                  <select id="status" {...form.register("status")} className={fieldClass}>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </Field>
              </div>
            </Section>

            <Section
              title="Route"
              description="Source defaults to School. Destination is always the last stop on the right."
            >
              <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-start">
                <Field
                  label="Source"
                  htmlFor="routeSource"
                  hint="Defaults to School"
                  error={form.formState.errors.routeSource?.message}
                >
                  <input
                    id="routeSource"
                    placeholder="School"
                    {...form.register("routeSource")}
                    className={fieldClass}
                  />
                </Field>
                <div className="hidden h-10 items-center justify-center sm:mt-[1.625rem] sm:flex">
                  <ArrowRight className="h-5 w-5 text-slate-300" aria-hidden />
                </div>
                <Field
                  label="Destination"
                  htmlFor="routeDestination"
                  hint="Auto-filled from the last stop"
                >
                  <input
                    id="routeDestination"
                    value={routeDestination || ""}
                    readOnly
                    placeholder="Last stop name"
                    className={cn(fieldClass, "bg-slate-50 text-slate-600")}
                  />
                </Field>
              </div>
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2.5 text-sm text-slate-700">
                <MapPin className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                <span className="font-medium">{routeSource.trim() || DEFAULT_SOURCE}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden />
                <span className="font-medium text-slate-500">
                  {routeDestination || "Last stop (add name on the right)"}
                </span>
              </div>
            </Section>

            <Section title="Driver" description="Contact details for this vehicle’s driver.">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label="Driver name"
                  htmlFor="driverName"
                  error={form.formState.errors.driverName?.message}
                >
                  <input
                    id="driverName"
                    placeholder="Full name"
                    {...form.register("driverName")}
                    className={fieldClass}
                  />
                </Field>
                <Field
                  label="Driver phone"
                  htmlFor="driverPhone"
                  error={form.formState.errors.driverPhone?.message}
                >
                  <input
                    id="driverPhone"
                    placeholder="10-digit mobile"
                    {...form.register("driverPhone")}
                    className={fieldClass}
                  />
                </Field>
              </div>
            </Section>

            {gpsEnabled && (
              <Section title="GPS tracker" description="Optional device for live parent tracking.">
                <Field
                  label="Tracker ID"
                  htmlFor="trackerId"
                  optional
                  hint="IMEI or device ID. Leave empty to remove a linked tracker."
                  error={form.formState.errors.trackerId?.message}
                >
                  <input
                    id="trackerId"
                    placeholder="e.g. 356938035643809"
                    autoComplete="off"
                    {...form.register("trackerId")}
                    className={cn(fieldClass, "font-mono")}
                  />
                </Field>
              </Section>
            )}
          </div>

          <Section
            title="Stops & fares"
            description="Last stop is the destination. Fare is monthly fee from School (source) to that stop."
          >
            <div className="overflow-hidden rounded-xl border border-slate-200">
              <div className="divide-y divide-slate-100">
                <div className="grid grid-cols-[2.5rem_1fr_8.5rem_2.75rem] gap-2 bg-slate-50 px-3 py-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                  <span>#</span>
                  <span>Stop name</span>
                  <span>Fare (₹)</span>
                  <span className="sr-only">Remove</span>
                </div>
                {fields.map((field, index) => {
                  const isLast = index === fields.length - 1;
                  return (
                    <div
                      key={field.id}
                      className={cn(
                        "grid grid-cols-[2.5rem_1fr_8.5rem_2.75rem] items-start gap-2 px-3 py-2.5",
                        isLast && "bg-primary/5"
                      )}
                    >
                      <div className="pt-2.5 text-center text-xs font-semibold text-slate-500">
                        {index + 1}
                      </div>
                      <div>
                        <input
                          placeholder={isLast ? "Destination stop name" : "e.g. Forum Mall"}
                          {...form.register(`stops.${index}.name`)}
                          className={fieldClass}
                        />
                        {isLast && (
                          <p className="mt-1 text-xs font-medium text-primary">Destination</p>
                        )}
                        {form.formState.errors.stops?.[index]?.name && (
                          <p className="mt-1 text-xs text-rose-500">
                            {form.formState.errors.stops[index]?.name?.message}
                          </p>
                        )}
                      </div>
                      <div>
                        <div className="relative">
                          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">
                            ₹
                          </span>
                          <input
                            type="number"
                            min={0}
                            placeholder="1500"
                            {...form.register(`stops.${index}.fareFromSource`)}
                            className={cn(fieldClass, "pl-7")}
                          />
                        </div>
                        {form.formState.errors.stops?.[index]?.fareFromSource && (
                          <p className="mt-1 text-xs text-rose-500">
                            {form.formState.errors.stops[index]?.fareFromSource?.message}
                          </p>
                        )}
                      </div>
                      <div className="flex justify-center pt-0.5">
                        <button
                          type="button"
                          onClick={() => removeStop(index)}
                          disabled={fields.length <= 1}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
                          aria-label={`Remove stop ${index + 1}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
                <div className="bg-slate-50/80 px-3 py-2.5">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => append({ ...DEFAULT_STOP })}
                  >
                    <Plus className="mr-1.5 h-4 w-4" aria-hidden />
                    Add another stop
                  </Button>
                </div>
              </div>
            </div>
          </Section>
        </form>
      </Modal>
    </>
  );
};
