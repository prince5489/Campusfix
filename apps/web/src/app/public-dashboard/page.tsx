"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import { Building2, ArrowLeft } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Button, Card, Badge } from "@/components/ui/primitives";

interface PublicAnalytics {
  totalComplaints: number;
  openComplaints: number;
  resolvedComplaints: number;
  avgResolutionHours: number;
  slaCompliancePct: number;
  buildingTrends: Array<{ building: string; count: number }>;
}

export default function PublicDashboardPage() {
  const query = useQuery<PublicAnalytics>({
    queryKey: ["public-analytics"],
    queryFn: () => apiFetch("/public/analytics"),
  });

  const data = query.data;

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="border-b border-[#e1ddea] bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-[#613ab7]" aria-hidden="true" />
            <span className="font-bold text-[#221e2a]">CampusFix</span>
          </Link>
          <Link href="/">
            <Button variant="secondary" size="sm">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Home
            </Button>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold text-[#221e2a]">Repair activity</h1>
            <p className="mt-1 text-sm text-[#625c70]">
              Combined results across all participating places.
            </p>
          </div>
          <Badge tone="green">Anonymized Data Only</Badge>
        </div>

        {query.isLoading && <Card className="p-8 text-center text-sm text-[#625c70]">Loading public metrics...</Card>}
        {query.isError && (
          <Card className="border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
            Couldn’t load the dashboard. Try refreshing the page.
          </Card>
        )}

        {data && (
          <>
            <div className="summary-row five">
              <Metric label="Total Received" value={data.totalComplaints} />
              <Metric label="Currently Open" value={data.openComplaints} />
              <Metric label="Resolved" value={data.resolvedComplaints} />
              <Metric label="Avg Resolution" value={`${data.avgResolutionHours}h`} />
              <Metric label="SLA Compliance" value={`${data.slaCompliancePct}%`} />
            </div>

            <Card className="p-6">
              <h2 className="mb-4 text-base font-semibold text-[#211e29]">
                Reports by place type
              </h2>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.buildingTrends}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e1ddea" />
                    <XAxis dataKey="building" tick={{ fontSize: 12, fill: "#4B5563" }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: "#4B5563" }} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#9575ea" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </>
        )}
      </main>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: number | string }) {
  return (
    <Card className="metric p-5">
      <p className="text-xs font-medium text-[#625c70]">{label}</p>
      <p className="mt-1 text-2xl font-bold text-[#221e2a]">{value}</p>
    </Card>
  );
}
