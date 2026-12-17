import type { Request, Response } from "express";
import { Types } from "mongoose";
import { AppError } from "../../utils/AppError.js";
import { catchAsync } from "../../utils/catchAsync.js";
import { sendSellerApplicationDecisionEmail } from "../../utils/email.js";
import { createNotification } from "../../utils/notification.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { User } from "../users/user.model.js";
import { SellerApplication } from "./sellerApplication.model.js";
import { listSellerApplicationsQuerySchema } from "./sellerApplication.validation.js";

export const applyToBecomeSeller = catchAsync(
  async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const { businessName, businessDescription, nidOrDocument } = req.body as {
      businessName: string;
      businessDescription: string;
      nidOrDocument: string;
    };

    const user = await User.findById(userId);
    if (!user) {
      throw new AppError(404, "User not found");
    }

    if (user.role === "admin") {
      throw new AppError(400, "Administrators cannot submit seller applications");
    }

    if (user.role === "seller" && user.sellerStatus === "approved") {
      throw new AppError(400, "You are already an approved seller");
    }

    const existingPending = await SellerApplication.findOne({
      userId,
      status: "pending",
    });

    if (existingPending) {
      throw new AppError(
        409,
        "You already have a pending seller application under review"
      );
    }

    const application = await SellerApplication.create({
      userId,
      businessName,
      businessDescription,
      nidOrDocument,
      status: "pending",
    });

    user.sellerStatus = "pending";
    user.businessName = businessName;
    user.businessDescription = businessDescription;
    await user.save();

    sendResponse(res, 201, {
      message: "Seller application submitted successfully",
      data: application,
    });
  }
);

export const getMySellerApplications = catchAsync(
  async (req: Request, res: Response) => {
    const applications = await SellerApplication.find({
      userId: req.user!.id,
    })
      .sort({ createdAt: -1 })
      .populate("reviewedBy", "name email")
      .lean();

    sendResponse(res, 200, {
      message: "Seller applications fetched successfully",
      data: applications,
    });
  }
);

export const listSellerApplicationsAdmin = catchAsync(
  async (req: Request, res: Response) => {
    const { status, page, limit } = listSellerApplicationsQuerySchema.parse(
      req.query
    );

    const filter: Record<string, unknown> = {};
    if (status) {
      filter.status = status;
    }

    const skip = (page - 1) * limit;

    const [applications, total] = await Promise.all([
      SellerApplication.find(filter)
        .populate("userId", "name email profileImage role sellerStatus")
        .populate("reviewedBy", "name email")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      SellerApplication.countDocuments(filter),
    ]);

    sendResponse(res, 200, {
      message: "Seller applications fetched successfully",
      meta: {
        total,
        totalPages: Math.ceil(total / limit),
        currentPage: page,
        limit,
      },
      data: applications,
    });
  }
);

async function processSellerApplicationDecision(params: {
  applicationId: string;
  reviewerId: string;
  decision: "approved" | "rejected";
  reason?: string;
}) {
  const application = await SellerApplication.findById(params.applicationId);
  if (!application) {
    throw new AppError(404, "Seller application not found");
  }

  if (application.status !== "pending") {
    throw new AppError(
      400,
      `Seller application has already been ${application.status}`
    );
  }

  const applicant = await User.findById(application.userId);
  if (!applicant) {
    throw new AppError(404, "Applicant user not found");
  }

  application.status = params.decision;
  application.reviewedBy = new Types.ObjectId(params.reviewerId);
  application.reviewedAt = new Date();
  await application.save();

  if (params.decision === "approved") {
    applicant.role = "seller";
    applicant.sellerStatus = "approved";
    applicant.businessName = application.businessName;
    applicant.businessDescription = application.businessDescription;
  } else {
    applicant.sellerStatus = "rejected";
  }
  await applicant.save();

  await createNotification({
    userId: applicant._id,
    type:
      params.decision === "approved"
        ? "seller_application_approved"
        : "seller_application_rejected",
    message:
      params.decision === "approved"
        ? `Congratulations! Your seller application for "${application.businessName}" has been approved.`
        : `Your seller application for "${application.businessName}" was rejected.${params.reason ? ` Reason: ${params.reason}` : ""}`,
  });

  await sendSellerApplicationDecisionEmail({
    to: applicant.email,
    name: applicant.name,
    businessName: application.businessName,
    status: params.decision,
    reason: params.reason,
  });

  return application;
}

export const approveSellerApplicationAdmin = catchAsync(
  async (req: Request, res: Response) => {
    const application = await processSellerApplicationDecision({
      applicationId: String(req.params.id),
      reviewerId: req.user!.id,
      decision: "approved",
    });

    sendResponse(res, 200, {
      message: "Seller application approved successfully",
      data: application,
    });
  }
);

export const rejectSellerApplicationAdmin = catchAsync(
  async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { reason?: string };
    const application = await processSellerApplicationDecision({
      applicationId: String(req.params.id),
      reviewerId: req.user!.id,
      decision: "rejected",
      reason: body.reason,
    });

    sendResponse(res, 200, {
      message: "Seller application rejected successfully",
      data: application,
    });
  }
);

export const reviewSellerApplicationAdmin = catchAsync(
  async (req: Request, res: Response) => {
    const { status, reason } = req.body as {
      status: "approved" | "rejected";
      reason?: string;
    };

    const application = await processSellerApplicationDecision({
      applicationId: String(req.params.id),
      reviewerId: req.user!.id,
      decision: status,
      reason,
    });

    sendResponse(res, 200, {
      message: `Seller application ${status} successfully`,
      data: application,
    });
  }
);
