import { describe, expect, it } from "vitest";
import { groupServicesByCategory } from "./service-categories";

describe("service categories", () => {
  it("groups services by category and puts uncategorized services in general", () => {
    const groups = groupServicesByCategory([
      { id: "1", category: "ตัดผม" },
      { id: "2", category: null },
      { id: "3", category: "ตัดผม" },
      { id: "4", category: " ทำสี " },
    ]);

    expect(groups).toEqual([
      { category: "ตัดผม", services: [{ id: "1", category: "ตัดผม" }, { id: "3", category: "ตัดผม" }] },
      { category: "ทั่วไป", services: [{ id: "2", category: null }] },
      { category: "ทำสี", services: [{ id: "4", category: " ทำสี " }] },
    ]);
  });
});
