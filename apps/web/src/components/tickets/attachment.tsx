"use client";

import { useEffect, useRef, useState } from "react";
import { apiResponse } from "@/lib/api";
import { Button } from "@/components/ui/primitives";

type FileInfo = { id: string; originalName: string; kind: string; mimeType: string };

export function Attachment({ file }: { file: FileInfo }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);
  const photo = file.mimeType.startsWith("image/");

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    let url = "";
    async function load() {
      try {
        const response = await apiResponse("/uploads/" + file.id, {
          signal: controller.signal, cache: "no-store",
        });
        if (!response.ok) throw new Error();
        const blob = await response.blob();
        if (blob.type !== file.mimeType || !blob.size) throw new Error();
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [open, file.id, file.mimeType]);

  return <>
    <button type="button" className="break-all py-2 text-left text-primary underline"
      onClick={() => { setOpen(true); dialog.current?.showModal(); }}>
      {file.originalName} ({file.kind.toLowerCase().replaceAll("_", " ")})
    </button>
    <dialog ref={dialog} aria-label="Attachment preview"
      className="fixed inset-0 m-auto w-[92vw] max-w-2xl rounded-2xl bg-white p-4 backdrop:bg-black/70"
      onClose={() => { setOpen(false); setSrc(""); setFailed(false); }}>
      <div className="flex items-center justify-between gap-3">
        <strong className="truncate">{file.originalName}</strong>
        <Button variant="soft" onClick={() => dialog.current?.close()}>Close</Button>
      </div>
      {failed ? <p className="py-4" role="alert">Could not display this file. Close and try again.</p>
        : !src ? <p className="py-4" role="status">Loading attachment…</p>
        : photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={file.originalName} className="mx-auto my-3 max-h-[65dvh] max-w-full object-contain" onError={()=>setFailed(true)} />
        ) : null}
      {src && <a href={src} className="mt-3 inline-block rounded-full bg-limefix px-4 py-2 font-semibold" download={file.originalName}>Download {photo ? "photo" : "PDF"}</a>}
    </dialog>
  </>;
}
