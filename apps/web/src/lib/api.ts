import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "http://localhost:4000/api/v1";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// Multiple queries can receive a 401 together. Rotate the refresh cookie only once.
let refresh: Promise<boolean> | undefined;
let generation = 0;
async function refreshSession() {
  refresh ??= fetch(API_BASE + "/auth/refresh", { method: "POST", credentials: "include" })
    .then((response) => {
      if (response.ok) generation++;
      return response.ok;
    })
    .finally(() => {
      refresh = undefined;
    });
  return refresh;
}

export async function apiResponse(path: string, options: RequestInit = {}) {
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  const before = generation;
  const send = () =>
    fetch(`${API_BASE}${path}`, {
      ...options,
      credentials: "include",
      headers: {
        ...(isFormData ? {} : { "Content-Type": "application/json" }),
        ...(options.headers ?? {}),
      },
    });

  let res = await send();
  if (
    res.status === 401 &&
    (!path.startsWith("/auth/") || path === "/auth/me" || path === "/auth/join-organization") &&
    (generation !== before || (await refreshSession()))
  )
    res = await send();
  return res;
}

export async function apiFetch<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await apiResponse(path, options);
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    const err = new Error(json?.error?.message ?? `Request failed (${res.status})`) as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = json?.error?.code;
    throw err;
  }
  return json.data as T;
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(d);
}

export const OFFLINE_QUEUE_KEY = "campusfix_offline_ticket_queue_v1";
export const DRAFT_KEY = "campusfix_ticket_draft_v1";

export interface OfflineTicketPayload {
  idempotencyKey: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export function readOfflineQueue(userId: string): OfflineTicketPayload[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_KEY + userId);
    return raw ? (JSON.parse(raw) as OfflineTicketPayload[]) : [];
  } catch {
    return [];
  }
}

export function writeOfflineQueue(userId: string, items: OfflineTicketPayload[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(OFFLINE_QUEUE_KEY + userId, JSON.stringify(items));
}
