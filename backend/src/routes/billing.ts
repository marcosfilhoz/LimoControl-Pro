import { Router } from "express";
import { z } from "zod";
import { calculateSubscriptionStatus } from "../billing/subscription";
import { AuthedRequest, requireRole } from "../middleware/auth";
import { store } from "../store/store";

const router = Router();
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const updateSchema = z.object({
  enabled: z.boolean().optional(),
  dueDate: dateOnly.nullable().optional(),
  warningDays: z.number().int().min(0).max(365).optional(),
  graceDays: z.number().int().min(0).max(365).optional(),
  monthlyAmount: z.number().min(0).nullable().optional(),
  supportMessage: z.string().max(1000).nullable().optional(),
});

const paymentSchema = z.object({
  paidAt: z.string().datetime(),
  amount: z.number().min(0).nullable().optional(),
  newDueDate: dateOnly,
  notes: z.string().max(1000).nullable().optional(),
});

router.get("/status", (_req, res) => {
  (async () => res.json(calculateSubscriptionStatus(await store.subscription.get())))().catch((err) => {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  });
});

router.use(requireRole("dev"));

router.get("/config", (_req, res) => {
  (async () => res.json(await store.subscription.get()))().catch((err) => {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  });
});

router.put("/config", (req, res) => {
  (async () => {
    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    return res.json(await store.subscription.update(parsed.data));
  })().catch((err) => {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  });
});

router.get("/payments", (_req, res) => {
  (async () => res.json(await store.subscription.listPayments()))().catch((err) => {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  });
});

router.post("/payments", (req: AuthedRequest, res) => {
  (async () => {
    const parsed = paymentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    return res.status(201).json(
      await store.subscription.recordPayment({
        ...parsed.data,
        recordedByUserId: req.auth!.userId,
      }),
    );
  })().catch((err) => {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  });
});

export default router;
