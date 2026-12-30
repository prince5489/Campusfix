"use client";

import { useState } from "react";
import { ComplaintList } from "@/components/tickets/complaint-list";
import { useQuery } from "@tanstack/react-query";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/layout/app-shell";
import { apiFetch } from "@/lib/api";
import { Button, Card, Input } from "@/components/ui/primitives";

interface OverviewData {
  summary: {
    total: number;
    open: number;
    assigned: number;
    inProgress: number;
    overdue: number;
    resolved: number;
    reopened: number;
    avgAcknowledgementMinutes: number;
    medianResolutionHours: number;
    slaCompliancePct: number;
  };
  byCategory: Array<{ name: string; count: number }>;
  byBuilding: Array<{ name: string; count: number }>;
}

export default function ManagerDashboardPage() {
  const [question, setQuestion] = useState("");
  const [assistantAnswer, setAssistantAnswer] = useState<string | null>(null);

  const analyticsQuery = useQuery<OverviewData>({
    queryKey: ["manager-analytics"],
    queryFn: () => apiFetch("/analytics/overview"),
  });
  async function askAssistant(e: React.FormEvent) {
    e.preventDefault();
    if (!question.trim()) return;
    try {
      const data = await apiFetch<{ answer: string }>("/ai/manager-assistant", {
        method: "POST",
        body: JSON.stringify({ question }),
      });
      setAssistantAnswer(data.answer);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Assistant unavailable.");
    }
  }

  const s = analyticsQuery.data?.summary;

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[#221e2a]">Maintenance overview</h1>
        </div>

        {s && (
          <div className="summary-row five">
            <Kpi label="Total Tickets" value={s.total} />
            <Kpi label="Open Queue" value={s.open} />
            <Kpi label="Overdue (SLA)" value={s.overdue} />
            <Kpi label="Resolved / Closed" value={s.resolved} />
            <Kpi label="SLA Compliance" value={`${s.slaCompliancePct}%`} />
          </div>
        )}

        <Card className="p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[#221e2a]">
            <Sparkles className="h-4 w-4 text-[#613ab7]" aria-hidden="true" />
            Ask about campus repairs
          </h2>
          <form onSubmit={askAssistant} className="mt-3 flex flex-wrap gap-2">
            <Input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Try: Which tickets are overdue?"
              className="flex-1"
            />
            <Button type="submit">Ask</Button>
          </form>
          {assistantAnswer && (
            <p className="mt-3 rounded-md bg-[#eee7ff] p-3 text-sm text-[#221e2a]">{assistantAnswer}</p>
          )}
        </Card>

        {analyticsQuery.data && (
          <details className="rounded-2xl border border-[#e1ddea] bg-white p-4">
            <summary className="cursor-pointer text-sm font-semibold">
              Charts by category and building
            </summary>
            <div className="grid gap-6 lg:grid-cols-2">
              <Card className="p-5">
                <h2 className="mb-3 text-sm font-semibold text-[#211e29]">Complaints by Category</h2>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analyticsQuery.data.byCategory}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e1ddea" />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#9575ea" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>
              <Card className="p-5">
                <h2 className="mb-3 text-sm font-semibold text-[#211e29]">Complaints by Building</h2>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analyticsQuery.data.byBuilding}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e1ddea" />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#ff6045" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            </div>
          </details>
        )}
        <ComplaintList role="manager" />
      </div>
    </AppShell>
  );
}

function Kpi({ label, value }: { label: string; value: number | string }) {
  return (
    <Card className="metric p-5">
      <p className="text-xs font-medium text-[#625c70]">{label}</p>
      <p className="mt-1 text-2xl font-bold text-[#221e2a]">{value}</p>
    </Card>
  );
}
