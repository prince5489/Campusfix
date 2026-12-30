import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { env } from "../../config/env.js";
import { AppError } from "../../config/errors.js";

let busy = false;
export async function transcribe(pcm: Buffer, lang: string) {
  if (!env.WHISPER_BIN || !env.WHISPER_MODEL)
    throw new AppError("VOICE_OFFLINE", "Voice service is unavailable.", 503);
  if (busy)
    throw new AppError("VOICE_BUSY", "Another recording is being processed. Try again shortly.", 429);
  if (pcm.length < 8000 || pcm.length % 2)
    throw new AppError("SHORT_AUDIO", "Please record a longer message.");
  busy = true;
  let dir: string | undefined;
  try {
    // Only raw mono 16-bit samples are accepted. Build a fixed WAV header here.
    const header = Buffer.alloc(44);
    header.write("RIFF");
    header.writeUInt32LE(pcm.length + 36, 4);
    header.write("WAVEfmt ", 8);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(16000, 24);
    header.writeUInt32LE(32000, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write("data", 36);
    header.writeUInt32LE(pcm.length, 40);
    dir = await mkdtemp(path.join(tmpdir(), "campusfix-"));
    const file = path.join(dir, "speech.wav");
    await writeFile(file, Buffer.concat([header, pcm]), { mode: 0o600 });
    const hindi = lang === "hi-IN";
    const model = hindi && env.WHISPER_HINDI_MODEL ? env.WHISPER_HINDI_MODEL : env.WHISPER_MODEL;
    const context = hindi
      ? [
          "--prompt",
          "कॉलेज परिसर, छात्रावास, कक्षा, पुस्तकालय, बाथरूम, नल, पाइप, पानी, रिसाव, टपकना, बिजली, सफाई, पंखा, वाई-फाई।",
        ]
      : ["--prompt","Campus maintenance reports about classrooms, hostels, laboratories, libraries, lighting, plumbing, fans, furniture, safety and Wi-Fi."];
    const { stdout } = await promisify(execFile)(
      env.WHISPER_BIN,
      [
        "-ng",
        "-t",
        "4",
        "-bs",
        "2",
        "-bo",
        "2",
        "-nt",
        "-m",
        model,
        "-l",
        hindi ? "hi" : "en",
        ...context,
        "-f",
        file,
      ],
      { timeout: 60000, maxBuffer: 512000 },
    );
    const text = stdout.trim().replace(/\s+/g, " ");
    if (!text || /^\[.*\]$/.test(text))
      throw new AppError("EMPTY_AUDIO", "No speech detected. Please try again.");
    return { text, source: "whisper" };
  } finally {
    busy = false;
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}
