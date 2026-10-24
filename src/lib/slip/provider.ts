import "server-only";
import { createHash } from "node:crypto";
import { serverEnv } from "@/lib/env";
import type { SlipProvider } from "./index";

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

export function slipProvider(): SlipProvider {
  const { SLIP_PROVIDER } = serverEnv();
  if (SLIP_PROVIDER === "mock") {
    if (process.env.NODE_ENV === "production" && process.env.ALLOW_MOCK_SLIPS !== "true") {
      throw new Error("mock slip provider is disabled in production");
    }
    return mock;
  }
  throw new Error(`unknown slip provider ${SLIP_PROVIDER}`);
}
