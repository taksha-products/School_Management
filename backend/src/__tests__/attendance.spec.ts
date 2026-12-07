import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  parseAttendanceSettings,
  resolveAttendanceSettings,
  scheduleSessionsPerDay,
  sessionLabel,
  sessionsOn,
  sessionsPerDayOn
} from "../config/attendance";
import { absenceAlertKey } from "../services/attendanceAlerts";
import { dayStatus } from "../services/parentAttendance";
import { canMarkAs, classLabel, parseClassRef, schoolClasses } from "../services/classAccess";
import { addDays, daysBetween, isSchoolDate, monthRange, schoolToday, weekdayOf } from "../utils/schoolDate";

describe("school dates", () => {
  it("uses the date in India, not UTC", () => {
    // 20:00 UTC on 6 Dec is 01:30 on 7 Dec in India.
    assert.equal(schoolToday(new Date("2026-12-06T20:00:00Z")), "2026-12-07");
    assert.equal(schoolToday(new Date("2026-12-06T18:29:00Z")), "2026-12-06");
  });

  it("accepts only real calendar dates", () => {
    assert.ok(isSchoolDate("2028-02-29"));
    for (const bad of ["2026-02-29", "2026-02-30", "2026-13-01", "2026-1-01", "07-12-2026", "", null, 20261207]) {
      assert.equal(isSchoolDate(bad), false, String(bad));
    }
  });

  it("finds weekdays, day gaps and month ranges", () => {
    assert.equal(weekdayOf("2026-12-06"), 0); // Sunday
    assert.equal(weekdayOf("2026-12-07"), 1);
    assert.equal(daysBetween("2026-12-30", "2027-01-02"), 3);
    assert.deepEqual(monthRange("2028-02"), { from: "2028-02-01", to: "2028-02-29" });
    assert.deepEqual(monthRange("2026-12"), { from: "2026-12-01", to: "2026-12-31" });
    assert.equal(monthRange("2026-13"), null);
    assert.equal(monthRange("2026-1"), null);
  });
});

describe("attendance settings", () => {
  it("defaults to once a day with Sunday off", () => {
    const settings = resolveAttendanceSettings(undefined);
    assert.equal(settings.sessionsPerDay, 1);
    assert.deepEqual(settings.weeklyOffDays, [0]);
    assert.deepEqual(settings.sessions, [{ key: "day", label: "Attendance" }]);
  });

  it("names the two sessions and keeps labels for older keys", () => {
    const settings = resolveAttendanceSettings({ sessionsPerDay: 2, morningLabel: " Forenoon ", weeklyOffDays: [6, 0, 6] });
    assert.deepEqual(settings.sessions.map((s) => s.label), ["Forenoon", "Afternoon"]);
    assert.deepEqual(settings.weeklyOffDays, [0, 6]);
    assert.equal(sessionLabel(settings, "day"), "Attendance");
  });

  it("checks an update from the admin", () => {
    assert.deepEqual(parseAttendanceSettings({ sessionsPerDay: 2, weeklyOffDays: [6, 0] }), {
      ok: true,
      value: { sessionsPerDay: 2, morningLabel: "Morning", afternoonLabel: "Afternoon", weeklyOffDays: [0, 6] }
    });
    for (const bad of [
      { sessionsPerDay: "2", weeklyOffDays: [] },
      { sessionsPerDay: 1 },
      { sessionsPerDay: 1, weeklyOffDays: [1.5] },
      { sessionsPerDay: 1, weeklyOffDays: [0, 1, 2, 3, 4, 5, 6] },
      { sessionsPerDay: 2, morningLabel: "AM", afternoonLabel: "am", weeklyOffDays: [] },
      { sessionsPerDay: 1, morningLabel: 5, weeklyOffDays: [] }
    ]) {
      assert.equal(parseAttendanceSettings(bad).ok, false, JSON.stringify(bad));
    }
  });
});

describe("changing how often attendance is taken", () => {
  it("adds days across months and years", () => {
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(addDays("2026-03-01", -1), "2026-02-28");
  });

  it("starts a change tomorrow and keeps the old mode for earlier days", () => {
    const before = resolveAttendanceSettings({ sessionsPerDay: 1 });
    const change = scheduleSessionsPerDay(before, 2, "2026-12-07");
    assert.deepEqual(change, { sessionsPerDay: 2, sessionsPerDayFrom: "2026-12-08", previousSessionsPerDay: 1 });

    const after = resolveAttendanceSettings({ ...change, weeklyOffDays: [] });
    assert.equal(sessionsPerDayOn(after, "2026-12-07"), 1);
    assert.equal(sessionsPerDayOn(after, "2026-12-08"), 2);
    assert.deepEqual(sessionsOn(after, "2026-12-01").map((s) => s.key), ["day"]);
    assert.deepEqual(sessionsOn(after, "2026-12-09").map((s) => s.key), ["am", "pm"]);
  });

  it("cancels a waiting change when today's mode is chosen again", () => {
    const pending = resolveAttendanceSettings({ sessionsPerDay: 2, sessionsPerDayFrom: "2026-12-08", previousSessionsPerDay: 1 });
    assert.deepEqual(scheduleSessionsPerDay(pending, 1, "2026-12-07"), {
      sessionsPerDay: 1,
      sessionsPerDayFrom: undefined,
      previousSessionsPerDay: undefined
    });
    // Once the change has started, switching back again waits for the next day too.
    assert.deepEqual(scheduleSessionsPerDay(pending, 1, "2026-12-10"), {
      sessionsPerDay: 1,
      sessionsPerDayFrom: "2026-12-11",
      previousSessionsPerDay: 2
    });
  });
});

describe("a child's day at a glance", () => {
  it("shows the most important status of the day's sessions", () => {
    assert.equal(dayStatus([]), null);
    assert.equal(dayStatus(["present"]), "present");
    assert.equal(dayStatus(["present", "absent"]), "absent");
    assert.equal(dayStatus(["late", "leave"]), "late");
    assert.equal(dayStatus(["leave", "present"]), "leave");
  });
});

describe("classes", () => {
  const config = {
    institutionType: "school" as const,
    grades: [
      { label: "LKG", sections: [] },
      { label: "5", sections: ["A", "B"] }
    ]
  };

  it("lists a grade without sections as one class, in the school's order", () => {
    assert.deepEqual(schoolClasses(config).map(classLabel), ["LKG", "5-A", "5-B"]);
  });

  it("accepts only the school's own classes", () => {
    assert.deepEqual(parseClassRef(config, "5", " A "), { grade: "5", section: "A" });
    assert.deepEqual(parseClassRef(config, "LKG", undefined), { grade: "LKG", section: "" });
    assert.equal(parseClassRef(config, "5", ""), null);
    assert.equal(parseClassRef(config, "LKG", "A"), null);
    assert.equal(parseClassRef(config, ["5"], "A"), null);
  });

  it("lets class teachers and substitutes mark, and subject teachers only view", () => {
    assert.equal(canMarkAs({ classTeacher: true, subjects: [], substituteUntil: null }), "classTeacher");
    assert.equal(canMarkAs({ classTeacher: false, subjects: [], substituteUntil: "2026-12-08" }), "substitute");
    assert.equal(canMarkAs({ classTeacher: false, subjects: ["Maths"], substituteUntil: null }), null);
  });

  it("keys absence alerts by day, session and student", () => {
    assert.equal(absenceAlertKey("2026-12-07", "am", "abc"), "attendance:2026-12-07:am:abc");
  });
});
