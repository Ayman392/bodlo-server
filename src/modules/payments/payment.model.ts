import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export type PaymentRecordStatus = "pending" | "paid" | "failed" | "refunded";

export interface IPayment extends Document {
  orderId: Types.ObjectId;
  transactionId: string;
  amount: number;
  method: string;
  status: PaymentRecordStatus;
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
      trim: true,
    },
    status: {
      type: String,
      enum: ["pending", "paid", "failed", "refunded"],
      default: "pending",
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
