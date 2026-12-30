"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Clock, Building2 } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Card, Button } from "@/components/ui/primitives";

export default function OwnerStatus() {
  const q = useQuery<{ name: string; city: string; status: string }>({
    queryKey: ["owner-status"],
    queryFn: () => apiFetch("/owner-requests/me"),
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.status === "PENDING" ? 30000 : false,
  });
  const item = q.data;
  return (
    <main className="grid min-h-screen place-items-center bg-[#f7f5ff] p-4">
      <Card className="w-full max-w-md space-y-4 p-6">
        <Link href="/" className="inline-flex items-center gap-2 font-semibold">
          <Building2 size={19} /> CampusFix
        </Link>
        {item ? (
          <>
            <p className="break-words text-sm text-gray-600">
              {item.name} · {item.city}
            </p>
            {item.status === "APPROVED" ? (
              <>
                <h1 className="text-2xl font-bold">Your place is approved</h1>
                <a
                  className="inline-block rounded-full bg-limefix px-5 py-3 font-semibold"
                  href="/admin"
                >
                  View join code and QR
                </a>
              </>
            ) : item.status === "REJECTED" ? (
              <>
                <h1 className="text-2xl font-bold">Application declined</h1>
                <p>
                  Contact the CampusFix administrator if you think this was a
                  mistake.
                </p>
              </>
            ) : (
              <>
                <h1 className="flex items-center gap-2 text-2xl font-bold">
                  <Clock size={22} />
                  Awaiting approval
                </h1>
                <p className="text-sm text-gray-600">
                  Your application is with the CampusFix team. Check back here
                  or sign in later for your student code and QR.
                </p>
                <Button disabled={q.isFetching} onClick={() => q.refetch()}>
                  Check status
                </Button>
              </>
            )}
            <Button
              variant="ghost"
              onClick={async () => {
                await apiFetch("/auth/logout", { method: "POST" });
                window.location.replace("/login");
              }}
            >
              Sign out
            </Button>
          </>
        ) : q.isError ? (
          <p>
            Could not load your application.{" "}
            <Link href="/login" className="text-primary underline">
              Sign in again
            </Link>
          </p>
        ) : (
          <p>Checking application…</p>
        )}
      </Card>
    </main>
  );
}
