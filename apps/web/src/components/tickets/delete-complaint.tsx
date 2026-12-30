"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api";
import { Button } from "@/components/ui/primitives";

export function DeleteComplaint({
  ticket,
  detail = false,
}: {
  ticket: { id: string; title: string; ticketNumber: string };
  detail?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const cache = useQueryClient();
  async function remove() {
    setBusy(true);
    try {
      await apiFetch("/tickets/" + ticket.id, { method: "DELETE" });
      dialog.current?.close();
      if (detail) router.replace("/student");
      for (const key of ["tickets", "notifications", "public-analytics", "manager-analytics"]) {
        void cache.invalidateQueries({ queryKey: [key] });
      }
      toast.success(ticket.ticketNumber + " deleted.");
    } catch (error) {
      dialog.current?.close();
      toast.error(error instanceof Error ? error.message : "Could not delete complaint.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-[#ab321f] hover:bg-red-50"
        aria-label={"Delete " + ticket.ticketNumber}
        onClick={() => dialog.current?.showModal()}
      >
        <Trash2 size={17} />
        {detail ? "Delete complaint" : "Delete"}
      </button>
      <dialog
        ref={dialog}
        aria-label="Delete complaint"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        className="m-auto w-[92vw] max-w-md rounded-3xl border-2 border-primary-dark bg-white p-6 text-left shadow-xl backdrop:bg-black/40"
      >
        <h2 className="text-xl font-bold">Delete {ticket.ticketNumber}?</h2>
        <p className="my-3 break-words rounded-xl bg-primary-soft p-3 text-sm">{ticket.title}</p>
        <p className="text-sm">
          This permanently removes the complaint, comments and attachments for everyone. You can’t undo
          it.
        </p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Button variant="secondary" disabled={busy} onClick={() => dialog.current?.close()}>
            Cancel
          </Button>
          <Button variant="danger" disabled={busy} onClick={remove}>
            {busy ? "Deleting…" : "Delete permanently"}
          </Button>
        </div>
      </dialog>
    </>
  );
}
