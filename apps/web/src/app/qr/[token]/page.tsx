"use client";

import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { Building2, QrCode } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { ReportIssueForm } from "@/components/tickets/report-issue-form";
import { Button, Card } from "@/components/ui/primitives";

interface QrData {
  token: string;
  label: string;
  organization: { id: string; name: string };
  building: { id: string; name: string };
  floor?: { id: string; label: string } | null;
  room?: { id: string; name: string } | null;
  asset?: { id: string; name: string } | null;
  categories: Array<{ id: string; name: string; slug: string }>;
}

export default function QrReportPage() {
  const params = useParams<{ token: string }>();
  const me = useQuery<{ user: { id: string; organization: { id: string } | null } }>({
    queryKey: ["me"],
    queryFn: () => apiFetch("/auth/me"),
    retry: false,
  });
  const qrQuery = useQuery<QrData>({
    queryKey: ["qr", params.token],
    queryFn: () => apiFetch(`/qr/${params.token}`),
  });

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="border-b border-[#e1ddea] bg-white">
        <div className="mx-auto flex h-14 max-w-2xl items-center justify-between px-4">
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-[#613ab7]" aria-hidden="true" />
            <span className="font-bold text-[#221e2a]">CampusFix</span>
          </div>
          {me.data ? (
            <Link href="/student">My complaints</Link>
          ) : (
            <Link href={{ pathname: "/login", query: { qr: params.token } }}>
              <Button variant="secondary" size="sm">
                Sign In
              </Button>
            </Link>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-5 px-4 py-6">
        {qrQuery.isLoading && (
          <Card className="p-8 text-center text-sm text-[#625c70]">Resolving QR location...</Card>
        )}
        {qrQuery.isError && (
          <Card className="border-red-200 bg-red-50 p-6 text-sm text-red-800">
            This QR code is invalid, inactive, or the API server is unreachable.
          </Card>
        )}
        {qrQuery.data && (
          <>
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-md bg-[#eee7ff] text-[#613ab7]">
                <QrCode className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h1 className="text-xl font-bold text-[#221e2a]">{qrQuery.data.organization.name}</h1>
              </div>
            </div>
            {!me.data && <p className="text-sm">Sign in to report an issue here.</p>}
            {me.data && me.data.user.organization?.id !== qrQuery.data.organization.id ? (
              <Card className="p-5 text-sm">
                This code belongs to another place.{" "}
                <Link className="font-semibold text-primary" href="/student">
                  Switch places or join with a student code
                </Link>
                , then scan again.
              </Card>
            ) : (
              <ReportIssueForm
                qrContext={{
                  token: qrQuery.data.token,
                  label: qrQuery.data.label,
                  buildingId: qrQuery.data.building.id,
                  floorId: qrQuery.data.floor?.id,
                  roomId: qrQuery.data.room?.id,
                  assetId: qrQuery.data.asset?.id,
                  categories: qrQuery.data.categories,
                }}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
