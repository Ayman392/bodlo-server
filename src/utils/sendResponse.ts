import type { Response } from "express";

interface ApiResponse<T> {
  success: boolean;
  message: string;
  meta?: Record<string, unknown>;
  data?: T;
}

export function sendResponse<T>(
  res: Response,
  statusCode: number,
  payload: Omit<ApiResponse<T>, "success"> & { success?: boolean }
): Response {
  return res.status(statusCode).json({
    success: payload.success ?? statusCode < 400,
    message: payload.message,
    ...(payload.meta ? { meta: payload.meta } : {}),
    ...(payload.data !== undefined ? { data: payload.data } : {}),
  });
}
