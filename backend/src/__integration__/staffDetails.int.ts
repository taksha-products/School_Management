/**
 * End-to-end tests for staff HR records (Release A): details, encrypted bank and statutory
 * numbers, documents and the change history, through the real routes and models.
 */
process.env.TOTP_ENCRYPTION_KEY = "a".repeat(64);

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";

import { buildApp, Client, login, startTestServer } from "./harness";

import bcrypt from "bcryptjs";
import { Types } from "mongoose";

import { Organization } from "../models/Organization";
import { RefreshToken } from "../models/RefreshToken";
import { StaffAuditLog } from "../models/StaffAuditLog";
import { StaffDocument } from "../models/StaffDocument";
import { StaffRecord } from "../models/StaffRecord";
import { User } from "../models/User";
import authRouter from "../routes/auth";
import { orgStaffRouter } from "../routes/org/staff";
import { orgStaffDetailsRouter } from "../routes/org/staffDetails";
import { staffSelfRouter } from "../routes/staffSelf";

const app = buildApp((a) => {
  a.use("/api/auth", authRouter);
  a.use("/api/org/staff", orgStaffDetailsRouter);
  a.use("/api/org/staff", orgStaffRouter);
  a.use("/api/staff/me", staffSelfRouter);
});

const PASSWORD = "pass12345";
let stopServer: () => Promise<void>;
let orgA: Types.ObjectId;
let ashaId: string;
let raviId: string;

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);

const seed = async () => {
  await Promise.all([
    User.deleteMany({}),
    Organization.deleteMany({}),
    RefreshToken.deleteMany({}),
    StaffRecord.deleteMany({}),
    StaffDocument.deleteMany({}),
    StaffAuditLog.deleteMany({})
  ]);
  const [a, b] = await Organization.create([
    { name: "School A", code: "school-a", isActive: true },
    { name: "School B", code: "school-b", isActive: true }
  ]);
  orgA = a!._id as Types.ObjectId;
  const hash = await bcrypt.hash(PASSWORD, 4);
  const now = new Date();
  const users = await User.create([
    { name: "Admin A", email: "admin@a.test", passwordHash: hash, role: "orgAdmin", organizationId: orgA },
    { name: "Admin B", email: "admin@b.test", passwordHash: hash, role: "orgAdmin", organizationId: b!._id },
    {
      name: "Asha",
      email: "asha@a.test",
      passwordHash: hash,
      role: "staff",
      staffRole: "teacher",
      organizationId: orgA,
      passwordSetAt: now
    },
    {
      name: "Ravi",
      email: "ravi@a.test",
      passwordHash: hash,
      role: "staff",
      staffRole: "teacher",
      organizationId: orgA,
      passwordSetAt: now
    }
  ]);
  ashaId = users[2]!._id.toString();
  raviId = users[3]!._id.toString();
};

const signIn = async (email: string): Promise<Client> => {
  const { client, res } = await login(email, PASSWORD);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return client;
};

const fullDetails = {
  dateOfBirth: "1990-04-12",
  gender: "female",
  bloodGroup: "O+",
  employmentType: "permanent",
  qualification: "M.Sc, B.Ed",
  previousExperienceYears: "4.5",
  address: { line1: "12 MG Road", city: "Mangaluru", state: "Karnataka", pincode: "575 001" },
  emergencyContact: { name: "Kiran", relation: "Brother", phone: "+91 98450 12345" },
  bankAccountHolder: "Asha K",
  bankName: "State Bank of India",
  ifsc: "sbin0001234",
  bankAccountNumber: "1234 5678 9012",
  pan: "abcde1234f",
  uan: "100200300400",
  esiNumber: "3100123456"
};

before(async () => {
  stopServer = await startTestServer(app, [User, RefreshToken, StaffRecord, StaffDocument, StaffAuditLog]);
});

after(async () => {
  await stopServer?.();
});

beforeEach(seed);

describe("staff HR details", () => {
  it("saves details, masks and encrypts the sensitive numbers, and logs field names only", async () => {
    const admin = await signIn("admin@a.test");
    const res = await admin.put(`/api/org/staff/${ashaId}/details`, fullDetails);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const details = res.body.data.details;
    assert.equal(details.gender, "female");
    assert.equal(details.previousExperienceYears, 4.5);
    assert.equal(details.ifsc, "SBIN0001234");
    assert.deepEqual(details.address, {
      line1: "12 MG Road",
      city: "Mangaluru",
      state: "Karnataka",
      pincode: "575001"
    });
    assert.equal(details.emergencyContact.phone, "9845012345");
    assert.equal(details.bankAccountNumber, "••••9012");
    assert.equal(details.pan, "••••234F");
    assert.equal(details.uan, "••••0400");
    assert.equal(details.esiNumber, "••••3456");

    // Nothing readable in the database.
    const raw = JSON.stringify(await StaffRecord.collection.findOne({}));
    for (const secret of ["123456789012", "ABCDE1234F", "100200300400", "3100123456"]) {
      assert.equal(raw.includes(secret), false, `${secret} is stored in plain text`);
    }

    const history = res.body.data.history;
    assert.equal(history.length, 1);
    assert.equal(history[0].action, "details.update");
    assert.equal(history[0].actorName, "Admin A");
    assert.ok(history[0].fields.includes("pan"));
    const log = JSON.stringify(await StaffAuditLog.find({}).lean());
    assert.equal(log.includes("ABCDE1234F"), false);
  });

  it("keeps fields that are left out, clears fields sent empty, and logs only real changes", async () => {
    const admin = await signIn("admin@a.test");
    await admin.put(`/api/org/staff/${ashaId}/details`, fullDetails);

    const same = await admin.put(`/api/org/staff/${ashaId}/details`, { pan: "ABCDE1234F", gender: "female" });
    assert.equal(same.body.message, "Nothing changed");

    const res = await admin.put(`/api/org/staff/${ashaId}/details`, { pan: "", address: null, bloodGroup: "A+" });
    assert.equal(res.status, 200);
    const d = res.body.data.details;
    assert.equal(d.pan, null);
    assert.equal(d.address, null);
    assert.equal(d.bloodGroup, "A+");
    assert.equal(d.uan, "••••0400", "left out, so kept");
    assert.deepEqual([...res.body.data.history[0].fields].sort(), ["address", "bloodGroup", "pan"]);
    assert.equal(res.body.data.history.length, 2);
  });

  it("rejects badly formed values", async () => {
    const admin = await signIn("admin@a.test");
    const cases: Array<[Record<string, unknown>, RegExp]> = [
      [{ pan: "ABCD1234F" }, /PAN/],
      [{ ifsc: "SBIN1234567" }, /IFSC/],
      [{ uan: "12345" }, /UAN/],
      [{ esiNumber: "12" }, /ESI/],
      [{ bankAccountNumber: "12AB" }, /account number/],
      [{ address: { pincode: "05600" } }, /PIN/],
      [{ dateOfBirth: "2020-01-01" }, /age/],
      [{ gender: "x" }, /Gender/],
      [{ previousExperienceYears: 80 }, /Experience/],
      [{ emergencyContact: { phone: "12345" } }, /phone/]
    ];
    for (const [body, message] of cases) {
      const res = await admin.put(`/api/org/staff/${ashaId}/details`, body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.match(res.body.message, message);
    }
    assert.equal(await StaffRecord.countDocuments(), 0);
  });

  it("shows a full number on request and records that it was viewed", async () => {
    const admin = await signIn("admin@a.test");
    await admin.put(`/api/org/staff/${ashaId}/details`, fullDetails);
    const res = await admin.post(`/api/org/staff/${ashaId}/details/reveal`, { field: "bankAccountNumber" });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.value, "123456789012");

    const profile = await admin.get(`/api/org/staff/${ashaId}/details`);
    assert.equal(profile.body.data.history[0].action, "sensitive.view");
    assert.deepEqual(profile.body.data.history[0].fields, ["bankAccountNumber"]);

    const missing = await admin.post(`/api/org/staff/${raviId}/details/reveal`, { field: "pan" });
    assert.equal(missing.status, 404);
  });

  it("keeps other schools and staff out", async () => {
    const adminB = await signIn("admin@b.test");
    assert.equal((await adminB.get(`/api/org/staff/${ashaId}/details`)).status, 404);
    assert.equal((await adminB.put(`/api/org/staff/${ashaId}/details`, { gender: "male" })).status, 404);

    const asha = await signIn("asha@a.test");
    assert.equal((await asha.get(`/api/org/staff/${ashaId}/details`)).status, 403);
    assert.equal((await asha.put(`/api/org/staff/${ashaId}/details`, { pan: "ABCDE1234F" })).status, 403);
    assert.equal(
      (await asha.post(`/api/org/staff/${ashaId}/details/reveal`, { field: "pan" })).status,
      403
    );
  });

  it("lets staff read their own details masked, and editing the account keeps them", async () => {
    const admin = await signIn("admin@a.test");
    await admin.put(`/api/org/staff/${ashaId}/details`, fullDetails);
    await admin.put(`/api/org/staff/${ashaId}`, { name: "Asha K", staffProfile: { designation: "PGT" } });

    const asha = await signIn("asha@a.test");
    const me = await asha.get("/api/staff/me");
    assert.equal(me.status, 200);
    assert.equal(me.body.data.name, "Asha K");
    assert.equal(me.body.data.details.pan, "••••234F");
    assert.equal(me.body.data.details.qualification, "M.Sc, B.Ed");
    assert.equal(JSON.stringify(me.body).includes("ABCDE1234F"), false);
  });
});

describe("staff documents", () => {
  it("uploads, lists, opens and deletes a document, with history", async () => {
    const admin = await signIn("admin@a.test");
    const up = await admin.upload(
      `/api/org/staff/${ashaId}/documents`,
      { category: "appointment_letter", title: "Appointment letter 2026" },
      { name: "../../letter.pdf", type: "application/pdf", bytes: PDF }
    );
    assert.equal(up.status, 201, JSON.stringify(up.body));
    assert.equal(up.body.data.fileName, "letter.pdf");
    assert.equal(up.body.data.mimeType, "application/pdf");
    const docId = up.body.data._id;

    const profile = await admin.get(`/api/org/staff/${ashaId}/details`);
    assert.equal(profile.body.data.documents.length, 1);
    assert.equal("data" in profile.body.data.documents[0], false);
    assert.equal(profile.body.data.history[0].action, "document.upload");

    const file = await admin.get(`/api/org/staff/${ashaId}/documents/${docId}/file?download=1`);
    assert.equal(file.status, 200);
    assert.equal(file.contentType, "application/pdf");
    assert.ok(file.bytes?.equals(PDF));

    // The staff member opens their own document; a colleague cannot.
    const asha = await signIn("asha@a.test");
    const own = await asha.get(`/api/staff/me/documents/${docId}/file`);
    assert.equal(own.status, 200);
    assert.ok(own.bytes?.equals(PDF));
    assert.equal((await asha.get("/api/staff/me")).body.data.documents.length, 1);
    const ravi = await signIn("ravi@a.test");
    assert.equal((await ravi.get(`/api/staff/me/documents/${docId}/file`)).status, 404);
    // Another staff member's id in the admin route does not reach Asha's file either.
    assert.equal((await admin.get(`/api/org/staff/${raviId}/documents/${docId}/file`)).status, 404);

    const del = await admin.delete(`/api/org/staff/${ashaId}/documents/${docId}`);
    assert.equal(del.status, 200);
    assert.equal(await StaffDocument.countDocuments(), 0);
    const after = await admin.get(`/api/org/staff/${ashaId}/details`);
    assert.equal(after.body.data.history[0].action, "document.delete");
  });

  it("checks the real file type, the category and the size", async () => {
    const admin = await signIn("admin@a.test");
    const fake = await admin.upload(
      `/api/org/staff/${ashaId}/documents`,
      { category: "id_proof" },
      { name: "id.pdf", type: "application/pdf", bytes: Buffer.from("<html>not a pdf</html>") }
    );
    assert.equal(fake.status, 400);
    assert.match(fake.body.message, /PDF, JPG, PNG or WebP/);

    const html = await admin.upload(
      `/api/org/staff/${ashaId}/documents`,
      { category: "id_proof" },
      { name: "x.html", type: "text/html", bytes: PDF }
    );
    assert.equal(html.status, 400);

    const noCategory = await admin.upload(
      `/api/org/staff/${ashaId}/documents`,
      { category: "salary" },
      { name: "a.png", type: "image/png", bytes: PNG }
    );
    assert.equal(noCategory.status, 400);
    assert.match(noCategory.body.message, /kind of document/);

    const big = await admin.upload(
      `/api/org/staff/${ashaId}/documents`,
      { category: "other" },
      { name: "big.pdf", type: "application/pdf", bytes: Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024)]) }
    );
    assert.equal(big.status, 400);
    assert.match(big.body.message, /too large/);

    const png = await admin.upload(
      `/api/org/staff/${ashaId}/documents`,
      { category: "qualification" },
      { name: "degree.PNG", type: "image/png", bytes: PNG }
    );
    assert.equal(png.status, 201);
    assert.equal(png.body.data.title, "degree.png");

    const adminB = await signIn("admin@b.test");
    const other = await adminB.upload(
      `/api/org/staff/${ashaId}/documents`,
      { category: "other" },
      { name: "a.png", type: "image/png", bytes: PNG }
    );
    assert.equal(other.status, 404);
    assert.equal(await StaffDocument.countDocuments(), 1);
  });
});
