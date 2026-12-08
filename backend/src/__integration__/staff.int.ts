/**
 * End-to-end tests for staff accounts (release 1), through the real routes, middleware and
 * models, against an in-memory MongoDB. Redis is deliberately unavailable, so the session
 * checks run on their database fallback.
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";

import { buildApp, Client, login, startTestServer } from "./harness";

import bcrypt from "bcryptjs";
import mongoose, { Types } from "mongoose";

import { Organization } from "../models/Organization";
import { PasswordToken } from "../models/PasswordToken";
import { RefreshToken } from "../models/RefreshToken";
import { User } from "../models/User";
import { resetEmailForTests, sentEmailsForTests } from "../services/email";
import authRouter from "../routes/auth";
import orgOrganizationRouter from "../routes/org/organization";
import { orgStaffRouter } from "../routes/org/staff";
import orgUsersRouter from "../routes/org/users";
import organizationsRouter from "../routes/organizations";
import { passwordRouter } from "../routes/password";
import { staffSelfRouter } from "../routes/staffSelf";
import { hashToken } from "../utils/tokenHash";

const app = buildApp((a) => {
  a.use("/api/auth/password", passwordRouter);
  a.use("/api/auth", authRouter);
  a.use("/api/org/users", orgUsersRouter);
  a.use("/api/org/staff", orgStaffRouter);
  a.use("/api/staff/me", staffSelfRouter);
  a.use("/api/org/organization", orgOrganizationRouter);
  a.use("/api/organizations", organizationsRouter);
});

// ---------------------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------------------

let stopServer: () => Promise<void>;
let orgA: Types.ObjectId;
let orgB: Types.ObjectId;

const ADMIN_PASSWORD = "admin12345";

const seed = async () => {
  await Promise.all([
    User.deleteMany({}),
    Organization.deleteMany({}),
    PasswordToken.deleteMany({}),
    RefreshToken.deleteMany({})
  ]);
  const [a, b] = await Organization.create([
    { name: "School A", code: "school-a", isActive: true },
    { name: "School B", code: "school-b", isActive: true }
  ]);
  orgA = a!._id as Types.ObjectId;
  orgB = b!._id as Types.ObjectId;
  const hash = await bcrypt.hash(ADMIN_PASSWORD, 4);
  await User.create([
    { name: "Admin A", email: "admin@a.test", passwordHash: hash, role: "orgAdmin", organizationId: orgA },
    { name: "Admin A2", email: "admin2@a.test", passwordHash: hash, role: "orgAdmin", organizationId: orgA },
    { name: "Admin B", email: "admin@b.test", passwordHash: hash, role: "orgAdmin", organizationId: orgB }
  ]);
};

const adminA = async () => (await login("admin@a.test", ADMIN_PASSWORD)).client;
const adminB = async () => (await login("admin@b.test", ADMIN_PASSWORD)).client;

/** The token in the newest email sent to this address, as the staff member would open it. */
const tokenFromEmail = (address: string): string => {
  const email = [...sentEmailsForTests()].reverse().find((e) => e.to.address === address);
  assert.ok(email, `no email was sent to ${address}`);
  const match = /set-password\?token=([A-Za-z0-9_-]+)/.exec(email.text);
  assert.ok(match, "the email has no set-password link");
  return match[1]!;
};

/** Admin A adds a staff member; returns the new id and the token from the invite email. */
const addStaff = async (admin: Client, overrides: Record<string, unknown> = {}) => {
  const res = await admin.post("/api/org/staff", {
    name: "Asha Teacher",
    email: "asha@a.test",
    staffRole: "teacher",
    staffProfile: { employeeId: "T-001", designation: "Maths teacher", phone: "98765 43210" },
    ...overrides
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.data.email.sent, true);
  assert.equal("link" in res.body.data, false, "the admin must never receive the link");
  const address = ((overrides.email as string) ?? "asha@a.test").toLowerCase();
  return { id: res.body.data.staff._id as string, token: tokenFromEmail(address), res };
};

/** Adds a staff member and accepts the invite; returns a signed-in client. */
const activeStaff = async (admin: Client, password = "teach2026", overrides: Record<string, unknown> = {}) => {
  const { id, token } = await addStaff(admin, overrides);
  const set = await new Client().post("/api/auth/password/set", { token, password });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  const email = (overrides.email as string) ?? "asha@a.test";
  const { client, res } = await login(email, password);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return { id, client, email, password };
};

before(async () => {
  stopServer = await startTestServer(app, [User, PasswordToken, RefreshToken]);
});

after(async () => {
  await stopServer?.();
});

beforeEach(async () => {
  resetEmailForTests();
  await seed();
});

// ---------------------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------------------

describe("adding staff and accepting the invite", () => {
  it("creates an invited account that cannot sign in until a password is set", async () => {
    const admin = await adminA();
    const { id, token, res } = await addStaff(admin);

    const staff = res.body.data.staff;
    assert.equal(staff.status, "invited");
    assert.equal(staff.staffRole, "teacher");
    assert.equal(staff.staffProfile.phone, "9876543210");
    assert.equal(staff.staffProfile.employeeId, "T-001");
    assert.equal("passwordHash" in staff, false);
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);

    // Only the hash of the link is stored.
    const stored = await PasswordToken.findOne({ userId: id });
    assert.equal(stored?.tokenHash, hashToken(token));
    assert.equal(stored?.purpose, "invite");

    const user = await User.findById(id);
    assert.equal(user?.role, "staff");
    assert.equal(String(user?.organizationId), String(orgA));
    assert.equal(user?.passwordSetAt, undefined);
  });

  it("shows whose link it is, rejects a weak password without using the link, then sets it once", async () => {
    const admin = await adminA();
    const { token } = await addStaff(admin);
    const visitor = new Client();

    const info = await visitor.post("/api/auth/password/link-info", { token });
    assert.equal(info.status, 200);
    assert.equal(info.body.data.name, "Asha Teacher");
    assert.equal(info.body.data.purpose, "invite");
    assert.equal(info.body.data.organizationName, "School A");

    const weak = await visitor.post("/api/auth/password/set", { token, password: "password" });
    assert.equal(weak.status, 400);
    assert.equal(weak.body.code, "WEAK_PASSWORD");

    const ok = await visitor.post("/api/auth/password/set", { token, password: "teach2026" });
    assert.equal(ok.status, 200);

    const reused = await visitor.post("/api/auth/password/set", { token, password: "other2026" });
    assert.equal(reused.status, 400);
    assert.equal(reused.body.code, "LINK_INVALID");

    const { res } = await login("asha@a.test", "teach2026");
    assert.equal(res.status, 200);
    assert.equal(res.body.user.role, "staff");
    assert.equal(res.body.user.staffRole, "teacher");

    const list = await admin.get("/api/org/staff");
    assert.equal(list.body.data[0].status, "active");
    assert.ok(list.body.data[0].lastLoginAt);
  });

  it("rejects expired, unknown and malformed links", async () => {
    const admin = await adminA();
    const { token } = await addStaff(admin);
    await PasswordToken.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });

    const visitor = new Client();
    for (const body of [
      { token, password: "teach2026" },
      { token: "x".repeat(43), password: "teach2026" },
      { token: { $ne: null }, password: "teach2026" }
    ]) {
      const res = await visitor.post("/api/auth/password/set", body);
      assert.equal(res.status, 400);
      assert.equal(res.body.code, "LINK_INVALID");
    }
  });

  it("validates input and rejects duplicate emails and employee IDs", async () => {
    const admin = await adminA();
    await addStaff(admin);

    const dupEmail = await admin.post("/api/org/staff", { name: "X", email: "ASHA@a.test", staffRole: "teacher" });
    assert.equal(dupEmail.status, 400);
    assert.equal(dupEmail.body.code, "EMAIL_TAKEN");

    // An org admin's email counts too.
    const adminEmail = await admin.post("/api/org/staff", { name: "X", email: "admin@b.test", staffRole: "teacher" });
    assert.equal(adminEmail.body.code, "EMAIL_TAKEN");

    const dupEmployee = await admin.post("/api/org/staff", {
      name: "X",
      email: "x@a.test",
      staffRole: "teacher",
      staffProfile: { employeeId: "T-001" }
    });
    assert.equal(dupEmployee.body.code, "EMPLOYEE_ID_TAKEN");

    for (const body of [
      { email: "y@a.test", staffRole: "teacher" },
      { name: "Y", email: "not-an-email", staffRole: "teacher" },
      { name: "Y", email: "y@a.test", staffRole: "principal" },
      { name: "Y", email: "y@a.test", staffRole: "teacher", staffProfile: { phone: "12345" } },
      { name: "Y", email: "y@a.test", staffRole: "teacher", staffProfile: { joiningDate: "soon" } }
    ]) {
      const res = await admin.post("/api/org/staff", body);
      assert.equal(res.status, 400, JSON.stringify(body));
    }
  });

  it("generates an employee ID when none is typed, per school and without repeats", async () => {
    const admin = await adminA();
    const add = (email: string, employeeId?: string) =>
      admin.post("/api/org/staff", {
        name: "N",
        email,
        staffRole: "teacher",
        ...(employeeId ? { staffProfile: { employeeId } } : {})
      });
    const idOf = (res: { body: Record<string, any> }): string =>
      res.body.data.staff.staffProfile.employeeId;

    assert.equal((await admin.get("/api/org/staff/next-employee-id")).body.data.employeeId, "SAEMP0001");
    assert.equal(idOf(await add("g1@a.test")), "SAEMP0001");
    assert.equal((await admin.get("/api/org/staff/next-employee-id")).body.data.employeeId, "SAEMP0002");

    // A typed ID in the EMP style (with or without initials or dashes) moves the numbering past it; other styles are left alone.
    assert.equal(idOf(await add("g2@a.test", "emp-0007")), "emp-0007");
    assert.equal(idOf(await add("g3@a.test", "T-050")), "T-050");
    assert.equal(idOf(await add("g4@a.test")), "SAEMP0008");

    // Typing an ID that a generated one already has is still refused.
    const clash = await add("g5@a.test", "SAEMP0008");
    assert.equal(clash.body.code, "EMPLOYEE_ID_TAKEN");

    // Several added at the same moment all get different IDs.
    const parallel = await Promise.all([1, 2, 3, 4].map((n) => add(`p${n}@a.test`)));
    for (const res of parallel) assert.equal(res.status, 201, JSON.stringify(res.body));
    const ids = parallel.map(idOf);
    assert.equal(new Set(ids).size, 4);
    assert.deepEqual([...ids].sort(), ["SAEMP0009", "SAEMP0010", "SAEMP0011", "SAEMP0012"]);

    // Each school counts on its own, with its own initials.
    const other = await adminB();
    assert.equal((await other.get("/api/org/staff/next-employee-id")).body.data.employeeId, "SBEMP0001");

    // Staff cannot ask for it.
    const staff = await activeStaff(admin, "teach2026", { email: "s@a.test", staffProfile: {} });
    assert.equal((await staff.client.get("/api/org/staff/next-employee-id")).status, 403);
  });

  it("lets a teacher who is also a parent at the school keep the same phone number", async () => {
    await User.create({
      name: "Parent",
      email: "parent@a.test",
      phone: "9876543210",
      passwordHash: "x",
      role: "parent",
      organizationId: orgA
    });
    const admin = await adminA();
    const { res } = await addStaff(admin, { staffProfile: { phone: "9876543210" } });
    assert.equal(res.body.data.staff.staffProfile.phone, "9876543210");
  });
});

describe("role and permission changes", () => {
  it("fills permissions from the role and lets the admin adjust them", async () => {
    const admin = await adminA();
    const { id } = await addStaff(admin, { staffRole: "accountant" });
    let list = await admin.get("/api/org/staff");
    assert.deepEqual(list.body.data[0].staffPermissions, {
      canCollectFees: true,
      canManageStudents: false,
      canViewReports: true,
      canManageBuses: false
    });

    const adjusted = await admin.put(`/api/org/staff/${id}`, { staffPermissions: { canViewReports: false } });
    assert.equal(adjusted.status, 200);
    assert.equal(adjusted.body.data.staffPermissions.canViewReports, false);
    assert.equal(adjusted.body.data.staffPermissions.canCollectFees, true);

    // Switching role starts from the new role's defaults.
    const switched = await admin.put(`/api/org/staff/${id}`, { staffRole: "transport" });
    assert.deepEqual(switched.body.data.staffPermissions, {
      canCollectFees: false,
      canManageStudents: false,
      canViewReports: false,
      canManageBuses: true
    });
    list = await admin.get("/api/org/staff?role=transport");
    assert.equal(list.body.data.length, 1);
  });

  it("applies a permission change on the staff member's next request, without signing them out", async () => {
    const admin = await adminA();
    const { id, client } = await activeStaff(admin);
    const before = await client.get("/api/auth/me");
    assert.equal(before.status, 200);
    assert.equal(before.body.user.permissions.canCollectFees, false);
    const oldSession = client.snapshot();

    await admin.put(`/api/org/staff/${id}`, { staffPermissions: { canCollectFees: true } });

    // The old access token is refused with the code clients refresh on...
    const stale = await client.get("/api/auth/me");
    assert.equal(stale.status, 401);
    assert.equal(stale.body.code, "TOKEN_EXPIRED");

    // ...and the refresh issues one with the new permission.
    const refreshed = await client.post("/api/auth/refresh");
    assert.equal(refreshed.status, 200);
    assert.equal(refreshed.body.user.permissions.canCollectFees, true);
    const after = await client.get("/api/auth/me");
    assert.equal(after.status, 200);
    assert.equal(after.body.user.permissions.canCollectFees, true);

    // A copy of the old access token stays refused.
    const replay = await oldSession.get("/api/auth/me");
    assert.equal(replay.status, 401);
  });

  it("does not disturb the session when an edit leaves access unchanged", async () => {
    const admin = await adminA();
    const { id, client } = await activeStaff(admin);
    await admin.put(`/api/org/staff/${id}`, { name: "Asha K", staffProfile: { department: "Maths" } });
    const me = await client.get("/api/auth/me");
    assert.equal(me.status, 200);
  });

  it("signs the person out everywhere when the admin changes their email", async () => {
    const admin = await adminA();
    const { id, client } = await activeStaff(admin);
    await admin.put(`/api/org/staff/${id}`, { email: "asha.k@a.test" });
    assert.equal((await client.get("/api/auth/me")).status, 401);
    assert.equal((await client.post("/api/auth/refresh")).status, 401);
    assert.equal((await login("asha.k@a.test", "teach2026")).res.status, 200);
  });
});

describe("deactivation", () => {
  it("signs the person out at once, blocks sign-in and refresh, and can be undone", async () => {
    const admin = await adminA();
    const { id, client, email, password } = await activeStaff(admin);
    const sessionCopy = client.snapshot();

    const off = await admin.put(`/api/org/staff/${id}/status`, { isActive: false });
    assert.equal(off.status, 200);
    assert.equal(off.body.data.status, "inactive");

    const me = await client.get("/api/auth/me");
    assert.equal(me.status, 401);
    assert.equal(me.body.code, "SESSION_REVOKED");
    assert.equal((await sessionCopy.post("/api/auth/refresh")).status, 401);
    assert.equal((await login(email, password)).res.status, 401);

    const inactiveList = await admin.get("/api/org/staff?status=inactive");
    assert.equal(inactiveList.body.data.length, 1);

    await admin.put(`/api/org/staff/${id}/status`, { isActive: true });
    assert.equal((await login(email, password)).res.status, 200);
  });

  it("also takes effect through the older /api/org/users status and delete routes", async () => {
    const admin = await adminA();
    const first = await activeStaff(admin);
    await admin.put(`/api/org/users/${first.id}/status`, { isActive: false });
    assert.equal((await first.client.get("/api/auth/me")).body.code, "SESSION_REVOKED");

    const second = await activeStaff(admin, "teach2026", { email: "ravi@a.test", staffProfile: {} });
    await admin.request("DELETE", `/api/org/users/${second.id}`);
    assert.equal((await second.client.get("/api/auth/me")).body.code, "SESSION_REVOKED");
  });
});

describe("password links issued by the admin", () => {
  it("a reset link replaces any older link and ends the person's sessions when used", async () => {
    const admin = await adminA();
    const { id, client, email } = await activeStaff(admin);

    await admin.post(`/api/org/staff/${id}/link`, { purpose: "reset" });
    const firstToken = tokenFromEmail(email);
    const second = await admin.post(`/api/org/staff/${id}/link`, { purpose: "reset" });
    assert.equal(second.status, 200);
    const secondToken = tokenFromEmail(email);

    const visitor = new Client();
    const old = await visitor.post("/api/auth/password/set", { token: firstToken, password: "newpass2026" });
    assert.equal(old.body.code, "LINK_INVALID");

    const used = await visitor.post("/api/auth/password/set", { token: secondToken, password: "newpass2026" });
    assert.equal(used.status, 200);

    assert.equal((await client.get("/api/auth/me")).status, 401);
    assert.equal((await client.post("/api/auth/refresh")).status, 401);
    assert.equal((await login(email, "teach2026")).res.status, 401);
    assert.equal((await login(email, "newpass2026")).res.status, 200);
  });

  it("a new invite link replaces the first one, and links cannot be issued for inactive staff", async () => {
    const admin = await adminA();
    const { id, token } = await addStaff(admin);
    const resend = await admin.post(`/api/org/staff/${id}/link`, { purpose: "invite" });
    assert.equal(resend.status, 200);
    const resentToken = tokenFromEmail("asha@a.test");
    const visitor = new Client();
    assert.equal((await visitor.post("/api/auth/password/link-info", { token })).status, 400);
    assert.equal(
      (await visitor.post("/api/auth/password/link-info", { token: resentToken })).status,
      200
    );

    await admin.put(`/api/org/staff/${id}/status`, { isActive: false });
    const blocked = await admin.post(`/api/org/staff/${id}/link`, { purpose: "reset" });
    assert.equal(blocked.status, 400);
    // A link issued before deactivation no longer works either.
    assert.equal(
      (await visitor.post("/api/auth/password/link-info", { token: resentToken })).status,
      400
    );
  });
});

describe("emailing invite and reset links", () => {
  it("emails the invite to the staff member with the school's name and a working link", async () => {
    const admin = await adminA();
    const res = await admin.post("/api/org/staff", {
      name: "Asha <b>Teacher</b>",
      email: "Asha@A.test",
      staffRole: "teacher"
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.deepEqual(
      { to: res.body.data.email.to, sent: res.body.data.email.sent, purpose: res.body.data.email.purpose },
      { to: "asha@a.test", sent: true, purpose: "invite" }
    );
    assert.equal(JSON.stringify(res.body).includes("token"), false, "no link or token goes to the admin");

    const [email] = sentEmailsForTests();
    assert.equal(email?.to.address, "asha@a.test");
    assert.equal(email?.subject, "Set up your School A staff account");
    assert.match(email!.text, /https:\/\/school\.test\/set-password\?token=/);
    assert.ok(email!.html.includes("Asha &lt;b&gt;Teacher&lt;/b&gt;"), "names are escaped in the HTML");

    const visitor = new Client();
    const info = await visitor.post("/api/auth/password/link-info", { token: tokenFromEmail("asha@a.test") });
    assert.equal(info.status, 200);
  });

  it("emails a reset link, and says so when email cannot be sent", async () => {
    const admin = await adminA();
    const { id } = await activeStaff(admin);
    const reset = await admin.post(`/api/org/staff/${id}/link`, { purpose: "reset" });
    assert.equal(reset.status, 200);
    assert.equal(reset.body.message, "Password reset link emailed to asha@a.test");
    assert.equal(sentEmailsForTests().at(-1)?.subject, "Reset your School A staff password");

    const saved = process.env.EMAIL_PROVIDER;
    process.env.EMAIL_PROVIDER = "";
    resetEmailForTests();
    try {
      const added = await admin.post("/api/org/staff", { name: "Ravi", email: "ravi@a.test", staffRole: "teacher" });
      assert.equal(added.status, 201, "the account is still created");
      assert.equal(added.body.data.email.sent, false);
      assert.match(added.body.message, /could not be sent/);

      const again = await admin.post(`/api/org/staff/${added.body.data.staff._id}/link`, { purpose: "invite" });
      assert.equal(again.status, 502);
      assert.equal(again.body.code, "EMAIL_FAILED");
    } finally {
      process.env.EMAIL_PROVIDER = saved;
      resetEmailForTests();
    }
  });
});

describe("changing your own password", () => {
  it("needs the current password, keeps this device signed in and signs out the others", async () => {
    const admin = await adminA();
    const { client, email, password } = await activeStaff(admin);
    const otherDevice = (await login(email, password)).client;

    const wrong = await client.post("/api/auth/password/change", {
      currentPassword: "nope12345",
      newPassword: "fresh2026"
    });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body.code, "WRONG_PASSWORD");

    const weak = await client.post("/api/auth/password/change", { currentPassword: password, newPassword: "short" });
    assert.equal(weak.body.code, "WEAK_PASSWORD");

    const ok = await client.post("/api/auth/password/change", { currentPassword: password, newPassword: "fresh2026" });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));

    assert.equal((await client.get("/api/auth/me")).status, 200);
    assert.equal((await otherDevice.get("/api/auth/me")).status, 401);
    assert.equal((await otherDevice.post("/api/auth/refresh")).status, 401);
    assert.equal((await login(email, password)).res.status, 401);
    assert.equal((await login(email, "fresh2026")).res.status, 200);
  });
});

describe("who can do what", () => {
  it("staff cannot manage staff, and admins cannot reach another school's staff", async () => {
    const admin = await adminA();
    const { id, client } = await activeStaff(admin);

    assert.equal((await client.get("/api/org/staff")).status, 403);
    assert.equal((await client.post("/api/org/staff", { name: "X", email: "x@a.test", staffRole: "teacher" })).status, 403);

    const other = await adminB();
    assert.equal((await other.get("/api/org/staff")).body.data.length, 0);
    assert.equal((await other.put(`/api/org/staff/${id}`, { name: "Hacked" })).status, 404);
    assert.equal((await other.put(`/api/org/staff/${id}/status`, { isActive: false })).status, 404);
    assert.equal((await other.post(`/api/org/staff/${id}/link`, { purpose: "reset" })).status, 404);
    assert.equal((await other.put(`/api/org/users/${id}`, { name: "Hacked" })).status, 404);
    assert.equal((await User.findById(id))?.name, "Asha Teacher");
  });

  it("staff read the school's modules from the shared config, not the admin-only settings", async () => {
    const admin = await adminA();
    const { client } = await activeStaff(admin);

    assert.equal((await client.get("/api/org/organization")).status, 403);
    const config = await client.get("/api/organizations/config");
    assert.equal(config.status, 200, JSON.stringify(config.body));
    assert.ok(Array.isArray(config.body.data.enabledFeatures));
    assert.deepEqual(
      config.body.data.enabledFeatures,
      (await admin.get("/api/org/organization")).body.data.enabledFeatures
    );
  });

  it("the staff routes never touch org admin accounts", async () => {
    const admin = await adminA();
    const co = await User.findOne({ email: "admin2@a.test" });
    assert.equal((await admin.put(`/api/org/staff/${co!._id}`, { name: "X" })).status, 404);
    assert.equal((await admin.put(`/api/org/staff/${co!._id}/status`, { isActive: false })).status, 404);
    assert.equal((await admin.post(`/api/org/staff/${co!._id}/link`, { purpose: "reset" })).status, 404);
  });

  it("the older edit route ignores protected fields and cannot edit or disable another admin", async () => {
    const admin = await adminA();
    const { id } = await addStaff(admin);
    const res = await admin.put(`/api/org/users/${id}`, {
      name: "Renamed",
      role: "orgAdmin",
      organizationId: String(orgB),
      passwordHash: "plain",
      twoFactorEnabled: true,
      sessionVersion: -5,
      staffPermissions: { canCollectFees: true, isRoot: true }
    });
    assert.equal(res.status, 200);
    const user = await User.findById(id);
    assert.equal(user?.name, "Renamed");
    assert.equal(user?.role, "staff");
    assert.equal(String(user?.organizationId), String(orgA));
    assert.notEqual(user?.passwordHash, "plain");
    assert.equal(user?.twoFactorEnabled, false);
    assert.ok((user?.sessionVersion ?? 0) >= 0);
    assert.equal(user?.staffPermissions?.canCollectFees, true);

    const co = await User.findOne({ email: "admin2@a.test" });
    assert.equal((await admin.put(`/api/org/users/${co!._id}`, { password: "takeover1" })).status, 404);
    assert.equal((await admin.put(`/api/org/users/${co!._id}/status`, { isActive: false })).status, 404);
    assert.equal((await login("admin2@a.test", ADMIN_PASSWORD)).res.status, 200);
  });

  it("the older edit route links a parent only to students of the same school", async () => {
    const admin = await adminA();
    const parent = await User.create({
      name: "Parent",
      email: "p@a.test",
      phone: "9000000001",
      passwordHash: "x",
      role: "parent",
      organizationId: orgA
    });
    const students = mongoose.connection.collection("students");
    const own = await students.insertOne({ organizationId: orgA, name: "Kid A", grade: "1" });
    const other = await students.insertOne({ organizationId: orgB, name: "Kid B", grade: "1" });

    const bad = await admin.put(`/api/org/users/${parent._id}`, {
      parentStudentIds: [String(own.insertedId), String(other.insertedId)]
    });
    assert.equal(bad.status, 400);

    const ok = await admin.put(`/api/org/users/${parent._id}`, { parentStudentIds: [String(own.insertedId)] });
    assert.equal(ok.status, 200);
    assert.deepEqual(
      (await User.findById(parent._id))?.parentStudentIds?.map(String),
      [String(own.insertedId)]
    );
    await students.deleteMany({});
  });

  it("org admins cannot use the staff profile routes", async () => {
    const admin = await adminA();
    assert.equal((await admin.get("/api/staff/me")).status, 403);
  });
});

describe("staff list", () => {
  it("searches and filters by status, and counts older accounts without a role as custom", async () => {
    const admin = await adminA();
    await activeStaff(admin);
    await addStaff(admin, { name: "Ravi Office", email: "ravi@a.test", staffRole: "office", staffProfile: { employeeId: "O-9" } });
    await User.create({
      name: "Legacy Staff",
      email: "legacy@a.test",
      passwordHash: "x",
      role: "staff",
      organizationId: orgA,
      staffPermissions: { canCollectFees: true }
    });

    const all = await admin.get("/api/org/staff");
    assert.equal(all.body.pagination.total, 3);
    assert.deepEqual(all.body.data.map((s: { name: string }) => s.name), ["Asha Teacher", "Legacy Staff", "Ravi Office"]);

    const legacy = all.body.data.find((s: { name: string }) => s.name === "Legacy Staff");
    assert.equal(legacy.staffRole, "custom");
    assert.equal(legacy.status, "active");
    assert.equal(legacy.staffPermissions.canCollectFees, true);

    assert.equal((await admin.get("/api/org/staff?status=invited")).body.data[0].name, "Ravi Office");
    assert.equal((await admin.get("/api/org/staff?status=active")).body.pagination.total, 2);
    assert.equal((await admin.get("/api/org/staff?role=custom")).body.data[0].name, "Legacy Staff");
    assert.equal((await admin.get("/api/org/staff?search=o-9")).body.data[0].name, "Ravi Office");
    assert.equal((await admin.get("/api/org/staff?search=.*")).body.pagination.total, 0);

    const paged = await admin.get("/api/org/staff?limit=2&page=2");
    assert.equal(paged.body.data.length, 1);
    assert.equal(paged.body.pagination.totalPages, 2);
  });
});

describe("my profile", () => {
  it("shows the staff member's details and lets them change only their phone", async () => {
    const admin = await adminA();
    const { client } = await activeStaff(admin);

    const me = await client.get("/api/staff/me");
    assert.equal(me.status, 200);
    assert.equal(me.body.data.roleLabel, "Teacher");
    assert.equal(me.body.data.organizationName, "School A");
    assert.equal(me.body.data.staffProfile.employeeId, "T-001");

    const bad = await client.put("/api/staff/me", { phone: "123" });
    assert.equal(bad.status, 400);

    const updated = await client.put("/api/staff/me", {
      phone: "+91 91234 56789",
      name: "Hacker",
      staffPermissions: { canCollectFees: true }
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.data.staffProfile.phone, "9123456789");
    assert.equal(updated.body.data.name, "Asha Teacher");
    assert.equal(updated.body.data.staffPermissions.canCollectFees, false);
  });
});
