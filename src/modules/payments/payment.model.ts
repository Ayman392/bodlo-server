import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export type PaymentProvider = "sslcommerz" | "stripe";
export type PaymentRecordStatus =
  | "pending"
  | "paid"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "refund_required"
  | "refunded";

export interface IPayment extends Document {
  orderId: Types.ObjectId;
  buyerId?: Types.ObjectId;
  sellerId?: Types.ObjectId;
  transactionId: string;
  receiptNumber?: string;
  amount: number;
  currency: string;
  method: string;
  provider: PaymentProvider;
  status: PaymentRecordStatus;
  refundReason?: string;
  valId?: string;
  bankTranId?: string;
  cardType?: string;
  paidAt?: Date;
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
    buyerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    sellerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    transactionId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    receiptNumber: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    currency: {
      type: String,
      default: "BDT",
      trim: true,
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
      enum: [
        "pending",
        "paid",
        "succeeded",
        "failed",
        "cancelled",
        "refund_required",
        "refunded",
      ],
      default: "pending",
    },
    refundReason: {
      type: String,
      trim: true,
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
    paidAt: {
      type: Date,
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
