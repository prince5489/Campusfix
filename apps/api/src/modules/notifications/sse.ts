import type { Response } from "express";
import { logger } from "../../config/logger.js";

interface SseClient {
  userId: string;
  organizationId: string | null;
  isPlatformAdmin: boolean;
  res: Response;
}

const clients = new Set<SseClient>();

export interface SseEventPayload {
  organizationId:string|null;
  id: string;
  eventType: string;
  title: string;
  body: string;
  ticketId?: string | null;
  createdAt: string;
}

export function registerSseClient(client: SseClient): () => void {
  clients.add(client);
  return () => {
    clients.delete(client);
  };
}

export function emitSseToUsers(userIds: string[], payload: SseEventPayload): void {
  const targetSet = new Set(userIds);
  const frame = `id: ${payload.id}\nevent: notification\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) {
    if (payload.organizationId!==client.organizationId || !targetSet.has(client.userId)) continue;
    try {
      client.res.write(frame);
    } catch (err) {
      logger.warn("Dropping stale SSE client", { error: err instanceof Error ? err.message : "write failed" });
      clients.delete(client);
    }
  }
}

export function getActiveSseClientCount(): number {
  return clients.size;
}

export function disconnectStaff(userId: string, organizationId: string) {
  for (const client of clients) {
    if (client.userId === userId && client.organizationId === organizationId) {
      clients.delete(client);
      client.res.end();
    }
  }
}
