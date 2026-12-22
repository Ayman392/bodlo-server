import bcrypt from "bcryptjs";
import type { Request, Response } from "express";
import { z } from "zod";
import { Notification } from "../modules/notifications/notification.model.js";
import { User } from "../modules/users/user.model.js";
import { AppError } from "../utils/AppError.js";
import { catchAsync } from "../utils/catchAsync.js";
import {
  clearAuthCookie,
  setAuthCookie,
  signToken,
} from "../utils/jwt.js";
import { sendResponse } from "../utils/sendResponse.js";

const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(100),
  email: z.string().trim().email("Please provide a valid email address").toLowerCase(),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters")
    .max(128)
    .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
    .regex(/[a-z]/, "Password must contain at least one lowercase letter"),
  phone: z.string().trim().max(30).optional(),
  location: z.string().trim().max(200).optional(),
  address: z.string().trim().max(300).optional(),
  intent: z.enum(["buy", "sell"]).optional().default("buy"),
});

const loginSchema = z.object({
  email: z.string().trim().email("Please provide a valid email address").toLowerCase(),
  password: z.string().min(1, "Password is required"),
});

function sanitizeUser(user: Record<string, unknown>) {
  const { password: _password, ...safeUser } = user;
  return {
    ...safeUser,
    sellerStatus: (safeUser.sellerStatus as string | undefined) ?? "none",
    isVerified: Boolean(safeUser.isVerified),
  };
}

export const register = catchAsync(async (req: Request, res: Response) => {
  const parsed = registerSchema.parse(req.body);

  const existing = await User.findOne({ email: parsed.email }).lean();
  if (existing) {
    throw new AppError(409, "An account with this email already exists");
  }

  const passwordHash = await bcrypt.hash(parsed.password, 10);
  const locationValue = parsed.location || parsed.address || "";

  const user = await User.create({
    name: parsed.name,
    email: parsed.email,
    password: passwordHash,
    phone: parsed.phone || "",
    location: locationValue,
    address: parsed.address || locationValue,
    role: "user",
    sellerStatus: parsed.intent === "sell" ? "pending" : "none",
    isVerified: false,
    isBanned: false,
  });

  const token = signToken(user._id.toString());
  setAuthCookie(res, token);

  const safeUser = sanitizeUser(user.toObject() as unknown as Record<string, unknown>);

  sendResponse(res, 201, {
    message:
      parsed.intent === "sell"
        ? "Account registered. Complete your seller application to await admin approval."
        : "Account registered successfully",
    data: {
      user: safeUser,
      token,
    },
  });
});

export const login = catchAsync(async (req: Request, res: Response) => {
  const parsed = loginSchema.parse(req.body);

  const user = await User.findOne({ email: parsed.email }).select("+password");
  if (!user || !user.password) {
    throw new AppError(401, "Invalid email or password");
  }

  const isPasswordMatch = await bcrypt.compare(parsed.password, user.password);
  if (!isPasswordMatch) {
    throw new AppError(401, "Invalid email or password");
  }

  if (user.isBanned) {
    throw new AppError(403, "Your account has been suspended.");
  }

  const token = signToken(user._id.toString());
  setAuthCookie(res, token);

  const safeUser = sanitizeUser(user.toObject() as unknown as Record<string, unknown>);

  sendResponse(res, 200, {
    message: "Logged in successfully",
    data: {
      user: safeUser,
      token,
    },
  });
});

export const logout = catchAsync(async (_req: Request, res: Response) => {
  clearAuthCookie(res);
  sendResponse(res, 200, {
    message: "Logged out successfully",
    data: null,
  });
});

export const getMe = catchAsync(async (req: Request, res: Response) => {
  const [user, unreadNotificationCount] = await Promise.all([
    User.findById(req.user!.id).select("-password").lean(),
    Notification.countDocuments({ userId: req.user!.id, isRead: false }),
  ]);

  if (!user) {
    throw new AppError(404, "User not found");
  }

  const safeUser = sanitizeUser(user as unknown as Record<string, unknown>);

  sendResponse(res, 200, {
    message: "Authenticated user fetched successfully",
    data: {
      user: safeUser,
      unreadNotificationCount,
    },
  });
});
