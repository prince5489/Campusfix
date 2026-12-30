"use client";
import Image from "next/image";
import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Card, Button, Input, Select, Badge } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";

type Member = {
  id: string;
  name: string;
  email: string;
  role: string;
  active: boolean;
  specialty?: string;
  busy: boolean;
  onDuty: boolean;
};
type Invite = { link: string; qr: string; email: string; code: string };
type Category = { id: string; slug: string; name: string };
export function Staff({ categories }: { categories: Category[] }) {
  const qc = useQueryClient();
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [email, setEmail] = useState("");
  const staff = useQuery<{ items: Member[] }>({
    queryKey: ["staff"],
    queryFn: () => apiFetch("/staff"),
    refetchInterval: 30000,
  });
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      const specialty = categories.find((c) => c.slug === choice);
      if (choice !== "manager" && !specialty)
        throw new Error("Select a specialty.");
      const result = await apiFetch<Invite>("/invitations", {
        method: "POST",
        body: JSON.stringify({
          email: email.trim(),
          roleKey: specialty ? "TECHNICIAN" : "FACILITY_MANAGER",
          specialtyId: specialty?.id,
          expiresInDays: 14,
        }),
      });
      setInvite(result);
      setEmail("");
      setChoice("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Invite failed.");
    } finally {
      setBusy(false);
    }
  }
  async function change(m: Member, action: string) {
    if (
      action !== "activate" &&
      !confirm(
        action === "remove"
          ? "Remove " +
              m.name +
              " from this place? This keeps their account and repair history."
          : "Pause access for " + m.name + "?",
      )
    )
      return;
    setBusy(true);
    try {
      await apiFetch("/staff/" + m.id, {
        method: "PATCH",
        body: JSON.stringify({ action }),
      });
      await Promise.all(
        ["staff", "locations-meta"].map((key) =>
          qc.invalidateQueries({ queryKey: [key] }),
        ),
      );
      toast.success("Staff updated.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="space-y-4 p-5">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Manage staff</h2>
        <Button variant="ghost" size="sm" onClick={() => staff.refetch()}>
          Refresh
        </Button>
      </div>
      <form onSubmit={create} className="flex flex-wrap gap-2">
        <Select
          required
          aria-label="Staff role"
          className="min-w-0 flex-1 basis-44"
          value={choice}
          onChange={(e) => {
            setChoice(e.target.value);
            setInvite(null);
          }}
        >
          <option value="">Choose a role</option>
          <option value="manager">Manager</option>
          {["electrical", "plumbing-water"].map(
            (slug) =>
              categories.some((c) => c.slug === slug) && (
                <option key={slug} value={slug}>
                  {slug === "electrical" ? "Electrician" : "Plumber"}
                </option>
              ),
          )}
          <optgroup label="Other staff">
            {categories
              .filter((c) => !["electrical", "plumbing-water"].includes(c.slug))
              .map((c) => (
                <option key={c.id} value={c.slug}>
                  {c.name}
                </option>
              ))}
          </optgroup>
        </Select>
        <Input
          required
          aria-label="Staff email"
          type="email"
          placeholder="Staff email"
          className="min-w-0 flex-1 basis-48"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setInvite(null);
          }}
        />
        <Button type="submit" disabled={busy}>
          Create invite
        </Button>
      </form>
      {invite ? (
        <div className="flex flex-wrap items-center gap-4 rounded-xl bg-[#f3efff] p-4 text-sm">
          <Image
            unoptimized
            alt="Staff invite QR"
            src={invite.qr}
            width={148}
            height={148}
          />
          <div className="min-w-0 flex-1 basis-48 space-y-2">
            <p className="break-all">
              Share privately with <strong>{invite.email}</strong>.
            </p>
            <p>Use this email to register. One use within 14 days.</p>
            <input
              readOnly
              aria-label="Staff invite link"
              className="w-full rounded-lg bg-white p-2"
              value={invite.link}
              onFocus={(e) => e.target.select()}
            />
            <div className="flex flex-wrap items-center gap-3">
              <Button
                size="sm"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(invite.link);
                    toast.success("Link copied.");
                  } catch {
                    toast.error("Select the link to copy it.");
                  }
                }}
              >
                Copy link
              </Button>
              <a
                download="CampusFix-staff.png"
                href={invite.qr}
                className="font-semibold text-primary"
              >
                Download QR
              </a>
              <Button size="sm" variant="ghost" onClick={() => setInvite(null)}>
                Done
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <p className="text-xs text-gray-600">
          Create a private link and QR for a new account. Share it directly with
          your staff.
        </p>
      )}
      {staff.isError && (
        <p role="alert">Could not load staff. Try refreshing.</p>
      )}
      {staff.data?.items.map((m) => (
        <div
          key={m.id}
          className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm"
        >
          <div className="min-w-0 break-words">
            <strong>{m.name}</strong>{" "}
            <Badge tone={!m.active ? "red" : m.onDuty ? "green" : "blue"}>
              {!m.active
                ? "Inactive"
                : m.role === "FACILITY_MANAGER"
                  ? "Active"
                  : m.busy
                    ? "Busy"
                    : m.onDuty
                      ? "On duty"
                      : "Off duty"}
            </Badge>
            <p className="text-gray-600">
              {m.role === "FACILITY_MANAGER"
                ? "Manager"
                : m.specialty || "Technician"}{" "}
              · {m.email}
            </p>
          </div>
          <div className="flex gap-2">
            <Button
              disabled={busy}
              size="sm"
              variant="soft"
              onClick={() => change(m, m.active ? "deactivate" : "activate")}
            >
              {m.active ? "Deactivate" : "Reactivate"}
            </Button>
            <Button
              disabled={busy}
              size="sm"
              variant="ghost"
              className="text-red-700"
              onClick={() => change(m, "remove")}
            >
              Remove
            </Button>
          </div>
        </div>
      ))}
    </Card>
  );
}
