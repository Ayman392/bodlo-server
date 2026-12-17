import type { Request, Response } from "express";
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
import { Order } from "../orders/order.model.js";
import { User } from "../users/user.model.js";
import { Listing, type ListingCondition } from "./listing.model.js";
import {
  adminListListingsQuerySchema,
  listingConditionValues,
  listListingsQuerySchema,
} from "./listing.validation.js";

const ACTIVE_ORDER_STATUSES = ["confirmed", "shipped", "delivered"] as const;

function buildSortStage(
  sort: "price_asc" | "price_desc" | "newest" | "popular"
): Record<string, SortOrder> {
  switch (sort) {
    case "price_asc":
      return { price: 1, createdAt: -1 };
    case "price_desc":
      return { price: -1, createdAt: -1 };
    case "popular":
      return { views: -1, createdAt: -1 };
    case "newest":
    default:
      return { createdAt: -1 };
  }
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
      filter.$or = [{ title: regex }, { description: regex }];
    }

    if (category) {
      if (Types.ObjectId.isValid(category)) {
        filter.categoryId = new Types.ObjectId(category);
      } else {
        const matchedCategory = await Category.findOne({
          name: new RegExp(`^${escapeRegex(category)}$`, "i"),
        })
          .select("_id")
          .lean();

        if (!matchedCategory) {
          res.status(200).json({
            success: true,
            message: "Listings fetched successfully",
            total: 0,
            totalPages: 0,
            currentPage: page,
            limit,
            meta: { total: 0, totalPages: 0, currentPage: page, limit },
            data: [],
          });
          return;
        }
        filter.categoryId = matchedCategory._id;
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
        .populate("categoryId", "name image")
        .populate("sellerId", "name businessName profileImage sellerStatus")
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
      currentPage: page,
      limit,
      meta: {
        total,
        totalPages,
        currentPage: page,
        limit,
      },
      data: listings,
    });
  }
);

export const getListingById = catchAsync(
  async (req: Request, res: Response) => {
    const id = String(req.params.id);

    const listing = await Listing.findByIdAndUpdate(
      id,
      { $inc: { views: 1 } },
      { new: true }
    )
      .populate("categoryId", "name description image")
      .populate(
        "sellerId",
        "name email profileImage businessName businessDescription phone address sellerStatus"
      )
      .lean();

    if (!listing) {
      throw new AppError(404, "Listing not found");
    }

    sendResponse(res, 200, {
      message: "Listing fetched successfully",
      data: listing,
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
      condition,
      location,
    } = req.body as {
      title: string;
      description: string;
      images: string[];
      price: number;
      categoryId: string;
      condition: ListingCondition;
      location: string;
    };

    const category = await Category.findOne({
      _id: categoryId,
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
      categoryId,
      condition,
      location,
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
      condition?: ListingCondition;
      location?: string;
      status?: "active" | "sold";
    };

    const listing = await Listing.findById(id);
    if (!listing) {
      throw new AppError(404, "Listing not found");
    }

    if (listing.sellerId.toString() !== req.user!.id) {
      throw new AppError(403, "You can only edit your own listings");
    }

    if (updates.categoryId) {
      const category = await Category.findOne({
        _id: updates.categoryId,
        isActive: true,
      }).lean();
      if (!category) {
        throw new AppError(
          404,
          "Selected category does not exist or is inactive"
        );
      }
    }

    // Sellers cannot self-approve a pending or rejected listing
    if (
      updates.status === "active" &&
      (listing.status === "pending" || listing.status === "rejected")
    ) {
      throw new AppError(
        403,
        "Listing must be approved by an administrator before it can become active"
      );
    }

    const previousPrice = listing.price;

    if (updates.title !== undefined) listing.title = updates.title;
    if (updates.description !== undefined) {
      listing.description = updates.description;
    }
    if (updates.images !== undefined) listing.images = updates.images;
    if (updates.price !== undefined) listing.price = updates.price;
    if (updates.categoryId !== undefined) {
      listing.categoryId = new Types.ObjectId(updates.categoryId);
    }
    if (updates.condition !== undefined) listing.condition = updates.condition;
    if (updates.location !== undefined) listing.location = updates.location;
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
        const savings = (previousPrice - updates.price).toFixed(2);

        await createBulkNotifications(
          wishlistedUsers.map((u) => ({
            userId: u._id,
            type: "price_drop",
            message: `Price drop on "${listing.title}": now $${updates.price!.toFixed(2)} (was $${previousPrice.toFixed(2)}, save $${savings})!`,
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

    if (listing.sellerId.toString() !== req.user!.id) {
      throw new AppError(403, "You can only delete your own listings");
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

export const listListingsAdmin = catchAsync(
  async (req: Request, res: Response) => {
    const { search, category, status, featured, page, limit } =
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

    if (category && Types.ObjectId.isValid(category)) {
      filter.categoryId = new Types.ObjectId(category);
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
        .populate("categoryId", "name")
        .populate("sellerId", "name email businessName sellerStatus")
        .sort({ createdAt: -1 })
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

export const approveListingAdmin = catchAsync(
  async (req: Request, res: Response) => {
    const id = String(req.params.id);

    const listing = await Listing.findById(id);
    if (!listing) {
      throw new AppError(404, "Listing not found");
    }

    listing.status = "approved";
    await listing.save();

    const seller = await User.findById(listing.sellerId)
      .select("name email")
      .lean();

    if (seller) {
      await createNotification({
        userId: listing.sellerId,
        type: "listing_approved",
        message: `Your listing "${listing.title}" has been approved and is now live on Bodlo.`,
      });

      await sendListingModerationEmail({
        to: seller.email,
        sellerName: seller.name,
        listingTitle: listing.title,
        listingId: listing._id.toString(),
        action: "approved",
      });
    }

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

    const seller = await User.findById(listing.sellerId)
      .select("name email")
      .lean();

    if (seller) {
      await createNotification({
        userId: listing.sellerId,
        type: "listing_rejected",
        message: `Your listing "${listing.title}" was rejected.${body.reason ? ` Reason: ${body.reason}` : ""}`,
      });

      await sendListingModerationEmail({
        to: seller.email,
        sellerName: seller.name,
        listingTitle: listing.title,
        listingId: listing._id.toString(),
        action: "rejected",
        reason: body.reason,
      });
    }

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
      const seller = await User.findById(listing.sellerId)
        .select("name email")
        .lean();

      if (seller) {
        await createNotification({
          userId: listing.sellerId,
          type: "listing_featured",
          message: `Your listing "${listing.title}" is now Featured on Bodlo!`,
        });

        await sendListingModerationEmail({
          to: seller.email,
          sellerName: seller.name,
          listingTitle: listing.title,
          listingId: listing._id.toString(),
          action: "featured",
        });
      }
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

    const seller = await User.findById(listing.sellerId)
      .select("name email")
      .lean();

    const listingTitle = listing.title;
    const listingId = listing._id.toString();

    await listing.deleteOne();
    await User.updateMany(
      { wishlist: listing._id },
      { $pull: { wishlist: listing._id } }
    );

    if (seller) {
      await createNotification({
        userId: listing.sellerId,
        type: "listing_removed",
        message: `Your listing "${listingTitle}" was removed by a Bodlo administrator.${body.reason ? ` Reason: ${body.reason}` : ""}`,
      });

      await sendListingModerationEmail({
        to: seller.email,
        sellerName: seller.name,
        listingTitle,
        listingId,
        action: "removed",
        reason: body.reason,
      });
    }

    sendResponse(res, 200, {
      message: "Listing removed by administrator successfully",
      data: { id },
    });
  }
);
