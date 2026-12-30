"use client";

import { AppShell } from "@/components/layout/app-shell";
import { ReportIssueForm } from "@/components/tickets/report-issue-form";

export default function StudentReportPage() {
  return (
    <AppShell>
      <div className="mx-auto max-w-3xl space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-[#221e2a]">Report an issue</h1>
          <p className="text-sm text-[#625c70]">
            Type or speak in English or Hindi. Review your details before sending.
          </p>
        </div>
        <ReportIssueForm />
      </div>
    </AppShell>
  );
}
