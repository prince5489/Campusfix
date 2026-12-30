import { chromium } from "@playwright/test";
import { build } from "esbuild";
const source = await build({
  entryPoints: ["apps/web/src/lib/voice.ts"],
  bundle: true,
  write: false,
  format: "iife",
  globalName: "Voice",
});
const browser = await chromium.launch({
  channel: "chrome",
  headless: false,
  args: ["--window-size=820,790"],
});
const page = await browser.newPage({ viewport: null });
const api = "http://localhost:4010/api/v1/";
const login = await page.request.post(api + "auth/login", {
  data: { email: "student@campusfix.demo", password: process.env.SEED_DEMO_PASSWORD },
});
if (!login.ok()) throw Error("Please restart the check when the preview API is ready");
page.on("console", (msg) => {
  if (msg.text().startsWith("CHECK ")) console.log(msg.text());
});
page.on("pageerror", (err) => console.log(err.message));
const url = "http://localhost:3010/microphone-check";
await page.route(url, (r) =>
  r.fulfill({
    contentType: "text/html",
    body: `<!doctype html><meta charset="utf-8"><title>CampusFix · Microphone check</title>
<style>
*{box-sizing:border-box}body{background:#f4f1fc;font:16px/1.5 system-ui;color:#211e29;margin:auto;padding:4vh 18px;max-width:660px}
h1{font-size:28px;letter-spacing:-1px;margin:0}p{margin:7px 0}small{color:#625674}article{padding:20px 24px;border:1px solid #d8d2e7;border-radius:20px;margin:14px 0;background:white}strong{font-size:21px;display:block;margin:8px 0 14px}button{font:600 15px system-ui;border:1px solid;border-radius:30px;background:#c0f64a;padding:11px 22px;cursor:pointer}button:disabled{opacity:.48}.active{background:#ff745a}meter{width:100%;height:22px}output{display:block;color:#623fa9;font-size:15px;margin-top:7px}
</style><h1>CampusFix · Microphone check</h1>
<p>Start each test, allow the mic, then read the sentence aloud. Press Stop when done.</p>
<small>Up to 12 seconds per test. Audio stays on this Mac. No complaint will be submitted.</small>
<article><b>English</b><strong>The fan in the library is not working.</strong><button>Start English</button><output></output></article>
<article><b>हिन्दी</b><strong>कमरे में पंखा काम नहीं कर रहा है।</strong><button>Start Hindi</button><output></output></article>
<meter min="0" max="1" value="0"></meter><small id="device">Your microphone is off.</small><p id="done"></p>`,
  }),
);
await page.goto(url);
await page.addScriptTag({ content: source.outputFiles[0].text });
await page.evaluate((api) => {
  const meter = document.querySelector("meter"),
    device = document.querySelector("#device"),
    buttons = [...document.querySelectorAll("button")];
  const done = new Set();
  buttons.forEach((button, i) => {
    const old = button.textContent,
      out = button.nextElementSibling;
    const lang = i ? "hi-IN" : "en-IN";
    let stop;
    const reset = () => {
      buttons.forEach((b) => (b.disabled = false));
      stop = null;
      button.className = "";
      button.textContent = old;
      meter.value = 0;
      device.textContent = "Your microphone is off.";
    };
    const fail = (message) => {
      reset();
      out.textContent = message;
      console.log("CHECK " + lang + " " + message);
    };
    button.onclick = async () => {
      if (stop) {
        stop();
        return;
      }
      buttons.forEach((b) => (b.disabled = true));
      out.textContent = "Allow the microphone in Chrome to start.";
      console.log("CHECK " + lang + " starting");
      try {
        stop = await Voice.recordSpeech(
          async (blob) => {
            stop = null;
            button.disabled = true;
            button.className = "";
            button.textContent = "Working…";
            out.textContent = "Transcribing on your Mac…";
            device.textContent = "Your microphone is off.";
            meter.value = 0;
            try {
              const body = await Voice.audioForm(blob, lang);
              const res = await fetch(api + "ai/transcribe", {
                method: "POST",
                body,
                credentials: "include",
              });
              const result = await res.json();
              if (!result.success) throw Error(result.error.message);
              const text = result.data.text;
              out.textContent = "Heard “" + text + "”";
              const words = (s) =>
                s
                  .toLowerCase()
                  .normalize("NFC")
                  .replace(/[^\p{L}\p{M} ]/gu, "")
                  .trim()
                  .split(/\s+/);
              const actual = words(text),
                expected = words(button.previousElementSibling.textContent);
              const remaining = [...actual];
              const missing = expected.filter((word) => {
                const index = remaining.indexOf(word);
                if (index < 0) return true;
                remaining.splice(index, 1);
                return false;
              });
              const matched = expected.length - missing.length;
              out.textContent += " · " + matched + " of " + expected.length + " prompt words heard.";
              console.log(
                "CHECK " +
                  JSON.stringify({
                    lang,
                    matched,
                    expected: expected.length,
                    recognized: actual.length,
                    missing,
                  }),
              );
              done.add(i);
              reset();
              if (done.size === 2)
                document.querySelector("#done").textContent =
                  "Both tests complete. You can close this window.";
            } catch (err) {
              fail(err.message);
            }
          },
          () => fail("Recording interrupted. Try again."),
          (level, name) => {
            meter.value = level;
            device.textContent = name;
          },
          12,
        );
        console.log("CHECK " + lang + " device " + device.textContent);
        button.disabled = false;
        button.textContent = "Stop";
        button.className = "active";
        out.textContent = "Listening… Read the sentence now.";
      } catch (e) {
        fail("Microphone unavailable (" + e.name + "). Allow it in Chrome and macOS, then try again.");
      }
    };
  });
}, api);
await page.bringToFront();
console.log("CHECK ready");
await page.waitForEvent("close", { timeout: 0 });
console.log("CHECK closed");
await browser.close();
