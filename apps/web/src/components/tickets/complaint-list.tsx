"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { Search, ChevronLeft, ChevronRight } from "lucide-react";
import { apiFetch, formatDateTime } from "@/lib/api";
import {
  Button,
  Card,
  Input,
  PriorityBadge,
  Select,
  statusLabels,
  StatusBadge,
} from "@/components/ui/primitives";
import { DeleteComplaint } from "./delete-complaint";

interface Row {
  id: string;
  ticketNumber: string;
  title: string;
  status: string;
  priority: string;
  category: { name: string };
  building: { name: string } | null;
  room: { name: string } | null;
  assignments: Array<{ technician: { fullName: string } }>;
  createdAt: string;
  resolutionDueAt: string | null;
}
interface Page {
  items: Row[];
  total: number;
  totalPages: number;
  statusCounts: Record<string, number>;
}

export function ComplaintList({ role }: { role: "student" | "technician" | "manager" }) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [status, setStatus] = useState("");
  const student = role === "student";
  useEffect(() => {
    const id = setTimeout(() => {
      setTerm(search.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(id);
  }, [search]);
  const params = new URLSearchParams({ pageSize: "15", page: String(page) });
  if (term) params.set("search", term);
  if (status) params.set("status", status);
  const query = useQuery<Page>({
    queryKey: ["tickets", role, params.toString()],
    queryFn: () => apiFetch("/tickets?" + params),
  });
  const pages = query.data?.totalPages;
  useEffect(() => {
    if (pages !== undefined && page > Math.max(1, pages)) setPage(Math.max(1, pages));
  }, [pages, page]);
  const totals = useQuery<Page>({
    queryKey: ["tickets", role, "totals"],
    queryFn: () => apiFetch("/tickets?pageSize=1"),
    enabled: role !== "manager" && !!(term || status),
  });
  const summary = term || status ? totals.data : query.data;
  const counts = summary?.statusCounts;
  const closed = (counts?.RESOLVED ?? 0) + (counts?.CLOSED ?? 0);
  const stats = student
    ? [
        ["Total submitted", summary?.total],
        ["Awaiting review", counts?.RESOLUTION_PENDING],
        ["Resolved", closed],
      ]
    : [
        ["Active work", (summary?.total ?? 0) - closed - (counts?.CANCELLED ?? 0)],
        ["In progress", counts?.IN_PROGRESS],
        ["Awaiting review", counts?.RESOLUTION_PENDING],
      ];
  return (
    <>
      {role !== "manager" && (
        <div className="summary-row">
          {stats.map(([label, n]) => (
            <Card key={label} className="metric">
              <p>{label}</p>
              <strong>{summary ? (n ?? 0) : "–"}</strong>
            </Card>
          ))}
        </div>
      )}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 p-4">
          {role === "manager" && <h2 className="mr-auto font-semibold">Complaints</h2>}
          <div className="relative min-w-44 flex-1">
            <Search size={16} aria-hidden className="absolute left-3 top-3 text-gray-500" />
            <Input
              type="search"
              aria-label="Find complaints"
              placeholder="Search by issue or number"
              maxLength={120}
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Select
            className="w-full sm:w-44"
            aria-label="Filter by status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {Object.entries(statusLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        {query.isError ? (
          <div role="alert" className="p-6">
            Couldn’t load complaints.{" "}
            <Button variant="secondary" size="sm" onClick={() => query.refetch()}>
              Try again
            </Button>
          </div>
        ) : !query.data?.items.length ? (
          <p className="p-6 text-center text-sm text-gray-600">
            {query.isLoading
              ? "Loading…"
              : term || status
                ? "No matches. Try a different search or status."
                : student
                  ? "No complaints yet. Report your first issue above."
                  : "No work here yet."}
          </p>
        ) : (
          <ul className="divide-y divide-[#ebe8ef] border-t border-[#ebe8ef]">
            {query.data.items.map((t) => (
              <li key={t.id} className="ticket-row">
                <Link href={"/tickets/" + t.id} className="ticket-link">
                  <div className="min-w-0">
                    <div className="mb-1 text-xs text-gray-500">
                      {t.ticketNumber} · {t.category.name}
                    </div>
                    <div className="font-semibold text-[#272232]">{t.title}</div>
                    <div className="mt-1 text-xs text-gray-600">
                      {[
                        t.building?.name,
                        t.room?.name,
                        role === "manager"
                          ? (t.assignments[0]?.technician.fullName ?? "Unassigned")
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 sm:items-end">
                    <div className="flex flex-wrap gap-2">
                      <StatusBadge status={t.status} />
                      <PriorityBadge priority={t.priority} />
                    </div>
                    <span className="text-xs text-gray-500">
                      {student ? "Reported " : "Due "}
                      {formatDateTime(student ? t.createdAt : t.resolutionDueAt)}
                    </span>
                  </div>
                </Link>
                {student && <DeleteComplaint ticket={t} />}
              </li>
            ))}
          </ul>
        )}
        {pages !== undefined && pages > 1 && (
          <div className="flex items-center justify-between border-t border-gray-200 p-4 text-sm">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              <ChevronLeft size={14} />
              Previous
            </Button>
            <span>
              {page} / {pages}
            </span>
            <Button
              size="sm"
              variant="secondary"
              disabled={page >= pages}
              onClick={() => setPage(page + 1)}
            >
              Next
              <ChevronRight size={14} />
            </Button>
          </div>
        )}
      </Card>
    </>
  );
}
