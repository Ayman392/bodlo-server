import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export type SellerApplicationStatus = "pending" | "approved" | "rejected";

export interface ISellerApplication extends Document {
  userId: Types.ObjectId;
  businessName: string;
  businessDescription: string;
  nidOrDocument: string;
  phone?: string;
  address?: string;
  reason?: string;
  adminNote?: string;
  status: SellerApplicationStatus;
  reviewedBy?: Types.ObjectId;
  reviewedAt?: Date;
  createdAt: Date;
}

const sellerApplicationSchema = new Schema<ISellerApplication>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    businessName: {
      type: String,
      required: true,
      trim: true,
    },
    businessDescription: {
      type: String,
      required: true,
      trim: true,
    },
    nidOrDocument: {
      type: String,
      required: true,
      trim: true,
    },
    phone: {
      type: String,
      trim: true,
    },
    address: {
      type: String,
      trim: true,
    },
    reason: {
      type: String,
      trim: true,
    },
    adminNote: {
      type: String,
      trim: true,
    },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
    },
    reviewedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    reviewedAt: {
      type: Date,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: "sellerApplications",
  }
);

sellerApplicationSchema.index({ userId: 1, createdAt: -1 });
sellerApplicationSchema.index({ status: 1 });

export const SellerApplication: Model<ISellerApplication> =
  (mongoose.models.SellerApplication as Model<ISellerApplication>) ||
  mongoose.model<ISellerApplication>(
    "SellerApplication",
    sellerApplicationSchema,
    "sellerApplications"
  );
