import { Schema, model, type InferSchemaType, type Types } from "mongoose";

const walletSchema = new Schema(
  {
    userId: { type: String, required: true, unique: true, index: true },
    discordUsername: { type: String, default: "" },
    pixKey: { type: String, default: "" },
    pixKeyType: { type: String, enum: ["cpf", "cnpj", "email", "phone", "random", ""], default: "" },
    consentGiven: { type: Boolean, default: false },
    consentAt: { type: Date, default: null },
    autoWithdraw: { type: Boolean, default: false },
    webhookUrl: { type: String, default: "" },
    webhookType: { type: String, enum: ["dm", "server", "both", ""], default: "" },
    notifyEnabled: { type: Boolean, default: false },
    balanceCents: { type: Number, default: 0 },
    pendingCents: { type: Number, default: 0 },
    totalReceivedCents: { type: Number, default: 0 },
    totalSentCents: { type: Number, default: 0 },
    createdAt: { type: Date, default: Date.now }
  },
  { timestamps: true, versionKey: false }
);

walletSchema.index({ autoWithdraw: 1, balanceCents: 1 });

export type WalletDoc = InferSchemaType<typeof walletSchema> & { _id: Types.ObjectId };
export const Wallet = model("Wallet", walletSchema);
