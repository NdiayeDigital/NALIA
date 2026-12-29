import { afterEach, describe, expect, it, vi } from "vitest";
import * as webpush from "web-push";
import { ensurePushConfigured, resetPushConfigForTest } from "./_core/push";

vi.mock("web-push", () => ({
  setVapidDetails: vi.fn(),
  sendNotification: vi.fn(),
}));

describe("ensurePushConfigured", () => {
  const originalPublic = process.env.VAPID_PUBLIC_KEY;
  const originalPrivate = process.env.VAPID_PRIVATE_KEY;
  const originalSubject = process.env.VAPID_SUBJECT;

  afterEach(() => {
    resetPushConfigForTest();
    vi.clearAllMocks();
    if (originalPublic === undefined) delete process.env.VAPID_PUBLIC_KEY;
    else process.env.VAPID_PUBLIC_KEY = originalPublic;
    if (originalPrivate === undefined) delete process.env.VAPID_PRIVATE_KEY;
    else process.env.VAPID_PRIVATE_KEY = originalPrivate;
    if (originalSubject === undefined) delete process.env.VAPID_SUBJECT;
    else process.env.VAPID_SUBJECT = originalSubject;
  });

  it("retourne false quand les clés VAPID sont absentes", () => {
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    expect(ensurePushConfigured()).toBe(false);
    expect(webpush.setVapidDetails).not.toHaveBeenCalled();
  });

  it("reste à true après le premier appel sans reconfigurer inutilement", () => {
    process.env.VAPID_PUBLIC_KEY = "test-public-key";
    process.env.VAPID_PRIVATE_KEY = "test-private-key";
    process.env.VAPID_SUBJECT = "mailto:test@nalia.sn";

    expect(ensurePushConfigured()).toBe(true);
    expect(ensurePushConfigured()).toBe(true);
    expect(ensurePushConfigured()).toBe(true);
    expect(webpush.setVapidDetails).toHaveBeenCalledTimes(1);
    expect(webpush.setVapidDetails).toHaveBeenCalledWith(
      "mailto:test@nalia.sn",
      "test-public-key",
      "test-private-key",
    );
  });
});
