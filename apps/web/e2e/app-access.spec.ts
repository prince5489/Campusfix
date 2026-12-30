import { expect, test } from "@playwright/test";

test("regular browser offers APK and login does not list testing identities", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".app-download")).toBeVisible();
  await page.getByRole("link", { name: "Log in" }).click();
  await expect(page.locator("#email")).toBeVisible();
  await expect(page.getByText(/@campusfix\.demo|try a demo account/i)).toHaveCount(0);
});

for (const mode of ["installed", "android", "standalone"]) {
  test("hide APK download in " + mode + " mode", async ({ page }) => {
    await page.addInitScript((mode) => {
      if (mode === "installed") {
        Object.defineProperty(navigator, "getInstalledRelatedApps", {
          value: async () => [{ id: "app.mycampusfix.android" }],
        });
      } else if (mode === "android") {
        Object.defineProperty(document, "referrer", {
          value: "android-app://app.mycampusfix.android/",
        });
      } else {
        const original = window.matchMedia.bind(window);
        window.matchMedia = (query) =>
          query.includes("display-mode: standalone") ? original("all") : original(query);
      }
    }, mode);
    await page.goto("/");
    await page.getByRole("button", {name:"Scan QR Code"}).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.locator(".app-download")).toHaveCount(0);
  });
}
