import { describe, it, expect } from "vitest";
import {
  classifyComplaintDeterministic,
  computeTextSimilarity,
  validateTicketTransition,
} from "../src/index.js";

describe("Ticket State Machine & RBAC", () => {
  it("allows valid lifecycle transitions for authorized roles", () => {
    expect(validateTicketTransition("OPEN", "ASSIGNED", "FACILITY_MANAGER").valid).toBe(true);
    expect(validateTicketTransition("ASSIGNED", "ACKNOWLEDGED", "TECHNICIAN").valid).toBe(true);
    expect(validateTicketTransition("IN_PROGRESS", "RESOLUTION_PENDING", "TECHNICIAN").valid).toBe(true);
    expect(validateTicketTransition("RESOLUTION_PENDING", "RESOLVED", "STUDENT").valid).toBe(true);
  });

  it("blocks invalid state transitions and unauthorized roles", () => {
    expect(validateTicketTransition("OPEN", "CLOSED", "STUDENT").valid).toBe(false);
    expect(validateTicketTransition("OPEN", "ASSIGNED", "STUDENT").valid).toBe(false);
    expect(validateTicketTransition("IN_PROGRESS", "CLOSED", "TECHNICIAN").valid).toBe(false);
  });

  it("requires a reason for hold, reopen, reject-assignment, and cancel", () => {
    expect(validateTicketTransition("IN_PROGRESS", "ON_HOLD", "TECHNICIAN", "").valid).toBe(false);
    expect(
      validateTicketTransition("IN_PROGRESS", "ON_HOLD", "TECHNICIAN", "Waiting for spare valve").valid,
    ).toBe(true);
    expect(validateTicketTransition("RESOLUTION_PENDING", "REOPENED", "STUDENT", "no").valid).toBe(
      false,
    );
    expect(
      validateTicketTransition(
        "RESOLUTION_PENDING",
        "REOPENED",
        "STUDENT",
        "Leak returned after 10 minutes",
      ).valid,
    ).toBe(true);
  });
});

describe("Hindi / English Rule-Based Classifier & Duplicate Similarity", () => {
  it("classifies Hinglish water leakage complaints accurately", () => {
    const res = classifyComplaintDeterministic(
      "Hostel ke second floor par bathroom ka water leakage ho raha hai",
    );
    expect(res.categorySlug).toBe("plumbing-water");
    expect(res.departmentCode).toBe("PLUMB");
    expect(res.priority).toBe("HIGH");
    expect(res.locationClues.length).toBeGreaterThan(0);
    expect(res.source).toBe("rule-based");
  });

  it("escalates electrical spark safety hazards to CRITICAL", () => {
    const res = classifyComplaintDeterministic("Electrical switchboard spark in Block A Room 101");
    expect(res.categorySlug).toBe("electrical");
    expect(res.priority).toBe("CRITICAL");
  });

  it("scores similar unresolved complaints higher than unrelated ones", () => {
    const high = computeTextSimilarity(
      "Water leakage in Hostel A second floor washroom",
      "Hostel A 2nd floor washroom water pipe leakage",
    );
    const low = computeTextSimilarity(
      "Water leakage in Hostel A second floor washroom",
      "Projector bulb flickering inside Computer Lab 3",
    );
    expect(high).toBeGreaterThan(low);
  });
});

describe("Student housing categories", () => {
  it.each([
    ["The bathroom light stopped working", "electrical"],
    ["बाथरूम की लाइट खराब है", "electrical"],
    ["The washing machine stopped spinning", "laundry"],
    ["मेस का खाना ठंडा है", "food"],
  ])("routes %s to %s", (description, slug) => {
    expect(classifyComplaintDeterministic(description).categorySlug).toBe(slug);
  });
});
