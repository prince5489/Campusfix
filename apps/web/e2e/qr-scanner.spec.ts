import { test, expect } from "@playwright/test";
import QRCode from "qrcode";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const route = "/qr/demo-hostel-a-f2-washroom";

test("camera reads a room code and releases the stream", async ({ playwright, baseURL }) => {
  const folder = await mkdtemp(join(tmpdir(), "campusfix-camera-"));
  const file = join(folder, "room.y4m");
  const qr = QRCode.create(new URL(route, baseURL).href).modules;
  const frame = Buffer.alloc((640 * 480 * 3) / 2, 128);
  frame.fill(235, 0, 640 * 480);
  const scale = Math.floor(480 / (qr.size + 8));
  for (let i = 0; i < qr.size * scale; i++) {
    for (let j = 0; j < qr.size * scale; j++) {
      if (qr.get(Math.floor(i / scale), Math.floor(j / scale)))
        frame[(i + 4 * scale) * 640 + 80 + 4 * scale + j] = 16;
    }
  }
  await writeFile(
    file,
    Buffer.concat([
      Buffer.from("YUV4MPEG2 W640 H480 F15:1 Ip A1:1 C420jpeg\n"),
      ...Array.from({ length: 4 }, () => Buffer.concat([Buffer.from("FRAME\n"), frame])),
    ]),
  );
  const browser = await playwright.chromium.launch({
    channel: process.env.BROWSER_CHANNEL,
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      "--use-file-for-fake-video-capture=" + file,
    ],
  });
  try {
    const page = await browser.newPage({ baseURL, viewport: { width: 375, height: 812 } });
    await page.goto("/");
    await page.getByRole("button", { name: "Scan QR Code" }).click();
    await page.waitForURL("**" + route, { timeout: 15000 });
    await expect(page.getByText(/Washroom 2/i).first()).toBeVisible();
  } finally {
    await browser.close();
    await rm(folder, { force: true, recursive: true });
  }
});
test("denied camera access offers image upload and ignores external codes", async ({
  page,
  baseURL,
}) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("Denied", "NotAllowedError");
    };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Scan QR Code" }).click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByText(/Allow camera access in/)).toBeVisible();
  const upload = async (text: string) =>
    modal
      .locator("input")
      .setInputFiles({ name: "code.png", mimeType: "image/png", buffer: await QRCode.toBuffer(text) });
  await upload("https://example.com/qr/other");
  await expect(modal.getByText(/No CampusFix code/)).toBeVisible();
  await upload(new URL(route, baseURL).href);
  await page.waitForURL("**" + route, { timeout: 12000 });
});
test("closing the scanner stops a pending camera request", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = document.createElement("canvas").captureStream();
      const track = stream.getVideoTracks()[0]!;
      document.addEventListener("finishPermission", () =>
        setTimeout(() => (document.body.dataset.camera = track.readyState), 50),
      );
      await new Promise((resolve) =>
        document.addEventListener("finishPermission", resolve, { once: true }),
      );
      return stream;
    };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Scan QR Code" }).click();
  await page.getByRole("button", { name: "Close scanner" }).click();
  await page.evaluate(() => document.dispatchEvent(new Event("finishPermission")));
  await expect(page.locator("body")).toHaveAttribute("data-camera", "ended");
});
