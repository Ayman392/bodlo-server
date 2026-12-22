import { fromNodeHeaders } from "better-auth/node";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { Types } from "mongoose";
import { getAuth } from "../config/auth.js";
import { connectDB } from "../config/db.js";
import { User, type UserRole } from "../modules/users/user.model.js";
import type { AuthenticatedUser } from "../types/express.js";
import { AppError } from "../utils/AppError.js";
import { AUTH_COOKIE_NAME, verifyJwtToken } from "../utils/jwt.js";

export type { AuthenticatedUser };

function extractBearerToken(authHeader?: string): string | null {
  if (!authHeader) return null;
  const [scheme, token] = authHeader.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) return null;
  return token.trim();
}

/**
 * Verifies a custom Bodlo JWT (`bodlo_token` cookie or `Authorization: Bearer <token>`),
 * falling back to BetterAuth JWT/session verification if needed.
 * Fetches the authoritative user record from MongoDB, blocks banned accounts,
 * and attaches `req.user`.
 */
export const verifyAuth: RequestHandler = async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await connectDB();

    let verifiedUserId: string | null = null;
    let verifiedEmail: string | null = null;

    const cookieToken =
      typeof req.cookies?.[AUTH_COOKIE_NAME] === "string"
        ? req.cookies[AUTH_COOKIE_NAME]
        : null;
    const bearerToken = extractBearerToken(req.headers.authorization);

    // 1. Try verifying custom Bodlo JWT from cookie or Authorization header
    for (const candidate of [cookieToken, bearerToken]) {
      if (!candidate) continue;
      const payload = verifyJwtToken(candidate);
      if (payload) {
        verifiedUserId =
          typeof payload.sub === "string"
            ? payload.sub
            : typeof payload.userId === "string"
              ? payload.userId
              : null;
        if (verifiedUserId) break;
      }
    }

    // 2. Fall back to BetterAuth JWT / session verification
    if (!verifiedUserId && !verifiedEmail) {
      try {
        const auth = getAuth();

        if (bearerToken && bearerToken.split(".").length === 3) {
          try {
            const result = await auth.api.verifyJWT({
              body: { token: bearerToken },
            });

            if (result?.payload) {
              verifiedUserId =
                result.payload.sub ||
                (typeof result.payload.id === "string"
                  ? result.payload.id
                  : null);
              verifiedEmail =
                typeof result.payload.email === "string"
                  ? result.payload.email
                  : null;
            }
          } catch {
            // Fall through to session check below before rejecting
          }
        }

        if (!verifiedUserId && !verifiedEmail) {
          const session = await auth.api.getSession({
            headers: fromNodeHeaders(req.headers),
          });

          if (session?.user) {
            verifiedUserId = session.user.id;
            verifiedEmail = session.user.email;
          }
        }
      } catch {
        // BetterAuth unavailable or unconfigured — proceed to 401 below
      }
    }

    if (!verifiedUserId && !verifiedEmail) {
      return next(
        new AppError(401, "Authentication required. Invalid or missing token.")
      );
    }

    // 3. Load authoritative user document from MongoDB for up-to-date RBAC & ban checks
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
