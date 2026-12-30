"use client";
import { audioForm, recordSpeech } from "@/lib/voice";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { Mic, MicOff, Sparkles, Upload, WifiOff, Save, AlertTriangle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, DRAFT_KEY, readOfflineQueue, writeOfflineQueue } from "@/lib/api";
import { Button, Card, Input, Label, Select, Textarea } from "@/components/ui/primitives";

interface CategoryOption {
  id: string;
  name: string;
  slug: string;
}

interface BuildingOption {
  id: string;
  name: string;
  floors: Array<{
    id: string;
    label: string;
    rooms: Array<{ id: string; name: string; code: string }>;
  }>;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  onresult: (evt: { results: ArrayLike<{ 0: { transcript: string } }> }) => void;
  onerror: () => void;
  onend: () => void;
  start: () => void;
  stop: () => void;
}

export function ReportIssueForm({
  qrContext,
}: {
  qrContext?: {
    token: string;
    label: string;
    buildingId: string;
    floorId?: string;
    roomId?: string;
    assetId?: string;
    categories: CategoryOption[];
  };
}) {
  const router = useRouter();
  const qc = useQueryClient();
  function refreshLists() {
    void qc.invalidateQueries({ queryKey: ["tickets"] });
    void qc.invalidateQueries({ queryKey: ["public-analytics"] });
  }
  const me = useQuery<{ user: { id: string; organization: { id: string } | null } }>({
    queryKey: ["me"],
    queryFn: () => apiFetch("/auth/me"),
    retry: false,
  });
  const account = me.data?.user;
  const userId = account?.organization ? account.id + ":" + account.organization.id : "";
  const hasQr = Boolean(qrContext);
  const draftKey = DRAFT_KEY + userId + ":" + (qrContext?.token ?? "web");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [priority, setPriority] = useState<"LOW" | "MEDIUM" | "HIGH" | "CRITICAL">("MEDIUM");
  const [buildingId, setBuildingId] = useState(qrContext?.buildingId ?? "");
  const [roomId, setRoomId] = useState(qrContext?.roomId ?? "");
  const [locationNote, setLocationNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [voiceLang, setVoiceLang] = useState<"en-IN" | "hi-IN">("en-IN");
  const speech = useRef<SpeechRecognitionInstance | null>(null);
  const [device, setDevice] = useState("");
  const [level, setLevel] = useState(0);
  const [beforeVoice, setBeforeVoice] = useState<string | null>(null);
  const [micError, setMicError] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const previouslyVoiced = useRef(false);
  const voiced = useRef(false);
  const localStop = useRef<((cancel?: boolean) => void) | null>(null);
  const mounted = useRef(false);
  const [transcribing, setTranscribing] = useState(false);
  const [starting, setStarting] = useState(false);
  const voice = useQuery<{ local: boolean }>({
    queryKey: ["voice"],
    queryFn: () => apiFetch("/ai/voice"),
  });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      localStop.current?.(true);
    };
  }, []);
  useEffect(() => () => speech.current?.stop(), []);
  const [listening, setListening] = useState(false);
  useEffect(() => {
    if (!listening) return;
    setElapsed(0);
    const timer = window.setInterval(() => setElapsed((seconds) => seconds + 1), 1000);
    return () => clearInterval(timer);
  }, [listening]);
  const [speechSupported, setSpeechSupported] = useState(true);
  const [aiSource, setAiSource] = useState<string | null>(null);
  const [similar, setSimilar] = useState<
    Array<{ id: string; ticketNumber: string; title: string; similarity: number }>
  >([]);
  const [submitting, setSubmitting] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);

  const metaQuery = useQuery<{ categories: CategoryOption[]; buildings: BuildingOption[] }>({
    queryKey: ["locations-meta"],
    queryFn: () => apiFetch("/locations/meta"),
    enabled: !qrContext,
  });

  useEffect(() => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    setSpeechSupported(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
    setPendingSyncCount(readOfflineQueue(userId).length);

    // Restore local draft if empty
    try {
      const saved = window.localStorage.getItem(draftKey);
      if (saved && userId) {
        const d = JSON.parse(saved);
        if (d.categoryId) setCategoryId(d.categoryId);
        if (d.priority) setPriority(d.priority);
        if (d.buildingId && !hasQr) setBuildingId(d.buildingId);
        if (d.roomId && !hasQr) setRoomId(d.roomId);
        if (d.locationNote) setLocationNote(d.locationNote);
        if (d.title) setTitle(d.title);
        if (d.description) setDescription(d.description);
      }
    } catch {
      // ignore
    }
  }, [draftKey, userId, hasQr]);

  const categories = qrContext?.categories ?? metaQuery.data?.categories ?? [];
  const buildings = metaQuery.data?.buildings ?? [];
  const currentBuildingId = buildings.length === 1 ? buildings[0]!.id : buildingId;
  const selectedBuilding = buildings.find((b) => b.id === currentBuildingId);
  const hasRooms = selectedBuilding?.floors.some((f) => f.rooms.length) ?? false;

  function saveDraft() {
    if (!userId) return toast.info("Sign in to save a draft.");
    window.localStorage.setItem(
      draftKey,
      JSON.stringify({ title, description, categoryId, priority, buildingId, roomId, locationNote }),
    );
    toast.success(
      file ? "Draft saved. Reattach your file when you return." : "Draft saved on this device.",
    );
  }

  async function finishRecording(blob: Blob) {
    localStop.current = null;
    setListening(false);
    setTranscribing(true);
    try {
      const result = await apiFetch<{ text: string }>("/ai/transcribe", {
        method: "POST",
        body: await audioForm(blob, voiceLang),
      });
      if (!mounted.current) return;
      previouslyVoiced.current = voiced.current;
      setBeforeVoice(description);
      voiced.current = true;
      setDescription((previous) => [previous, result.text].filter(Boolean).join(" "));
      setAiSource(null);
      setSimilar([]);
    } catch (error) {
      setMicError(error instanceof Error ? error.message : "Try recording again or type your report.");
    } finally {
      setTranscribing(false);
    }
  }

  async function startVoiceInput() {
    if (localStop.current) {
      localStop.current();
      return;
    }
    setMicError("");
    if (voice.data?.local) {
      setStarting(true);
      try {
        const stop = await recordSpeech(
          finishRecording,
          () => {
            localStop.current = null;
            setListening(false);
            setMicError("Recording interrupted. Please try again.");
          },
          (value, name) => {
            setDevice(name);
            setLevel(value);
          },
        );
        if (!mounted.current) {
          stop(true);
          return;
        }
        localStop.current = stop;
        setListening(true);
      } catch (err) {
        setMicError(
          err instanceof DOMException && err.name === "NotAllowedError"
            ? "Allow microphone access in your browser’s site settings, then try again."
            : "Check your microphone connection or type your report.",
        );
      } finally {
        setStarting(false);
      }
      return;
    }
    if (speech.current) {
      speech.current.stop();
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      toast.error("Speech recognition is not supported in this browser. Please type your issue.");
      return;
    }
    const rec = new Rec();
    rec.lang = voiceLang;
    rec.interimResults = false;
    rec.onresult = (evt) => {
      const transcript = evt.results[0]?.[0]?.transcript ?? "";
      if (transcript) {
        previouslyVoiced.current = voiced.current;
        setBeforeVoice(description);
        setAiSource(null);
        setSimilar([]);
        voiced.current = true;
        setDescription((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => {
      setListening(false);
      toast.error("Voice capture stopped or microphone permission denied.");
    };
    rec.onend = () => {
      speech.current = null;
      setListening(false);
    };
    speech.current = rec;
    setListening(true);
    rec.start();
  }

  async function runAiAssist() {
    if (description.trim().length < 5) {
      toast.error("Enter or speak a complaint description first.");
      return;
    }
    setAnalyzing(true);
    try {
      const cls = await apiFetch<{
        title: string;
        categorySlug: string;
        priority: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
        source: string;
      }>("/ai/classify-complaint", {
        method: "POST",
        body: JSON.stringify({ text: description }),
      });

      setTitle((prev) => prev || cls.title);
      setPriority(cls.priority);
      const matchedCat = categories.find((c) => c.slug === cls.categorySlug);
      if (matchedCat) setCategoryId(matchedCat.id);
      setAiSource(cls.source);

      // Privacy-safe duplicate detection
      const dup = await apiFetch<{ matches: typeof similar }>("/ai/find-similar", {
        method: "POST",
        body: JSON.stringify({
          text: `${cls.title} ${description}`,
          buildingId: currentBuildingId || undefined,
          categoryId: matchedCat?.id,
        }),
      }).catch(() => ({ matches: [] }));
      setSimilar(dup.matches ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "AI analysis unavailable.");
    } finally {
      setAnalyzing(false);
    }
  }

  async function syncOfflineQueue() {
    const queue = readOfflineQueue(userId);
    if (queue.length === 0) return;
    const remaining = [];
    let synced = 0;
    for (const item of queue) {
      try {
        await apiFetch("/tickets", {
          method: "POST",
          body: JSON.stringify({ ...item.payload, idempotencyKey: item.idempotencyKey }),
        });
        synced += 1;
      } catch {
        remaining.push(item);
      }
    }
    if (synced) refreshLists();
    writeOfflineQueue(userId, remaining);
    setPendingSyncCount(remaining.length);
    if (remaining.length) toast.warning("Some reports could not sync. Please retry.");
    if (synced > 0) toast.success(`Synced ${synced} offline report(s) to CampusFix.`);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!userId) {
      toast.info("Sign in before submitting a report.");
      return;
    }
    if (description.trim().length < 10) {
      toast.error("Describe the issue in at least 10 characters.");
      return;
    }
    if (!categoryId) {
      toast.error("Please select a complaint category.");
      return;
    }

    const idempotencyKey =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `idem_${Date.now()}_${Math.random().toString(36).slice(2)}`;

    const payload = {
      title: title.trim() || description.trim().split(/\s+/).slice(0, 10).join(" ").slice(0, 150),
      description: description.trim(),
      categoryId,
      priority,
      buildingId: currentBuildingId || undefined,
      roomId: roomId || undefined,
      locationNote: locationNote.trim() || undefined,
      qrToken: qrContext?.token,
      idempotencyKey,
      sourceChannel: qrContext ? "QR" : voiced.current ? "VOICE" : "WEB",
    };

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      if (file) {
        toast.error("Reconnect to include the attachment, or remove it to queue the report.");
        return;
      }
      const next = [
        ...readOfflineQueue(userId),
        { idempotencyKey, payload, createdAt: new Date().toISOString() },
      ];
      writeOfflineQueue(userId, next);
      setPendingSyncCount(next.length);
      window.localStorage.removeItem(draftKey);
      setDescription("");
      setTitle("");
      setCategoryId("");
      setSimilar([]);
      setAiSource(null);
      setBeforeVoice(null);
      voiced.current = false;
      toast.warning("Report saved offline. Choose Sync Now when you reconnect.");
      return;
    }

    setSubmitting(true);
    try {
      const ticket = await apiFetch<{ id: string; ticketNumber: string }>("/tickets", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      if (file) {
        const fd = new FormData();
        fd.append("ticketId", ticket.id);
        fd.append("kind", "COMPLAINT_PHOTO");
        fd.append("file", file);
        await apiFetch("/uploads", { method: "POST", body: fd }).catch(() => {
          toast.warning("Ticket created, but attachment upload failed.");
        });
      }

      window.localStorage.removeItem(draftKey);
      refreshLists();
      toast.success(`Ticket ${ticket.ticketNumber} created!`);
      router.push(`/tickets/${ticket.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not submit ticket.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card className="report-card p-4 sm:p-6">
      {pendingSyncCount > 0 && (
        <div className="mb-4 flex items-center justify-between rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <span className="flex items-center gap-2">
            <WifiOff className="h-4 w-4" aria-hidden="true" />
            {pendingSyncCount} offline complaint(s) awaiting sync
          </span>
          <Button size="sm" variant="secondary" onClick={syncOfflineQueue}>
            Sync Now
          </Button>
        </div>
      )}

      {qrContext && (
        <div className="mb-5 rounded-md border border-blue-200 bg-[#eee7ff] p-3 text-sm text-[#221e2a]">
          <p className="font-semibold">Verified QR Location</p>
          <p>{qrContext.label}</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2.5">
          <Label htmlFor="description" className="text-base font-semibold">
            What needs fixing?
          </Label>
          <div className="voice-box">
            <Textarea
              id="description"
              required
              minLength={10}
              maxLength={3000}
              value={description}
              readOnly={starting || transcribing || listening || analyzing}
              onChange={(e) => {
                setDescription(e.target.value);
                setBeforeVoice(null);
                setSimilar([]);
                setAiSource(null);
                if (!e.target.value) voiced.current = false;
              }}
              placeholder={
                voiceLang === "hi-IN"
                  ? "जैसे, पुस्तकालय का पंखा काम नहीं कर रहा है।"
                  : "Type here or tap Speak. For example, the library fan is broken."
              }
            />
            <div className="flex flex-wrap items-center gap-2 p-2">
              <Select
                aria-label="Voice recognition language"
                value={voiceLang}
                disabled={listening || transcribing || starting}
                onChange={(e) => setVoiceLang(e.target.value as "en-IN" | "hi-IN")}
                className="h-9 w-[106px] border-none bg-transparent px-1"
              >
                <option value="en-IN">English</option>
                <option value="hi-IN">हिन्दी</option>
              </Select>
              <Button
                variant={listening ? "danger" : "soft"}
                size="sm"
                onClick={startVoiceInput}
                disabled={
                  starting ||
                  transcribing ||
                  voice.isPending ||
                  analyzing ||
                  (voice.data?.local ? !userId : !speechSupported)
                }
              >
                {listening ? (
                  <>
                    <MicOff size={16} />
                    Stop
                  </>
                ) : starting || transcribing ? (
                  <>
                    <Loader2 className="animate-spin" size={14} />
                    Wait
                  </>
                ) : (
                  <>
                    <Mic size={16} />
                    Speak
                  </>
                )}
              </Button>
              {listening && voice.data?.local && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    localStop.current?.(true);
                    localStop.current = null;
                    setListening(false);
                  }}
                >
                  Cancel
                </Button>
              )}
              {!listening && !starting && !transcribing && beforeVoice !== null && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setDescription(beforeVoice);
                    setBeforeVoice(null);
                    voiced.current = previouslyVoiced.current;
                    setAiSource(null);
                    setSimilar([]);
                  }}
                >
                  Undo
                </Button>
              )}
            </div>
          </div>
          {voice.data?.local && (
            <div role="status" className="text-xs text-primary">
              {listening ? (
                <div className="space-y-2 rounded-xl bg-primary-soft p-3">
                  <div className="flex justify-between gap-2">
                    <strong>Recording… {elapsed}s / 60s</strong>
                    <span className="truncate">{device}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-white">
                    <div
                      className="h-full bg-primary transition-all"
                      style={{ width: level * 100 + "%" }}
                    />
                  </div>
                  <p>
                    {voiceLang === "hi-IN"
                      ? "बोलने के बाद Stop दबाएँ।"
                      : "Press Stop when you finish speaking."}
                  </p>
                </div>
              ) : transcribing ? (
                "Transcribing on this device…"
              ) : starting ? (
                "Allow microphone access to start."
              ) : micError ? (
                <span role="alert" className="text-red-700">
                  {micError}
                </span>
              ) : beforeVoice !== null ? (
                "Check the transcript above. You can edit any word."
              ) : (
                <span className="sr-only">Speak for up to 60 seconds.</span>
              )}
            </div>
          )}
          {!voice.data?.local && !speechSupported && (
            <p className="text-xs text-gray-600">Voice isn’t available here. Type your report above.</p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              size="sm"
              variant="ghost"
              className="px-0 text-primary"
              onClick={runAiAssist}
              disabled={
                analyzing ||
                starting ||
                transcribing ||
                listening ||
                !userId ||
                description.trim().length < 5
              }
            >
              {analyzing ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
              {analyzing ? "Filling details…" : "Suggest details"}
            </Button>
            {aiSource && (
              <span data-source={aiSource} className="text-xs text-gray-600">
                Review the suggested details below.
              </span>
            )}
          </div>
        </div>

        {similar.length > 0 && (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <p className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              Similar reports
            </p>
            <ul className="mt-1.5 space-y-1">
              {similar.map((s) => (
                <li key={s.id}>
                  <span className="font-mono">{s.ticketNumber}</span> — {s.title} (
                  {Math.round(s.similarity * 100)}% match)
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="title">Title (optional)</Label>
          <Input
            id="title"
            maxLength={150}
            minLength={4}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Uses your description if left blank"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="categoryId">Category</Label>
            <Select
              id="categoryId"
              required
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              <option value="">Select category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="priority">Priority</Label>
            <Select
              id="priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as typeof priority)}
            >
              <option value="LOW">Low (24h response)</option>
              <option value="MEDIUM">Medium (4h response)</option>
              <option value="HIGH">High (1h response)</option>
              <option value="CRITICAL">Critical (15m response)</option>
            </Select>
          </div>
        </div>

        {!qrContext && (
          <div className="grid gap-4 sm:grid-cols-2">
            {buildings.length > 1 && (
              <div className="space-y-1.5">
                <Label htmlFor="buildingId">Building</Label>
                <Select
                  id="buildingId"
                  value={currentBuildingId}
                  onChange={(e) => {
                    setBuildingId(e.target.value);
                    setRoomId("");
                  }}
                >
                  <option value="">Select building</option>
                  {buildings.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            {hasRooms && (
              <div className="space-y-1.5">
                <Label htmlFor="roomId">Floor and room</Label>
                <Select
                  id="roomId"
                  value={roomId}
                  onChange={(e) => setRoomId(e.target.value)}
                  disabled={!selectedBuilding}
                >
                  <option value="">Select room</option>
                  {selectedBuilding?.floors.flatMap((f) =>
                    f.rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {f.label} — {r.name}
                      </option>
                    )),
                  )}
                </Select>
              </div>
            )}
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="locationNote">
                {hasRooms ? "Landmark (optional)" : "Room or landmark"}
              </Label>
              <Input
                id="locationNote"
                maxLength={240}
                value={locationNote}
                onChange={(e) => setLocationNote(e.target.value)}
                placeholder="Room 204, second floor or shared kitchen"
              />
            </div>
          </div>
        )}

        <details
          className="border-y border-gray-200 py-3"
          open={file || (qrContext && locationNote) ? true : undefined}
        >
          <summary className="cursor-pointer text-sm font-medium text-primary">
            {qrContext ? "Add a photo, document or landmark" : "Add a photo or document"}
          </summary>
          <div className="mt-3 space-y-3">
            {qrContext && (
              <div className="space-y-1.5">
                <Label htmlFor="locationNote">Landmark</Label>
                <Input
                  id="locationNote"
                  value={locationNote}
                  onChange={(e) => setLocationNote(e.target.value)}
                  placeholder="Near the entrance, left of the stairs"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="photo">Attachment · JPEG, PNG, WebP or PDF up to 8 MB</Label>
              <label
                htmlFor="photo"
                className="flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-gray-300 bg-gray-50 px-4 py-3 text-sm text-gray-600 hover:bg-gray-100"
              >
                <Upload className="h-4 w-4 text-[#613ab7]" aria-hidden="true" />
                <span>{file ? file.name : "Choose file"}</span>
              </label>
              <input
                id="photo"
                type="file"
                accept=".jpg,.jpeg,.png,.webp,.pdf"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (
                    f &&
                    (f.size > 8 * 1024 * 1024 ||
                      !["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(f.type))
                  ) {
                    toast.error("Choose a JPEG, PNG, WebP or PDF up to 8 MB.");
                    e.target.value = "";
                    setFile(null);
                    return;
                  }
                  setFile(f ?? null);
                }}
                className="sr-only"
              />
              {file && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setFile(null);
                    (document.getElementById("photo") as HTMLInputElement).value = "";
                  }}
                >
                  Remove attachment
                </Button>
              )}
            </div>
          </div>
        </details>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <Button
            type="submit"
            disabled={submitting || !userId || listening || transcribing || starting || analyzing}
            size="lg"
            className="px-3 text-sm sm:flex-1 sm:text-base"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Submit complaint
          </Button>
          <Button variant="secondary" size="lg" onClick={saveDraft}>
            <Save className="h-4 w-4" aria-hidden="true" />
            Save Draft
          </Button>
        </div>
      </form>
    </Card>
  );
}
