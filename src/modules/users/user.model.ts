import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export type UserRole = "admin" | "user" | "seller";
export type SellerStatus = "none" | "pending" | "approved" | "rejected";

export interface IUser extends Document {
  name: string;
  email: string;
  emailVerified?: boolean;
  password?: string;
  image?: string;
  profileImage?: string;
  phone?: string;
  address?: string;
  location?: string;
  role: UserRole;
  sellerStatus?: SellerStatus;
  businessName?: string;
  businessDescription?: string;
  isVerified: boolean;
  isBanned: boolean;
  wishlist: Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    emailVerified: {
      type: Boolean,
      default: false,
    },
    password: {
      type: String,
      select: false,
    },
    image: {
      type: String,
      default: "",
    },
    profileImage: {
      type: String,
      default: "",
    },
    phone: {
      type: String,
      default: "",
      trim: true,
    },
    address: {
      type: String,
      default: "",
      trim: true,
    },
    location: {
      type: String,
      default: "",
      trim: true,
    },
    role: {
      type: String,
      enum: ["admin", "user", "seller"],
      default: "user",
    },
    sellerStatus: {
      type: String,
      enum: ["none", "pending", "approved", "rejected"],
      default: "none",
    },
    businessName: {
      type: String,
      trim: true,
    },
    businessDescription: {
      type: String,
      trim: true,
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    isBanned: {
      type: Boolean,
      default: false,
    },
    wishlist: [
      {
        type: Schema.Types.ObjectId,
        ref: "Listing",
      },
    ],
  },
  {
    timestamps: true,
    collection: "users",
  }
);

userSchema.index({ role: 1, sellerStatus: 1 });

export const User: Model<IUser> =
  (mongoose.models.User as Model<IUser>) ||
  mongoose.model<IUser>("User", userSchema, "users");
