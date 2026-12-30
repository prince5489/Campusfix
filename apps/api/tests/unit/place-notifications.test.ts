import { expect, it, vi } from "vitest";
import type { Response } from "express";
import { emitSseToUsers, registerSseClient } from "../../src/modules/notifications/sse.js";

it("streams notifications only to the intended student at the active place", () => {
  const listeners = [["resident","pg"],["resident","institute"],["neighbor","pg"]].map(([userId,organizationId]) => {
    const write = vi.fn();
    const stop = registerSseClient({
      userId:userId!, organizationId:organizationId!,isPlatformAdmin:false,res:{write} as unknown as Response,
    });
    return {write,stop};
  });
  try {
    emitSseToUsers(["resident"], {
      organizationId:"pg",id:"1",eventType:"COMMENT_ADDED",title:"Repair update",
      body:"Electrician assigned",createdAt:new Date().toISOString(),
    });
    expect(listeners[0]!.write).toHaveBeenCalledOnce();
    expect(listeners[1]!.write).not.toHaveBeenCalled();
    expect(listeners[2]!.write).not.toHaveBeenCalled();
  } finally {
    listeners.forEach(listener=>listener.stop());
  }
});
