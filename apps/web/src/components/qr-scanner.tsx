"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, ImagePlus, X } from "lucide-react";

async function readCode() {
  const { default: jsQR } = await import("jsqr");
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw Error("Canvas unavailable");
  return (frame: CanvasImageSource, width: number, height: number) => {
    const scale = Math.min(1, 960 / Math.max(width, height));
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    ctx.drawImage(frame, 0, 0, canvas.width, canvas.height);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(data.data, data.width, data.height)?.data;
  };
}

export function QrScanner() {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const session = useRef(0);
  const [message, setMessage] = useState("");
  const [retry, setRetry] = useState(false);

  function stop() {
    session.current++;
    clearTimeout(timer.current);
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
  }
  useEffect(() => {
    function hide() {
      stop();
      dialog.current?.close();
    }
    function visibility() {
      if (document.hidden) hide();
    }
    window.addEventListener("pagehide", hide);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      stop();
      window.removeEventListener("pagehide", hide);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);

  function openCode(raw: string) {
    let url: URL;
    try {
      url = new URL(raw, location.origin);
    } catch {
      return false;
    }
    const join = url.pathname === "/register" && /^#join=(?:[A-Z2-9]{8}|CF-[A-F0-9]{32})$/.test(url.hash);
    const room = /^\/qr\/[a-zA-Z0-9_-]{1,160}\/?$/.test(url.pathname);
    if (url.origin !== location.origin || (!join && !room)) return false;
    stop();
    dialog.current?.close();
    router.push(join ? url.pathname + url.hash : url.pathname);
    return true;
  }
  function fail(text: string) {
    stop();
    setMessage(text);
    setRetry(true);
  }

  async function start() {
    stop();
    const id = session.current;
    if (!dialog.current?.open) dialog.current?.showModal();
    setRetry(false);
    setMessage("Allow camera access when prompted.");
    if (!navigator.mediaDevices?.getUserMedia) {
      fail(
        "Camera access needs HTTPS or localhost in a supported browser. You can choose a QR image instead.",
      );
      return;
    }
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      if (id !== session.current || !video.current) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = media;
      const player = video.current;
      player.srcObject = media;
      media.getVideoTracks()[0]?.addEventListener("ended", () => {
        if (id === session.current) fail("Camera disconnected. Try again.");
      });
      await player.play();
      const decode = await readCode();
      if (id !== session.current) return;
      setMessage("Point the camera at a CampusFix room or student join QR code.");
      function scan() {
        if (id !== session.current) return;
        try {
          if (player.readyState >= 2 && player.videoWidth && player.videoHeight) {
            const code = decode(player, player.videoWidth, player.videoHeight);
            if (code && openCode(code)) return;
            if (code) setMessage("Use a CampusFix code for this site. Try another QR code.");
          }
          timer.current = window.setTimeout(scan, 220);
        } catch {
          fail("Couldn’t read the camera. Try a QR image instead.");
        }
      }
      scan();
    } catch (error) {
      if (id !== session.current) return;
      const name = error instanceof DOMException ? error.name : "";
      fail(
        name === "NotAllowedError"
          ? "Allow camera access in your browser and device settings, then try again."
          : name === "NotFoundError"
            ? "No camera found. Choose a QR image instead."
            : "Camera unavailable. Close other camera apps and try again.",
      );
    }
  }
  async function fromImage(image: File) {
    stop();
    const id = session.current;
    setMessage("Reading QR image…");
    setRetry(false);
    try {
      const bitmap = await createImageBitmap(image);
      try {
        const decode = await readCode();
        if (id !== session.current) return;
        const code = decode(bitmap, bitmap.width, bitmap.height);
        if (!code || !openCode(code))
          fail("No CampusFix code for this site found. Try a clearer picture.");
      } finally {
        bitmap.close();
      }
    } catch {
      if (id === session.current) fail("Couldn’t read the image. Try a PNG or JPEG.");
    }
  }
  return (
    <>
      <button type="button" className="pill inline-flex items-center justify-center" onClick={start}>
        <Camera size={20} /> Scan QR Code
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="scanner-title"
        onClose={stop}
        className="m-auto w-[min(92vw,420px)] rounded-3xl border-2 border-[#201e26] bg-white p-5 text-left text-[#201e26] backdrop:bg-black/55"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 id="scanner-title" className="text-xl font-bold">
            Scan QR Code
          </h2>
          <button
            aria-label="Close scanner"
            type="button"
            className="rounded-full bg-[#eee7ff] p-2"
            onClick={() => {
              stop();
              dialog.current?.close();
            }}
          >
            <X size={20} />
          </button>
        </div>
        <video
          ref={video}
          hidden={retry}
          aria-label="Camera preview"
          autoPlay
          playsInline
          muted
          className="aspect-[4/3] max-h-[45dvh] w-full rounded-2xl bg-[#211e29] object-contain"
        />
        <div className="my-4 text-sm leading-5" role="status">
          {message}
        </div>
        {retry && (
          <button
            type="button"
            onClick={start}
            className="mb-3 w-full rounded-full bg-limefix py-3 text-sm font-semibold"
          >
            Try camera again
          </button>
        )}
        <button
          type="button"
          className="flex w-full items-center justify-center gap-2 rounded-full bg-[#eee7ff] py-3 text-sm font-semibold"
          onClick={() => file.current?.click()}
        >
          <ImagePlus size={17} />
          Choose QR image
        </button>
        <input
          type="file"
          accept="image/*"
          hidden
          ref={file}
          onChange={(e) => {
            const image = e.target.files?.[0];
            e.target.value = "";
            if (image) void fromImage(image);
          }}
        />
        <Link
          className="mt-4 justify-center text-sm underline"
          href="/qr/demo-hostel-a-f2-washroom"
          onClick={() => {
            stop();
            dialog.current?.close();
          }}
        >
          Open sample room
        </Link>
      </dialog>
    </>
  );
}
