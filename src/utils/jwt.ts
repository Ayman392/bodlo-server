import type { Response } from "express";
import jwt, { type JwtPayload } from "jsonwebtoken";
import { env } from "../config/env.js";

export const AUTH_COOKIE_NAME = "bodlo_token";
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export interface BodloJwtPayload extends JwtPayload {
  sub: string;
  userId: string;
}

export function signToken(userId: string): string {
  return jwt.sign({ sub: userId, userId }, env.jwtSecret, {
    expiresIn: "7d",
  });
}

export function verifyJwtToken(token: string): BodloJwtPayload | null {
  try {
    const decoded = jwt.verify(token, env.jwtSecret);
    if (typeof decoded === "string") return null;
    return decoded as BodloJwtPayload;
  } catch {
    return null;
  }
}

export function setAuthCookie(res: Response, token: string): void {
  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.nodeEnv === "production",
    maxAge: SEVEN_DAYS_MS,
    path: "/",
  });
}

export function clearAuthCookie(res: Response): void {
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.nodeEnv === "production",
    path: "/",
  });
}
