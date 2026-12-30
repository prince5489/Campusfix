import { test, expect } from "@playwright/test";

test("landing page and public accountability dashboard render cleanly", async ({ page }) => {
  await page.goto(process.env.BASE_URL ?? "http://localhost:3000/");
  await expect(page.getByRole("heading", { name: /Repairs, made simple/i })).toBeVisible();
  await page.getByRole("link", { name: /View Public Dashboard/i }).click();
  await expect(page.getByText(/Anonymized Data Only/i)).toBeVisible();
});
