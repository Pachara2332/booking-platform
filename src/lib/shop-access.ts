export type ShopMemberRole = "owner" | "staff" | "kitchen";
export type ShopAccessRole = ShopMemberRole | "platform_admin";

export function resolveShopAccessRole(memberRole: ShopMemberRole | null, isPlatformAdmin: boolean): ShopAccessRole | null {
  return isPlatformAdmin ? "platform_admin" : memberRole;
}

export function canManageShop(role: ShopAccessRole): boolean {
  return role === "owner" || role === "platform_admin";
}

export function canAccessShopSetup(role: ShopAccessRole): boolean {
  return canManageShop(role);
}
