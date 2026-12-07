/**
 * End-to-end tests for classes and attendance (release 2): class and subject teachers,
 * substitutes, marking rules, twice-a-day sessions, parent absence alerts and summaries.
 * Real routes, middleware and models against an in-memory MongoDB.
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";

import { buildApp, Client, startTestServer } from "./harness";

import { Types } from "mongoose";

import { AttendanceRecord } from "../models/AttendanceRecord";
import { ClassAssignment } from "../models/ClassAssignment";
import { Notification } from "../models/Notification";
import { Organization } from "../models/Organization";
import { Student } from "../models/Student";
import { SubstituteAssignment } from "../models/SubstituteAssignment";
import { User, type IUser } from "../models/User";
import { attendanceRouter } from "../routes/attendance";
import { orgClassesRouter } from "../routes/org/classes";
import orgNotificationsRouter from "../routes/org/notifications";
import parentRouter from "../routes/parent";
import { generateAccessToken } from "../utils/jwt";
import { addDays, schoolToday, weekdayOf } from "../utils/schoolDate";

const app = buildApp((a) => {
  a.use("/api/org/classes", orgClassesRouter);
  a.use("/api/attendance", attendanceRouter);
  a.use("/api/org/notifications", orgNotificationsRouter);
  a.use("/api/parent", parentRouter);
});

// ---------------------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------------------

const addDays = (date: string, days: number): string => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
};

let today = "";
let orgA: Types.ObjectId;
let orgB: Types.ObjectId;
const users: Record<string, IUser> = {};
const students: Record<string, string> = {};

/** A client signed in as one of the fixture users (tokens carry the current permissions). */
const as = async (name: string): Promise<Client> => {
  const user = await User.findById(users[name]!._id);
  return Client.withAccessToken(generateAccessToken(user!));
};

const staff = (name: string, email: string, org: Types.ObjectId, staffRole: string, isActive = true) => ({
  name,
  email,
  passwordHash: "x",
  role: "staff",
  organizationId: org,
  staffRole,
  isActive
});

const seed = async () => {
  today = schoolToday();
  await Promise.all(
    [User, Organization, Student, ClassAssignment, SubstituteAssignment, AttendanceRecord, Notification].map((m) =>
      (m as unknown as { deleteMany: (f: object) => Promise<unknown> }).deleteMany({})
    )
  );
  const [a, b] = await Organization.create([
    {
      name: "School A",
      code: "school-a",
      grades: [
        { label: "LKG", sections: [] },
        { label: "5", sections: ["A", "B"] }
      ],
      // No weekly off days, so "today" is always a school day whatever day the tests run.
      attendance: { sessionsPerDay: 1, weeklyOffDays: [] }
    },
    { name: "School B", code: "school-b", grades: [{ label: "5", sections: ["A"] }] }
  ]);
  orgA = a!._id as Types.ObjectId;
  orgB = b!._id as Types.ObjectId;

  const kids = await Student.create(
    [
      ["aarav", "Aarav", "5", "A"],
      ["bhavya", "Bhavya", "5", "A"],
      ["chetan", "Chetan", "5", "A"],
      ["divya", "Divya", "5", "B"],
      ["esha", "Esha", "LKG", undefined]
    ].map(([key, name, grade, section]) => ({
      organizationId: orgA,
      name,
      grade,
      ...(section ? { section } : {}),
      parentName: `${key} parent`,
      parentPhone: "9876500000",
      academicYear: "2026-27"
    }))
  );
  for (const kid of kids) students[kid.name.toLowerCase()] = String(kid._id);
  const otherSchoolKid = await Student.create({
    organizationId: orgB,
    name: "Farhan",
    grade: "5",
    section: "A",
    parentName: "p",
    parentPhone: "9876500001",
    academicYear: "2026-27"
  });
  students.farhan = String(otherSchoolKid._id);

  const created = await User.create([
    { name: "Admin A", email: "admin@a.test", passwordHash: "x", role: "orgAdmin", organizationId: orgA },
    { name: "Admin B", email: "admin@b.test", passwordHash: "x", role: "orgAdmin", organizationId: orgB },
    staff("Asha Class", "asha@a.test", orgA, "teacher"),
    staff("Ravi Sub", "ravi@a.test", orgA, "teacher"),
    staff("Meera Maths", "meera@a.test", orgA, "teacher"),
    staff("Kiran Fees", "kiran@a.test", orgA, "accountant"),
    staff("Old Teacher", "old@a.test", orgA, "teacher", false),
    staff("Bina B", "bina@b.test", orgB, "teacher"),
    {
      name: "Aarav Parent",
      email: "aarav.parent@a.test",
      passwordHash: "x",
      phone: "9876500000",
      role: "parent",
      organizationId: orgA,
      parentStudentIds: [kids[0]!._id]
    },
    {
      name: "Divya Parent",
      email: "divya.parent@a.test",
      passwordHash: "x",
      phone: "9876500002",
      role: "parent",
      organizationId: orgA,
      parentStudentIds: [kids[3]!._id]
    }
  ]);
  const keys = ["adminA", "adminB", "asha", "ravi", "meera", "kiran", "old", "bina", "aaravParent", "divyaParent"];
  created.forEach((user, index) => {
    users[keys[index]!] = user;
  });
};

const id = (name: string) => String(users[name]!._id);
const q = (params: Record<string, string>) => `?${new URLSearchParams(params).toString()}`;

/** Makes Asha the class teacher of 5-A, through the admin route. */
const assignAsha = async () => {
  const admin = await as("adminA");
  const res = await admin.put("/api/org/classes/class-teacher", { grade: "5", section: "A", teacherId: id("asha") });
  assert.equal(res.status, 200, JSON.stringify(res.body));
};

const sheet = (overrides: Record<string, string> = {}) => [
  { studentId: students.aarav, status: overrides.aarav ?? "present" },
  { studentId: students.bhavya, status: overrides.bhavya ?? "present" },
  { studentId: students.chetan, status: overrides.chetan ?? "present" }
];

const mark5A = (client: Client, body: Record<string, unknown> = {}) =>
  client.put("/api/attendance/class", {
    grade: "5",
    section: "A",
    date: today,
    session: "day",
    entries: sheet(),
    ...body
  });

let stop: () => Promise<void>;
before(async () => {
  stop = await startTestServer(app, [
    User,
    Organization,
    Student,
    ClassAssignment,
    SubstituteAssignment,
    AttendanceRecord,
    Notification
  ]);
});
after(async () => {
  await stop?.();
});
beforeEach(seed);

// ---------------------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------------------

describe("attendance settings", () => {
  it("defaults to once a day with Sunday off, and only the admin can change them", async () => {
    const adminB = await as("adminB");
    const defaults = await adminB.get("/api/attendance/settings");
    assert.equal(defaults.status, 200);
    assert.equal(defaults.body.data.sessionsPerDay, 1);
    assert.deepEqual(defaults.body.data.weeklyOffDays, [0]);
    assert.deepEqual(defaults.body.data.sessions, [{ key: "day", label: "Attendance" }]);

    const admin = await as("adminA");
    const saved = await admin.put("/api/attendance/settings", {
      sessionsPerDay: 2,
      morningLabel: "Forenoon",
      afternoonLabel: "",
      weeklyOffDays: [0, 6, 6]
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.deepEqual(saved.body.data.sessions, [
      { key: "am", label: "Forenoon" },
      { key: "pm", label: "Afternoon" }
    ]);
    assert.deepEqual(saved.body.data.weeklyOffDays, [0, 6]);
    // Switching once ↔ twice a day starts tomorrow; today stays once a day.
    assert.equal(saved.body.data.sessionsPerDayFrom, addDays(today, 1));
    assert.equal(saved.body.data.previousSessionsPerDay, 1);

    // Teachers can read the settings but not change them.
    const asha = await as("asha");
    assert.equal((await asha.get("/api/attendance/settings")).body.data.sessionsPerDay, 2);
    assert.equal((await asha.put("/api/attendance/settings", { sessionsPerDay: 1, weeklyOffDays: [] })).status, 403);

    for (const bad of [
      { sessionsPerDay: 3, weeklyOffDays: [] },
      { sessionsPerDay: 1, weeklyOffDays: [0, 1, 2, 3, 4, 5, 6] },
      { sessionsPerDay: 1, weeklyOffDays: [7] },
      { sessionsPerDay: 2, morningLabel: "Same", afternoonLabel: "same", weeklyOffDays: [] },
      { sessionsPerDay: 1, morningLabel: "x".repeat(31), weeklyOffDays: [] }
    ]) {
      assert.equal((await admin.put("/api/attendance/settings", bad)).status, 400, JSON.stringify(bad));
    }
    // The other school is untouched.
    assert.equal((await adminB.get("/api/attendance/settings")).body.data.sessionsPerDay, 1);
  });
});

describe("assigning teachers to classes", () => {
  it("lists the school's classes and sets, replaces and clears the class teacher", async () => {
    const admin = await as("adminA");
    const list = await admin.get("/api/org/classes");
    assert.equal(list.status, 200);
    assert.deepEqual(
      list.body.data.classes.map((c: { label: string; studentCount: number }) => [c.label, c.studentCount]),
      [
        ["LKG", 1],
        ["5-A", 3],
        ["5-B", 1]
      ]
    );
    // Only active teachers are offered.
    assert.deepEqual(
      list.body.data.teachers.map((t: { name: string }) => t.name),
      ["Asha Class", "Meera Maths", "Ravi Sub"]
    );

    await assignAsha();
    const replaced = await admin.put("/api/org/classes/class-teacher", { grade: "5", section: "A", teacherId: id("ravi") });
    assert.equal(replaced.status, 200);
    let fiveA = (await admin.get("/api/org/classes")).body.data.classes[1];
    assert.equal(fiveA.classTeacher.name, "Ravi Sub");
    assert.equal(await ClassAssignment.countDocuments({ kind: "classTeacher" }), 1);

    // A grade without sections is a class too.
    const lkg = await admin.put("/api/org/classes/class-teacher", { grade: "LKG", section: "", teacherId: id("asha") });
    assert.equal(lkg.status, 200);

    await admin.put("/api/org/classes/class-teacher", { grade: "5", section: "A", teacherId: null });
    fiveA = (await admin.get("/api/org/classes")).body.data.classes[1];
    assert.equal(fiveA.classTeacher, null);
  });

  it("accepts only active teachers of the same school, and real classes", async () => {
    const admin = await as("adminA");
    for (const teacherId of [id("kiran"), id("old"), id("bina"), id("adminA"), "nope"]) {
      const res = await admin.put("/api/org/classes/class-teacher", { grade: "5", section: "A", teacherId });
      assert.equal(res.status, 400, teacherId);
      assert.equal(res.body.code, "NOT_A_TEACHER");
    }
    for (const [grade, section] of [["5", "C"], ["6", "A"], ["LKG", "A"], ["5", ""]]) {
      const res = await admin.put("/api/org/classes/class-teacher", { grade, section, teacherId: id("asha") });
      assert.equal(res.status, 400, `${grade}-${section}`);
    }
  });

  it("adds and removes subject teachers", async () => {
    const admin = await as("adminA");
    const add = (teacher: string, subject: string) =>
      admin.post("/api/org/classes/subject-teachers", { grade: "5", section: "A", teacherId: id(teacher), subject });
    const maths = await add("meera", "Mathematics");
    assert.equal(maths.status, 201);
    assert.equal((await add("meera", "Mathematics")).body.code, "DUPLICATE");
    assert.equal((await add("meera", "Science")).status, 201);
    assert.equal((await add("meera", " ")).status, 400);

    const fiveA = (await admin.get("/api/org/classes")).body.data.classes[1];
    assert.deepEqual(
      fiveA.subjectTeachers.map((s: { subject: string }) => s.subject),
      ["Mathematics", "Science"]
    );

    // Another school's admin cannot remove it.
    const adminB = await as("adminB");
    assert.equal((await adminB.delete(`/api/org/classes/subject-teachers/${maths.body.data._id}`)).status, 404);
    assert.equal((await admin.delete(`/api/org/classes/subject-teachers/${maths.body.data._id}`)).status, 200);
    assert.equal((await admin.delete(`/api/org/classes/subject-teachers/${maths.body.data._id}`)).status, 404);
  });

  it("checks substitute dates, overlaps and who can cover", async () => {
    await assignAsha();
    const admin = await as("adminA");
    const sub = (body: Record<string, unknown>) =>
      admin.post("/api/org/classes/substitutes", { grade: "5", section: "A", teacherId: id("ravi"), ...body });

    assert.equal((await sub({ fromDate: addDays(today, -1), toDate: today })).status, 400);
    assert.equal((await sub({ fromDate: addDays(today, 2), toDate: addDays(today, 1) })).status, 400);
    assert.equal((await sub({ fromDate: today, toDate: addDays(today, 60) })).status, 400);
    assert.equal((await sub({ fromDate: "2026-02-30", toDate: today })).status, 400);
    assert.equal(
      (await sub({ fromDate: today, toDate: today, teacherId: id("asha") })).body.code,
      "IS_CLASS_TEACHER"
    );
    assert.equal((await sub({ fromDate: today, toDate: today, teacherId: id("kiran") })).body.code, "NOT_A_TEACHER");

    const first = await sub({ fromDate: today, toDate: addDays(today, 2), reason: "Asha on leave" });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    const overlap = await sub({ fromDate: addDays(today, 2), toDate: addDays(today, 3), teacherId: id("meera") });
    assert.equal(overlap.body.code, "OVERLAP");
    assert.equal((await sub({ fromDate: addDays(today, 3), toDate: addDays(today, 3), teacherId: id("meera") })).status, 201);

    const listed = (await admin.get("/api/org/classes")).body.data.classes[1].substitutes;
    assert.deepEqual(
      listed.map((s: { teacher: { name: string }; current: boolean }) => [s.teacher.name, s.current]),
      [
        ["Ravi Sub", true],
        ["Meera Maths", false]
      ]
    );
    assert.equal((await admin.delete(`/api/org/classes/substitutes/${first.body.data._id}`)).status, 200);
  });

  it("is for the school admin only", async () => {
    for (const who of ["asha", "kiran", "aaravParent"]) {
      const client = await as(who);
      assert.equal((await client.get("/api/org/classes")).status, 403, who);
      assert.equal(
        (await client.put("/api/org/classes/class-teacher", { grade: "5", section: "A", teacherId: id("asha") })).status,
        403,
        who
      );
    }
  });
});

describe("marking attendance", () => {
  it("the class teacher marks today's attendance for the whole class", async () => {
    await assignAsha();
    const asha = await as("asha");

    const mine = await asha.get("/api/attendance/my-classes");
    assert.equal(mine.status, 200);
    assert.deepEqual(
      mine.body.data.classes.map((c: { label: string; canMark: boolean; studentCount: number }) => [c.label, c.canMark, c.studentCount]),
      [["5-A", true, 3]]
    );
    assert.equal(mine.body.data.classes[0].sessions[0].marked, false);

    const blank = await asha.get(`/api/attendance/class${q({ grade: "5", section: "A" })}`);
    assert.equal(blank.status, 200);
    assert.equal(blank.body.data.canEdit, true);
    assert.deepEqual(
      blank.body.data.students.map((s: { name: string; status: string | null }) => [s.name, s.status]),
      [
        ["Aarav", null],
        ["Bhavya", null],
        ["Chetan", null]
      ]
    );

    const saved = await mark5A(asha, { entries: sheet({ bhavya: "absent", chetan: "late" }) });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.deepEqual(saved.body.data.counts, { present: 1, absent: 1, late: 1, leave: 0 });
    assert.equal(saved.body.data.record.markedByRole, "classTeacher");

    // Saving again updates the same sheet, and records who changed it.
    const again = await mark5A(asha, { entries: sheet({ bhavya: "leave" }) });
    assert.equal(again.status, 200);
    assert.equal(await AttendanceRecord.countDocuments(), 1);
    assert.equal(again.body.data.record.updatedByName, "Asha Class");

    const marked = await asha.get("/api/attendance/my-classes");
    assert.equal(marked.body.data.classes[0].sessions[0].marked, true);
  });

  it("insists on exactly the class's students and valid statuses", async () => {
    await assignAsha();
    const asha = await as("asha");
    const missing = await mark5A(asha, { entries: sheet().slice(0, 2) });
    assert.equal(missing.status, 409);
    assert.equal(missing.body.code, "STUDENTS_CHANGED");
    const extra = await mark5A(asha, { entries: [...sheet(), { studentId: students.divya, status: "present" }] });
    assert.equal(extra.body.code, "STUDENTS_CHANGED");
    const otherSchool = await mark5A(asha, {
      entries: [...sheet().slice(0, 2), { studentId: students.farhan, status: "present" }]
    });
    assert.equal(otherSchool.body.code, "STUDENTS_CHANGED");
    assert.equal((await mark5A(asha, { entries: sheet({ aarav: "sleeping" }) })).status, 400);
    assert.equal((await mark5A(asha, { entries: [...sheet(), sheet()[0]] })).status, 400);
    assert.equal((await mark5A(asha, { entries: "all present" })).status, 400);
    assert.equal((await mark5A(asha, { session: undefined })).status, 400);
    assert.equal((await mark5A(asha, { session: "am" })).status, 400);
    assert.equal(await AttendanceRecord.countDocuments(), 0);
  });

  it("keeps teachers to their own classes, and subject teachers to viewing", async () => {
    await assignAsha();
    const admin = await as("adminA");
    await admin.post("/api/org/classes/subject-teachers", { grade: "5", section: "A", teacherId: id("meera"), subject: "Maths" });

    const asha = await as("asha");
    const otherClass = await asha.get(`/api/attendance/class${q({ grade: "5", section: "B" })}`);
    assert.equal(otherClass.status, 403);
    assert.equal(otherClass.body.code, "NOT_YOUR_CLASS");
    const markOther = await asha.put("/api/attendance/class", {
      grade: "5",
      section: "B",
      date: today,
      session: "day",
      entries: [{ studentId: students.divya, status: "present" }]
    });
    assert.equal(markOther.status, 403);

    const meera = await as("meera");
    const view = await meera.get(`/api/attendance/class${q({ grade: "5", section: "A" })}`);
    assert.equal(view.status, 200);
    assert.equal(view.body.data.canEdit, false);
    assert.equal((await mark5A(meera)).body.code, "VIEW_ONLY");
    assert.deepEqual((await meera.get("/api/attendance/my-classes")).body.data.classes[0].subjects, ["Maths"]);

    // Staff who are not teachers have no classes, even with a leftover assignment.
    await ClassAssignment.create({
      organizationId: orgA,
      academicYear: "2026-27",
      grade: "5",
      section: "B",
      teacherId: users.kiran!._id,
      kind: "classTeacher"
    });
    const kiran = await as("kiran");
    assert.deepEqual((await kiran.get("/api/attendance/my-classes")).body.data.classes, []);
    assert.equal((await kiran.get(`/api/attendance/class${q({ grade: "5", section: "B" })}`)).status, 403);

    // Teachers of another school never reach this school's classes.
    const bina = await as("bina");
    assert.equal((await bina.get(`/api/attendance/class${q({ grade: "5", section: "A" })}`)).status, 403);
    // Parents cannot use the staff routes at all.
    const parent = await as("aaravParent");
    assert.equal((await parent.get(`/api/attendance/class${q({ grade: "5", section: "A" })}`)).status, 403);
  });

  it("lets teachers mark only today; the admin can correct past days but not the future", async () => {
    await assignAsha();
    const asha = await as("asha");
    const yesterday = addDays(today, -1);
    const tomorrow = addDays(today, 1);

    assert.equal((await mark5A(asha, { date: yesterday })).body.code, "PAST_DAY");
    assert.equal((await mark5A(asha, { date: tomorrow })).body.code, "FUTURE_DATE");
    const pastView = await asha.get(`/api/attendance/class${q({ grade: "5", section: "A", date: yesterday })}`);
    assert.equal(pastView.status, 200);
    assert.equal(pastView.body.data.canEdit, false);

    const admin = await as("adminA");
    const corrected = await mark5A(admin, { date: yesterday, entries: sheet({ aarav: "absent" }) });
    assert.equal(corrected.status, 200, JSON.stringify(corrected.body));
    assert.equal(corrected.body.data.record.markedByRole, "admin");
    assert.equal((await mark5A(admin, { date: tomorrow })).body.code, "FUTURE_DATE");
    assert.equal((await mark5A(admin, { date: "2026-13-01" })).status, 400);
  });

  it("blocks teachers on weekly off days, while the admin can still record a special working day", async () => {
    await assignAsha();
    await Organization.updateOne({ _id: orgA }, { $set: { "attendance.weeklyOffDays": [weekdayOf(today)] } });
    const asha = await as("asha");
    const res = await mark5A(asha);
    assert.equal(res.status, 403);
    assert.equal(res.body.code, "OFF_DAY");
    assert.equal((await asha.get("/api/attendance/my-classes")).body.data.offDay, true);
    assert.equal((await mark5A(await as("adminA"))).status, 200);
  });

  it("keeps a student who has left in the day's sheet they were marked in", async () => {
    await assignAsha();
    const asha = await as("asha");
    await mark5A(asha);
    await Student.updateOne({ _id: students.chetan }, { $set: { status: "inactive" } });

    const view = await asha.get(`/api/attendance/class${q({ grade: "5", section: "A" })}`);
    const chetan = view.body.data.students.find((s: { name: string }) => s.name === "Chetan");
    assert.equal(chetan.inClass, false);
    assert.equal(chetan.status, "present");
    assert.equal((await mark5A(asha)).status, 200);

    // A new day's sheet has only the current class.
    const admin = await as("adminA");
    const yesterday = await admin.get(`/api/attendance/class${q({ grade: "5", section: "A", date: addDays(today, -1) })}`);
    assert.equal(yesterday.body.data.students.length, 2);
  });

  it("stops a deactivated teacher, or one no longer in the Teacher role, at once", async () => {
    await assignAsha();
    const asha = await as("asha");
    await User.updateOne({ _id: users.asha!._id }, { $set: { staffRole: "office" } });
    // The token is still valid; the teacher check reads the account on every request.
    assert.equal((await mark5A(asha)).body.code, "NOT_YOUR_CLASS");
    assert.deepEqual((await asha.get("/api/attendance/my-classes")).body.data.classes, []);

    await User.updateOne({ _id: users.asha!._id }, { $set: { staffRole: "teacher", isActive: false } });
    const blocked = await mark5A(asha);
    assert.equal(blocked.status, 401);
    assert.equal(blocked.body.code, "SESSION_REVOKED");
  });
});

describe("substitutes", () => {
  it("can mark the class only on the days they cover", async () => {
    await assignAsha();
    const ravi = await as("ravi");
    assert.equal((await mark5A(ravi)).body.code, "NOT_YOUR_CLASS");

    const admin = await as("adminA");
    const later = await admin.post("/api/org/classes/substitutes", {
      grade: "5",
      section: "A",
      teacherId: id("ravi"),
      fromDate: addDays(today, 1),
      toDate: addDays(today, 2)
    });
    assert.equal(later.status, 201);
    assert.equal((await mark5A(ravi)).body.code, "NOT_YOUR_CLASS");
    assert.deepEqual((await ravi.get("/api/attendance/my-classes")).body.data.classes, []);
    const tomorrowClasses = await ravi.get(`/api/attendance/my-classes${q({ date: addDays(today, 1) })}`);
    assert.equal(tomorrowClasses.body.data.classes[0].substituteUntil, addDays(today, 2));

    await SubstituteAssignment.deleteMany({});
    await admin.post("/api/org/classes/substitutes", {
      grade: "5",
      section: "A",
      teacherId: id("ravi"),
      fromDate: today,
      toDate: today
    });
    const saved = await mark5A(ravi, { entries: sheet({ aarav: "absent" }) });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.data.record.markedByRole, "substitute");
    assert.equal(saved.body.data.record.markedByName, "Ravi Sub");

    // The class teacher can still mark too, and the change is recorded.
    const asha = await as("asha");
    const fixed = await mark5A(asha);
    assert.equal(fixed.body.data.record.markedByName, "Ravi Sub");
    assert.equal(fixed.body.data.record.updatedByName, "Asha Class");
  });
});

describe("twice a day", () => {
  it("keeps morning and afternoon separate and starts the afternoon from the morning", async () => {
    await assignAsha();
    await Organization.updateOne({ _id: orgA }, { $set: { "attendance.sessionsPerDay": 2 } });
    const asha = await as("asha");

    assert.equal((await mark5A(asha, { session: "day" })).status, 400);
    assert.equal((await mark5A(asha, { session: "am", entries: sheet({ bhavya: "absent" }) })).status, 200);

    const afternoon = await asha.get(`/api/attendance/class${q({ grade: "5", section: "A", session: "pm" })}`);
    assert.equal(afternoon.body.data.prefilledFrom, "am");
    assert.equal(afternoon.body.data.record, null);
    assert.equal(
      afternoon.body.data.students.find((s: { name: string }) => s.name === "Bhavya").status,
      "absent"
    );
    assert.equal((await mark5A(asha, { session: "pm" })).status, 200);
    assert.equal(await AttendanceRecord.countDocuments(), 2);

    const overview = await (await as("adminA")).get("/api/attendance/overview");
    const fiveA = overview.body.data.classes.find((c: { label: string }) => c.label === "5-A");
    assert.deepEqual(
      fiveA.sessions.map((s: { key: string; counts: { absent: number } }) => [s.key, s.counts.absent]),
      [
        ["am", 1],
        ["pm", 0]
      ]
    );
    assert.equal(fiveA.classTeacher, "Asha Class");
    const fiveB = overview.body.data.classes.find((c: { label: string }) => c.label === "5-B");
    assert.equal(fiveB.sessions[0].marked, false);
  });
});

describe("changing how often attendance is taken", () => {
  it("starts the change tomorrow, so today's sheets stay as marked", async () => {
    await assignAsha();
    const asha = await as("asha");
    const admin = await as("adminA");
    assert.equal((await mark5A(asha, { entries: sheet({ chetan: "absent" }) })).status, 200);

    const saved = await admin.put("/api/attendance/settings", { sessionsPerDay: 2, weeklyOffDays: [] });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const tomorrow = addDays(today, 1);
    assert.equal(saved.body.data.sessionsPerDayFrom, tomorrow);

    // Today is still once a day everywhere: the overview, My Classes and the sheet.
    const overview = await admin.get("/api/attendance/overview");
    const fiveA = overview.body.data.classes.find((c: { label: string }) => c.label === "5-A");
    assert.deepEqual(
      fiveA.sessions.map((s: { key: string; marked: boolean }) => [s.key, s.marked]),
      [["day", true]]
    );
    const mine = await asha.get("/api/attendance/my-classes");
    assert.deepEqual(mine.body.data.sessions.map((s: { key: string }) => s.key), ["day"]);
    assert.equal(mine.body.data.classes[0].sessions[0].absent, 1);
    assert.equal((await mark5A(asha, { session: "am" })).status, 400);
    assert.equal((await mark5A(asha)).status, 200);

    // From tomorrow the class has a morning and an afternoon sheet.
    const next = await admin.get(`/api/attendance/overview${q({ date: tomorrow })}`);
    assert.deepEqual(next.body.data.sessions.map((s: { key: string }) => s.key), ["am", "pm"]);
    const nextSheet = await admin.get(`/api/attendance/class${q({ grade: "5", section: "A", date: tomorrow, session: "am" })}`);
    assert.equal(nextSheet.status, 200);
    assert.equal(nextSheet.body.data.reason, "Attendance can't be marked for a future date");

    // Choosing today's mode again cancels the change that had not started.
    const back = await admin.put("/api/attendance/settings", { sessionsPerDay: 1, weeklyOffDays: [] });
    assert.equal(back.body.data.sessionsPerDayFrom, null);
    const cancelled = await admin.get(`/api/attendance/overview${q({ date: tomorrow })}`);
    assert.deepEqual(cancelled.body.data.sessions.map((s: { key: string }) => s.key), ["day"]);
  });
});

describe("parents", () => {
  const parentAlerts = async (who: string) =>
    ((await (await as(who)).get("/api/parent/notifications")).body.data.items as { type: string; title: string }[]).filter(
      (n) => n.type === "attendance"
    );

  it("get one absence alert per session, withdrawn when corrected", async () => {
    await assignAsha();
    const asha = await as("asha");

    await mark5A(asha, { entries: sheet({ aarav: "absent" }) });
    let alerts = await parentAlerts("aaravParent");
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0]!.title, "Aarav was marked absent");

    await mark5A(asha, { entries: sheet({ aarav: "absent" }) });
    assert.equal((await parentAlerts("aaravParent")).length, 1);

    await mark5A(asha, { entries: sheet({ aarav: "late" }) });
    assert.equal((await parentAlerts("aaravParent")).length, 0);

    await mark5A(asha, { entries: sheet({ aarav: "absent" }) });
    assert.equal((await parentAlerts("aaravParent")).length, 1);
    assert.equal(await Notification.countDocuments({ type: "attendance" }), 1);

    // Other families never see it, and it stays out of the admin's notice list.
    assert.equal((await parentAlerts("divyaParent")).length, 0);
    const adminList = await (await as("adminA")).get("/api/org/notifications");
    assert.equal(adminList.status, 200);
    assert.equal(adminList.body.data.length, 0);
  });

  it("an alert names the child, and comes back unread when the absence is marked again", async () => {
    await assignAsha();
    const asha = await as("asha");
    const parent = await as("aaravParent");
    type Item = { id: string; type: string; read: boolean; studentId: string | null };
    const alert = async () =>
      ((await parent.get("/api/parent/notifications")).body.data.items as Item[]).find((n) => n.type === "attendance");

    await mark5A(asha, { entries: sheet({ aarav: "absent" }) });
    const first = await alert();
    assert.equal(first?.studentId, students.aarav);
    assert.equal(first?.read, false);
    assert.equal((await parent.post(`/api/parent/notifications/${first!.id}/read`, {})).status, 200);
    assert.equal((await alert())?.read, true);

    // Corrected, then marked absent again: the parent must see it as new.
    await mark5A(asha, { entries: sheet({ aarav: "present" }) });
    await mark5A(asha, { entries: sheet({ aarav: "absent" }) });
    const again = await alert();
    assert.equal(again?.id, first!.id);
    assert.equal(again?.read, false);
  });

  it("see today's attendance on each child", async () => {
    await assignAsha();
    const parent = await as("aaravParent");
    type Child = { _id: string; attendanceToday: { date: string; status: string | null } };
    const todayOf = async () =>
      ((await parent.get("/api/parent/children")).body.data as Child[]).find((c) => c._id === students.aarav)!
        .attendanceToday;

    assert.deepEqual(await todayOf(), { date: today, status: null, sessions: {} });
    await mark5A(await as("asha"), { entries: sheet({ aarav: "late" }) });
    assert.equal((await todayOf()).status, "late");
  });

  it("see their own child's month of attendance and nobody else's", async () => {
    await assignAsha();
    const admin = await as("adminA");
    await mark5A(admin, { date: addDays(today, -1), entries: sheet({ aarav: "absent" }) });
    await mark5A(admin, { date: today, entries: sheet({ aarav: "late" }) });

    const parent = await as("aaravParent");
    const month = today.slice(0, 7);
    const res = await parent.get(`/api/parent/children/${students.aarav}/attendance${q({ month })}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const days = res.body.data.days as { date: string; sessions: Record<string, string> }[];
    assert.deepEqual(days.find((d) => d.date === today)?.sessions, { day: "late" });
    if (addDays(today, -1).startsWith(month)) {
      assert.equal(res.body.data.summary.marked, 2);
      assert.equal(res.body.data.summary.percentage, 50);
    } else {
      assert.equal(res.body.data.summary.percentage, 100);
    }

    assert.equal((await parent.get(`/api/parent/children/${students.divya}/attendance`)).status, 403);
    assert.equal((await parent.get(`/api/parent/children/${students.farhan}/attendance`)).status, 403);
    assert.equal((await parent.get(`/api/parent/children/${students.aarav}/attendance${q({ month: "2026-13" })}`)).status, 400);
  });
});

describe("admin summary", () => {
  it("totals each student's month and exports it to Excel", async () => {
    await assignAsha();
    const admin = await as("adminA");
    await mark5A(admin, { entries: sheet({ aarav: "absent", bhavya: "late" }) });

    const month = today.slice(0, 7);
    const summary = await admin.get(`/api/attendance/summary${q({ grade: "5", section: "A", month })}`);
    assert.equal(summary.status, 200);
    assert.equal(summary.body.data.sessionsMarked, 1);
    const byName = Object.fromEntries(
      summary.body.data.students.map((s: { name: string; percentage: number }) => [s.name, s.percentage])
    );
    assert.deepEqual(byName, { Aarav: 0, Bhavya: 100, Chetan: 100 });

    const file = await admin.get(`/api/attendance/summary/export${q({ grade: "5", section: "A", month })}`);
    assert.equal(file.status, 200);
    assert.match(file.contentType, /spreadsheetml/);
    assert.ok(file.bytes && file.bytes.length > 100);

    const asha = await as("asha");
    assert.equal((await asha.get(`/api/attendance/summary${q({ grade: "5", section: "A", month })}`)).status, 403);
    assert.equal((await asha.get("/api/attendance/overview")).status, 403);
  });
});
