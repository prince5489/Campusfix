"use client";
import Link from "next/link";
import { Plus } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { ComplaintList } from "@/components/tickets/complaint-list";

export default function StudentDashboardPage() {
  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">My complaints</h1>
          <Link
            href="/student/report"
            className="inline-flex items-center gap-2 rounded-full bg-limefix px-4 py-3 text-sm font-semibold hover:bg-[#aff12b]"
          >
            <Plus size={18} /> Report an Issue
          </Link>
        </div>
        <ComplaintList role="student" />
      </div>
    </AppShell>
  );
}
