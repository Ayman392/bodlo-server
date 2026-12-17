import { Router } from "express";
import { requireRole, verifyAuth } from "../../middlewares/auth.middleware.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import {
  createCategoryAdmin,
  deleteCategoryAdmin,
  getActiveCategories,
  getAllCategoriesAdmin,
  getCategoryById,
  updateCategoryAdmin,
} from "./category.controller.js";
import {
  categoryIdParamSchema,
  createCategorySchema,
  updateCategorySchema,
} from "./category.validation.js";

const router = Router();

// Public routes
router.get("/", getActiveCategories);

// Admin routes
router.get("/admin", verifyAuth, requireRole("admin"), getAllCategoriesAdmin);

router.get(
  "/:id",
  validateRequest({ params: categoryIdParamSchema }),
  getCategoryById
);

router.post(
  "/",
  verifyAuth,
  requireRole("admin"),
  validateRequest({ body: createCategorySchema }),
  createCategoryAdmin
);

router.patch(
  "/:id",
  verifyAuth,
  requireRole("admin"),
  validateRequest({
    params: categoryIdParamSchema,
    body: updateCategorySchema,
  }),
  updateCategoryAdmin
);

router.delete(
  "/:id",
  verifyAuth,
  requireRole("admin"),
  validateRequest({ params: categoryIdParamSchema }),
  deleteCategoryAdmin
);

export const categoryRoutes = router;
