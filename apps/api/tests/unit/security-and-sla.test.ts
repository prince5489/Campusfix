import { describe, it, expect } from "vitest";
import { addMinutesWithWorkingHours, calculateSlaDeadlines } from "../../src/modules/sla/sla-calculator.js";
import { verifyMagicBytes } from "../../src/modules/uploads/storage.service.js";

describe("SLA Deadline Calculator", () => {
  it("calculates 24/7 deadlines accurately for critical priority", () => {
    const start = new Date("2026-12-28T10:00:00.000Z");
    const out = calculateSlaDeadlines(start, "CRITICAL", { workingHoursOnly: false });
    expect((out.acknowledgementDue.getTime() - start.getTime()) / 60000).toBe(15);
    expect((out.resolutionDueAt.getTime() - start.getTime()) / 60000).toBe(240);
  });

  it("rolls working-hours SLA deadlines past closing time and skips Sundays", () => {
    // Saturday 19:30 local
    const start = new Date(2026, 11, 26, 19, 30, 0, 0);
    const due = addMinutesWithWorkingHours(start, 60, {
      workingHoursOnly: true,
      workdayStartHour: 8,
      workdayEndHour: 20,
    });
    // Should skip Sunday (Dec 27) and finish Monday (Dec 28) at 08:30
    expect(due.getDay()).toBe(1);
    expect(due.getHours()).toBe(8);
    expect(due.getMinutes()).toBe(30);
  });
});

describe("File Upload Magic Byte Security", () => {
  it("accepts real JPEG/PNG/PDF magic headers and rejects disguised executables", () => {
    expect(verifyMagicBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg")).toBe(true);
    expect(verifyMagicBytes(Buffer.from([0x89, 0x50, 0x4e, 0x47]), "image/png")).toBe(true);
    expect(verifyMagicBytes(Buffer.from("%PDF-1.7"), "application/pdf")).toBe(true);
    expect(verifyMagicBytes(Buffer.from("MZ\x90\x00"), "image/jpeg")).toBe(false);
    expect(verifyMagicBytes(Buffer.from("#!/bin/sh"), "application/pdf")).toBe(false);
  });
});
