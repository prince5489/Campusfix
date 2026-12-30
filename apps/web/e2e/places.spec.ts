import { test, expect } from "@playwright/test";

test("PG setup, student registration, room reporting and switching to another place", async ({
  page,
  browser,
}) => {
  const api = process.env.PREVIEW_API;
  test.skip(!api || process.env.CAMPUSFIX_DEMO !== "1", "Disposable preview only");
  const id = Date.now();
  const name = "Garden PG " + id;
  const password = process.env.SEED_DEMO_PASSWORD!;
  const email = "owner" + id + "@campusfix.demo";
  const admin = await browser.newPage();
  try {
    expect(
      (
        await admin.request.post(api + "auth/login", {
          data: { email: "superadmin@campusfix.demo", password },
        })
      ).ok(),
    ).toBeTruthy();
    await admin.goto("/super-admin");
    await admin.getByText("Add a place", { exact: true }).click();
    await admin.locator("#placeName").fill(name);
    await admin.locator("#city").fill("Pune");
    await admin.locator("#contactEmail").fill(email);
    const created = admin.waitForResponse(
      (r) => r.url() === api + "organizations" && r.request().method() === "POST",
    );
    await admin.getByRole("button", { name: "Create place" }).click();
    const org = (await (await created).json()).data;
    await expect(admin.getByText(org.adminCode, { exact: true })).toBeVisible();
    const owner = { email, password, fullName: "Test Owner", organizationCode: org.adminCode };
    expect(
      (
        await admin.request.post(api + "auth/register", { data: { ...owner, email: "wrong" + email } })
      ).status(),
    ).toBe(400);
    const registered = await admin.request.post(api + "auth/register", { data: owner });
    expect((await registered.json()).data.user.role).toBe("ORG_ADMIN");
    expect(
      (
        await admin.request.post(api + "auth/register", { data: { ...owner, email: "other" + email } })
      ).status(),
    ).toBe(400);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/register");
    await page.locator("#fullName").fill("Test Resident");
    await page.locator("#email").fill("resident" + id + "@campusfix.demo");
    await page.locator("#password").fill(password);
    await expect(page.locator("#orgCode")).toHaveValue("");
    await page.locator("#orgCode").fill(org.joinCode);
    await page.getByRole("button", { name: "Register Account" }).click();
    await page.waitForURL("**/student");
    await page.goto("/student/report");
    await page.locator("#description").fill("The fan in my room stopped working");
    await page.locator("#categoryId").selectOption({ label: "Power and lighting" });
    await page.locator("#locationNote").fill("Room 307 near stairs");
    await page.getByRole("button", { name: "Submit complaint" }).click();
    await page.waitForURL("**/tickets/*");
    await expect(page.getByText("Room 307 near stairs")).toBeVisible();
    const ticketUrl = api + "tickets/" + page.url().split("/").pop();
    const ticket = (await (await admin.request.get(ticketUrl)).json()).data;
    expect(ticket.building.name).toBe(name);
    const electrician = await browser.newPage();
    const invite = await admin.request.post(api + "invitations", { data: { roleKey: "TECHNICIAN" } });
    const code = (await invite.json()).data.code;
    const tech = await electrician.request.post(api + "auth/register", {
      data: {
        fullName: "PG Electrician",
        password,
        email: "electric" + id + "@campusfix.demo",
        organizationCode: code,
      },
    });
    expect((await tech.json()).data.user.role).toBe("TECHNICIAN");
    await admin.goto("/admin");
    await admin.getByText(/Technician specialties/).click();
    await admin.getByLabel("Specialty for PG Electrician").selectOption({ label: "Power and lighting" });
    await expect(admin.getByText("Specialty saved.")).toBeVisible();
    await admin.goto("/tickets/" + ticket.id);
    await expect(admin.locator("#assign-tech option").nth(1)).toContainText(
      "PG Electrician · Power and lighting (match)",
    );
    await electrician.goto("/technician");
    await electrician.getByRole("button", { name: "Go on duty" }).click();
    await expect(electrician.getByRole("button", { name: "Go off duty" })).toBeVisible();
    await expect
      .poll(async () => (await (await admin.request.get(ticketUrl)).json()).data.status)
      .toBe("ASSIGNED");
    await electrician.locator(".ticket-row a").first().click();
    await electrician.getByRole("button", { name: "Accept Assignment" }).click();
    await electrician.getByRole("button", { name: "Start Work" }).click();
    await expect(electrician.getByPlaceholder(/Repair details/)).toBeVisible();

    await page.goto("/student");
    const picker = page.getByRole("button", { name: /Change place/ });
    await picker.click();
    await page.locator("#newPlace").fill(process.env.SEED_JOIN_CODE!);
    await page.getByRole("button", { name: "Join place" }).click();
    await expect(picker).toContainText("Bharat");
    await page.context().clearCookies({ name: "cf_access_token" });
    const renewed = page.waitForResponse((r) => r.url() === api + "auth/refresh" && r.status() === 200);
    await page.reload();
    await renewed;
    await expect(picker).toContainText("Bharat");
    const otherAlerts = (await (await page.request.get(api + "notifications")).json()).data;
    expect(otherAlerts.items).toHaveLength(0);
    await page.request.patch(api + "notifications/read-all");
    expect((await page.request.get(ticketUrl)).ok()).toBeFalsy();
    const meta = (await (await page.request.get(api + "locations/meta")).json()).data;
    expect(
      (
        await page.request.post(api + "tickets", {
          data: {
            title: "Tap leak",
            description: "Water is leaking",
            buildingId: ticket.building.id,
            categoryId: meta.categories[0].id,
          },
        })
      ).status(),
    ).toBe(400);
    await picker.click();
    await page.getByRole("button", { name: new RegExp(name) }).click();
    await expect(picker).toContainText(name);
    await expect(page.locator(".ticket-row")).toHaveCount(1);
    expect((await page.request.get(ticketUrl)).ok()).toBeTruthy();
    const alerts = (await (await page.request.get(api + "notifications")).json()).data;
    expect(alerts.unreadCount).toBeGreaterThan(0);
    await page.getByRole("button", { name: /Notifications/ }).click();
    await page
      .getByRole("link", { name: new RegExp(ticket.ticketNumber) })
      .filter({ hasText: /Assigned/ })
      .click();
    await expect
      .poll(async () => (await (await page.request.get(api + "notifications")).json()).data.unreadCount)
      .toBe(alerts.unreadCount - 1);
    expect(
      JSON.stringify((await (await page.request.get(api + "public/analytics")).json()).data),
    ).not.toContain(name);
    const post = async (path: string, data: object = {}) => {
      const r = await electrician.request.post(path, { data });
      expect(r.ok()).toBeTruthy();
      return (await r.json()).data;
    };
    const metaPG = (await (await page.request.get(api + "locations/meta")).json()).data;
    const plumbing = metaPG.categories.find((c: { slug: string }) => c.slug === "plumbing-water");
    async function report(title: string, categoryId: string, priority = "MEDIUM") {
      const r = await page.request.post(api + "tickets", {
        data: { title, description: title + " needs attention", categoryId, priority },
      });
      expect(r.status()).toBe(201);
      return (await r.json()).data;
    }
    const status = async (id: string) =>
      (await (await page.request.get(api + "tickets/" + id)).json()).data.status;
    const queued = await report("Fan in the lobby", ticket.categoryId);
    expect(queued.status).toBe("OPEN");
    const priority = await report("Electrical socket", ticket.categoryId, "HIGH");
    await post(ticketUrl + "/submit-resolution", {
      resolutionSummary: "Repaired the room fan and checked rotation",
    });
    expect(
      (await page.request.post(ticketUrl + "/verify-resolution", { data: { approved: true } })).ok(),
    ).toBeTruthy();
    expect(await status(priority.id)).toBe("ASSIGNED");
    expect(await status(queued.id)).toBe("OPEN");
    await post(api + "tickets/" + priority.id + "/reject-assignment", {
      reason: "Needs a different technician",
    });
    expect(await status(priority.id)).toBe("OPEN");
    expect(await status(queued.id)).toBe("ASSIGNED");
    expect((await page.request.delete(api + "tickets/" + queued.id)).ok()).toBeTruthy();
    const wrong = await report("A water leak", plumbing.id);
    expect(wrong.status).toBe("OPEN");
    const concurrent = await Promise.all(
      ["Bedroom light", "Kitchen light"].map((title) => report(title, ticket.categoryId)),
    );
    const states = await Promise.all(concurrent.map((t) => status(t.id)));
    expect(states.sort()).toEqual(["ASSIGNED", "OPEN"]);
    await electrician.goto("/technician");
    await electrician.getByRole("button", { name: "Go off duty" }).click();
    await expect(electrician.getByRole("button", { name: "Go on duty" })).toBeVisible();
    for (const t of concurrent)
      expect((await page.request.delete(api + "tickets/" + t.id)).ok()).toBeTruthy();
    expect((await report("Light switch", ticket.categoryId)).status).toBe("OPEN");
    await electrician.close();
  } finally {
    await admin.close();
  }
});
