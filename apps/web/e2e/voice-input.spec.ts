import { test, expect } from "@playwright/test";
import { prepareSpeech } from "../src/lib/voice";

test("silence and isolated clicks are rejected before upload", () => {
  const clip = new Float32Array(16000);
  expect(() => prepareSpeech(clip)).toThrow(/mic/);
  clip[1000] = 1;
  expect(() => prepareSpeech(clip)).toThrow(/mic/);
});

test("quiet input gets gain and retains 300 ms on either side", () => {
  const clip = new Float32Array(48000);
  clip.fill(0.02, 16000, 32000);
  const pcm = prepareSpeech(clip);
  expect(pcm.length).toEqual(16000 + 2 * 4800);
  expect(pcm[4799]).toBe(0);
  expect(pcm[4800]).toBe(Math.round(0.02 * 8 * 32767));
  expect(pcm[20800]).toBe(0);
});
