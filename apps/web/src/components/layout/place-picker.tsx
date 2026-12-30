"use client";
import { useRef, useState } from "react";
import { ChevronDown, Check, MapPin } from "lucide-react";
import type { CurrentUser } from "./app-shell";
import { Button, Input, Label } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";

export function PlacePicker({ user }: { user: CurrentUser }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function select(data: { code: string } | { placeId: string }) {
    setBusy(true);
    setError("");
    try {
      await apiFetch("/auth/join-organization", { method: "POST", body: JSON.stringify(data) });
      window.location.assign("/student");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please check your code.");
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        aria-label={"Change place, " + (user.organization?.name ?? "Join a place")}
        onClick={() => dialog.current?.showModal()}
        className="flex min-w-0 items-center gap-1.5 text-left text-sm font-semibold text-primary"
      >
        <MapPin size={16} className="hidden shrink-0 sm:block" />
        <span className="line-clamp-2 break-words">{user.organization?.name ?? "Join a place"}</span>
        <ChevronDown size={16} className="shrink-0" />
      </button>
      <dialog
        ref={dialog}
        className="m-auto w-[min(92vw,420px)] rounded-3xl p-6 text-[#221e2a] shadow-xl backdrop:bg-black/30"
        aria-label="My places"
      >
        <h2 className="mb-3 text-xl font-bold">My places</h2>
        <p className="mb-3 text-sm text-gray-600">
          Each place has its own complaints and drafts. Save any changes before switching.
        </p>
        {user.places?.map((p) => (
          <button
            key={p.id}
            type="button"
            disabled={busy || p.id === user.organization?.id}
            className="mb-2 flex w-full items-center justify-between rounded-xl border border-gray-200 p-3 text-left text-sm font-semibold hover:bg-gray-50 disabled:bg-[#eee7ff]"
            onClick={() => select({ placeId: p.id })}
          >
            {p.name}
            {p.city ? " · " + p.city : ""}
            {p.id === user.organization?.id && <Check size={16} />}
          </button>
        ))}
        <form
          className="mt-5 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void select({ code: String(new FormData(e.currentTarget).get("code")).trim() });
          }}
        >
          <Label htmlFor="newPlace">Join another place</Label>
          <Input name="code" id="newPlace" required maxLength={40} placeholder="Enter a student code" />
          <p className="text-xs text-gray-600">Ask your PG owner, warden or institute for the code.</p>
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-3">
            <Button variant="ghost" onClick={() => dialog.current?.close()}>
              Cancel
            </Button>
            <Button disabled={busy} type="submit">
              Join place
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
