export class AppError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly details?: unknown;

  constructor(code: string, message: string, statusCode = 400, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function sendSuccess<T>(
  res: import("express").Response,
  message: string,
  data: T,
  status = 200
) {
  return res.status(status).json({ success: true, message, data });
}
