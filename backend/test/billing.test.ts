import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import request from "supertest";
import { addDays, calculateSubscriptionStatus } from "../src/billing/subscription";
import { createApp } from "../src/app";
import { env } from "../src/config/env";
import {
  subscriptionPayments,
  subscriptionSettings,
  users,
} from "../src/store/memory";
import type { SubscriptionSettings } from "../src/store/types";

const app = createApp();

function baseSettings(overrides: Partial<SubscriptionSettings> = {}): SubscriptionSettings {
  return {
    id: "main",
    enabled: true,
    dueDate: "2026-09-24",
    warningDays: 5,
    graceDays: 3,
    monthlyAmount: 100,
    supportMessage: "Contact support",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("subscription status calculation", () => {
  it("does not block when billing is disabled", () => {
    const status = calculateSubscriptionStatus(
      baseSettings({ enabled: false }),
      new Date("2026-10-10T12:00:00Z"),
    );
    expect(status.state).toBe("active");
    expect(status.blocked).toBe(false);
  });

  it("warns on the due date", () => {
    const status = calculateSubscriptionStatus(baseSettings(), new Date("2026-09-24T23:59:00Z"));
    expect(status.state).toBe("due_soon");
    expect(status.daysUntilDue).toBe(0);
  });

  it("allows the last grace day and blocks on the next day", () => {
    const lastGraceDay = calculateSubscriptionStatus(baseSettings(), new Date("2026-09-27T12:00:00Z"));
    const firstBlockedDay = calculateSubscriptionStatus(baseSettings(), new Date("2026-09-28T00:00:00Z"));
    expect(lastGraceDay.state).toBe("overdue_grace");
    expect(lastGraceDay.blocked).toBe(false);
    expect(firstBlockedDay.state).toBe("blocked");
    expect(firstBlockedDay.blocked).toBe(true);
  });
});

describe("billing routes and access enforcement", () => {
  beforeAll(() => {
    if (!users.some((user) => user.email === "dev@limo.local")) {
      users.push({
        id: "u_dev_billing_test",
        name: "Developer",
        email: "dev@limo.local",
        passwordHash: bcrypt.hashSync("developer", 8),
        role: "dev",
        createdAt: new Date().toISOString(),
      });
    }
  });

  beforeEach(() => {
    Object.assign(subscriptionSettings, baseSettings({ enabled: false, dueDate: null }));
    subscriptionPayments.splice(0);
  });

  async function login(email: string, password: string) {
    const response = await request(app).post("/auth/login").send({ email, password });
    expect(response.status).toBe(200);
    return response.body.token as string;
  }

  it("allows normal access while billing is disabled", async () => {
    const token = await login("admin@limo.local", "admin");
    const response = await request(app).get("/dashboard").set("Authorization", `Bearer ${token}`);
    expect(response.status).toBe(200);
  });

  it("blocks non-DEV APIs but keeps billing status available", async () => {
    const token = await login("admin@limo.local", "admin");
    Object.assign(subscriptionSettings, {
      enabled: true,
      dueDate: addDays(new Date().toISOString().slice(0, 10), -10),
      graceDays: 3,
    });

    const dashboard = await request(app).get("/dashboard").set("Authorization", `Bearer ${token}`);
    const status = await request(app).get("/billing/status").set("Authorization", `Bearer ${token}`);

    expect(dashboard.status).toBe(402);
    expect(dashboard.body.code).toBe("SUBSCRIPTION_BLOCKED");
    expect(status.status).toBe(200);
    expect(status.body.blocked).toBe(true);
  });

  it("uses the current database role instead of a stale DEV role from the token", async () => {
    Object.assign(subscriptionSettings, {
      enabled: true,
      dueDate: addDays(new Date().toISOString().slice(0, 10), -10),
      graceDays: 3,
    });
    const staleDevToken = jwt.sign({ sub: "u_admin", role: "dev" }, env.jwtSecret, { expiresIn: "8h" });

    const response = await request(app)
      .post("/drivers")
      .set("Authorization", `Bearer ${staleDevToken}`)
      .send({ name: "Blocked write" });

    expect(response.status).toBe(402);
    expect(response.body.code).toBe("SUBSCRIPTION_BLOCKED");
  });

  it("never blocks DEV and restricts payment confirmation to DEV", async () => {
    const adminToken = await login("admin@limo.local", "admin");
    const devToken = await login("dev@limo.local", "developer");
    const payment = {
      paidAt: new Date().toISOString(),
      amount: 100,
      newDueDate: addDays(new Date().toISOString().slice(0, 10), 30),
      notes: "Paid manually",
    };

    const forbidden = await request(app)
      .post("/billing/payments")
      .set("Authorization", `Bearer ${adminToken}`)
      .send(payment);
    expect(forbidden.status).toBe(403);

    Object.assign(subscriptionSettings, {
      enabled: true,
      dueDate: addDays(new Date().toISOString().slice(0, 10), -10),
      graceDays: 3,
    });
    const devDashboard = await request(app).get("/dashboard").set("Authorization", `Bearer ${devToken}`);
    const confirmed = await request(app)
      .post("/billing/payments")
      .set("Authorization", `Bearer ${devToken}`)
      .send(payment);

    expect(devDashboard.status).toBe(200);
    expect(confirmed.status).toBe(201);
    expect(confirmed.body.settings.dueDate).toBe(payment.newDueDate);
    expect(subscriptionPayments).toHaveLength(1);
  });
});
