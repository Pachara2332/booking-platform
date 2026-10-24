import "server-only";
import { createHash } from "node:crypto";
import { serverEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { SlipProvider } from "./index";
import { readEasySlip, verifyEasySlipSettings } from "./easyslip";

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

const easyslip: SlipProvider = {
  name: "easyslip",
  async read(image, ctx) {
    const result = await supabaseAdmin().rpc("slip_provider_settings", { p_shop: ctx.shopId });
    const settings = result.data as { token?: unknown; bankNumber?: unknown } | null;
    if (result.error || typeof settings?.token !== "string" || typeof settings.bankNumber !== "string") {
      return { error: "provider_unavailable" };
    }
    return readEasySlip(image, ctx.fileName, settings.token, settings.bankNumber, ctx.receiverAccount);
  },
};

export async function slipProviderReady(shopId: string) {
  try {
    const provider = slipProvider();
    if (provider.name === "mock") return true;
    const result = await supabaseAdmin().rpc("slip_provider_settings", { p_shop: shopId });
    const settings = result.data as { token?: unknown; bankNumber?: unknown } | null;
    return !result.error && typeof settings?.token === "string" && typeof settings.bankNumber === "string"
      && await verifyEasySlipSettings(settings.token, settings.bankNumber);
  } catch {
    return false;
  }
}

export function slipProvider(): SlipProvider {
  const { SLIP_PROVIDER } = serverEnv();
  if (SLIP_PROVIDER === "mock") {
    if (process.env.NODE_ENV === "production") {
      throw new Error("mock slip provider is disabled in production");
    }
    return mock;
  }
  if (SLIP_PROVIDER === "easyslip") return easyslip;
  throw new Error(`unknown slip provider ${SLIP_PROVIDER}`);
}
