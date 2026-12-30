import { test, expect, type Page } from "@playwright/test";

test.skip(process.env.CAMPUSFIX_DEMO !== "1", "Requires a disposable seeded preview database");

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

async function visit(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator("main h1").first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(400);
  for (const width of [375, 1366]) {
    await page.setViewportSize({ width, height: 850 });
    await page.waitForTimeout(100);
    expect
      .soft(await page.evaluate(() => document.documentElement.scrollWidth), path)
      .toBeLessThanOrEqual(width);
  }
}

async function login(page: Page, user: string, path: string) {
  page.on("pageerror", (e) => console.log(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) console.log(r.status(), r.url());
  });
  await page.goto("/login");
  await page.getByText("Try a demo account").click();
  await page.getByText(user + "@campusfix.demo", { exact: true }).click();
  await page.locator("#password").fill(process.env.SEED_DEMO_PASSWORD!);
  await button(page, "Sign In").click();
  await page.waitForURL("**/" + path);
  await visit(page, "/" + path);
}

test("public pages and account access", async ({ page }) => {
  await visit(page, "/");

  await visit(page, "/public-dashboard");
  await expect(page.getByText("Total Received")).toBeVisible();
  await visit(page, "/qr/demo-hostel-a-f2-washroom");
  await page.goto("/forgot-password");
  await page.locator("input").fill("student@campusfix.demo");
  await button(page, "Send Reset Instructions").click();
  await expect(page.getByText(/If an account/)).toBeVisible();
  await page.goto("/register");
  await page.locator("#email").fill("preview" + Date.now() + "@campusfix.demo");
  await page.locator("#fullName").fill("Preview Student");
  await page.locator("#password").fill(process.env.SEED_DEMO_PASSWORD!);
  await page.locator("#orgCode").fill(process.env.SEED_JOIN_CODE!);
  await button(page, "Register Account").click();
  await page.waitForURL("**/student");
  await button(page, "Logout").click();
  await page.waitForURL("**/login");
});

test("administration", async ({ page, browser }) => {
  await login(page, "admin", "admin");
  await expect(page.locator("main img").first()).toBeVisible();
  await button(page, "Generate Student Invite").click();
  await expect(page.getByText(/New Invitation Code/)).toBeVisible();
  const admin = await browser.newPage();
  await login(admin, "superadmin", "super-admin");
  await expect(admin.locator("tbody tr").first()).toBeVisible();
  await admin.close();
});

test("report, assign, repair, verify and rate", async ({ page, browser }) => {
  await login(page, "student", "student");
  await visit(page, "/student/report");
  await page.locator("#description").fill("Water leakage from the sink tap near the entrance");
  await button(page, "Save Draft").click();
  await page.reload();
  await expect(page.locator("#description")).toHaveValue(/Water leakage/);
  await button(page, "Suggest details").click();
  await expect(page.locator("#title")).not.toHaveValue("", { timeout: 35000 });
  await page.locator("#categoryId").selectOption({ index: 1 });
  await page.locator("#buildingId").selectOption({ index: 1 });
  await button(page, "Submit complaint").click();
  await page.waitForURL("**/tickets/*");
  const url = page.url();
  await visit(page, url);
  await page.getByPlaceholder(/Write an update/).fill("Please check the tap");
  await button(page, "Send").click();
  await expect(page.getByText("Please check the tap")).toBeVisible();
  const manager = await browser.newPage();
  await login(manager, "manager", "manager");
  await manager.getByPlaceholder(/Try:/).fill("Which building has the most open complaints?");
  await Promise.all([
    manager.waitForResponse((r) => r.url().includes("manager-assistant") && r.status() === 200),
    button(manager, "Ask").click(),
  ]);
  await visit(manager, url);
  const tech = await manager
    .locator("#assign-tech option")
    .filter({ hasText: "Ramesh" })
    .getAttribute("value");
  await manager.locator("#assign-tech").selectOption(tech!);
  await button(manager, "Assign").click();
  await expect(manager.getByText("Technician assigned.", { exact: true })).toBeVisible();
  const worker = await browser.newPage();
  await login(worker, "tech", "technician");
  await visit(worker, url);
  await worker.getByPlaceholder(/Reason if rejecting/).fill("Replacement part unavailable");
  await button(worker, "Reject").click();
  await worker.waitForURL("**/technician");
  await manager.reload();
  await manager.locator("#assign-tech").selectOption(tech!);
  await button(manager, "Assign").click();
  await expect(manager.getByText("Technician assigned.", { exact: true })).toBeVisible();
  await visit(worker, url);
  await button(worker, "Accept Assignment").click();
  await button(worker, "Start Work").click();
  await worker.getByText("Put work on hold").click();
  await worker.getByPlaceholder("Reason for delay").fill("Awaiting replacement parts");
  await button(worker, "Pause work").click();
  await button(worker, "Start Work").click();
  const proof = { name: "repair.png", mimeType: "image/png", buffer: await worker.screenshot() };
  await worker.getByLabel("Add after photo").setInputFiles(proof);
  const attachment = worker.getByRole("link", { name: /repair.png/ });
  await expect(attachment).toBeVisible();
  expect((await worker.request.get((await attachment.getAttribute("href"))!)).ok()).toBeTruthy();
  await worker
    .getByPlaceholder(/Repair details/)
    .fill("Replaced the damaged tap and checked for leaks.");
  await button(worker, "Submit Resolution for Verification").click();
  await expect(worker.getByText(/Resolution submitted for verification/).first()).toBeVisible();
  await page.reload();
  await button(page, "Confirm Fixed & Close").click();
  await button(page, "Submit Rating").click();
  await expect(page.getByText(/Feedback submitted/)).toBeVisible();
  await page.getByText("Still having problems?").click();
  await page.getByPlaceholder("What still needs fixing?").fill("Water is still dripping");
  await button(page, "Reopen ticket").click();
  await expect(page.getByText("Ticket reopened.", { exact: true })).toBeVisible();
  const reopened = (
    await (await page.request.get(process.env.PREVIEW_API + "tickets/" + url.split("/").pop())).json()
  ).data;
  expect(reopened.resolvedAt).toBeNull();
  expect(reopened.closedAt).toBeNull();
  expect(Date.parse(reopened.resolutionDueAt)).toBeGreaterThan(Date.now());
  await page.getByRole("button", { name: /Notifications/ }).click();
  await button(page, "Mark all read").click();
  await manager.close();
  await worker.close();
});

test("QR login, offline queue and manual sync", async ({ page, context }) => {
  const qr = "/qr/demo-hostel-a-f2-washroom";
  await visit(page, qr);
  await page.getByRole("link", { name: "Sign In" }).click();
  await page.getByText("Try a demo account").click();
  await page.getByText("student@campusfix.demo", { exact: true }).click();
  await page.locator("#password").fill(process.env.SEED_DEMO_PASSWORD!);
  await button(page, "Sign In").click();
  await page.waitForURL("**" + qr);
  await page.locator("#title").fill("Leaking tap by sink");
  await page.locator("#description").fill("The washroom tap is leaking water");
  await page.locator("#categoryId").selectOption({ index: 1 });
  await context.setOffline(true);
  await button(page, "Submit complaint").click();
  await expect(button(page, "Sync Now")).toBeVisible();
  await context.setOffline(false);
  await button(page, "Sync Now").click();
  await expect(page.getByText(/Synced 1/)).toBeVisible();
});

test("campus setup, inventory, incident groups, SLA and platform operations", async ({ playwright }) => {
  const baseURL = process.env.PREVIEW_API;
  test.skip(!baseURL, "Set PREVIEW_API to the disposable API base with trailing slash");
  const client = await playwright.request.newContext({ baseURL });
  async function call(path: string, data?: object, method = data ? "POST" : "GET") {
    const response = await client.fetch(path, { method, data });
    const result = await response.json();
    expect(result.success, path + " " + result.error?.message).toBeTruthy();
    return result.data;
  }
  const id = Date.now().toString();
  const signIn = (role: string) =>
    call("auth/login", { email: role + "@campusfix.demo", password: process.env.SEED_DEMO_PASSWORD! });
  await call("health");
  await signIn("admin");
  await call("auth/refresh", {});
  for (const path of [
    "audit-logs",
    "invitations",
    "sla-policies",
    "escalations",
    "incident-groups",
    "assets",
    "notifications",
  ])
    await call(path);
  const dept = await call("departments", { code: "D" + id, name: "Facilities " + id });
  const building = await call("buildings", { code: "B" + id, name: "Preview Hall " + id });
  const floor = await call("floors", { buildingId: building.id, label: "Ground floor", floorNumber: 0 });
  const room = await call("rooms", { floorId: floor.id, name: "Study room", code: "R" + id });
  const qr = await call("locations/" + room.id + "/qr", {});
  await call("qr/" + qr.publicToken + "/resolve-location", {});
  const asset = await call("assets", {
    assetCode: "A" + id,
    name: "Study lamp",
    category: "Electrical",
    buildingId: building.id,
    roomId: room.id,
  });
  await call("assets/" + asset.id + "/schedules", {
    title: "Lamp inspection",
    intervalDays: 30,
    departmentId: dept.id,
    nextDueAt: new Date(Date.now() + 86400000).toISOString(),
  });
  await call("ai/summarize-complaint", { text: "The lamp flickers when turned on." });
  const categoryId = (await call("locations/meta")).categories[0].id;
  const ticket = {
    categoryId,
    title: "Study room lamp problem",
    description: "The lamp flickers when turned on.",
    buildingId: building.id,
    roomId: room.id,
    priority: "MEDIUM",
  };
  const first = await call("tickets", { ...ticket, idempotencyKey: "first-" + id });
  const second = await call("tickets", { ...ticket, idempotencyKey: "second-" + id });
  expect((await call("tickets", { ...ticket, idempotencyKey: "first-" + id })).id).toBe(first.id);
  await call("incident-groups", { title: "Lamp repairs", ticketIds: [first.id, second.id] });
  await signIn("superadmin");
  await call("admin/jobs");
  const org = await call("organizations", { name: "Demo " + id, slug: "demo-" + id });
  expect(org.joinCode).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
  for (const status of ["ACTIVE", "SUSPENDED", "ACTIVE"])
    await call("organizations/" + org.id + "/status", { status }, "PATCH");
  await client.dispose();
});

test("Hindi speech controls with simulated recognition and mobile navigation", async ({ page }) => {
  await page.route("**/ai/voice", (route) =>
    route.fulfill({ json: { success: true, data: { local: false } } }),
  );
  await page.addInitScript(() => {
    class DemoRecognition {
      lang = "";
      onend = () => {};
      onresult = (_result: unknown) => {
        void _result;
      };
      start() {
        if (this.lang === "hi-IN")
          this.onresult({ results: [[{ transcript: "नल से पानी टपक रहा है" }]] });
      }
      stop() {
        this.onend();
      }
    }
    Object.defineProperty(window, "SpeechRecognition", { value: DemoRecognition });
  });
  await login(page, "student", "student");
  await page.setViewportSize({ width: 375, height: 812 });
  await button(page, "Open navigation").click();
  await page.locator("aside").getByText("Report an Issue").click();
  await page.getByLabel("Voice recognition language").selectOption("hi-IN");
  await button(page, "Speak").click();
  await expect(page.locator("#description")).toHaveValue(/पानी/);
  await button(page, "Stop").click();
  await expect(button(page, "Speak")).toBeVisible();
  const submit = await button(page, "Submit complaint").boundingBox();
  expect(submit?.width).toBeGreaterThan(250);
  expect(submit?.height).toBeLessThan(56);
  await page.screenshot({ path: test.info().outputPath("mobile-report.png"), fullPage: true });
});

test("work rejection, reassignment and declined resolution", async ({ playwright }) => {
  const baseURL = process.env.PREVIEW_API;
  test.skip(!baseURL, "Requires a disposable local API");
  // Keep each role's cookies in a separate browser session across transitions.
  const sessions = {
    student: await playwright.request.newContext({ baseURL }),
    manager: await playwright.request.newContext({ baseURL }),
    tech: await playwright.request.newContext({ baseURL }),
  };
  let client = sessions.student;
  async function post(path: string, data: object) {
    const result = await (await client.post(path, { data })).json();
    expect(result.success, path + " " + result.error?.message).toBeTruthy();
    return result.data;
  }
  const authenticated = new Set<string>();
  async function signIn(role: keyof typeof sessions) {
    client = sessions[role];
    if (authenticated.has(role)) return;
    await post("auth/login", { email: role + "@campusfix.demo", password: process.env.SEED_DEMO_PASSWORD! });
    authenticated.add(role);
  }
  await signIn("student");
  const meta = (await (await client.get("locations/meta")).json()).data;
  const ticket = await post("tickets", {
    title: "Leaking tap",
    description: "Water drips into the sink all day",
    categoryId: meta.categories[0].id,
  });
  const action = (name: string, data = {}) => post("tickets/" + ticket.id + "/" + name, data);
  await signIn("manager");
  const staff = (await (await client.get("locations/meta")).json()).data.technicians;
  const technicianId = staff.find(
    (person: { email: string }) => person.email === "tech@campusfix.demo",
  ).id;
  await post("sla-policies", {
    categoryId: meta.categories[0].id,
    priority: "LOW",
    acknowledgementMinutes: 60,
    resolutionMinutes: 480,
  });
  await action("assign", { technicianId });
  await signIn("tech");
  expect((await action("reject-assignment", { reason: "Waiting for replacement shift" })).status).toBe(
    "OPEN",
  );
  await signIn("manager");
  await action("assign", { technicianId });
  await signIn("tech");
  await action("accept");
  await action("start-work");
  await action("submit-resolution", { resolutionSummary: "Adjusted the tap washer and checked flow" });
  await signIn("student");
  expect(
    (await action("verify-resolution", { approved: false, reason: "Water still dripping" })).status,
  ).toBe("REOPENED");
  await Promise.all(Object.values(sessions).map((session) => session.dispose()));
});
