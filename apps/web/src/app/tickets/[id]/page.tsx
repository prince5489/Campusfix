"use client";
import { DeleteComplaint } from "@/components/tickets/delete-complaint";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, XCircle, Send, Clock } from "lucide-react";
import { toast } from "sonner";
import { AppShell, type CurrentUser } from "@/components/layout/app-shell";
import { API_BASE, apiFetch, formatDateTime } from "@/lib/api";
import {
  Button,
  Card,
  Input,
  Label,
  PriorityBadge,
  Select,
  StatusBadge,
  Textarea,
} from "@/components/ui/primitives";

interface TicketDetail {
  id: string;
  reopenCount: number;
  feedbacks: Array<{ closureCycle: number; rating: number }>;
  ticketNumber: string;
  title: string;
  description: string;
  status: string;
  priority: string;
  resolutionSummary: string | null;
  materialsUsed: string | null;
  resolutionDueAt: string | null;
  createdAt: string;
  categoryId: string;
  category: { name: string };
  locationNote: string | null;
  building: { name: string } | null;
  floor: { label: string } | null;
  room: { name: string } | null;
  reporter: { id: string; fullName: string };
  assignments: Array<{ isActive: boolean; technician: { id: string; fullName: string } }>;
  attachments: Array<{ id: string; originalName: string; mimeType: string; kind: string }>;
  comments: Array<{
    id: string;
    body: string;
    isInternal: boolean;
    createdAt: string;
    author: { fullName: string };
  }>;
  statusHistory: Array<{
    id: string;
    fromStatus: string | null;
    toStatus: string;
    reason: string | null;
    createdAt: string;
    changedBy: { fullName: string };
  }>;
}

export default function TicketDetailPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [uploading, setUploading] = useState(false);
  const [comment, setComment] = useState("");
  const [reason, setReason] = useState("");
  const [resolutionText, setResolutionText] = useState("");
  const [materials, setMaterials] = useState("");
  const [techId, setTechId] = useState("");
  const [rating, setRating] = useState(5);
  const [feedbackComment, setFeedbackComment] = useState("");

  const meQuery = useQuery<{ user: CurrentUser }>({
    queryKey: ["me"],
    queryFn: () => apiFetch("/auth/me"),
  });
  const ticketQuery = useQuery<TicketDetail>({
    queryKey: ["ticket", params.id],
    queryFn: () => apiFetch(`/tickets/${params.id}`),
  });
  const metaQuery = useQuery<{
    technicians: Array<{
      id: string;
      fullName: string;
      department: { id: string; name: string } | null;
      specialtyId: string | null;
      availableUntil: string | null;
    }>;
  }>({
    queryKey: ["locations-meta"],
    queryFn: () => apiFetch("/locations/meta"),
    enabled: ["FACILITY_MANAGER", "ORG_ADMIN", "SUPER_ADMIN"].includes(meQuery.data?.user.role ?? ""),
  });

  const t = ticketQuery.data;
  const role = meQuery.data?.user.role ?? "STUDENT";

  const matches = (tech: { specialtyId: string | null }) =>
    Boolean(t?.categoryId && tech.specialtyId === t.categoryId);
  const technicians = [...(metaQuery.data?.technicians ?? [])].sort(
    (a, b) => Number(matches(b)) - Number(matches(a)) || a.fullName.localeCompare(b.fullName),
  );
  const feedback = t?.feedbacks.find((entry) => entry.closureCycle === t.reopenCount + 1);
  const canRepair = ["TECHNICIAN", "FACILITY_MANAGER", "ORG_ADMIN"].includes(role);

  async function uploadProof(file: File, kind: string) {
    const data = new FormData();
    data.append("ticketId", params.id);
    data.append("kind", kind);
    data.append("file", file);
    setUploading(true);
    try {
      await apiFetch("/uploads", { method: "POST", body: data });
      await ticketQuery.refetch();
      toast.success("Repair evidence attached.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  async function act(path: string, body?: Record<string, unknown>, okMsg = "Updated.") {
    try {
      await apiFetch(`/tickets/${params.id}${path}`, {
        method: "POST",
        body: body ? JSON.stringify(body) : undefined,
      });
      toast.success(okMsg);
      setReason("");
      if (path === "/submit-resolution") setResolutionText("");
      if (path === "/comments") setComment("");
      qc.invalidateQueries({ queryKey: ["tickets"] });
      qc.invalidateQueries({ queryKey: ["manager-analytics"] });
      qc.invalidateQueries({ queryKey: ["public-analytics"] });
      if (path === "/reject-assignment") {
        router.replace("/technician");
        return;
      }
      qc.invalidateQueries({ queryKey: ["ticket", params.id] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed.");
    }
  }

  async function postComment() {
    if (!comment.trim()) return;
    await act("/comments", { body: comment.trim(), isInternal: false }, "Comment added.");
  }

  return (
    <AppShell>
      {ticketQuery.isLoading && <Card className="p-8 text-sm text-[#625c70]">Loading ticket...</Card>}
      {ticketQuery.isError && (
        <Card className="border-red-200 bg-red-50 p-6 text-sm text-red-800">
          {ticketQuery.error.message}
        </Card>
      )}
      {t && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <Card className="p-6">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-semibold text-[#613ab7]">{t.ticketNumber}</span>
                <StatusBadge status={t.status} />
                <PriorityBadge priority={t.priority} />
                {meQuery.data?.user.role === "STUDENT" && t.reporter.id === meQuery.data.user.id && (
                  <DeleteComplaint ticket={t} detail />
                )}
              </div>
              <h1 className="mt-2 text-xl font-bold text-[#221e2a]">{t.title}</h1>
              <p className="mt-2 text-sm text-[#211e29]">{t.description}</p>
              {t.assignments.find((a) => a.isActive) && (
                <p className="mt-3 text-sm">
                  Assigned to{" "}
                  <strong>{t.assignments.find((a) => a.isActive)?.technician.fullName}</strong>
                </p>
              )}
              <div className="mt-4 grid gap-2 text-xs text-[#625c70] sm:grid-cols-2">
                <p>
                  <strong>Category:</strong> {t.category.name}
                </p>
                <p>
                  <strong>Reporter:</strong> {t.reporter.fullName}
                </p>
                <p>
                  <strong>Location:</strong> {t.building?.name ?? "—"}{" "}
                  {t.floor ? `· ${t.floor.label}` : ""} {t.room ? `· ${t.room.name}` : ""}{" "}
                  {t.locationNote && <span className="block break-words">{t.locationNote}</span>}
                </p>
                <p>
                  <strong>Due:</strong> {formatDateTime(t.resolutionDueAt)}
                </p>
              </div>
            </Card>

            {t.attachments.length > 0 && (
              <Card className="p-5">
                <h2 className="text-sm font-semibold text-[#211e29]">Attachments</h2>
                <ul className="mt-2 space-y-1 text-sm">
                  {t.attachments.map((a) => (
                    <li key={a.id}>
                      <a
                        href={`${API_BASE}/uploads/${a.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[#613ab7] hover:underline"
                      >
                        {a.originalName} ({a.kind.toLowerCase().replaceAll("_", " ")})
                      </a>
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            {/* Role Actions */}
            <Card className="ticket-actions space-y-4 p-6">
              <h2 className="text-sm font-semibold text-[#211e29]">Next steps</h2>
              {role === "STUDENT" &&
                !["RESOLUTION_PENDING", "RESOLVED", "CLOSED", "CANCELLED"].includes(t.status) && (
                  <p className="text-sm text-gray-600">
                    We’ll notify you when the repair is ready to review. You can add an update below.
                  </p>
                )}

              {["FACILITY_MANAGER", "ORG_ADMIN", "SUPER_ADMIN"].includes(role) &&
                ["OPEN", "REOPENED", "ASSIGNED"].includes(t.status) && (
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-[200px] flex-1 space-y-1">
                      <Label htmlFor="assign-tech">Assign Technician</Label>
                      <Select
                        id="assign-tech"
                        value={techId}
                        onChange={(e) => setTechId(e.target.value)}
                      >
                        <option value="">Choose technician</option>
                        {technicians.map((tech) => (
                          <option key={tech.id} value={tech.id}>
                            {tech.fullName}
                            {tech.department ? " · " + tech.department.name : ""}
                            {matches(tech) ? " (match)" : ""}
                            {tech.availableUntil && Date.parse(tech.availableUntil) > Date.now()
                              ? " · On duty"
                              : ""}
                          </option>
                        ))}
                      </Select>
                    </div>
                    {metaQuery.data && !technicians.length && (
                      <p className="text-sm text-gray-600">
                        Ask your administrator to invite a technician in Place setup.
                      </p>
                    )}
                    <Button
                      disabled={!techId}
                      onClick={() => act("/assign", { technicianId: techId }, "Technician assigned.")}
                    >
                      Assign
                    </Button>
                  </div>
                )}

              {canRepair && ["ACKNOWLEDGED", "IN_PROGRESS"].includes(t.status) && (
                <div className="space-y-3">
                  <h3 className="text-sm font-medium">Repair evidence</h3>
                  <div className="flex flex-wrap items-center gap-3">
                    {["BEFORE_PHOTO", "AFTER_PHOTO"].map((kind) => (
                      <label
                        key={kind}
                        className="cursor-pointer rounded-xl bg-primary-soft px-4 py-3 text-sm font-semibold focus-within:ring-2"
                      >
                        {kind === "BEFORE_PHOTO" ? "Add before photo" : "Add after photo"}
                        <input
                          className="sr-only"
                          type="file"
                          disabled={uploading}
                          accept=".jpg,.jpeg,.webp,.png,.pdf"
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void uploadProof(file, kind);
                            event.target.value = "";
                          }}
                        />
                      </label>
                    ))}
                    {uploading && <span role="status">Uploading…</span>}
                  </div>
                  <details>
                    <summary className="cursor-pointer text-sm font-semibold">Put work on hold</summary>
                    <Input
                      className="my-2"
                      placeholder="Reason for delay"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                    <Button variant="secondary" onClick={() => act("/hold", { reason }, "Work paused.")}>
                      Pause work
                    </Button>
                  </details>
                </div>
              )}

              {role === "TECHNICIAN" && t.status === "ASSIGNED" && (
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => act("/accept", undefined, "Assignment accepted.")}>
                    Accept Assignment
                  </Button>
                  <Input
                    placeholder="Reason if rejecting..."
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    className="max-w-xs"
                  />
                  <Button
                    variant="danger"
                    onClick={() => act("/reject-assignment", { reason }, "Rejected.")}
                  >
                    Reject
                  </Button>
                </div>
              )}

              {["TECHNICIAN", "FACILITY_MANAGER", "ORG_ADMIN"].includes(role) &&
                ["ACKNOWLEDGED", "ON_HOLD", "REOPENED"].includes(t.status) && (
                  <Button onClick={() => act("/start-work", undefined, "Work started.")}>
                    Start Work
                  </Button>
                )}

              {["TECHNICIAN", "FACILITY_MANAGER", "ORG_ADMIN"].includes(role) &&
                t.status === "IN_PROGRESS" && (
                  <div className="space-y-3">
                    <Textarea
                      placeholder="Repair details & resolution summary..."
                      value={resolutionText}
                      onChange={(e) => setResolutionText(e.target.value)}
                    />
                    <Input
                      placeholder="Materials used (optional)"
                      value={materials}
                      onChange={(e) => setMaterials(e.target.value)}
                    />
                    <Button
                      disabled={uploading}
                      onClick={() =>
                        act(
                          "/submit-resolution",
                          { resolutionSummary: resolutionText, materialsUsed: materials },
                          "Resolution submitted for verification.",
                        )
                      }
                    >
                      Submit Resolution for Verification
                    </Button>
                  </div>
                )}

              {["STUDENT", "FACILITY_MANAGER", "ORG_ADMIN"].includes(role) &&
                t.status === "RESOLUTION_PENDING" && (
                  <div className="space-y-3 rounded-md border border-blue-200 bg-[#eee7ff] p-4">
                    <p className="text-sm font-medium text-[#221e2a]">
                      Repair notes: {t.resolutionSummary ?? "Submitted"}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        onClick={() =>
                          act("/verify-resolution", { approved: true }, "Confirmed and closed.")
                        }
                      >
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        Confirm Fixed &amp; Close
                      </Button>
                      <Input
                        placeholder="Reason if rejecting..."
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        className="max-w-xs bg-white"
                      />
                      <Button
                        variant="danger"
                        onClick={() =>
                          act("/verify-resolution", { approved: false, reason }, "Reopened.")
                        }
                      >
                        <XCircle className="h-4 w-4" aria-hidden="true" />
                        Reject &amp; Reopen
                      </Button>
                    </div>
                  </div>
                )}

              {["STUDENT", "ORG_ADMIN", "FACILITY_MANAGER"].includes(role) &&
                ["RESOLVED", "CLOSED"].includes(t.status) && (
                  <details>
                    <summary className="cursor-pointer text-sm font-semibold">
                      Still having problems?
                    </summary>
                    <Input
                      className="my-2"
                      value={reason}
                      placeholder="What still needs fixing?"
                      onChange={(e) => setReason(e.target.value)}
                    />
                    <Button
                      variant="secondary"
                      onClick={() => act("/reopen", { reason }, "Ticket reopened.")}
                    >
                      Reopen ticket
                    </Button>
                  </details>
                )}
              {role === "STUDENT" && feedback && <p>Your rating was {feedback.rating} / 5</p>}
              {role === "STUDENT" && !feedback && ["RESOLVED", "CLOSED"].includes(t.status) && (
                <div className="space-y-2 rounded-md border border-emerald-200 bg-emerald-50 p-4">
                  <p className="text-sm font-semibold text-emerald-900">Rate this repair</p>
                  <div className="flex flex-wrap gap-2">
                    <Select
                      value={String(rating)}
                      onChange={(e) => setRating(Number(e.target.value))}
                      className="w-32 bg-white"
                    >
                      {[5, 4, 3, 2, 1].map((n) => (
                        <option key={n} value={n}>
                          {n} / 5
                        </option>
                      ))}
                    </Select>
                    <Input
                      placeholder="Optional feedback..."
                      value={feedbackComment}
                      onChange={(e) => setFeedbackComment(e.target.value)}
                      className="flex-1 bg-white"
                    />
                    <Button
                      onClick={() =>
                        act(
                          "/feedback",
                          {
                            rating,
                            comments: feedbackComment,
                            issueFixed: true,
                            wouldReportAgain: true,
                          },
                          "Feedback submitted. Thank you!",
                        )
                      }
                    >
                      Submit Rating
                    </Button>
                  </div>
                </div>
              )}
            </Card>

            {/* Comments */}
            <Card className="p-6">
              <h2 className="text-sm font-semibold text-[#211e29]">Conversation</h2>
              <div className="mt-3 space-y-2">
                {t.comments.length === 0 ? (
                  <p className="text-xs text-[#625c70]">No comments yet.</p>
                ) : (
                  t.comments.map((c) => (
                    <div key={c.id} className="rounded-md border border-gray-200 bg-gray-50 p-3 text-sm">
                      <div className="flex items-center justify-between text-xs text-[#625c70]">
                        <span className="font-semibold text-[#211e29]">{c.author.fullName}</span>
                        <span>{formatDateTime(c.createdAt)}</span>
                      </div>
                      <p className="mt-1 text-gray-800">{c.body}</p>
                    </div>
                  ))
                )}
              </div>
              <div className="mt-4 flex gap-2">
                <Input
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Write an update or question..."
                />
                <Button onClick={postComment}>
                  <Send className="h-4 w-4" aria-hidden="true" />
                  Send
                </Button>
              </div>
            </Card>
          </div>

          {/* Right sidebar: Activity Timeline */}
          <Card className="h-fit p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#211e29]">
              <Clock className="h-4 w-4 text-[#613ab7]" aria-hidden="true" />
              Activity
            </h2>
            <ol className="mt-4 space-y-3 border-l border-[#e1ddea] pl-4 text-xs">
              {t.statusHistory.map((h) => (
                <li key={h.id} className="space-y-0.5">
                  <p className="font-semibold text-[#211e29]">{h.toStatus.replace(/_/g, " ")}</p>
                  {h.reason && <p className="text-[#625c70]">{h.reason}</p>}
                  <p className="text-[11px] text-gray-400">
                    {h.changedBy.fullName} · {formatDateTime(h.createdAt)}
                  </p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
