import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export type PaymentProvider = "sslcommerz" | "stripe";
export type PaymentRecordStatus =
  | "pending"
  | "paid"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "refunded";

export interface IPayment extends Document {
  orderId: Types.ObjectId;
  transactionId: string;
  amount: number;
  method: string;
  provider: PaymentProvider;
  status: PaymentRecordStatus;
  valId?: string;
  bankTranId?: string;
  cardType?: string;
  gatewayResponse?: Record<string, unknown>;
  createdAt: Date;
}

const paymentSchema = new Schema<IPayment>(
  {
    orderId: {
      type: Schema.Types.ObjectId,
      ref: "Order",
      required: true,
    },
    transactionId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    method: {
      type: String,
      required: true,
      default: "sslcommerz",
      trim: true,
    },
    provider: {
      type: String,
      enum: ["sslcommerz", "stripe"],
      default: "sslcommerz",
    },
    status: {
      type: String,
      enum: ["pending", "paid", "succeeded", "failed", "cancelled", "refunded"],
      default: "pending",
    },
    valId: {
      type: String,
      trim: true,
    },
    bankTranId: {
      type: String,
      trim: true,
    },
    cardType: {
      type: String,
      trim: true,
    },
    gatewayResponse: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: "payments",
  }
);

paymentSchema.index({ orderId: 1 });

export const Payment: Model<IPayment> =
  (mongoose.models.Payment as Model<IPayment>) ||
  mongoose.model<IPayment>("Payment", paymentSchema, "payments");
