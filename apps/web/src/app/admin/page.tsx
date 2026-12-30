"use client";

import Image from "next/image";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { QrCode, Printer } from "lucide-react";
import { toast } from "sonner";
import { AppShell, type CurrentUser } from "@/components/layout/app-shell";
import { apiFetch } from "@/lib/api";
import { Badge, Button, Card, Select } from "@/components/ui/primitives";

export default function OrgAdminPage() {
  const qc = useQueryClient();
  const [inviteCode, setInviteCode] = useState<string | null>(null);

  const me = useQuery<{ user: CurrentUser }>({
    queryKey: ["me"],
    queryFn: () => apiFetch("/auth/me"),
  });
  const owner = useQuery<{ joinQr: string | null }>({
    queryKey: ["owner-status", me.data?.user.id],
    queryFn: () => apiFetch("/owner-requests/me"),
    enabled:
      me.data?.user.role === "ORG_ADMIN" && !!me.data?.user.hasOwnerRequest,
    retry: false,
  });
  const team = useQuery<{
    technicians: Array<{
      id: string;
      fullName: string;
      specialtyId: string | null;
      department: { id: string; name: string } | null;
    }>;
    categories: Array<{
      id: string;
      name: string;
      departmentId: string | null;
    }>;
  }>({
    queryKey: ["locations-meta"],
    queryFn: () => apiFetch("/locations/meta"),
  });
  const [saving, setSaving] = useState(false);
  async function setSpecialty(id: string, categoryId: string) {
    setSaving(true);
    try {
      await apiFetch("/technicians/" + id + "/specialty", {
        method: "PATCH",
        body: JSON.stringify({ categoryId: categoryId || null }),
      });
      await qc.invalidateQueries({ queryKey: ["locations-meta"] });
      toast.success("Specialty saved.");
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "Could not update technician.",
      );
    } finally {
      setSaving(false);
    }
  }
  const qrQuery = useQuery<{
    items: Array<{ id: string; label: string; url: string; qrDataUrl: string }>;
  }>({
    queryKey: ["qr-batch"],
    queryFn: () => apiFetch("/locations/qr/batch"),
  });

  const assetsQuery = useQuery<{
    items: Array<{
      id: string;
      assetCode: string;
      name: string;
      category: string;
      status: string;
    }>;
  }>({
    queryKey: ["assets"],
    queryFn: () => apiFetch("/assets"),
  });

  async function generateInvite(roleKey: "STUDENT" | "TECHNICIAN") {
    try {
      const inv = await apiFetch<{ code: string }>("/invitations", {
        method: "POST",
        body: JSON.stringify({ roleKey, expiresInDays: 14 }),
      });
      setInviteCode(inv.code);
      toast.success(`Invitation code ${inv.code} generated.`);
      qc.invalidateQueries({ queryKey: ["invitations"] });
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not generate invitation.",
      );
    }
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-[#221e2a]">Place setup</h1>
            <p className="text-sm text-[#625c70]">
              <a href="#codes" className="text-primary hover:underline">
                QR codes
              </a>{" "}
              ·{" "}
              <a href="#assets" className="text-primary hover:underline">
                Assets
              </a>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => window.print()}>
              <Printer className="h-4 w-4" aria-hidden="true" />
              Print QR Sheet
            </Button>
            {["ORG_ADMIN", "SUPER_ADMIN"].includes(
              me.data?.user.role ?? "",
            ) && (
              <>
                <Button onClick={() => generateInvite("STUDENT")}>
                  Generate Student Invite
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => generateInvite("TECHNICIAN")}
                >
                  Invite technician
                </Button>
              </>
            )}
          </div>
        </div>

        {me.data?.user.organization && me.data.user.role === "ORG_ADMIN" && (
          <Card className="flex flex-wrap items-center justify-between gap-4 p-4 text-sm">
            <div className="min-w-0 flex-1 basis-52">
              Student join code{" "}
              <strong className="ml-2 break-all font-mono text-base">
                {me.data.user.organization.joinCode}
              </strong>
              <p className="mt-1 text-gray-600">
                Share this code with residents and students. Use a private
                invite for a technician.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  variant="soft"
                  size="sm"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(
                        me.data!.user.organization!.joinCode,
                      );
                      toast.success("Join code copied.");
                    } catch {
                      toast.error("Select the join code to copy it.");
                    }
                  }}
                >
                  Copy code
                </Button>
                {owner.data?.joinQr && (
                  <a
                    download="CampusFix-join.png"
                    className="inline-flex items-center rounded-full bg-limefix px-4 text-xs font-semibold"
                    href={owner.data.joinQr}
                  >
                    Download QR
                  </a>
                )}
              </div>
              {owner.isError && (
                <Button variant="ghost" onClick={() => owner.refetch()}>
                  Retry QR
                </Button>
              )}
            </div>
            {owner.data?.joinQr && (
              <Image
                src={owner.data.joinQr}
                alt="Student registration QR"
                unoptimized
                width={144}
                height={144}
              />
            )}
          </Card>
        )}
        {inviteCode && (
          <Card className="border-blue-200 bg-[#eee7ff] p-4 text-sm text-[#221e2a]">
            New Invitation Code{" "}
            <code className="font-mono font-bold">{inviteCode}</code>
          </Card>
        )}

        <details className="rounded-2xl border border-gray-200 bg-white p-5">
          <summary className="cursor-pointer font-semibold text-sm">
            Technician specialties ({team.data?.technicians.length ?? 0})
          </summary>
          {team.data?.technicians.length === 0 && (
            <p className="mt-3 text-sm">
              Invite a technician first. Their name will appear here after
              registration.
            </p>
          )}
          <p className="my-3 text-sm text-gray-600">
            Changing a specialty pauses automatic assignment until the
            technician marks themselves available.
          </p>
          {team.data?.technicians.map((tech) => (
            <label
              key={tech.id}
              className="mt-4 grid items-center gap-2 text-sm sm:grid-cols-2"
            >
              {tech.fullName}
              <Select
                aria-label={"Specialty for " + tech.fullName}
                disabled={saving}
                value={tech.specialtyId ?? ""}
                onChange={(e) => void setSpecialty(tech.id, e.target.value)}
              >
                <option value="">General maintenance</option>
                {team.data?.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </label>
          ))}
        </details>
        <Card id="codes" className="qr-sheet scroll-mt-20 p-5">
          <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-[#211e29]">
            <QrCode className="h-4 w-4 text-[#613ab7]" aria-hidden="true" />
            Location QR codes
          </h2>
          {qrQuery.data?.items.length === 0 && (
            <p className="text-sm text-gray-600">
              No room codes yet. Students can enter a room number when
              reporting.
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(qrQuery.data?.items ?? []).map((q) => (
              <div
                key={q.id}
                className="rounded-md border border-[#e1ddea] p-4 text-center"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={q.qrDataUrl}
                  alt={`QR code for ${q.label}`}
                  className="mx-auto h-40 w-40"
                />
                <p className="mt-2 text-sm font-semibold text-[#211e29]">
                  {q.label}
                </p>
                <a
                  href={q.url}
                  aria-label={"Open report form for " + q.label}
                  className="mt-1 block truncate text-xs text-[#613ab7] hover:underline"
                >
                  {q.url}
                </a>
              </div>
            ))}
          </div>
        </Card>

        <Card id="assets" className="scroll-mt-20">
          <div className="border-b border-[#e1ddea] px-5 py-3">
            <h2 className="text-sm font-semibold text-[#211e29]">Assets</h2>
          </div>
          <div className="cf-table-wrap">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#e1ddea] bg-gray-50 text-xs uppercase text-[#625c70]">
                <tr>
                  <th className="px-4 py-3">Asset Code</th>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e1ddea]">
                {(assetsQuery.data?.items ?? []).map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3 font-mono text-xs">
                      {a.assetCode}
                    </td>
                    <td className="px-4 py-3 font-medium text-[#211e29]">
                      {a.name}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#625c70]">
                      {a.category}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={a.status === "OPERATIONAL" ? "green" : "amber"}
                      >
                        {a.status.replaceAll("_", " ").toLowerCase()}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </AppShell>
  );
}
