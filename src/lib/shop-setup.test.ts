import { describe, expect, it } from "vitest";
import { getShopSetupReadiness } from "./shop-setup";

describe("shop setup readiness", () => {
  it("requires shop contact, opening hours, an active service, staff, and a valid service assignment", () => {
    const result = getShopSetupReadiness({
      hasShopContact: true,
      openingDayCount: 7,
      activeServiceIds: ["service-1", "service-2"],
      activeStaffIds: ["staff-1"],
      assignments: [{ serviceId: "service-1", staffId: "staff-1" }],
    });

    expect(result).toEqual({
      hasShopContact: true,
      hasOpeningHours: true,
      hasActiveServices: true,
      hasActiveStaff: true,
      servicesAssigned: false,
      ready: false,
      unassignedServiceCount: 1,
    });
  });

  it("ignores inactive staff links and counts ready only when every active service has an active provider", () => {
    const result = getShopSetupReadiness({
      hasShopContact: true,
      openingDayCount: 5,
      activeServiceIds: ["service-1"],
      activeStaffIds: ["staff-1"],
      assignments: [
        { serviceId: "service-1", staffId: "staff-2" },
        { serviceId: "service-1", staffId: "inactive-service" },
      ],
    });

    expect(result.servicesAssigned).toBe(false);
    expect(result.ready).toBe(false);
    expect(result.unassignedServiceCount).toBe(1);
  });

  it("is ready when every active service has an active staff member", () => {
    const result = getShopSetupReadiness({
      hasShopContact: true,
      openingDayCount: 5,
      activeServiceIds: ["service-1", "service-2"],
      activeStaffIds: ["staff-1", "staff-2"],
      assignments: [
        { serviceId: "service-1", staffId: "staff-1" },
        { serviceId: "service-2", staffId: "staff-2" },
      ],
    });

    expect(result.ready).toBe(true);
    expect(result.unassignedServiceCount).toBe(0);
  });

  it("requires at least one shop contact detail before sharing a booking link", () => {
    const result = getShopSetupReadiness({
      hasShopContact: false,
      openingDayCount: 5,
      activeServiceIds: ["service-1"],
      activeStaffIds: ["staff-1"],
      assignments: [{ serviceId: "service-1", staffId: "staff-1" }],
    });

    expect(result.hasShopContact).toBe(false);
    expect(result.ready).toBe(false);
  });
});
