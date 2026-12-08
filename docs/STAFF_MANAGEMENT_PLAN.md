# Staff management and payroll — plan (draft for approval)

Release A is built (branch `feature/staff-profile`); B, C and D are not started. Each release
ends with local tests and a staging check, as before.

## What exists today

- Staff accounts: name, email, phone, employee ID (auto), job title, department, joining date.
- Roles (Teacher, Accountant, Office staff, Transport in-charge, Custom) with permissions.
- Invite and password-reset links, now sent by email (ZeptoMail).
- Teachers: class teacher, subject teacher and substitute assignments; class attendance.

Missing for a school admin: staff attendance, leave, salary, payslips, statutory deductions,
staff documents, and a proper "Staff" area in the menu (today it sits under Settings).

## Proposed releases

### Release A — Staff area and full staff profile (built)

As built: "Staff" menu item (directory at /admin/staff/directory, profile at /admin/staff/<id>);
HR details live in their own `StaffRecord` collection, documents in `StaffDocument` (stored in
the database, PDF/JPG/PNG/WebP up to 5 MB, type checked from the file bytes), and the history in
`StaffAuditLog` (field names only, never values). Bank account, PAN, UAN and ESI are encrypted
with the existing `TOTP_ENCRYPTION_KEY`; if it is missing, saving them is refused with a clear
message. Viewing a full number is logged. Aadhaar is deliberately not stored as a field; upload it
as an ID proof document if needed.

Planned scope:
- A "Staff" section in the admin menu: Staff directory, Staff attendance, Leave, Payroll
  (later items appear as they ship). Staff accounts moves here from Settings.
- Profile additions, admin-only: date of birth, gender, address, emergency contact,
  qualification, experience, employment type (permanent / probation / contract / part-time),
  bank account (name, number, IFSC), PAN, UAN (PF), ESI number.
- Sensitive fields (bank, PAN, UAN, ESI) stored encrypted, shown masked, editable only by
  the org admin, and every change logged (who, when).
- Documents: upload appointment letter, ID proofs, certificates (PDF/image).
- Staff can see (not edit) their own profile details in My Profile.

### Release B — Staff attendance and leave
- Daily staff attendance: admin or office staff mark Present / Absent / Half day / On leave,
  same quick "everyone present, tap the exceptions" sheet as classes. Option later:
  teachers check in from their phone; import from a biometric device's export (CSV).
- Holiday calendar for the school (also used by class attendance off days).
- Leave types with yearly quotas: Casual, Sick, Earned, Maternity/Paternity, Loss of pay.
  Admin sets quotas per employment type; carry-forward rules for Earned leave.
- Staff apply for leave from the app; principal/admin approves or rejects; staff and admin
  get a notification. Approved leave shows on the attendance sheet automatically.
- Leave balance per person; monthly report and Excel export.

### Release C — Payroll
- Salary structure templates: earnings (Basic, DA, HRA, Conveyance, Special allowance, …)
  and deductions; fixed amount or % of Basic. Assign a structure + CTC per staff member.
- Monthly payroll run: picks up attendance and leave (loss-of-pay days), arrears and
  one-off additions/deductions; admin reviews, then locks the month.
- Statutory deductions (rules switchable per school, since not every school is registered):
  - PF: employee and employer share on PF wages, with the wage ceiling setting.
  - ESI: for employees under the ESI wage limit.
  - Professional tax: by state slab (Karnataka first; other states as needed).
  - TDS: monthly estimate from declared regime and investments.
- Payslips: PDF per person, emailed through ZeptoMail and visible in the staff app.
- Bank transfer sheet (Excel/CSV in the bank's upload format) and salary register.
- Statutory reports: PF ECR file, ESI contribution list, PT register.

### Release D — Year-end and extras (later)
- Form 16 data support, gratuity tracking, increments and salary revision history,
  staff loans/advances with monthly recovery, full and final settlement.

## Decisions needed before Release C

1. Which states do the schools operate in (for professional tax slabs)?
2. Are the schools registered for PF and ESI, or only some?
3. Does anyone use biometric attendance today (which device / export format)?
4. Payroll rules must be checked with the school's CA: the new labour codes (Code on Wages
   rules notified May 2026) change what counts as "wages" (the 50% rule) and therefore the
   PF/ESI/gratuity base. Sources disagree on the current PF wage ceiling, so the ceiling and
   rates will be settings, not hard-coded numbers.

## Suggested order

A → B → C. Payroll depends on attendance and leave being right, and on the profile holding
bank and statutory numbers.
