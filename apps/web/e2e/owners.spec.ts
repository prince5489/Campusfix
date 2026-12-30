import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

const api = process.env.PREVIEW_API ?? "";
test.skip(
  process.env.CAMPUSFIX_DEMO !== "1" || !/^http:\/\/localhost:\d+\//.test(api),
  "Local preview only",
);

test("owner approval releases the QR and registers a student in the correct PG", async ({
  page,
  browser,
}) => {
  const admin = await browser.newPage();
  const student = await browser.newPage();
  const suffix = randomUUID().slice(0, 8);
  const name = "Orchid PG " + suffix;
  const email = suffix + "@example.invalid";
  const password = randomUUID() + "B4";
  try {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/");
    await page
      .getByRole("link", { name: "Register your PG or campus" })
      .click();
    await page.locator("#fullName").fill("Test Owner");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("#placeName").fill(name);
    await page.locator("#city").fill("Pune");
    await page.getByRole("button", { name: "Submit for approval" }).click();
    await expect(page.getByText("Awaiting approval")).toBeVisible({
      timeout: 15000,
    });
    expect(
      (await (await page.request.get(api + "owner-requests/me")).json()).data
        .joinQr,
    ).toBeNull();
    expect((await page.request.get(api + "owner-requests")).status()).toBe(403);
    expect(
      (await (await page.request.get(api + "auth/me")).json()).data.user
        .organization,
    ).toBeNull();
    const login = await admin.request.post(api + "auth/login", {
      data: {
        email: "superadmin@campusfix.demo",
        password: process.env.SEED_DEMO_PASSWORD,
      },
    });
    expect(login.ok()).toBeTruthy();
    const items = (
      await (await admin.request.get(api + "owner-requests")).json()
    ).data.items;
    const id = items.find((r: { name: string }) => r.name === name).id;
    const url = api + "owner-requests/" + id;
    const data = { status: "APPROVED" };
    expect((await page.request.patch(url, { data })).status()).toBe(403);
    expect((await page.request.get(api+"admin/health")).status()).toBe(403);
    await admin.goto("/super-admin");
    await admin.getByText("Testing accounts").click();
    await expect(admin.getByRole("button", { name: "tech.elec@campusfix.demo", exact: true })).toBeVisible();
    admin.on("dialog", (d) => d.accept());
    const reviewed = admin.waitForResponse(
      (r) => r.url() === url && r.request().method() === "PATCH",
    );
    await admin
      .getByRole("heading", { name })
      .locator("../..")
      .getByRole("button", { name: "Approve" })
      .click();
    const decision = (await (await reviewed).json()).data;
    expect(decision.joinCode).toMatch(/^[A-Z2-9]{8}$/);
    expect((await admin.request.patch(url, { data })).status()).toBe(409);
    await page.reload();
    await page.getByRole("link", { name: "View join code and QR" }).click();
    await expect(
      page.getByText(decision.joinCode, { exact: true }),
    ).toBeVisible();
    const qr = page.getByAltText("Student registration QR");
    await expect(qr).toBeVisible();
    const png = await qr.getAttribute("src");
    expect(png).toMatch(/^data:image\/png/);
    const downloaded = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download QR" }).click();
    expect((await downloaded).suggestedFilename()).toBe("CampusFix-join.png");
    await student.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        throw new DOMException("Denied", "NotAllowedError");
      };
    });
    await student.goto("/");
    await student.getByRole("button", { name: "Scan QR Code" }).click();
    await student
      .getByRole("dialog")
      .locator("input")
      .setInputFiles({
        name: "join.png",
        mimeType: "image/png",
        buffer: Buffer.from(png!.split(",")[1]!, "base64"),
      });
    await expect(student.locator("#orgCode")).toHaveValue(decision.joinCode);
    await student.locator("#fullName").fill("Test Student");
    await student.locator("#email").fill("student" + email);
    await student.locator("#password").fill(password);
    await student.getByRole("button", { name: "Register Account" }).click();
    await student.waitForURL("**/student", { timeout: 12000 });
    const me = (await (await student.request.get(api + "auth/me")).json()).data
      .user;
    expect(me.organization.id).toBe(decision.organizationId);
    expect(me.role).toBe("STUDENT");
    await page.request.post(api + "auth/logout");
    await page.goto("/login");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.getByRole("button", { name: "Sign In" }).click();
    await page.waitForURL("**/manager", { timeout: 12000 });
    await page.goto("/admin");
    await expect(page.getByAltText("Student registration QR")).toBeVisible();
  } finally {
    await admin.close();
    await student.close();
  }
});
test("rejection grants neither a join QR nor a place", async ({
  page,
  browser,
}) => {
  const admin = await browser.newPage();
  try {
    const email = randomUUID() + "@example.invalid";
    const data = {
      email,
      fullName: "Owner Test",
      password: randomUUID() + "T7",
      ownerRequest: { name: "Test Hostel", city: "Delhi", placeType: "HOSTEL" },
    };
    expect(
      (
        await page.request.post(api + "auth/register", {
          data: { ...data, organizationCode: "ABCD" },
        })
      ).status(),
    ).toBe(400);
    expect(
      (await page.request.post(api + "auth/register", { data })).status(),
    ).toBe(201);
    await admin.request.post(api + "auth/login", {
      data: {
        email: "superadmin@campusfix.demo",
        password: process.env.SEED_DEMO_PASSWORD,
      },
    });
    const items = (
      await (await admin.request.get(api + "owner-requests")).json()
    ).data.items;
    const id = items.find(
      (r: { user: { email: string } }) => r.user.email === email,
    ).id;
    const decision = await admin.request.patch(api + "owner-requests/" + id, {
      data: { status: "REJECTED" },
    });
    expect((await decision.json()).data.joinCode).toBeNull();
    await page.goto("/owner-status");
    await expect(page.getByText("Application declined")).toBeVisible();
    expect(
      (await (await page.request.get(api + "auth/me")).json()).data.user
        .organization,
    ).toBeNull();
    expect(
      (await (await page.request.get(api + "owner-requests/me")).json()).data
        .joinQr,
    ).toBeNull();
  } finally {
    await admin.close();
  }
});
