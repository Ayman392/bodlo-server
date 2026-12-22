import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export type ListingCondition = "new" | "like-new" | "used" | "refurbished";
export type ListingStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "sold"
  | "active";

export interface IListing extends Document {
  title: string;
  description: string;
  images: string[];
  price: number;
  categoryId: Types.ObjectId;
  condition: ListingCondition;
  location: string;
  sellerId: Types.ObjectId;
  status: ListingStatus;
  isFeatured: boolean;
  isNegotiable: boolean;
  specifications: Map<string, string>;
  views: number;
  createdAt: Date;
  updatedAt: Date;
}

const listingSchema = new Schema<IListing>(
  {
    title: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
    },
    images: {
      type: [String],
      default: [],
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: "Category",
      required: true,
    },
    condition: {
      type: String,
      enum: ["new", "like-new", "used", "refurbished"],
      required: true,
    },
    location: {
      type: String,
      required: true,
      trim: true,
    },
    sellerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected", "sold", "active"],
      default: "pending",
    },
    isFeatured: {
      type: Boolean,
      default: false,
    },
    isNegotiable: {
      type: Boolean,
      default: false,
    },
    specifications: {
      type: Map,
      of: String,
      default: {},
    },
    views: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
    collection: "listings",
  }
);

listingSchema.index({ categoryId: 1, status: 1 });
listingSchema.index({ sellerId: 1, status: 1 });
listingSchema.index({ price: 1 });
listingSchema.index({ title: "text", description: "text", location: "text" });

export const Listing: Model<IListing> =
  (mongoose.models.Listing as Model<IListing>) ||
  mongoose.model<IListing>("Listing", listingSchema, "listings");
