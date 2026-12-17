import { fromNodeHeaders } from "better-auth/node";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { Types } from "mongoose";
import { getAuth } from "../config/auth.js";
import { connectDB } from "../config/db.js";
import {
  User,
  type SellerStatus,
  type UserRole,
} from "../modules/users/user.model.js";
import { AppError } from "../utils/AppError.js";

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  sellerStatus?: SellerStatus;
  isBanned: boolean;
  profileImage?: string;
  businessName?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

function extractBearerToken(authHeader?: string): string | null {
  if (!authHeader) return null;
  const [scheme, token] = authHeader.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) return null;
  return token.trim();
}

/**
 * Verifies a BetterAuth JWT (Authorization: Bearer <jwt>) or active BetterAuth session cookie,
 * fetches the authoritative user record from MongoDB, blocks banned accounts,
 * and attaches `req.user`.
 */
export const verifyAuth: RequestHandler = async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await connectDB();
    const auth = getAuth();

    let verifiedUserId: string | null = null;
    let verifiedEmail: string | null = null;

    const bearerToken = extractBearerToken(req.headers.authorization);

    // 1. Try verifying JWT Bearer token via BetterAuth JWT plugin
    if (bearerToken && bearerToken.split(".").length === 3) {
      try {
        const result = await auth.api.verifyJWT({
          body: { token: bearerToken },
        });

        if (result?.payload) {
          verifiedUserId =
            result.payload.sub ||
            (typeof result.payload.id === "string" ? result.payload.id : null);
          verifiedEmail =
            typeof result.payload.email === "string"
              ? result.payload.email
              : null;
        }
      } catch {
        // Fall through to session check below before rejecting
      }
    }

    // 2. Fall back to BetterAuth session verification (cookies / session headers)
    if (!verifiedUserId && !verifiedEmail) {
      const session = await auth.api.getSession({
        headers: fromNodeHeaders(req.headers),
      });

      if (session?.user) {
        verifiedUserId = session.user.id;
        verifiedEmail = session.user.email;
      }
    }

    if (!verifiedUserId && !verifiedEmail) {
      return next(new AppError(401, "Authentication required. Invalid or missing token."));
    }

    // 3. Load authoritative user document from MongoDB for up-to-date RBAC & ban checks
    const dbUser =
      (verifiedUserId && Types.ObjectId.isValid(verifiedUserId)
        ? await User.findById(verifiedUserId).lean()
        : null) ??
      (verifiedEmail
        ? await User.findOne({ email: verifiedEmail.toLowerCase() }).lean()
        : null);

    if (!dbUser) {
      return next(new AppError(401, "Authenticated user record not found."));
    }

    if (dbUser.isBanned) {
      return next(new AppError(403, "Your account has been suspended."));
    }

    req.user = {
      id: dbUser._id.toString(),
      email: dbUser.email,
      name: dbUser.name,
      role: dbUser.role ?? "user",
      sellerStatus: dbUser.sellerStatus,
      isBanned: Boolean(dbUser.isBanned),
      profileImage: dbUser.profileImage,
      businessName: dbUser.businessName,
    };

    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Restricts route access to users matching one of the allowed roles.
 * Must be placed after `verifyAuth`.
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
 * Must be placed after `verifyAuth`.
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
