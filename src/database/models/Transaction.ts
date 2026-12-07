import { Schema, model, type InferSchemaType, type Types } from "mongoose";

export type TransactionKind = "payment" | "withdrawal" | "deposit";

const transactionSchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    kind: { type: String, enum: ["payment", "withdrawal", "deposit"], required: true, index: true },
    refId: { type: String, default: "", index: true },
    operationId: { type: String, default: undefined },
    status: { type: String, default: "pending", index: true },
    amountCents: { type: Number, required: true },
    netCents: { type: Number, default: 0 },
    feeCents: { type: Number, default: 0 },
    description: { type: String, default: "" },
    pixKey: { type: String, default: "" },
    pixKeyType: { type: String, default: "" },
    raw: { type: Schema.Types.Mixed, default: null }
  },
  { timestamps: true, versionKey: false }
);

transactionSchema.index({ userId: 1, createdAt: -1 });
transactionSchema.index({ operationId: 1 }, { unique: true, sparse: true });
transactionSchema.index({ kind: 1, status: 1, createdAt: -1 });

export type TransactionDoc = InferSchemaType<typeof transactionSchema> & { _id: Types.ObjectId };
export const Transaction = model("Transaction", transactionSchema);
