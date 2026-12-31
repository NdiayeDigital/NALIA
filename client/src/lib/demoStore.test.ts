import { describe, expect, it } from "vitest";
import { clientLimitForPlan, formatClientLimit, managerLimitForPlan, PLAN_DETAILS } from "./demoStore";

describe("capacités et tarifs des offres NALIA", () => {
  it("reprend les quotas de clients (10 / 100 / illimités)", () => {
    expect(clientLimitForPlan("free")).toBe(10);
    expect(clientLimitForPlan("monthly")).toBe(100);
    expect(clientLimitForPlan("annual")).toBeNull();
    expect(formatClientLimit("annual")).toBe("Clients illimités");
  });

  it("applique les tarifs 0 / 4 900 / 39 900 FCFA et les plafonds de gérants (2 / 5 / 10)", () => {
    expect(PLAN_DETAILS.free.price).toBe(0);
    expect(PLAN_DETAILS.monthly.price).toBe(4900);
    expect(PLAN_DETAILS.annual.price).toBe(39900);
    expect(managerLimitForPlan("free")).toBe(2);
    expect(managerLimitForPlan("monthly")).toBe(5);
    expect(managerLimitForPlan("annual")).toBe(10);
  });

  it("met en avant uniquement les forfaits payants dans la vitrine", () => {
    expect(PLAN_DETAILS.free.featured).toBe(false);
    expect(PLAN_DETAILS.monthly.featured).toBe(true);
    expect(PLAN_DETAILS.annual.featured).toBe(true);
  });
});
