import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { calculateSubscriptionStatus } from "../billing/subscription";
import { env } from "../config/env";
import { store } from "../store/store";

export type AuthedRequest = Request & {
  auth?: { userId: string; role: string };
};

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.header("authorization") || "";
  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) {
    return res.status(401).json({ error: "Missing Bearer token" });
  }
  let payload: { sub?: string };
  try {
    payload = jwt.verify(token, env.jwtSecret) as { sub?: string };
    if (!payload?.sub) {
      return res.status(401).json({ error: "Invalid token" });
    }
  } catch {
    return res.status(401).json({ error: "Invalid token" });
  }

  return store.users
    .findById(payload.sub)
    .then((user) => {
      if (!user) return res.status(401).json({ error: "User not found" });
      req.auth = { userId: user.id, role: user.role };
      return next();
    })
    .catch((err) => {
      console.error("User authentication lookup failed:", err);
      return res.status(500).json({ error: "Internal server error" });
    });
}

export function requireRole(role: string | string[]) {
  const allowed = Array.isArray(role) ? role : [role];
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.auth) return res.status(401).json({ error: "Unauthorized" });
    if (!allowed.includes(req.auth.role)) return res.status(403).json({ error: "Forbidden" });
    return next();
  };
}

export function requireActiveSubscription(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.auth) return res.status(401).json({ error: "Unauthorized" });
  if (req.auth.role === "dev" || (req.method === "GET" && req.path === "/billing/status")) {
    return next();
  }

  return store.subscription
    .get()
    .then((settings) => {
      const status = calculateSubscriptionStatus(settings);
      if (!status.blocked) return next();
      return res.status(402).json({
        error: "Subscription payment overdue",
        code: "SUBSCRIPTION_BLOCKED",
        subscription: status,
      });
    })
    .catch((err) => {
      console.error("Subscription check failed:", err);
      return res.status(500).json({ error: "Internal server error" });
    });
}



