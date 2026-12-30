"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AppShell } from "@/components/layout/app-shell";
import { ComplaintList } from "@/components/tickets/complaint-list";
import { Button, Card } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";

export default function TechnicianDashboardPage() {
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);
  const { data, isError, refetch } = useQuery<{
    specialty: { name: string } | null;
    availableUntil: string | null;
    active: number;
  }>({
    queryKey: ["availability"],
    queryFn: () => apiFetch("/technicians/availability"),
    refetchInterval: 30000,
    staleTime: 0,
  });
  const until = data?.availableUntil ? new Date(data.availableUntil) : null;
  const onDuty = Boolean(until && until.getTime() > Date.now());
  async function toggle() {
    setSaving(true);
    try {
      await apiFetch("/technicians/availability", {
        method: "PATCH",
        body: JSON.stringify({ available: !onDuty }),
      });
      await Promise.all([refetch(), qc.invalidateQueries({ queryKey: ["tickets"] })]);
      toast.success(onDuty ? "Automatic assignment paused." : "Available for matching repairs.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update availability.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <AppShell>
      <div className="space-y-5">
        <h1 className="text-2xl font-bold">Assigned work</h1>
        {isError && (
          <Button variant="secondary" onClick={() => void refetch()}>
            Retry availability
          </Button>
        )}
        {data && (
          <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-48 flex-1">
              <h2 className="text-sm font-semibold">
                {data.specialty?.name ?? "General maintenance"}
                {onDuty && until
                  ? " · On duty until " +
                    until.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                  : ""}
              </h2>
              <p className="mt-1 text-sm text-gray-600">
                {!data.specialty
                  ? "Ask your manager to set your specialty for automatic assignment."
                  : !onDuty
                    ? "Go on duty for 8 hours to receive one matching repair at a time."
                    : data.active
                      ? "Your next repair will be assigned when your current work is closed."
                      : "Ready for a matching repair."}
              </p>
            </div>
            {data.specialty && (
              <Button variant={onDuty ? "secondary" : "default"} disabled={saving} onClick={toggle}>
                {onDuty ? "Go off duty" : "Go on duty"}
              </Button>
            )}
          </Card>
        )}
        <ComplaintList role="technician" />
      </div>
    </AppShell>
  );
}
