import type { ShopType } from "@/lib/auth";
import { richMenuConfig } from "@/lib/line/rich-menu";
import { MESSENGER_PAYLOADS } from "./cards";

export function messengerProfile(type: ShopType, shopUrl: string) {
  const url = new URL(shopUrl);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Messenger menu links must use HTTPS");
  return {
    get_started: { payload: MESSENGER_PAYLOADS.start },
    persistent_menu: [{
      locale: "default",
      composer_input_disabled: false,
      call_to_actions: richMenuConfig(type).buttons.map((button) => button.action.type === "booking"
        ? { type: "web_url", title: button.label, url: url.toString(), webview_height_ratio: "full" }
        : { type: "postback", title: button.label, payload: button.action.type === "contact" ? MESSENGER_PAYLOADS.contact : MESSENGER_PAYLOADS.services }),
    }],
  };
}
