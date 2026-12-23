import type { NextFunction, Request, RequestHandler, Response } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { Types } from "mongoose";
import { connectDB } from "../config/db.js";
import { User, type UserRole } from "../modules/users/user.model.js";
import type { AuthenticatedUser } from "../types/express.js";
import { AppError } from "../utils/AppError.js";

export type { AuthenticatedUser };

const CLIENT_BASE_URL = (
  process.env.BETTER_AUTH_URL ||
  process.env.CLIENT_URL ||
  process.env.FRONTEND_URL ||
  "http://localhost:3000"
).replace(/\/$/, "");

const JWKS = createRemoteJWKSet(
  new URL(`${CLIENT_BASE_URL}/api/auth/jwks`)
);

function extractBearerToken(authHeader?: string): string | null {
  if (!authHeader) return null;
  const [scheme, token] = authHeader.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) return null;
  return token.trim();
}

/**
 * Verifies a BetterAuth JWT (`Authorization: Bearer <token>`) against the
 * Next.js client's `/api/auth/jwks` endpoint, loads the authoritative user
 * record from MongoDB `users`, blocks banned accounts, and attaches `req.user`.
 */
export const verifyAuth: RequestHandler = async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await connectDB();

    const bearerToken = extractBearerToken(req.headers.authorization);

    if (!bearerToken) {
      return next(
        new AppError(401, "Authentication required. Missing Bearer token.")
      );
    }

    let verifiedUserId: string | null = null;
    let verifiedEmail: string | null = null;

    try {
      const { payload } = await jwtVerify(bearerToken, JWKS, {
        issuer: CLIENT_BASE_URL,
        audience: CLIENT_BASE_URL,
      });

      verifiedUserId =
        typeof payload.sub === "string"
          ? payload.sub
          : typeof payload.id === "string"
            ? payload.id
            : null;
      verifiedEmail =
        typeof payload.email === "string" ? payload.email : null;
    } catch {
      return next(
        new AppError(401, "Authentication required. Invalid or expired token.")
      );
    }

    if (!verifiedUserId && !verifiedEmail) {
      return next(
        new AppError(401, "Authentication required. Invalid token payload.")
      );
    }

    const dbUser =
      (verifiedUserId && Types.ObjectId.isValid(verifiedUserId)
        ? await User.findById(verifiedUserId).select("-password").lean()
        : null) ??
      (verifiedEmail
        ? await User.findOne({ email: verifiedEmail.toLowerCase() })
            .select("-password")
            .lean()
        : null);

    if (!dbUser) {
      return next(new AppError(401, "Authenticated user record not found."));
    }

    if (dbUser.isBanned) {
      return next(new AppError(403, "Your account has been suspended."));
    }

    const id = dbUser._id.toString();

    req.user = {
      _id: id,
      id,
      email: dbUser.email,
      name: dbUser.name,
      role: dbUser.role ?? "user",
      sellerStatus: dbUser.sellerStatus ?? "none",
      isVerified: Boolean(dbUser.isVerified),
      isBanned: Boolean(dbUser.isBanned),
      profileImage: dbUser.profileImage,
      businessName: dbUser.businessName,
    };

    next();
  } catch (error) {
    next(error);
  }
};

export const requireAuth = verifyAuth;

/**
 * Restricts route access to users matching one of the allowed roles.
 * Must be placed after `requireAuth` / `verifyAuth`.
 */
export function requireRole(...roles: UserRole[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new AppError(401, "Authentication required."));
    }

    if (req.user.isBanned) {
      return next(new AppError(403, "Your account has been suspended."));
    }

    if (!roles.includes(req.user.role)) {
      return next(
        new AppError(
          403,
          `Access denied. Allowed role(s): ${roles.join(", ")}.`
        )
      );
    }

    next();
  };
}

/**
 * Strictly requires `role === 'seller'` AND `sellerStatus === 'approved'`.
 * Blocks pending, rejected, or non-seller accounts from seller-only APIs.
 * Must be placed after `requireAuth` / `verifyAuth`.
 */
export const requireApprovedSeller: RequestHandler = (
  req: Request,
  _res: Response,
  next: NextFunction
): void => {
  if (!req.user) {
    return next(new AppError(401, "Authentication required."));
  }

  if (req.user.isBanned) {
    return next(new AppError(403, "Your account has been suspended."));
  }

  if (req.user.role !== "seller") {
    if (req.user.sellerStatus === "pending") {
      return next(
        new AppError(403, "Your seller account is pending admin approval.")
      );
    }
    if (req.user.sellerStatus === "rejected") {
      return next(
        new AppError(403, "Your seller application has been rejected.")
      );
    }
    return next(
      new AppError(403, "Access denied. Approved seller account required.")
    );
  }

  if (req.user.sellerStatus !== "approved") {
    const statusMessage =
      req.user.sellerStatus === "pending"
        ? "Your seller account is pending admin approval."
        : req.user.sellerStatus === "rejected"
          ? "Your seller application has been rejected."
          : "Your seller account is not approved.";

    return next(new AppError(403, statusMessage));
  }

  next();
};
