import type { Request, Response } from "express";
import { expect, it, vi } from "vitest";
import { errorHandler } from "../../src/middleware/error-handler.js";

it.each([
  ["entity.parse.failed", 400, "INVALID_JSON"],
  ["entity.too.large", 413, "BODY_TOO_LARGE"],
] as const)("returns a safe response for %s", (type, status, code) => {
  const error = Object.assign(new Error("private input"), { type });
  const response = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  errorHandler(error, {} as Request, response as unknown as Response, vi.fn());
  expect(response.status).toHaveBeenCalledWith(status);
  expect(response.json).toHaveBeenCalledWith({
    success: false, error: { code, message: expect.any(String) },
  });
  expect(JSON.stringify(response.json.mock.calls)).not.toContain("private input");
});
