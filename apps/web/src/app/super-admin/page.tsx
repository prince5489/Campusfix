"use client";

import { OwnerRequests } from "./owner-requests";
import { AddPlace } from "./add-place";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AppShell } from "@/components/layout/app-shell";
import { apiFetch } from "@/lib/api";
import { Badge, Button, Card } from "@/components/ui/primitives";

export default function SuperAdminPage() {
  const qc = useQueryClient();

  const orgsQuery = useQuery<{
    items: Array<{
      id: string;
      name: string;
      slug: string;
      city: string | null;
      joinCode: string;
      status: string;
      _count: { memberships: number; tickets: number; buildings: number };
    }>;
  }>({
    queryKey: ["super-orgs"],
    queryFn: () => apiFetch("/organizations"),
  });

  const healthQuery = useQuery<{
    database: string;
    redis: string;
    activeSseClients: number;
    testAccounts?: {email:string;fullName:string}[];
    totals: { orgs: number; users: number; tickets: number };
  }>({
    queryKey: ["super-health"],
    queryFn: () => apiFetch("/admin/health"),
  });

  async function toggleOrg(id: string, status: "ACTIVE" | "SUSPENDED") {
    if (
      status === "SUSPENDED" &&
      !window.confirm("Suspend access for this place? You can reactivate it later.")
    )
      return;
    try {
      await apiFetch(`/organizations/${id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      toast.success(`Organization marked ${status}.`);
      qc.invalidateQueries({ queryKey: ["super-orgs"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update organization.");
    }
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[#221e2a]">Places</h1>
          <p className="text-sm text-[#625c70]">Manage access and check service health.</p>
        </div>

        {healthQuery.data && (
          <div className="summary-row four">
            <Card className="metric p-5">
              <p className="text-xs text-[#625c70]">Database</p>
              <p className="mt-1 font-bold text-emerald-700">{healthQuery.data.database}</p>
            </Card>
            <Card className="metric p-5">
              <p className="text-xs text-[#625c70]">Redis / Queue</p>
              <p className="mt-1 font-bold text-[#221e2a]">{healthQuery.data.redis}</p>
            </Card>
            <Card className="metric p-5">
              <p className="text-xs text-[#625c70]">Organizations</p>
              <p className="mt-1 text-xl font-bold text-[#221e2a]">{healthQuery.data.totals.orgs}</p>
            </Card>
            <Card className="metric p-5">
              <p className="text-xs text-[#625c70]">Total Tickets</p>
              <p className="mt-1 text-xl font-bold text-[#221e2a]">{healthQuery.data.totals.tickets}</p>
            </Card>
          </div>
        )}

        <OwnerRequests />
        <AddPlace />
        <Card>
          <div className="border-b border-[#e1ddea] px-5 py-3">
            <h2 className="text-sm font-semibold text-[#211e29]">Student housing and institutes</h2>
          </div>
          <div className="cf-table-wrap">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#e1ddea] bg-gray-50 text-xs uppercase text-[#625c70]">
                <tr>
                  <th className="px-4 py-3">Organization</th>
                  <th className="px-4 py-3">Users</th>
                  <th className="px-4 py-3">Tickets</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e1ddea]">
                {(orgsQuery.data?.items ?? []).map((o) => (
                  <tr key={o.id}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-[#211e29]">{o.name}</p>
                      <p className="font-mono text-xs text-[#625c70]">
                        {o.city} · {o.joinCode}
                      </p>
                    </td>
                    <td className="px-4 py-3">{o._count.memberships}</td>
                    <td className="px-4 py-3">{o._count.tickets}</td>
                    <td className="px-4 py-3">
                      <Badge tone={o.status === "ACTIVE" ? "green" : "red"}>{o.status}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {o.status === "ACTIVE" ? (
                        <Button size="sm" variant="danger" onClick={() => toggleOrg(o.id, "SUSPENDED")}>
                          Suspend
                        </Button>
                      ) : (
                        <Button size="sm" onClick={() => toggleOrg(o.id, "ACTIVE")}>
                          Activate
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        {!!healthQuery.data?.testAccounts?.length && (
          <details className="rounded-2xl border border-gray-200 bg-white p-5">
            <summary className="cursor-pointer text-sm font-semibold">Testing accounts</summary>
            <p className="my-2 text-xs text-gray-600">Super Admin only. Select an email to copy it.</p>
            {healthQuery.data.testAccounts.map(account => (
              <div key={account.email} className="flex flex-wrap items-center justify-between gap-2 border-t py-2 text-sm">
                <span>{account.fullName}</span>
                <button className="break-all font-mono text-primary" onClick={async()=>{
                  try {await navigator.clipboard.writeText(account.email);toast.success("Email copied.");}
                  catch {toast.error("Select and copy the email manually.");}
                }}>{account.email}</button>
              </div>
            ))}
          </details>
        )}
      </div>
    </AppShell>
  );
}
