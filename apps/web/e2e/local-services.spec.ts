import { test, expect, type APIRequestContext } from "@playwright/test";
import { resolve } from "node:path";
import { Queue } from "bullmq";
import { S3Client, HeadObjectCommand } from "@aws-sdk/client-s3";

const api = "http://localhost:4010/api/v1/";
const inbox = "http://127.0.0.1:8026/";
test.skip(process.env.LOCAL_INTEGRATIONS !== "1", "Uses disposable local CampusFix services only");
async function login(client: APIRequestContext, user: string) {
  const r = await client.post(api + "auth/login", {
    data: { email: user + "@campusfix.demo", password: process.env.SEED_DEMO_PASSWORD! },
  });
  expect(r.status()).toBe(200);
}
test("microphone audio through Whisper and local language model", async ({ playwright }) => {
  const browser = await playwright.chromium.launch({
    channel: process.env.BROWSER_CHANNEL,
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--use-file-for-fake-audio-capture=" + resolve("../../.local/voice.wav"),
    ],
  });
  try {
    const page = await browser.newPage();
    await login(page.request, "student");
    await page.goto("http://localhost:3010/student/report");
    await expect(page.getByText(/Speak for up to/)).toBeVisible();
    await page.getByRole("button", { name: "Speak", exact: true }).click();
    await expect(page.getByText(/Recording…/)).toBeVisible();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.locator("#description")).toHaveValue("");
    await page.getByRole("button", { name: "Speak", exact: true }).click();
    await expect(page.getByText(/Recording…/)).toBeVisible();
    await page.waitForTimeout(3400);
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(page.locator("#description")).toHaveValue(/water.*(leak|tap|bathroom)/i, {
      timeout: 40000,
    });
    const transcript = await page.locator("#description").inputValue();
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(page.locator("#description")).toHaveValue("");
    await page.locator("#description").fill(transcript);
    await page.getByRole("button", { name: "Suggest details" }).click();
    await expect(page.locator('[data-source="ollama"]')).toBeVisible({ timeout: 35000 });
    await expect(page.locator("#categoryId option:checked")).toContainText("Plumbing");
  } finally {
    await browser.close();
  }
});

test("Hindi microphone audio through Whisper and local language model", async ({ playwright }) => {
  const browser = await playwright.chromium.launch({
    channel: process.env.BROWSER_CHANNEL,
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--use-file-for-fake-audio-capture=" + resolve("../../.local/hindi.wav"),
    ],
  });
  try {
    const page = await browser.newPage();
    await login(page.request, "student");
    await page.goto("http://localhost:3010/student/report");
    await expect(page.getByText(/Speak for up to/)).toBeVisible();
    await page.getByLabel("Voice recognition language").selectOption("hi-IN");
    await page.getByRole("button", { name: "Speak", exact: true }).click();
    await expect(page.getByText(/Recording…/)).toBeVisible();
    await page.waitForTimeout(3550);
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(page.locator("#description")).toHaveValue(/नल|पानी/, {
      timeout: 65000,
    });
    await page.getByRole("button", { name: "Suggest details" }).click();
    await expect(page.locator('[data-source="ollama"]')).toBeVisible({ timeout: 35000 });
    await expect(page.locator("#categoryId option:checked")).toContainText("Plumbing");
  } finally {
    await browser.close();
  }
});

test("SMTP reset email and single-use link", async ({ page }) => {
  const email = "mail" + Date.now() + "@campusfix.demo";
  const created = await page.request.post(api + "auth/register", {
    data: { fullName: "Mail Preview", organizationCode: process.env.SEED_JOIN_CODE!, email, password: process.env.SEED_DEMO_PASSWORD! },
  });
  expect(created.ok()).toBeTruthy();
  await page.request.post(api + "auth/logout");
  await page.goto("/forgot-password");
  await page.locator("#fp-email").fill(email);
  await page.getByRole("button", { name: "Send Reset Instructions" }).click();
  await expect(page.getByText(/If an account/)).toBeVisible({ timeout: 15000 });
  const mail = (await (await page.request.get(inbox)).json()).find(
    (m: { to: string }) => m.to === email,
  );
  expect(mail?.subject).toMatch(/Reset/);
  const link = mail.text.trim().split(/\s+/).pop();
  expect(link.startsWith("http://localhost:3010/reset-password#")).toBeTruthy();
  await page.goto(link);
  const password = "Test9"+crypto.randomUUID();
  await page.locator("#password").fill(password);
  await page.locator("#confirm").fill(password);
  await page.getByRole("button", { name: "Update password" }).click();
  await page.waitForURL("**/login");
  expect((await page.request.post(api + "auth/login", { data: { email, password } })).ok()).toBeTruthy();
  expect(
    (
      await page.request.post(api + "auth/reset-password", {
        data: { token: link.split("#")[1], password },
      })
    ).status(),
  ).toBe(400);
});

test("student ownership, confirmation, S3 cleanup, SMTP alerts and Redis worker", async ({
  page,
  playwright,
}) => {
  const queue = new Queue("campusfix-sla", { connection: { host: "127.0.0.1", port: 6385 } });
  const s3 = new S3Client({
    endpoint: "http://127.0.0.1:4570",
    region: "us-east-1",
    forcePathStyle: true,
    credentials: { accessKeyId: process.env.S3_ACCESS_KEY!, secretAccessKey: process.env.S3_SECRET_KEY! },
  });
  const other = await playwright.request.newContext();
  try {
    const client = page.request;
    await login(client, "student");
    const categoryId = (await (await client.get(api + "locations/meta")).json()).data.categories[0].id;
    const result = await client.post(api + "tickets", {
      data: {
        title: "Preview service check",
        description: "A leaking water pipe in the hallway",
        categoryId,
        priority: "CRITICAL",
      },
    });
    expect(result.ok()).toBeTruthy();
    const ticket = (await result.json()).data;
    const url = api + "tickets/" + ticket.id;
    const jobId = "sla_" + ticket.id + "_RES_BREACH";
    const job = await queue.getJob(jobId);
    expect(await job?.getState()).toBe("delayed");
    await job!.promote();
    await expect.poll(async () => job!.getState(), { timeout: 15000 }).toBe("completed");
    const detail = (await (await client.get(url)).json()).data;
    expect(detail.isEscalated).toBe(true);
    const messages = await (await client.get(inbox)).json();
    expect(
      messages.some(
        (m: { subject: string }) =>
          m.subject.includes(ticket.ticketNumber) && m.subject.includes("SLA Breached"),
      ),
    ).toBeTruthy();
    const file = { name: "test.png", mimeType: "image/png", buffer: await page.screenshot() };
    expect((await client.post(api+"uploads",{multipart:{file,ticketId:ticket.id,kind:"AFTER_PHOTO"}})).status()).toBe(403);
    const upload = await client.post(api + "uploads", { multipart: { file, ticketId: ticket.id } });
    expect(upload.status()).toBe(201);
    const record = (await upload.json()).data;
    const head = () =>
      s3.send(new HeadObjectCommand({ Bucket: "campusfix-preview", Key: record.storageKey }));
    expect((await head()).ContentLength).toBe(file.buffer.length);
    expect((await (await client.get(api + "uploads/" + record.id)).body()).equals(file.buffer)).toBe(
      true,
    );
    const owner = await page.context().browser()!.newPage({viewport:{width:360,height:800}});
    try {
      await login(owner.request, "admin");
      await owner.goto("/tickets/" + ticket.id);
      await owner.context().clearCookies({name:"cf_access_token"});
      const preview = owner.getByRole("button", {name:/test.png/});
      await preview.click();
      await expect.poll(() => owner.locator("dialog img").evaluate((img: HTMLImageElement)=>img.naturalWidth)).toBeGreaterThan(0);
      await owner.getByRole("button",{name:"Close",exact:true}).click();
      await owner.route("**/uploads/*",route=>route.fulfill({status:404}));
      await preview.click();
      await expect(owner.locator("dialog [role=alert]")).toBeVisible();
    } finally { await owner.close(); }
    await login(other, "student2");
    const similar=await other.post(api+"ai/find-similar",{data:{text:ticket.title}});
    expect((await similar.json()).data.matches).not.toContainEqual(expect.objectContaining({id:ticket.id}));
    expect((await other.delete(url)).status()).toBe(404);
    await login(other, "manager");
    expect((await other.delete(url)).status()).toBe(403);
    await page.goto("/student");
    await page.getByLabel("Find complaints").fill(ticket.ticketNumber);
    await page.getByLabel("Filter by status").selectOption("CLOSED");
    await expect(page.getByText(/No matches/)).toBeVisible();
    await page.getByLabel("Filter by status").selectOption("OPEN");
    await expect(page.locator(".ticket-row")).toHaveCount(1);
    const trigger = page.getByRole("button", { name: "Delete " + ticket.ticketNumber });
    await trigger.click();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    expect((await client.get(url)).ok()).toBeTruthy();
    await page.goto("/tickets/" + ticket.id);
    await trigger.click();
    await page.getByRole("button", { name: "Delete permanently" }).click();
    await page.waitForURL("**/student");
    await expect(page.getByText(ticket.ticketNumber, { exact: true })).toHaveCount(0);
    expect((await client.get(url)).status()).toBe(404);
    expect((await client.get(api + "uploads/" + record.id)).status()).toBe(404);
    await expect(head()).rejects.toMatchObject({ $metadata: { httpStatusCode: 404 } });
    expect(await queue.getJob(jobId)).toBeUndefined();
  } finally {
    await other.dispose();
    await queue.close();
    s3.destroy();
  }
});
