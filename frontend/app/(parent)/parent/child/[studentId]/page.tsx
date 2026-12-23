"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useState, type JSX } from "react";
import { ArrowLeft, Bus, Navigation } from "lucide-react";

import { useAcademicYear } from "@/hooks/useAcademicYear";
import { ChildAttendance } from "@/components/parent/ChildAttendance";
import { ReceiptDownload } from "@/components/payments/ReceiptDownload";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useToast } from "@/components/ui/Toast";
import { useOrgTheme } from "@/hooks/useOrgTheme";
import { useRazorpay, type RazorpayResponse } from "@/hooks/useRazorpay";
import { api } from "@/lib/api";
import type { ChildMarksResponse } from "@/types/marks";
import { getUser } from "@/lib/auth";
import {
  createPaymentOrder,
  createSchoolPaymentIntent,
  verifyPayment
} from "@/lib/payments";
import { cn, formatINR } from "@/lib/utils";
import type { Student } from "@/types";
import type { StudentFeeLedgerView } from "@/types/schoolFees";

interface DueItem {
  feeHeadName: string;
  periodLabel: string;
  displayLabel: string;
  amountDue: number;
  balance: number;
  dueDate?: string;
  status: string;
}

type Tab = "dues" | "history" | "attendance" | "marks" | "transport";
const TABS: readonly Tab[] = ["dues", "history", "attendance", "marks", "transport"];

const statusLabel = (status: string): string => {
  switch (status) {
    case "paid":
      return "Paid";
    case "partial":
      return "Partial";
    case "overdue":
      return "Overdue";
    default:
      return "Due";
  }
};

const ChildFeesPage = (): JSX.Element => {
  const orgAcademicYear = useAcademicYear();
  const params = useParams<{ studentId: string }>();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const { isLoaded, openCheckout } = useRazorpay();
  const { displayLabel, brandColor } = useOrgTheme();
  // ?tab=attendance opens a tab directly (used by absence alerts).
  const requestedTab = useSearchParams().get("tab");
  const [tab, setTab] = useState<Tab>(
    TABS.includes(requestedTab as Tab) ? (requestedTab as Tab) : "dues"
  );
  const [payingKey, setPayingKey] = useState<string | null>(null);
  const [lastReceipt, setLastReceipt] = useState<string | null>(null);

  const childrenQuery = useQuery({
    queryKey: ["parent-children"],
    queryFn: async () =>
      (await api.get<{ data: Student[] }>("/api/parent/children")).data.data
  });

  const child = (childrenQuery.data ?? []).find((c) => c._id === params.studentId);
  const academicYear = child?.academicYear || orgAcademicYear;

  const ledgerQuery = useQuery({
    queryKey: ["parent-child-ledger", params.studentId, academicYear],
    queryFn: async () =>
      (
        await api.get<{ data: StudentFeeLedgerView }>(
          `/api/parent/children/${params.studentId}/fees`,
          { params: { academicYear } }
        )
      ).data.data,
    enabled: !!params.studentId
  });

  const paymentsQuery = useQuery({
    queryKey: ["parent-child-payments", params.studentId, academicYear],
    queryFn: async () =>
      (
        await api.get<{ data: StudentFeeLedgerView["paymentHistory"] }>(
          `/api/parent/children/${params.studentId}/payments`,
          { params: { academicYear } }
        )
      ).data.data,
    enabled: tab === "history"
  });

  const transportFeesQuery = useQuery({
    queryKey: ["parent-child-transport-fees", params.studentId, academicYear],
    queryFn: async () =>
      (
        await api.get<{
          data: {
            busNumber?: string;
            routeName?: string;
            monthlyTransportFee?: number | null;
            dues: Array<{ _id: string; month: string; balance: number; status: string }>;
          };
        }>(
          `/api/parent/children/${params.studentId}/transport-fees?academicYear=${encodeURIComponent(academicYear)}`
        )
      ).data.data,
    enabled: Boolean(params.studentId)
  });

  const marksQuery = useQuery({
    queryKey: ["parent-child-marks", params.studentId, academicYear],
    queryFn: async () =>
      (
        await api.get<{ data: ChildMarksResponse }>(
          `/api/parent/children/${params.studentId}/marks?academicYear=${encodeURIComponent(academicYear)}`
        )
      ).data.data,
    enabled: tab === "marks"
  });

  const ledger = ledgerQuery.data;
  const transport = child?.transport ?? null;
  const user = getUser();

  const dues: DueItem[] =
    ledger?.feeHeads.flatMap((h) =>
      h.periods
        .filter((p) => p.balance > 0)
        .map((p) => ({
          feeHeadName: h.feeHeadName,
          periodLabel: p.periodLabel,
          displayLabel: p.displayLabel,
          amountDue: p.amountDue,
          balance: p.balance,
          dueDate: p.dueDate,
          status: p.status
        }))
    ) ?? [];

  const combinedDue =
    dues.length === 0
      ? null
      : {
          totalBalance: dues.reduce((sum, d) => sum + d.balance, 0),
          status: dues.some((d) => d.status === "overdue")
            ? "overdue"
            : dues.some((d) => d.status === "partial")
              ? "partial"
              : "pending",
          earliestDueDate: dues
            .map((d) => d.dueDate)
            .filter((d): d is string => Boolean(d))
            .sort()[0],
          items: dues
        };

  const handlePayNow = async (items: DueItem[]): Promise<void> => {
    if (items.length === 0) return;
    const key = "combined-school-fee";
    setPayingKey(key);
    setLastReceipt(null);
    try {
      const intent = await createSchoolPaymentIntent(
        params.studentId,
        academicYear,
        items.map((item) => ({
          feeHeadName: item.feeHeadName,
          periodLabel: item.periodLabel,
          amountPaid: item.balance
        })),
        { parent: true }
      );

      if (!isLoaded) {
        showToast("error", "Payment system is still loading. Please try again.");
        return;
      }

      const order = await createPaymentOrder("school", intent.feePaymentId, intent.amount);

      openCheckout({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        order_id: order.orderId,
        name: displayLabel,
        description: intent.description,
        theme: { color: brandColor },
        prefill: {
          name: user?.name,
          email: user?.email,
          contact: ledger?.student.parentPhone || user?.phone
        },
        handler: async (response: RazorpayResponse) => {
          try {
            const verified = await verifyPayment({
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
              feeType: "school",
              feePaymentId: intent.feePaymentId
            });
            setLastReceipt(verified.receiptNumber);
            showToast("success", "Payment successful!");
            queryClient.invalidateQueries({ queryKey: ["parent-child-ledger"] });
            queryClient.invalidateQueries({ queryKey: ["parent-child-payments"] });
            queryClient.invalidateQueries({ queryKey: ["parent-child-fees"] });
            queryClient.invalidateQueries({ queryKey: ["parent-all-payments"] });
          } catch {
            showToast("error", "Payment verification failed, contact school");
          }
        },
        modal: {
          ondismiss: () => setPayingKey(null)
        }
      });
    } catch {
      showToast("error", "Could not initiate payment, please try again");
    } finally {
      setPayingKey(null);
    }
  };

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: "dues", label: "Dues" },
    { id: "history", label: "History" },
    { id: "attendance", label: "Attendance" },
    { id: "marks", label: "Marks" },
    { id: "transport", label: "Bus" }
  ];

  return (
    <div>
      <div className="mb-5 pt-3">
        <Link
          href="/parent/dashboard"
          aria-label="Go back"
          className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#F4F5F6] text-[#141414] transition hover:bg-[#EBECEE]"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <p className="text-sm text-[#A1A1AA]">Grade {ledger?.student.grade ?? child?.grade ?? "—"}</p>
        <h1 className="mt-1 text-[30px] font-extrabold leading-tight tracking-tight text-[#141414]">
          {ledger?.student.name ?? child?.name ?? "Student"}
        </h1>
      </div>

      <div className="rounded-[20px] bg-[#F4F5F6] p-5">
        <p className="text-[13px] text-[#A1A1AA]">Outstanding balance</p>
        <p className="mt-1 text-3xl font-extrabold tracking-tight text-rose-600">
          {formatINR(ledger?.summary.outstandingBalance ?? 0)}
        </p>
        <div className="mt-3 flex flex-wrap gap-4 text-xs text-[#71717A]">
          <span>Paid {formatINR(ledger?.summary.totalPaid ?? 0)}</span>
          <span>Overdue {formatINR(ledger?.summary.overdueAmount ?? 0)}</span>
        </div>
      </div>

      {lastReceipt && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
          <span className="text-sm font-medium text-emerald-800">Payment successful!</span>
          <Link
            href={`/parent/receipt/${lastReceipt}`}
            className="text-sm font-semibold text-emerald-700 underline"
          >
            View receipt {lastReceipt}
          </Link>
          <ReceiptDownload feeType="school" receiptNumber={lastReceipt} />
        </div>
      )}

      <div className="mt-5 mb-4 flex gap-2 overflow-x-auto">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            className={cn(
              "rounded-full px-4 py-2.5 text-sm font-bold transition",
              tab === t.id
                ? "bg-[#141414] text-white"
                : "bg-[#F4F5F6] text-[#52525B] hover:text-[#141414]"
            )}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "dues" ? (
        <div className="space-y-3">
          {!combinedDue ? (
            <Card className="rounded-2xl">
              <p className="text-sm text-gray-500">No outstanding dues. You&apos;re all clear.</p>
            </Card>
          ) : (
            <Card className="rounded-2xl p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-base font-bold text-gray-900">School Fee</p>
                  <p className="mt-0.5 text-sm text-gray-500">
                    {academicYear}
                    {combinedDue.earliestDueDate
                      ? ` · Due ${new Date(combinedDue.earliestDueDate).toLocaleDateString("en-IN")}`
                      : ""}
                  </p>
                </div>
                <Badge
                  status={
                    combinedDue.status === "overdue"
                      ? "overdue"
                      : combinedDue.status === "partial"
                        ? "partial"
                        : "pending"
                  }
                >
                  {statusLabel(combinedDue.status)}
                </Badge>
              </div>

              <ul className="mt-4 divide-y divide-gray-100 rounded-xl border border-gray-100 bg-gray-50/70 px-3">
                {combinedDue.items.map((item) => (
                  <li
                    key={`${item.feeHeadName}-${item.periodLabel}`}
                    className="flex items-center justify-between gap-3 py-2.5 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-gray-900">{item.feeHeadName}</p>
                      <p className="truncate text-xs text-gray-500">{item.displayLabel}</p>
                    </div>
                    <p className="shrink-0 font-semibold text-gray-900">
                      {formatINR(item.balance)}
                    </p>
                  </li>
                ))}
              </ul>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xl font-extrabold text-gray-900">
                  {formatINR(combinedDue.totalBalance)}
                </p>
                <Button
                  disabled={payingKey === "combined-school-fee"}
                  onClick={() => void handlePayNow(combinedDue.items)}
                >
                  {payingKey === "combined-school-fee" ? "…" : "Pay now"}
                </Button>
              </div>
            </Card>
          )}

          {(transportFeesQuery.data?.dues.length ?? 0) > 0 ||
          (transport?.monthlyTransportFee ?? 0) > 0 ? (
            <Card className="rounded-2xl p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-base font-bold text-gray-900">Transport Fee</p>
                  <p className="mt-0.5 text-sm text-gray-500">
                    {transport?.busNumber ? `Bus ${transport.busNumber}` : "School Bus"}
                    {transport?.routeName ? ` · ${transport.routeName}` : ""}
                  </p>
                </div>
                <Badge
                  status={
                    (transportFeesQuery.data?.dues ?? []).some((d) => d.status === "overdue")
                      ? "overdue"
                      : "pending"
                  }
                >
                  {(transportFeesQuery.data?.dues.length ?? 0) > 0 ? "Due" : "Monthly"}
                </Badge>
              </div>

              {(transportFeesQuery.data?.dues.length ?? 0) > 0 ? (
                <ul className="mt-4 divide-y divide-gray-100 rounded-xl border border-gray-100 bg-gray-50/70 px-3">
                  {(transportFeesQuery.data?.dues ?? []).map((d) => (
                    <li
                      key={d._id}
                      className="flex items-center justify-between gap-3 py-2.5 text-sm"
                    >
                      <span className="font-medium text-gray-900">{d.month}</span>
                      <span className="font-semibold text-gray-900">{formatINR(d.balance)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}

              <div className="mt-4 flex items-center justify-between">
                <p className="text-xl font-extrabold text-gray-900">
                  {(transportFeesQuery.data?.dues.length ?? 0) > 0
                    ? formatINR(
                        (transportFeesQuery.data?.dues ?? []).reduce((s, d) => s + d.balance, 0)
                      )
                    : `${formatINR(transport?.monthlyTransportFee ?? 0)} / mo`}
                </p>
              </div>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === "history" ? (
        <Card className="rounded-2xl p-0" flush>
          {(paymentsQuery.data ?? []).length === 0 ? (
            <p className="p-5 text-sm text-gray-500">No payments yet.</p>
          ) : (
            <ul className="divide-y text-sm">
              {(paymentsQuery.data ?? []).map((p) => (
                <li key={p._id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                  <div>
                    <p className="font-bold text-gray-900">{p.receiptNumber}</p>
                    <p className="text-gray-500">
                      {new Date(p.paymentDate).toLocaleDateString("en-IN")} · {p.paymentMode}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-extrabold text-emerald-600">
                      {formatINR(p.totalAmountPaid)}
                    </p>
                    <Link
                      href={`/parent/receipt/${p.receiptNumber}`}
                      className="text-primary hover:underline"
                    >
                      View Receipt
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}

      {tab === "attendance" ? <ChildAttendance studentId={params.studentId} /> : null}

      {tab === "marks" ? (
        <div className="space-y-4">
          {marksQuery.isLoading ? (
            <Card className="rounded-2xl">
              <p className="text-sm text-gray-500">Loading marks…</p>
            </Card>
          ) : !marksQuery.data || marksQuery.data.exams.length === 0 ? (
            <Card className="rounded-2xl">
              <p className="text-sm text-gray-500">No published exam results yet.</p>
            </Card>
          ) : (
            marksQuery.data.exams.map((exam) => (
              <Card key={exam.examId} className="rounded-2xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-base font-bold text-gray-900">{exam.examName}</p>
                    <p className="text-xs text-gray-500">
                      {exam.examType}
                      {exam.term ? ` · ${exam.term}` : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-lg font-extrabold text-gray-900">
                      {exam.totalObtained} / {exam.totalMax} ({exam.percentage}%)
                    </p>
                    <p className="text-xs font-semibold text-gray-500">
                      Grade {exam.overallGrade}
                    </p>
                  </div>
                </div>
                <ul className="mt-4 divide-y divide-gray-100 rounded-xl border border-gray-100 bg-gray-50/70 px-3 text-sm">
                  {exam.subjects.map((s) => (
                    <li
                      key={s.subject}
                      className="flex items-center justify-between gap-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-gray-900">{s.subject}</p>
                        {s.remarks ? (
                          <p className="truncate text-xs text-gray-500">{s.remarks}</p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-semibold text-gray-900">
                          {s.attendanceStatus === "absent"
                            ? "Absent"
                            : s.attendanceStatus === "exempt"
                              ? "Exempt"
                              : `${s.marksObtained}/${s.maxMarks}`}
                        </span>
                        <span className="rounded-md bg-white px-2 py-0.5 text-xs font-bold text-gray-700 ring-1 ring-gray-200">
                          {s.gradeLetter || "—"}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            ))
          )}
        </div>
      ) : null}

      {tab === "transport" ? (
        <Card className="rounded-2xl p-5">
          {transport?.busNumber ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Bus className="h-5 w-5 text-primary" />
                <p className="text-lg font-extrabold text-gray-900">Bus {transport.busNumber}</p>
              </div>
              <div className="grid gap-2 text-sm sm:grid-cols-2">
                <div>
                  <p className="text-gray-500">Route</p>
                  <p className="font-semibold text-gray-900">{transport.routeName || "—"}</p>
                </div>
                <div>
                  <p className="text-gray-500">Pickup</p>
                  <p className="font-semibold text-gray-900">{transport.pickupStop || "—"}</p>
                </div>
                <div>
                  <p className="text-gray-500">Drop</p>
                  <p className="font-semibold text-gray-900">{transport.dropStop || "—"}</p>
                </div>
                <div>
                  <p className="text-gray-500">Monthly fee</p>
                  <p className="font-semibold text-gray-900">
                    {formatINR(transport.monthlyTransportFee ?? 0)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 border-t border-gray-100 pt-3">
                <Navigation className="h-4 w-4 text-gray-400" />
                <span className="flex-1 text-sm text-gray-500">
                  Live GPS tracking will appear here when enabled by your school.
                </span>
                <Badge status="pending">Coming soon</Badge>
              </div>
            </div>
          ) : (
            <p className="text-sm text-gray-500">No bus assigned for this child.</p>
          )}
        </Card>
      ) : null}
    </div>
  );
};

export default ChildFeesPage;
