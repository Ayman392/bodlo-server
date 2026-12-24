import type { Request, Response } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { Types, type SortOrder } from "mongoose";
import { AppError } from "../../utils/AppError.js";
import { catchAsync } from "../../utils/catchAsync.js";
import {
  sendListingModerationEmail,
  sendPriceDropEmail,
} from "../../utils/email.js";
import {
  createBulkNotifications,
  createNotification,
} from "../../utils/notification.js";
import { escapeRegex } from "../../utils/regex.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { Category } from "../categories/category.model.js";
import { toSlug } from "../categories/category.controller.js";
import { Order } from "../orders/order.model.js";
import { Review } from "../reviews/review.model.js";
import { User } from "../users/user.model.js";
import { Listing, type ListingCondition } from "./listing.model.js";
import {
  adminListListingsQuerySchema,
  listingConditionValues,
  listListingsQuerySchema,
} from "./listing.validation.js";

const ACTIVE_ORDER_STATUSES = ["confirmed", "shipped", "delivered"] as const;

function buildSortStage(
  sort: "price_asc" | "price_desc" | "newest" | "oldest" | "popular"
): Record<string, SortOrder> {
  switch (sort) {
    case "price_asc":
      return { price: 1, createdAt: -1 };
    case "price_desc":
      return { price: -1, createdAt: -1 };
    case "popular":
      return { views: -1, createdAt: -1 };
    case "oldest":
      return { createdAt: 1 };
    case "newest":
    default:
      return { createdAt: -1 };
  }
}

const CLIENT_BASE_URL = (
  process.env.BETTER_AUTH_URL ||
  process.env.CLIENT_URL ||
  process.env.FRONTEND_URL ||
  "http://localhost:3000"
).replace(/\/$/, "");

const JWKS = createRemoteJWKSet(
  new URL(`${CLIENT_BASE_URL}/api/auth/jwks`)
);

async function resolveOptionalUser(req: Request) {
  const authHeader = req.headers.authorization;
  if (!authHeader) return null;
  const [scheme, bearerToken] = authHeader.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !bearerToken) return null;

  try {
    const { payload } = await jwtVerify(bearerToken.trim(), JWKS, {
      issuer: CLIENT_BASE_URL,
      audience: CLIENT_BASE_URL,
    });

    const userId =
      typeof payload.sub === "string"
        ? payload.sub
        : typeof payload.id === "string"
          ? payload.id
          : null;
    const email = typeof payload.email === "string" ? payload.email : null;

    const user =
      (userId && Types.ObjectId.isValid(userId)
        ? await User.findById(userId).select("_id role").lean()
        : null) ??
      (email
        ? await User.findOne({ email: email.toLowerCase() })
            .select("_id role")
            .lean()
        : null);

    if (user) {
      return { id: user._id.toString(), role: user.role };
    }
  } catch {
    return null;
  }

  return null;
}

export const getPublicListings = catchAsync(
  async (req: Request, res: Response) => {
    const query = listListingsQuerySchema.parse(req.query);
    const {
      search,
      category,
      condition,
      location,
      minPrice,
      maxPrice,
      featured,
      sort,
      page,
      limit,
      sellerId,
    } = query;

    const filter: Record<string, unknown> = {
      status: { $in: ["approved", "active"] },
    };

    if (search) {
      const regex = new RegExp(escapeRegex(search), "i");
      filter.$or = [{ title: regex }, { description: regex }, { location: regex }];
    }

    if (category) {
      if (Types.ObjectId.isValid(category)) {
        filter.categoryId = new Types.ObjectId(category);
      } else {
        const normalizedSlug = toSlug(category);
        const matchedCategory = await Category.findOne({
          $or: [
            { slug: normalizedSlug },
            { name: new RegExp(`^${escapeRegex(category)}$`, "i") },
          ],
        })
          .select("_id slug")
          .lean();

        if (!matchedCategory) {
          filter.categorySlug = normalizedSlug;
        } else {
          filter.categoryId = matchedCategory._id;
        }
      }
    }

    if (condition) {
      const requestedConditions = condition
        .split(",")
        .map((c) => c.trim())
        .filter((c): c is ListingCondition =>
          (listingConditionValues as readonly string[]).includes(c)
        );

      if (requestedConditions.length === 1) {
        filter.condition = requestedConditions[0];
      } else if (requestedConditions.length > 1) {
        filter.condition = { $in: requestedConditions };
      } else {
        throw new AppError(
          400,
          `Invalid condition filter. Allowed values: ${listingConditionValues.join(", ")}`
        );
      }
    }

    if (location) {
      filter.location = new RegExp(escapeRegex(location), "i");
    }

    if (minPrice !== undefined || maxPrice !== undefined) {
      const priceFilter: Record<string, number> = {};
      if (minPrice !== undefined) priceFilter.$gte = minPrice;
      if (maxPrice !== undefined) priceFilter.$lte = maxPrice;
      filter.price = priceFilter;
    }

    if (featured !== undefined) {
      filter.isFeatured = featured === "true";
    }

    if (sellerId) {
      filter.sellerId = new Types.ObjectId(sellerId);
    }

    const skip = (page - 1) * limit;
    const sortStage = buildSortStage(sort);

    const [listings, total] = await Promise.all([
      Listing.find(filter)
        .populate("categoryId", "name slug icon image")
        .populate("sellerId", "name businessName profileImage location isVerified sellerStatus")
        .sort(sortStage)
        .skip(skip)
        .limit(limit)
        .lean(),
      Listing.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(total / limit);

    res.status(200).json({
      success: true,
      message: "Listings fetched successfully",
      total,
      totalPages,
      page,
      currentPage: page,
      limit,
      meta: {
        total,
        totalPages,
        page,
        currentPage: page,
        limit,
      },
      data: listings,
    });
  }
);

export const getFeaturedListings = catchAsync(
  async (_req: Request, res: Response) => {
    const listings = await Listing.find({
      status: { $in: ["approved", "active"] },
    })
      .populate("categoryId", "name slug icon image")
      .populate("sellerId", "name businessName profileImage location isVerified sellerStatus")
      .sort({ isFeatured: -1, createdAt: -1 })
      .limit(8)
      .lean();

    sendResponse(res, 200, {
      message: "Featured listings fetched successfully",
      data: listings,
    });
  }
);

export const getListingById = catchAsync(
  async (req: Request, res: Response) => {
    const id = String(req.params.id);

    const existing = await Listing.findById(id).select("status sellerId").lean();
    if (!existing) {
      throw new AppError(404, "Listing not found");
    }

    const isPublic =
      existing.status === "approved" || existing.status === "active";

    if (!isPublic) {
      const requester = req.user
        ? { id: req.user.id, role: req.user.role }
        : await resolveOptionalUser(req);

      const isOwner = requester?.id === existing.sellerId.toString();
      const isAdmin = requester?.role === "admin";
      if (!isOwner && !isAdmin) {
        throw new AppError(404, "Listing not found");
      }
    } else {
      await Listing.updateOne({ _id: id }, { $inc: { views: 1 } });
    }

    const listing = await Listing.findById(id)
      .populate("categoryId", "name slug icon description image")
      .populate(
        "sellerId",
        "name email profileImage businessName businessDescription phone address location isVerified sellerStatus createdAt"
      )
      .lean();

    if (!listing) {
      throw new AppError(404, "Listing not found");
    }

    const sellerObjectId =
      typeof listing.sellerId === "object" && listing.sellerId && "_id" in listing.sellerId
        ? (listing.sellerId as { _id: Types.ObjectId })._id
        : (listing.sellerId as Types.ObjectId);

    const [stats] = await Review.aggregate([
      { $match: { sellerId: sellerObjectId } },
      {
        $group: {
          _id: "$sellerId",
          averageRating: { $avg: "$rating" },
          reviewCount: { $sum: 1 },
        },
      },
    ]);

    const sellerStats = {
      averageRating: stats ? Number(stats.averageRating.toFixed(1)) : 0,
      reviewCount: stats?.reviewCount ?? 0,
    };

    sendResponse(res, 200, {
      message: "Listing fetched successfully",
      data: {
        ...listing,
        sellerStats,
      },
    });
  }
);

export const getMyListingsSeller = catchAsync(
  async (req: Request, res: Response) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));
    const status =
      typeof req.query.status === "string" ? req.query.status : undefined;

    const filter: Record<string, unknown> = { sellerId: req.user!.id };
    if (status) {
      filter.status = status;
    }

    const skip = (page - 1) * limit;

    const [listings, total] = await Promise.all([
      Listing.find(filter)
        .populate("categoryId", "name image")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Listing.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(total / limit);

    sendResponse(res, 200, {
      message: "Seller listings fetched successfully",
      meta: { total, totalPages, currentPage: page, limit },
      data: listings,
    });
  }
);

export const createListingSeller = catchAsync(
  async (req: Request, res: Response) => {
    const {
      title,
      description,
      images,
      price,
      categoryId,
      category: categoryAlias,
      condition,
      location,
      specifications,
      isNegotiable,
    } = req.body as {
      title: string;
      description: string;
      images: string[];
      price: number;
      categoryId?: string;
      category?: string;
      condition: ListingCondition;
      location: string;
      specifications?: Record<string, string>;
      isNegotiable?: boolean;
    };

    const resolvedCategoryId = categoryId || categoryAlias;
    if (!resolvedCategoryId) {
      throw new AppError(400, "Category ID is required");
    }

    const category = await Category.findOne({
      _id: resolvedCategoryId,
      isActive: true,
    }).lean();

    if (!category) {
      throw new AppError(404, "Selected category does not exist or is inactive");
    }

    const listing = await Listing.create({
      title,
      description,
      images,
      price,
      currency: "BDT",
      categoryId: resolvedCategoryId,
      categorySlug: category.slug || toSlug(category.name),
      condition,
      location,
      specifications: specifications ?? {},
      isNegotiable: Boolean(isNegotiable),
      sellerId: req.user!.id,
      status: "pending",
      isFeatured: false,
      views: 0,
    });

    sendResponse(res, 201, {
      message: "Listing created and submitted for admin approval",
      data: listing,
    });
  }
);

export const updateListingSeller = catchAsync(
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const updates = req.body as {
      title?: string;
      description?: string;
      images?: string[];
      price?: number;
      categoryId?: string;
      category?: string;
      condition?: ListingCondition;
      location?: string;
      specifications?: Record<string, string>;
      isNegotiable?: boolean;
      status?: "active" | "sold";
    };

    const listing = await Listing.findById(id);
    if (!listing) {
      throw new AppError(404, "Listing not found");
    }

    const isAdmin = req.user!.role === "admin";
    const isOwner = listing.sellerId.toString() === req.user!.id;

    if (!isAdmin) {
      if (req.user!.role !== "seller" || req.user!.sellerStatus !== "approved") {
        throw new AppError(
          403,
          req.user!.sellerStatus === "pending"
            ? "Your seller account is pending admin approval."
            : "Access denied. Approved seller account required."
        );
      }
      if (!isOwner) {
        throw new AppError(403, "You can only edit your own listings");
      }
    }

    if (listing.status === "sold") {
      throw new AppError(400, "Sold listings cannot be edited");
    }

    const nextCategoryId = updates.categoryId || updates.category;
    let nextCategorySlug: string | undefined;
    if (nextCategoryId) {
      const category = await Category.findOne({
        _id: nextCategoryId,
        isActive: true,
      }).lean();
      if (!category) {
        throw new AppError(
          404,
          "Selected category does not exist or is inactive"
        );
      }
      nextCategorySlug = category.slug || toSlug(category.name);
    }

    // Sellers cannot change status (to active or sold) on a pending or rejected listing
    if (
      !isAdmin &&
      updates.status !== undefined &&
      (listing.status === "pending" || listing.status === "rejected")
    ) {
      throw new AppError(
        403,
        "Listing must be approved by an administrator before its status can be changed"
      );
    }

    const previousPrice = listing.price;

    if (updates.title !== undefined) listing.title = updates.title;
    if (updates.description !== undefined) {
      listing.description = updates.description;
    }
    if (updates.images !== undefined) listing.images = updates.images;
    if (updates.price !== undefined) listing.price = updates.price;
    if (nextCategoryId !== undefined) {
      listing.categoryId = new Types.ObjectId(nextCategoryId);
      listing.categorySlug = nextCategorySlug;
    }
    if (updates.condition !== undefined) listing.condition = updates.condition;
    if (updates.location !== undefined) listing.location = updates.location;
    if (updates.specifications !== undefined) {
      listing.specifications = new Map(Object.entries(updates.specifications));
    }
    if (updates.isNegotiable !== undefined) {
      listing.isNegotiable = updates.isNegotiable;
    }
    if (updates.status !== undefined) listing.status = updates.status;

    await listing.save();

    // Trigger wishlist price-drop notifications & Resend emails when price decreases
    let priceDropAlertCount = 0;
    if (updates.price !== undefined && updates.price < previousPrice) {
      const wishlistedUsers = await User.find({
        wishlist: listing._id,
        isBanned: false,
      })
        .select("_id name email")
        .lean();

      if (wishlistedUsers.length > 0) {
        priceDropAlertCount = wishlistedUsers.length;
        const savings = (previousPrice - updates.price).toLocaleString("en-BD");

        await createBulkNotifications(
          wishlistedUsers.map((u) => ({
            userId: u._id,
            type: "price_drop",
            title: "Price Drop Alert",
            href: `/listings/${listing._id}`,
            message: `Price drop on "${listing.title}": now ৳${updates.price!.toLocaleString("en-BD")} (was ৳${previousPrice.toLocaleString("en-BD")}, save ৳${savings})!`,
          }))
        );

        await Promise.allSettled(
          wishlistedUsers.map((u) =>
            sendPriceDropEmail({
              to: u.email,
              userName: u.name,
              listingTitle: listing.title,
              listingId: listing._id.toString(),
              oldPrice: previousPrice,
              newPrice: updates.price!,
            })
          )
        );
      }
    }

    sendResponse(res, 200, {
      message: "Listing updated successfully",
      meta:
        priceDropAlertCount > 0
          ? { priceDropNotificationsSent: priceDropAlertCount }
          : undefined,
      data: listing,
    });
  }
);

export const deleteListingSeller = catchAsync(
  async (req: Request, res: Response) => {
    const id = String(req.params.id);

    const listing = await Listing.findById(id);
    if (!listing) {
      throw new AppError(404, "Listing not found");
    }

    const isAdmin = req.user!.role === "admin";
    const isOwner = listing.sellerId.toString() === req.user!.id;

    if (!isAdmin) {
      if (req.user!.role !== "seller" || req.user!.sellerStatus !== "approved") {
        throw new AppError(
          403,
          req.user!.sellerStatus === "pending"
            ? "Your seller account is pending admin approval."
            : "Access denied. Approved seller account required."
        );
      }
      if (!isOwner) {
        throw new AppError(403, "You can only delete your own listings");
      }
    }

    if (listing.status === "sold") {
      throw new AppError(400, "Sold listings cannot be deleted");
    }

    // Soft-guard if confirmed/active orders exist
    const confirmedOrderExists = await Order.exists({
      listingId: listing._id,
      status: { $in: ACTIVE_ORDER_STATUSES },
    });

    if (confirmedOrderExists) {
      throw new AppError(
        409,
        "Cannot delete this listing because confirmed orders exist for it."
      );
    }

    await listing.deleteOne();
    await User.updateMany(
      { wishlist: listing._id },
      { $pull: { wishlist: listing._id } }
    );

    sendResponse(res, 200, {
      message: "Listing deleted successfully",
      data: { id },
    });
  }
);

function buildAdminSortStage(
  sort: "newest" | "oldest" | "price_asc" | "price_desc" | "views_desc" | "status"
): Record<string, SortOrder> {
  switch (sort) {
    case "oldest":
      return { createdAt: 1 };
    case "price_asc":
      return { price: 1, createdAt: -1 };
    case "price_desc":
      return { price: -1, createdAt: -1 };
    case "views_desc":
      return { views: -1, createdAt: -1 };
    case "status":
      return { status: 1, createdAt: -1 };
    case "newest":
    default:
      return { createdAt: -1 };
  }
}

export const listListingsAdmin = catchAsync(
  async (req: Request, res: Response) => {
    const { search, category, status, featured, sort, page, limit } =
      adminListListingsQuerySchema.parse(req.query);

    const filter: Record<string, unknown> = {};

    if (search) {
      const regex = new RegExp(escapeRegex(search), "i");
      filter.$or = [
        { title: regex },
        { description: regex },
        { location: regex },
      ];
    }

    if (category) {
      if (Types.ObjectId.isValid(category)) {
        filter.categoryId = new Types.ObjectId(category);
      } else {
        filter.categorySlug = toSlug(category);
      }
    }

    if (status) {
      filter.status = status;
    }

    if (featured !== undefined) {
      filter.isFeatured = featured === "true";
    }

    const skip = (page - 1) * limit;

    const [listings, total] = await Promise.all([
      Listing.find(filter)
        .populate("categoryId", "name slug image")
        .populate("sellerId", "name email profileImage location isVerified businessName sellerStatus")
        .sort(buildAdminSortStage(sort))
        .skip(skip)
        .limit(limit)
        .lean(),
      Listing.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(total / limit);

    sendResponse(res, 200, {
      message: "Admin listings fetched successfully",
      meta: { total, totalPages, currentPage: page, limit },
      data: listings,
    });
  }
);

async function dispatchListingModerationSideEffects(params: {
  sellerId: Types.ObjectId | string;
  listingId: string;
  listingTitle: string;
  action: "approved" | "rejected" | "featured" | "removed";
  reason?: string;
}): Promise<void> {
  try {
    const seller = await User.findById(params.sellerId)
      .select("name email")
      .lean();
    if (!seller) return;

    const notifMap = {
      approved: {
        type: "listing_approved",
        title: "Listing Approved",
        href: `/listings/${params.listingId}`,
        message: `Your listing "${params.listingTitle}" has been approved and is now live on Bodlo.`,
      },
      rejected: {
        type: "listing_rejected",
        title: "Listing Rejected",
        href: "/dashboard/seller/listings",
        message: `Your listing "${params.listingTitle}" was rejected.${params.reason ? ` Reason: ${params.reason}` : ""}`,
      },
      featured: {
        type: "listing_featured",
        title: "Listing Featured",
        href: `/listings/${params.listingId}`,
        message: `Your listing "${params.listingTitle}" is now Featured on Bodlo!`,
      },
      removed: {
        type: "listing_removed",
        title: "Listing Removed",
        href: "/dashboard/seller/listings",
        message: `Your listing "${params.listingTitle}" was removed by a Bodlo administrator.${params.reason ? ` Reason: ${params.reason}` : ""}`,
      },
    } as const;

    const notif = notifMap[params.action];

    await Promise.allSettled([
      createNotification({
        userId: params.sellerId,
        type: notif.type,
        title: notif.title,
        href: notif.href,
        message: notif.message,
      }),
      sendListingModerationEmail({
        to: seller.email,
        sellerName: seller.name,
        listingTitle: params.listingTitle,
        listingId: params.listingId,
        action: params.action,
        reason: params.reason,
      }),
    ]);
  } catch (err) {
    console.error("[Moderation side-effect]", err);
  }
}

export const approveListingAdmin = catchAsync(
  async (req: Request, res: Response) => {
    const id = String(req.params.id);

    const listing = await Listing.findById(id);
    if (!listing) {
      throw new AppError(404, "Listing not found");
    }

    listing.status = "approved";
    await listing.save();

    await dispatchListingModerationSideEffects({
      sellerId: listing.sellerId,
      listingId: listing._id.toString(),
      listingTitle: listing.title,
      action: "approved",
    });

    sendResponse(res, 200, {
      message: "Listing approved successfully",
      data: listing,
    });
  }
);

export const rejectListingAdmin = catchAsync(
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const body = (req.body ?? {}) as { reason?: string };

    const listing = await Listing.findById(id);
    if (!listing) {
      throw new AppError(404, "Listing not found");
    }

    listing.status = "rejected";
    listing.isFeatured = false;
    await listing.save();

    await dispatchListingModerationSideEffects({
      sellerId: listing.sellerId,
      listingId: listing._id.toString(),
      listingTitle: listing.title,
      action: "rejected",
      reason: body.reason,
    });

    sendResponse(res, 200, {
      message: "Listing rejected successfully",
      data: listing,
    });
  }
);

export const featureListingAdmin = catchAsync(
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const body = (req.body ?? {}) as { isFeatured?: boolean };

    const listing = await Listing.findById(id);
    if (!listing) {
      throw new AppError(404, "Listing not found");
    }

    const nextFeatured =
      typeof body.isFeatured === "boolean"
        ? body.isFeatured
        : !listing.isFeatured;

    if (
      nextFeatured &&
      listing.status !== "approved" &&
      listing.status !== "active"
    ) {
      throw new AppError(
        400,
        "Only approved or active listings can be featured"
      );
    }

    listing.isFeatured = nextFeatured;
    await listing.save();

    if (nextFeatured) {
      await dispatchListingModerationSideEffects({
        sellerId: listing.sellerId,
        listingId: listing._id.toString(),
        listingTitle: listing.title,
        action: "featured",
      });
    }

    sendResponse(res, 200, {
      message: nextFeatured
        ? "Listing featured successfully"
        : "Listing removed from featured",
      data: listing,
    });
  }
);

export const removeListingAdmin = catchAsync(
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const body = (req.body ?? {}) as { reason?: string };

    const listing = await Listing.findById(id);
    if (!listing) {
      throw new AppError(404, "Listing not found");
    }

    const confirmedOrderExists = await Order.exists({
      listingId: listing._id,
      status: { $in: ACTIVE_ORDER_STATUSES },
    });

    if (confirmedOrderExists) {
      throw new AppError(
        409,
        "Cannot remove this listing because confirmed orders exist for it."
      );
    }

    const listingTitle = listing.title;
    const listingId = listing._id.toString();
    const sellerId = listing.sellerId;

    await Promise.all([
      listing.deleteOne(),
      User.updateMany(
        { wishlist: listing._id },
        { $pull: { wishlist: listing._id } }
      ),
    ]);

    await dispatchListingModerationSideEffects({
      sellerId,
      listingId,
      listingTitle,
      action: "removed",
      reason: body.reason,
    });

    sendResponse(res, 200, {
      message: "Listing removed by administrator successfully",
      data: { id },
    });
  }
);

export const moderateListingAdmin = catchAsync(
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const { status, isFeatured, adminNote } = req.body as {
      status?: "approved" | "rejected" | "pending";
      isFeatured?: boolean;
      adminNote?: string;
    };

    const listing = await Listing.findById(id);
    if (!listing) {
      throw new AppError(404, "Listing not found");
    }

    const wasFeatured = listing.isFeatured;

    if (status !== undefined) {
      listing.status = status;
      if (status !== "approved") {
        listing.isFeatured = false;
      }
    }

    if (isFeatured !== undefined) {
      if (isFeatured && listing.status !== "approved" && listing.status !== "active") {
        throw new AppError(400, "Only approved listings can be featured");
      }
      listing.isFeatured = isFeatured;
    }

    await listing.save();

    const sideEffects: Promise<void>[] = [];
    if (status === "approved" || status === "rejected") {
      sideEffects.push(
        dispatchListingModerationSideEffects({
          sellerId: listing.sellerId,
          listingId: listing._id.toString(),
          listingTitle: listing.title,
          action: status,
          reason: adminNote,
        })
      );
    }

    if (listing.isFeatured && !wasFeatured) {
      sideEffects.push(
        dispatchListingModerationSideEffects({
          sellerId: listing.sellerId,
          listingId: listing._id.toString(),
          listingTitle: listing.title,
          action: "featured",
        })
      );
    }

    if (sideEffects.length > 0) {
      await Promise.allSettled(sideEffects);
    }

    sendResponse(res, 200, {
      message: "Listing moderation updated successfully",
      data: listing,
    });
  }
);
