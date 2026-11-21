import "server-only";
import { createHash } from "node:crypto";
import { serverEnv } from "@/lib/env";
import type { SlipProvider } from "./index";
import { slipok } from "./slipok";

const mock: SlipProvider = {
  name: "mock",
  async read(image, ctx) {
    const name = ctx.fileName.toLowerCase();
    if (name.includes("blur")) return { error: "mock: unreadable" };
    const hash = createHash("sha256").update(image).digest("hex").slice(0, 16).toUpperCase();
    return {
      transRef: `MOCK-${hash}`,
      amountSatang: name.includes("fail") ? ctx.expectedSatang - 100 : ctx.expectedSatang,
      receiverAccount: name.includes("wrong") ? "xxx-xxx-0000" : ctx.receiverAccount,
      transferredAt: name.includes("old") ? new Date(Date.now() - 86400_000) : new Date(),
    };
  },
};

export async function slipProviderReady() {
  try {
    const { SLIP_PROVIDER, SLIPOK_API_KEY, SLIPOK_BRANCH_ID } = serverEnv();
    if (SLIP_PROVIDER === "slipok") return Boolean(SLIPOK_API_KEY && SLIPOK_BRANCH_ID);
    return SLIP_PROVIDER === "manual" || slipProvider().name === "mock";
  } catch {
    return false;
  }
}

export function slipProviderMode() {
  return serverEnv().SLIP_PROVIDER;
}

export function slipProvider(): SlipProvider {
  const { SLIP_PROVIDER } = serverEnv();
  if (SLIP_PROVIDER === "mock") {
    if (process.env.NODE_ENV === "production") {
      throw new Error("mock slip provider is disabled in production");
    }
    return mock;
  }
  if (SLIP_PROVIDER === "slipok") return slipok;
  if (SLIP_PROVIDER === "manual") throw new Error("manual slip review does not use an automated provider");
  throw new Error(`unknown slip provider ${SLIP_PROVIDER}`);
}
