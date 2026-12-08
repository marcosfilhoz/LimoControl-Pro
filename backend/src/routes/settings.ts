import { Router } from "express";
import { z } from "zod";
import { BackupError } from "../backup/format";
import { exportBackupText, importBackupSection } from "../backup/dataTransfer";
import { requireRole } from "../middleware/auth";
import { store } from "../store/store";

const router = Router();

const updateSchema = z.object({
  ownerCompanyId: z.string().nullable().optional(),
  logoDataUrl: z.string().nullable().optional(),
  useVerticalLogo: z.boolean().optional(),
  useLogoColor: z.boolean().optional(),
  enabledModules: z.array(z.string()).optional(),
  pdfCompany: z.string().nullable().optional(),
  pdfEmail: z.string().nullable().optional(),
  pdfPhone: z.string().nullable().optional(),
});

router.get("/", (_req, res) => {
  (async () => res.json(await store.settings.get()))().catch((err) => {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  });
});

router.put("/", (req, res) => {
  requireRole("dev")(req, res, () => {
  (async () => {
    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    if (parsed.data.ownerCompanyId) {
      const exists = await store.companies.exists(parsed.data.ownerCompanyId);
      if (!exists) return res.status(400).json({ error: "Company not found" });
    }
    const settings = await store.settings.update(parsed.data);
    return res.json(settings);
  })().catch((err) => {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  });
  });
});

router.get("/export", (req, res) => {
  requireRole("dev")(req, res, () => {
    (async () => {
      const text = await exportBackupText();
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.send(text);
    })().catch((err) => {
      console.error(err);
      res.status(500).json({ error: "Internal server error" });
    });
  });
});

router.post("/import", (req, res) => {
  requireRole("dev")(req, res, () => {
    (async () => {
      const section = typeof req.body?.section === "string" ? req.body.section : "";
      const records = Array.isArray(req.body?.records) ? req.body.records : null;
      if (!records) return res.status(400).json({ error: "Envie a seção e os registros para importar." });
      const imported = await importBackupSection(section, records);
      return res.json({ imported });
    })().catch((err) => {
      if (err instanceof BackupError) return res.status(err.status).json({ error: err.message });
      console.error(err);
      return res.status(500).json({ error: "Internal server error" });
    });
  });
});

export default router;
