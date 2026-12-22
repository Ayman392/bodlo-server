export type UserRole = "user" | "seller" | "admin";
export type SellerStatus = "none" | "pending" | "approved" | "rejected";

export interface AuthenticatedUser {
  _id: string;
  id: string;
  name: string;
  email: string;
  role: UserRole;
  sellerStatus: SellerStatus;
  isVerified: boolean;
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

export {};
