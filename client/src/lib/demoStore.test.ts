import { describe, expect, it } from "vitest";
import { clientLimitForPlan, managerLimitForPlan, PLAN_DETAILS } from "./demoStore";

describe("capacités affichées des offres NALIA", () => {
  it("reprend les quotas de clients décrits dans le modèle économique", () => {
    expect(clientLimitForPlan("free")).toBe(10);
    expect(clientLimitForPlan("monthly")).toBe(100);
    expect(clientLimitForPlan("annual")).toBe(100);
  });

  it("compte les gestionnaires selon la valeur de présentation de chaque offre", () => {
    expect(managerLimitForPlan("free")).toBe(2);
    expect(managerLimitForPlan("monthly")).toBe(5);
    expect(managerLimitForPlan("annual")).toBe(5);
  });

  it("met en avant uniquement les forfaits payants dans la vitrine", () => {
    expect(PLAN_DETAILS.free.featured).toBe(false);
    expect(PLAN_DETAILS.monthly.featured).toBe(true);
    expect(PLAN_DETAILS.annual.featured).toBe(true);
  });
});
