import { api } from "@/lib/api";
import type {
  EmploymentType,
  Gender,
  StaffAddress,
  StaffDocumentCategory,
  StaffHistoryEntry
} from "@/types/staff";

/** Labels and helpers shared by the admin staff profile and the staff member's My Profile. */

export const GENDER_LABELS: Record<Gender, string> = {
  female: "Female",
  male: "Male",
  other: "Other"
};

export const EMPLOYMENT_TYPE_LABELS: Record<EmploymentType, string> = {
  permanent: "Permanent",
  probation: "On probation",
  contract: "Contract",
  part_time: "Part-time"
};

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;

export const DOCUMENT_CATEGORY_LABELS: Record<StaffDocumentCategory, string> = {
  appointment_letter: "Appointment letter",
  id_proof: "ID proof",
  address_proof: "Address proof",
  qualification: "Qualification certificate",
  experience: "Experience / relieving letter",
  other: "Other"
};

export const INDIAN_STATES = [
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chhattisgarh",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
  "Andaman and Nicobar Islands",
  "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Jammu and Kashmir",
  "Ladakh",
  "Lakshadweep",
  "Puducherry"
];

export const DETAIL_FIELD_LABELS: Record<string, string> = {
  dateOfBirth: "date of birth",
  gender: "gender",
  bloodGroup: "blood group",
  address: "address",
  emergencyContact: "emergency contact",
  qualification: "qualification",
  previousExperienceYears: "experience",
  employmentType: "employment type",
  bankAccountHolder: "account holder",
  bankName: "bank name",
  ifsc: "IFSC",
  bankAccountNumber: "bank account number",
  pan: "PAN",
  uan: "UAN",
  esiNumber: "ESI number"
};

export const formatDay = (value: string | null | undefined): string | null =>
  value
    ? new Date(value).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Kolkata"
      })
    : null;

export const formatDateTime = (value: string): string =>
  new Date(value).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata"
  });

/** Whole years between a date and today. */
export const yearsSince = (value: string | null | undefined): number | null => {
  if (!value) return null;
  const from = new Date(value);
  const now = new Date();
  let years = now.getFullYear() - from.getFullYear();
  const beforeAnniversary =
    now.getMonth() < from.getMonth() ||
    (now.getMonth() === from.getMonth() && now.getDate() < from.getDate());
  if (beforeAnniversary) years -= 1;
  return years >= 0 ? years : null;
};

/** "8 years 3 months" from a joining date; "Joined this month" under a month. */
export const serviceLength = (joiningDate: string | null | undefined): string | null => {
  if (!joiningDate) return null;
  const from = new Date(joiningDate);
  const now = new Date();
  let months = (now.getFullYear() - from.getFullYear()) * 12 + (now.getMonth() - from.getMonth());
  if (now.getDate() < from.getDate()) months -= 1;
  if (months < 0) return null;
  if (months === 0) return "Joined this month";
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const parts = [];
  if (years) parts.push(`${years} year${years === 1 ? "" : "s"}`);
  if (rest) parts.push(`${rest} month${rest === 1 ? "" : "s"}`);
  return parts.join(" ");
};

export const formatAddress = (address: StaffAddress | null | undefined): string | null => {
  if (!address) return null;
  const cityLine = [address.city, address.state].filter(Boolean).join(", ");
  const parts = [address.line1, address.line2, [cityLine, address.pincode].filter(Boolean).join(" - ")];
  const text = parts.filter(Boolean).join(", ");
  return text || null;
};

/** 9876543210 -> 98765 43210 */
export const formatMobile = (phone: string | null | undefined): string | null =>
  phone && /^\d{10}$/.test(phone) ? `${phone.slice(0, 5)} ${phone.slice(5)}` : (phone ?? null);

export const formatFileSize = (bytes: number): string =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

/** One line of the change history, e.g. "Updated PAN and bank account number". */
export const describeHistory = (entry: StaffHistoryEntry): string => {
  const names = entry.fields.map((f) => DETAIL_FIELD_LABELS[f] ?? f);
  const list =
    names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  switch (entry.action) {
    case "details.update":
      return `Updated ${list}`;
    case "sensitive.view":
      return `Viewed the full ${list}`;
    case "document.upload":
      return `Uploaded ${entry.note ?? "a document"}`;
    case "document.delete":
      return `Deleted ${entry.note ?? "a document"}`;
    default:
      return "Changed the record";
  }
};

/**
 * Opens a stored document in a new tab, or saves it. Fetched through the API client so an
 * expired sign-in is refreshed first; the tab is opened before the fetch so it isn't blocked.
 */
export const openStaffDocument = async (url: string, fileName: string, download: boolean): Promise<void> => {
  const tab = download ? null : window.open("", "_blank");
  try {
    const response = await api.get<Blob>(url, { responseType: "blob" });
    const blobUrl = URL.createObjectURL(response.data);
    if (tab) {
      tab.location.href = blobUrl;
    } else {
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
    }
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  } catch (error) {
    tab?.close();
    throw error;
  }
};
