import type { Request, Response } from "express";
import { AppError } from "../../utils/AppError.js";
import { catchAsync } from "../../utils/catchAsync.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { Listing } from "../listings/listing.model.js";
import { Category } from "./category.model.js";

export const getActiveCategories = catchAsync(
  async (_req: Request, res: Response) => {
    const categories = await Category.find({ isActive: true })
      .sort({ name: 1 })
      .lean();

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
          localField: "_id",
          foreignField: "categoryId",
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
    const { name, description, image, isActive } = req.body as {
      name: string;
      description?: string;
      image?: string;
      isActive?: boolean;
    };

    const existing = await Category.findOne({
      name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"),
    });
    if (existing) {
      throw new AppError(409, `Category "${name}" already exists`);
    }

    const category = await Category.create({
      name,
      description,
      image,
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
      description?: string;
      image?: string;
      isActive?: boolean;
    };

    if (updates.name) {
      const duplicate = await Category.findOne({
        _id: { $ne: id },
        name: new RegExp(
          `^${updates.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
          "i"
        ),
      });
      if (duplicate) {
        throw new AppError(409, `Category "${updates.name}" already exists`);
      }
    }

    const category = await Category.findByIdAndUpdate(
      id,
      { $set: updates },
      { new: true, runValidators: true }
    ).lean();

    if (!category) {
      throw new AppError(404, "Category not found");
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
        409,
        `Cannot delete category "${category.name}" because ${referencedCount} listing(s) reference it.`
      );
    }

    await category.deleteOne();

    sendResponse(res, 200, {
      message: "Category deleted successfully",
      data: { id },
    });
  }
);
