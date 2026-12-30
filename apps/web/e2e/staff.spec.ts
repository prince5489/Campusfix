import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
const api = process.env.PREVIEW_API ?? "";
test.skip(
  process.env.CAMPUSFIX_DEMO !== "1" || !api.startsWith("http://localhost:"),
  "Local only",
);
test("owner invites staff, assigns specialties and controls place access", async ({
  page,
  browser,
}) => {
  const login = await page.request.post(api + "auth/login", {
    data: {
      email: "admin@campusfix.demo",
      password: process.env.SEED_DEMO_PASSWORD,
    },
  });
  expect(login.ok()).toBeTruthy();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/admin");
  for (const role of ["manager", "electrical", "plumbing-water"]) {
    const guest = await browser.newPage();
    try {
      const name = "QA " + role + " " + randomUUID().slice(0, 6);
      const email = randomUUID() + "@example.invalid";
      await page.getByLabel("Staff role").selectOption(role);
      await page.getByLabel("Staff email").fill(email);
      await page.getByRole("button", { name: "Create invite" }).click();
      await expect(page.getByAltText("Staff invite QR")).toBeVisible();
      const link = await page.getByLabel("Staff invite link").inputValue();
      const code = link.split("#join=")[1]!;
      const data = {
        fullName: name,
        password: randomUUID() + "1a",
        organizationCode: code,
        email,
      };
      expect(
        (
          await guest.request.post(api + "auth/register", {
            data: { ...data, email: "wrong" + email },
          })
        ).status(),
      ).toBe(400);
      await guest.goto(link);
      await expect(guest.locator("#orgCode")).toHaveValue(code);
      await guest.locator("#fullName").fill(name);
      await guest.locator("#email").fill(email);
      await guest.locator("#password").fill(data.password);
      await guest.getByRole("button", { name: "Register Account" }).click();
      await guest.waitForURL(
        role === "manager" ? "**/manager" : "**/technician",
        { timeout: 12000 },
      );
      expect((await guest.request.get(api + "staff")).status()).toBe(403);
      if (role !== "manager") {
        const avail = (
          await (
            await guest.request.get(api + "technicians/availability")
          ).json()
        ).data;
        expect(avail.specialty.name).toMatch(
          role === "electrical" ? /Electrical/ : /Plumbing/,
        );
      }
      await page
        .getByRole("button", { name: "Refresh", exact: true })
        .first()
        .click();
      const row = page
        .getByText(name, { exact: true })
        .locator("../..")
        .filter({ has: page.getByRole("button", { name: "Remove" }) })
        .first();
      page.removeAllListeners("dialog");
      page.on("dialog", (d) => d.accept());
      await row.getByRole("button", { name: "Deactivate" }).click();
      await expect(
        row.getByRole("button", { name: "Reactivate" }),
      ).toBeVisible();
      expect(
        (await (await guest.request.get(api + "auth/me")).json()).data.user
          .organization,
      ).toBeNull();
      await row.getByRole("button", { name: "Reactivate" }).click();
      await expect(
        row.getByRole("button", { name: "Deactivate" }),
      ).toBeVisible();
      await row.getByRole("button", { name: "Remove" }).click();
      await expect(row).toHaveCount(0);
    } finally {
      await guest.close();
    }
  }
});
