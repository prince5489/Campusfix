"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api";
import { Card, Button } from "@/components/ui/primitives";

type Application = {
  id: string;
  name: string;
  placeType: string;
  city: string;
  user: { email: string; fullName: string };
};
export function OwnerRequests() {
  const cache = useQueryClient();
  const [busy, setBusy] = useState(false);
  const requests = useQuery<{ items: Application[] }>({
    queryKey: ["owner-requests"],
    queryFn: () => apiFetch("/owner-requests"),
    refetchInterval: 30000,
  });
  async function review(item: Application, status: "APPROVED" | "REJECTED") {
    const approve = status === "APPROVED";
    if (
      !window.confirm(
        approve
          ? `Give ${item.user.email} admin access to a new place named ${item.name} in ${item.city}?`
          : `Reject the application for ${item.name} from ${item.user.email}?`,
      )
    )
      return;
    setBusy(true);
    try {
      await apiFetch("/owner-requests/" + item.id, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      toast.success(
        approve
          ? "Approved. The owner can now share their code and QR."
          : "Application declined.",
      );
      await Promise.all(
        ["super-orgs", "super-health"].map((key) =>
          cache.invalidateQueries({ queryKey: [key] }),
        ),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Review failed.");
    } finally {
      await requests.refetch();
      setBusy(false);
    }
  }
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">
          Owner requests{" "}
          {requests.data ? `(${requests.data.items.length})` : ""}
        </h2>
        <Button
          size="sm"
          variant="ghost"
          disabled={requests.isFetching}
          onClick={() => requests.refetch()}
        >
          Refresh
        </Button>
      </div>
      {requests.isError ? (
        <p role="alert">Could not load requests. Try refreshing.</p>
      ) : requests.data?.items.length === 0 ? (
        <p className="text-sm text-gray-600">No pending requests.</p>
      ) : (
        <p className="text-sm text-gray-600">
          Verify the owner and check for duplicate places before approving.
        </p>
      )}
      {requests.data?.items.map((item) => (
        <div
          key={item.id}
          className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-sm"
        >
          <div className="min-w-0 break-words">
            <h3 className="font-semibold">{item.name}</h3>
            <p>
              {item.placeType.replaceAll("_", " ")} · {item.city}
            </p>
            <p className="text-gray-600">
              {item.user.fullName} · {item.user.email}
            </p>
          </div>
          <div className="flex gap-2">
            <Button disabled={busy} onClick={() => review(item, "APPROVED")}>
              Approve
            </Button>
            <Button
              disabled={busy}
              variant="secondary"
              onClick={() => review(item, "REJECTED")}
            >
              Reject
            </Button>
          </div>
        </div>
      ))}
    </Card>
  );
}
