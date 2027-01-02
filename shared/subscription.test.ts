import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computePlanExpiresAt,
  computeSubscriptionState,
  TRIAL_DURATION_DAYS,
} from "./subscription.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

describe("computeSubscriptionState", () => {
  it("keeps a free salon active during the 30-day trial and allows admin upgrade", () => {
    const createdAt = new Date("2027-01-01T10:00:00.000Z");
    const now = new Date(createdAt.getTime() + 5 * DAY_MS);
    const state = computeSubscriptionState({ plan: "free", createdAt, now });

    assert.equal(state.trialActive, true);
    assert.equal(state.trialDaysRemaining, TRIAL_DURATION_DAYS - 5);
    assert.equal(state.subscriptionExpired, false);
    assert.equal(state.canAcceptBookings, true);
    assert.equal(state.canAdminChangePlan, true);
  });

  it("expires a free salon after 30 days and blocks bookings while allowing admin activation", () => {
    const createdAt = new Date("2027-01-01T10:00:00.000Z");
    const now = new Date(createdAt.getTime() + 31 * DAY_MS);
    const state = computeSubscriptionState({ plan: "free", createdAt, now });

    assert.equal(state.trialActive, false);
    assert.equal(state.trialDaysRemaining, 0);
    assert.equal(state.subscriptionExpired, true);
    assert.equal(state.canAcceptBookings, false);
    assert.equal(state.canAdminChangePlan, true);
  });

  it("locks admin plan changes while a monthly pack is still active", () => {
    const activatedAt = new Date("2027-01-01T10:00:00.000Z");
    const expiresAt = computePlanExpiresAt("monthly", activatedAt);
    const now = new Date(activatedAt.getTime() + 10 * DAY_MS);
    const state = computeSubscriptionState({
      plan: "monthly",
      createdAt: activatedAt,
      subscriptionExpiresAt: expiresAt,
      now,
    });

    assert.equal(state.subscriptionActive, true);
    assert.equal(state.subscriptionExpired, false);
    assert.equal(state.canAcceptBookings, true);
    assert.equal(state.canAdminChangePlan, false);
    assert.equal(state.daysRemaining, 20);
  });

  it("unlocks admin plan changes and blocks bookings once a monthly pack expires", () => {
    const activatedAt = new Date("2027-01-01T10:00:00.000Z");
    const expiresAt = computePlanExpiresAt("monthly", activatedAt);
    const now = new Date(activatedAt.getTime() + 30 * DAY_MS + 1000);
    const state = computeSubscriptionState({
      plan: "monthly",
      createdAt: activatedAt,
      subscriptionExpiresAt: expiresAt,
      now,
    });

    assert.equal(state.subscriptionActive, false);
    assert.equal(state.subscriptionExpired, true);
    assert.equal(state.canAcceptBookings, false);
    assert.equal(state.canAdminChangePlan, true);
  });

  it("locks admin plan changes while an annual pack is active and unlocks after 365 days", () => {
    const activatedAt = new Date("2027-01-01T00:00:00.000Z");
    const expiresAt = computePlanExpiresAt("annual", activatedAt);
    const midYear = new Date(activatedAt.getTime() + 180 * DAY_MS);
    const activeState = computeSubscriptionState({
      plan: "annual",
      createdAt: activatedAt,
      subscriptionExpiresAt: expiresAt,
      now: midYear,
    });
    assert.equal(activeState.canAdminChangePlan, false);
    assert.equal(activeState.canAcceptBookings, true);

    const afterYear = new Date(activatedAt.getTime() + 366 * DAY_MS);
    const expiredState = computeSubscriptionState({
      plan: "annual",
      createdAt: activatedAt,
      subscriptionExpiresAt: expiresAt,
      now: afterYear,
    });
    assert.equal(expiredState.canAdminChangePlan, true);
    assert.equal(expiredState.subscriptionExpired, true);
    assert.equal(expiredState.canAcceptBookings, false);
  });

  it("uses createdAt + plan duration as fallback when subscriptionExpiresAt is missing on legacy rows", () => {
    const createdAt = new Date("2027-01-01T00:00:00.000Z");
    const activeNow = new Date(createdAt.getTime() + 12 * DAY_MS);
    const state = computeSubscriptionState({
      plan: "monthly",
      createdAt,
      subscriptionExpiresAt: null,
      now: activeNow,
    });
    assert.equal(state.subscriptionActive, true);
    assert.equal(state.canAdminChangePlan, false);
    assert.equal(state.subscriptionExpiresAt, "2027-01-31T00:00:00.000Z");
  });
});
