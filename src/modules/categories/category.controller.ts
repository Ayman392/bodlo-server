import type { Request, Response } from "express";
import { AppError } from "../../utils/AppError.js";
import { catchAsync } from "../../utils/catchAsync.js";
import { escapeRegex } from "../../utils/regex.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { Listing } from "../listings/listing.model.js";
import { Category } from "./category.model.js";

export function toSlug(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export const getActiveCategories = catchAsync(
  async (_req: Request, res: Response) => {
    const categories = await Category.aggregate([
      { $match: { isActive: true } },
      {
        $lookup: {
          from: "listings",
          let: { catId: "$_id" },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ["$categoryId", "$$catId"] },
                    { $in: ["$status", ["approved", "active"]] },
                  ],
                },
              },
            },
            { $project: { _id: 1 } },
          ],
          as: "approvedListings",
        },
      },
      {
        $addFields: {
          listingCount: { $size: "$approvedListings" },
        },
      },
      {
        $project: {
          approvedListings: 0,
        },
      },
      { $sort: { name: 1 } },
    ]);

    sendResponse(res, 200, {
      message: "Active categories fetched successfully",
      data: categories,
    });
  }
);

export const getAllCategoriesAdmin = catchAsync(
  async (_req: Request, res: Response) => {
    const categories = await Category.aggregate([
      {
        $lookup: {
          from: "listings",
          let: { catId: "$_id" },
          pipeline: [
            { $match: { $expr: { $eq: ["$categoryId", "$$catId"] } } },
            { $project: { _id: 1 } },
          ],
          as: "listings",
        },
      },
      {
        $addFields: {
          listingCount: { $size: "$listings" },
        },
      },
      {
        $project: {
          listings: 0,
        },
      },
      {
        $sort: { name: 1 },
      },
    ]);

    sendResponse(res, 200, {
      message: "All categories fetched successfully",
      data: categories,
    });
  }
);

export const getCategoryById = catchAsync(
  async (req: Request, res: Response) => {
    const category = await Category.findById(String(req.params.id)).lean();
    if (!category) {
      throw new AppError(404, "Category not found");
    }

    sendResponse(res, 200, {
      message: "Category fetched successfully",
      data: category,
    });
  }
);

export const createCategoryAdmin = catchAsync(
  async (req: Request, res: Response) => {
    const { name, slug, icon, description, image, isActive } = req.body as {
      name: string;
      slug?: string;
      icon?: string;
      description?: string;
      image?: string;
      isActive?: boolean;
    };

    const resolvedSlug = slug?.trim().toLowerCase() || toSlug(name);

    const existing = await Category.findOne({
      $or: [
        { name: new RegExp(`^${escapeRegex(name)}$`, "i") },
        { slug: resolvedSlug },
      ],
    });

    if (existing) {
      throw new AppError(
        409,
        `Category "${name}" (or slug "${resolvedSlug}") already exists`
      );
    }

    const category = await Category.create({
      name,
      slug: resolvedSlug,
      icon: icon ?? "",
      description: description ?? "",
      image: image ?? "",
      isActive: isActive ?? true,
    });

    sendResponse(res, 201, {
      message: "Category created successfully",
      data: category,
    });
  }
);

export const updateCategoryAdmin = catchAsync(
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const updates = req.body as {
      name?: string;
      slug?: string;
      icon?: string;
      description?: string;
      image?: string;
      isActive?: boolean;
    };

    const orChecks: Array<Record<string, unknown>> = [];
    if (updates.name) {
      orChecks.push({ name: new RegExp(`^${escapeRegex(updates.name)}$`, "i") });
    }
    if (updates.slug) {
      orChecks.push({ slug: updates.slug.trim().toLowerCase() });
    }

    if (orChecks.length > 0) {
      const duplicate = await Category.findOne({
        _id: { $ne: id },
        $or: orChecks,
      });
      if (duplicate) {
        throw new AppError(409, "Another category with this name or slug already exists");
      }
    }

    const previous = await Category.findById(id).lean();
    if (!previous) {
      throw new AppError(404, "Category not found");
    }

    const category = await Category.findByIdAndUpdate(
      id,
      { $set: updates },
      { new: true, runValidators: true }
    ).lean();

    if (!category) {
      throw new AppError(404, "Category not found");
    }

    // Keep denormalized categorySlug synced on listings if slug changed
    if (updates.slug && updates.slug !== previous.slug) {
      await Listing.updateMany(
        { categoryId: category._id },
        { $set: { categorySlug: category.slug } }
      );
    }

    sendResponse(res, 200, {
      message: "Category updated successfully",
      data: category,
    });
  }
);

export const deleteCategoryAdmin = catchAsync(
  async (req: Request, res: Response) => {
    const id = String(req.params.id);

    const category = await Category.findById(id);
    if (!category) {
      throw new AppError(404, "Category not found");
    }

    // Prevent deletion if any listing references this category
    const referencedCount = await Listing.countDocuments({ categoryId: id });
    if (referencedCount > 0) {
      throw new AppError(
        400,
        `Cannot delete category "${category.name}" because ${referencedCount} listing(s) still reference it. Deactivate it instead.`
      );
    }

    await category.deleteOne();

    sendResponse(res, 200, {
      message: "Category deleted successfully",
      data: { id },
    });
  }
);
