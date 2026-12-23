import type { Request, Response } from "express";
import { Types } from "mongoose";
import { AppError } from "../../utils/AppError.js";
import { catchAsync } from "../../utils/catchAsync.js";
import { sendBodloEmail } from "../../utils/email.js";
import { createNotification } from "../../utils/notification.js";
import { escapeRegex } from "../../utils/regex.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { Listing } from "../listings/listing.model.js";
import { User } from "./user.model.js";
import { listUsersQuerySchema } from "./user.validation.js";

function escapeHtml(value: string): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export const getMyProfile = catchAsync(async (req: Request, res: Response) => {
  const user = await User.findById(req.user!.id).select("-password").lean();
  if (!user) {
    throw new AppError(404, "User not found");
  }

  sendResponse(res, 200, {
    message: "Profile fetched successfully",
    data: user,
  });
});

export const updateMyProfile = catchAsync(
  async (req: Request, res: Response) => {
    const body = req.body as {
      name?: string;
      profileImage?: string;
      image?: string;
      phone?: string;
      location?: string;
      address?: string;
      businessName?: string;
      businessDescription?: string;
    };

    const allowedUpdates: Record<string, string | undefined> = {};
    if (body.name !== undefined) allowedUpdates.name = body.name;
    if (body.profileImage !== undefined) {
      allowedUpdates.profileImage = body.profileImage;
    } else if (body.image !== undefined) {
      allowedUpdates.profileImage = body.image;
    }
    if (body.phone !== undefined) allowedUpdates.phone = body.phone;
    if (body.location !== undefined) allowedUpdates.location = body.location;
    if (body.address !== undefined) allowedUpdates.address = body.address;
    if (body.businessName !== undefined) {
      allowedUpdates.businessName = body.businessName;
    }
    if (body.businessDescription !== undefined) {
      allowedUpdates.businessDescription = body.businessDescription;
    }

    const updatedUser = await User.findByIdAndUpdate(
      req.user!.id,
      { $set: allowedUpdates },
      { new: true, runValidators: true }
    )
      .select("-password")
      .lean();

    if (!updatedUser) {
      throw new AppError(404, "User not found");
    }

    sendResponse(res, 200, {
      message: "Profile updated successfully",
      data: updatedUser,
    });
  }
);

export const getMyWishlist = catchAsync(async (req: Request, res: Response) => {
  const user = await User.findById(req.user!.id)
    .select("wishlist")
    .populate({
      path: "wishlist",
      populate: [
        { path: "categoryId", select: "name image" },
        { path: "sellerId", select: "name businessName profileImage" },
      ],
    })
    .lean();

  if (!user) {
    throw new AppError(404, "User not found");
  }

  sendResponse(res, 200, {
    message: "Wishlist fetched successfully",
    data: user.wishlist ?? [],
  });
});

export const toggleWishlist = catchAsync(
  async (req: Request, res: Response) => {
    const listingId = String(req.params.listingId);

    const listingExists = await Listing.exists({ _id: listingId });
    if (!listingExists) {
      throw new AppError(404, "Listing not found");
    }

    const user = await User.findById(req.user!.id).select("wishlist");
    if (!user) {
      throw new AppError(404, "User not found");
    }

    const targetObjectId = new Types.ObjectId(listingId);
    const alreadyWishlisted = user.wishlist.some(
      (id) => id.toString() === listingId
    );

    if (alreadyWishlisted) {
      user.wishlist = user.wishlist.filter(
        (id) => id.toString() !== listingId
      );
    } else {
      user.wishlist.push(targetObjectId);
    }

    await user.save();

    sendResponse(res, 200, {
      message: alreadyWishlisted
        ? "Listing removed from wishlist"
        : "Listing added to wishlist",
      data: {
        wishlisted: !alreadyWishlisted,
        wishlist: user.wishlist,
      },
    });
  }
);

export const listUsersAdmin = catchAsync(
  async (req: Request, res: Response) => {
    const parsed = listUsersQuerySchema.parse(req.query);
    const { search, role, sellerStatus, isBanned, page, limit } = parsed;

    const filter: Record<string, unknown> = {};

    if (search) {
      const regex = new RegExp(escapeRegex(search), "i");
      filter.$or = [
        { name: regex },
        { email: regex },
        { businessName: regex },
        { phone: regex },
      ];
    }

    if (role) filter.role = role;
    if (sellerStatus) filter.sellerStatus = sellerStatus;
    if (isBanned !== undefined) filter.isBanned = isBanned === "true";

    const skip = (page - 1) * limit;

    const [users, total] = await Promise.all([
      User.find(filter)
        .select("-password")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(total / limit);

    sendResponse(res, 200, {
      message: "Users fetched successfully",
      meta: {
        total,
        totalPages,
        currentPage: page,
        limit,
      },
      data: users,
    });
  }
);

export const toggleBanUserAdmin = catchAsync(
  async (req: Request, res: Response) => {
    const targetUserId = String(req.params.id);

    if (targetUserId === req.user!.id) {
      throw new AppError(400, "Administrators cannot ban themselves");
    }

    const user = await User.findById(targetUserId).select("-password");
    if (!user) {
      throw new AppError(404, "User not found");
    }

    const body = (req.body ?? {}) as { isBanned?: boolean };
    const nextBanState =
      typeof body.isBanned === "boolean" ? body.isBanned : !user.isBanned;

    user.isBanned = nextBanState;
    await user.save();

    void createNotification({
      userId: user._id,
      type: nextBanState ? "account_banned" : "account_unbanned",
      message: nextBanState
        ? "Your Bodlo account has been suspended by an administrator."
        : "Your Bodlo account suspension has been lifted.",
    }).catch((err) => console.error("[User ban notification]", err));

    sendResponse(res, 200, {
      message: nextBanState
        ? "User banned successfully"
        : "User unbanned successfully",
      data: user,
    });
  }
);

export const promoteUserToSellerAdmin = catchAsync(
  async (req: Request, res: Response) => {
    const targetUserId = String(req.params.id);
    const body = (req.body ?? {}) as {
      businessName?: string;
      businessDescription?: string;
    };

    const user = await User.findById(targetUserId).select("-password");
    if (!user) {
      throw new AppError(404, "User not found");
    }

    if (user.role === "admin") {
      throw new AppError(
        400,
        "Cannot demote or change an admin account via seller promotion"
      );
    }

    user.role = "seller";
    user.sellerStatus = "approved";
    user.isVerified = true;
    if (body.businessName) user.businessName = body.businessName;
    if (body.businessDescription) {
      user.businessDescription = body.businessDescription;
    }

    await user.save();

    void Promise.allSettled([
      createNotification({
        userId: user._id,
        type: "seller_promoted",
        message:
          "You have been promoted to an approved seller on Bodlo! You can now publish listings.",
      }),
      sendBodloEmail({
        to: user.email,
        subject: "You are now an Approved Seller on Bodlo!",
        title: "Seller Account Activated",
        bodyHtml: `
        <p>Hi ${escapeHtml(user.name)},</p>
        <p>An administrator has promoted your account to an <strong>Approved Seller</strong> on Bodlo.</p>
        <p>You can now create listings and start selling pre-owned goods to the community.</p>
      `,
      }),
    ]).catch((err) => console.error("[User promote side-effect]", err));

    sendResponse(res, 200, {
      message: "User promoted to approved seller successfully",
      data: user,
    });
  }
);

export const updateUserRoleAdmin = catchAsync(
  async (req: Request, res: Response) => {
    const targetUserId = String(req.params.id);
    const { role, isVerified } = req.body as {
      role?: "admin" | "user" | "seller";
      isVerified?: boolean;
    };

    if (targetUserId === req.user!.id && role && role !== "admin") {
      throw new AppError(400, "Administrators cannot demote themselves");
    }

    const user = await User.findById(targetUserId).select("-password");
    if (!user) {
      throw new AppError(404, "User not found");
    }

    if (role !== undefined) {
      user.role = role;
      if (role === "seller") {
        user.sellerStatus = "approved";
        if (isVerified === undefined) {
          user.isVerified = true;
        }
      }
    }

    if (isVerified !== undefined) {
      user.isVerified = isVerified;
    }

    await user.save();

    sendResponse(res, 200, {
      message: "User role and verification status updated successfully",
      data: user,
    });
  }
);
