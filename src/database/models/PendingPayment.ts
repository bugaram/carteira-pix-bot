import { Schema, model, type InferSchemaType, type Types } from "mongoose";

const pendingPaymentSchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    paymentId: { type: String, required: true, unique: true, index: true },
    status: { type: String, default: "pending", index: true },
    amountCents: { type: Number, default: 0 },
    feeCents: { type: Number, default: 0 },
    netCents: { type: Number, default: 0 },
    brCode: { type: String, default: "" },
    expiresAt: { type: Date, default: null, index: true },
    resolvedAt: { type: Date, default: null },
    nextCheckAt: { type: Date, default: null },
    discordChannelId: { type: String, default: "" },
    discordMessageId: { type: String, default: "" },
    createdAt: { type: Date, default: Date.now }
  },
  { timestamps: true, versionKey: false }
);

pendingPaymentSchema.index({ status: 1, createdAt: -1 });
pendingPaymentSchema.index({ status: 1, resolvedAt: 1 });
pendingPaymentSchema.index({ status: 1, nextCheckAt: 1 });

export type PendingPaymentDoc = InferSchemaType<typeof pendingPaymentSchema> & { _id: Types.ObjectId };
export const PendingPayment = model("PendingPayment", pendingPaymentSchema);
