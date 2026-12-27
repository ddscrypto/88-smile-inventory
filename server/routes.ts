import type { Express, Response } from "express";
import type { Server } from "http";
import { storage, backup } from "./storage";
import { insertStaffSchema, type Implant } from "@shared/schema";
import { z } from "zod";
import { adminOnly, isAdmin, setupAuth, type AuthedRequest } from "./auth";
import * as stock from "./stock";

const editable = z.object({
  brand: z.string(), productName: z.string(), lotNumber: z.string(), refNumber: z.string(), size: z.string(), diameter: z.string(), length: z.string(),
  expirationDate: z.string(), supplier: z.string(), cost: z.string(), location: z.string(), notes: z.string(),
}).partial();

const addSchema = z.object({
  code: z.string().max(400).default(""), qty: z.number().int().min(1).max(50).default(1),
  product: z.object({ brand: z.string(), name: z.string().min(1), ref: z.string(), size: z.string(), diameter: z.string(), length: z.string() }).partial(),
  lot: z.string().default(""), expiration: z.string().default(""), supplier: z.string().default(""), cost: z.string().default(""),
  location: z.enum(["Storage", "Lab Wall"]), notes: z.string().default(""),
});

export async function registerRoutes(httpServer: Server, app: Express): Promise<Server> {
  setupAuth(app);

  // Boxes checked out for 48h move to usage history; one database copy a day
  const upkeep = () => { try { stock.purgeUsed(); backup(); } catch (e) { console.error("upkeep", e); } };
  upkeep();
  setInterval(upkeep, 30 * 60e3).unref();

  const who = (req: AuthedRequest) => req.staff!.name;
  const one = (id: number, req: AuthedRequest) => { const i = stock.items().find(x => x.id === id); return i && stock.publicItem(i, isAdmin(req)); };
  const attempt = async (res: Response, fn: () => any) => { try { res.json((await fn()) ?? { ok: true }); } catch (e: any) { res.status(400).json({ error: e.message }); } };

  // --- Catalog ---
  app.get("/api/catalog", (_req, res) => { res.json(storage.getCatalog()); });

  // --- Staff ---
  app.get("/api/staff", (_req, res) => {
    const staff = storage.getStaff();
    res.json(staff);
  });

  app.post("/api/staff", adminOnly, (req, res) => {
    const parsed = insertStaffSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
    const staff = storage.createStaff(parsed.data);
    res.json(staff);
  });

  app.patch("/api/staff/:id", adminOnly, (req, res) => {
    const id = Number(req.params.id);
    const { name, role } = req.body;
    const existing = storage.getStaffById(id);
    if (!existing) return res.status(404).json({ error: "Not found" });
    if (existing.role === "dentist" && role !== "dentist" && storage.getStaff().filter(x => x.role === "dentist").length < 2) return res.status(400).json({ error: "The app needs at least one admin" });
    const updated = storage.updateStaff(id, { name, role });
    res.json(updated);
  });

  app.delete("/api/staff/:id", adminOnly, (req, res) => {
    const s = storage.getStaffById(Number(req.params.id));
    if (s?.role === "dentist" && storage.getStaff().filter(x => x.role === "dentist").length < 2) return res.status(400).json({ error: "The app needs at least one admin" });
    storage.deleteStaff(Number(req.params.id));
    res.json({ ok: true });
  });

  // --- Items ---
  app.get("/api/implants", (req: AuthedRequest, res) => { res.json(stock.items().map(i => stock.publicItem(i, isAdmin(req)))); });
  app.get("/api/implants/:id", (req, res) => {
    const item = one(Number(req.params.id), req);
    item ? res.json(item) : res.status(404).json({ error: "Not found" });
  });

  app.post("/api/scan", (req, res) => attempt(res, async () => {
    const code = String(req.body?.code || "").trim().slice(0, 400);
    if (!code) throw new Error("Nothing scanned");
    const r = await stock.resolve(code), admin = isAdmin(req);
    return { ...r, matches: r.matches.map(i => stock.publicItem(i, admin)), useFirst: r.useFirst && stock.publicItem(r.useFirst, admin) };
  }));

  app.post("/api/implants/add", (req, res) => attempt(res, () => {
    const p = addSchema.parse(req.body);
    const made = stock.addBoxes({ ...p, cost: isAdmin(req) ? p.cost : "", staff: who(req) });
    return { added: made.length, id: made[0].id };
  }));

  app.patch("/api/implants/:id", (req, res) => attempt(res, () => {
    const id = Number(req.params.id), before = storage.getImplantById(id);
    if (!before) throw new Error("Not found");
    const data = editable.parse(req.body);
    if (!isAdmin(req)) delete data.cost;
    const changed = (Object.keys(data) as (keyof typeof data)[]).filter(k => data[k] !== before[k]);
    if (changed.length) {
      if ((changed.includes("diameter") || changed.includes("length")) && !changed.includes("size") && /^Ø/.test(before.size)) data.size = `Ø${data.diameter ?? before.diameter}×${data.length ?? before.length}mm`;
      storage.updateImplant(id, data);
      stock.log(id, "updated", who(req), changed.map(k => k === "cost" ? "cost changed" : `${k}: ${before[k] || "none"} → ${data[k] || "none"}`).join("; "));
    }
    return one(id, req);
  }));

  app.delete("/api/implants/:id", adminOnly, (req, res) => attempt(res, () => {
    const i = storage.getImplantById(Number(req.params.id));
    if (!i) throw new Error("Not found");
    stock.archive(i, "deleted", who(req));
    stock.log(i.id, "deleted", who(req), `Removed: ${i.brand} ${i.productName} ${i.size}`);
    storage.deleteImplant(i.id);
  }));

  // --- Check out / in / surgical discard ---
  const move = (path: string, from: Implant["status"][], to: string, action: string, note = "") =>
    app.post(`/api/implants/:id/${path}`, (req, res) => attempt(res, () => {
      const id = Number(req.params.id), i = storage.getImplantById(id);
      if (!i) throw new Error("Not found");
      if (!from.includes(i.status)) throw new Error(`Already ${i.status === "out" ? "checked out" : i.status === "in" ? "in stock" : "discarded"}`);
      storage.updateImplant(id, { status: to, lastActionAt: new Date().toISOString() });
      stock.log(id, action, who(req), note);
      return one(id, req);
    }));
  move("checkout", ["in"], "out", "checked_out");
  move("checkin", ["out", "trashed"], "in", "checked_in");
  move("trash", ["out"], "trashed", "trashed", "Discarded during surgery");

  // --- Barcode check ---
  app.post("/api/barcode-check/fix", adminOnly, (req, res) => attempt(res, () => ({ fixed: stock.fixFromBarcode(Array.isArray(req.body?.ids) ? req.body.ids.map(Number) : null, who(req)) })));
  app.post("/api/barcode-check/keep/:id", adminOnly, (req, res) => attempt(res, () => stock.keepStored(Number(req.params.id), who(req))));

  // --- Stock levels ---
  app.get("/api/levels", (_req, res) => { res.json({ levels: stock.levels(), chart: stock.sizeChart() }); });
  app.put("/api/levels", adminOnly, (req, res) => attempt(res, () => {
    const { key, target } = z.object({ key: z.string().includes("|").max(200), target: z.number().int().min(0).max(99).nullable() }).parse(req.body);
    stock.setTarget(key, target);
  }));

  // --- Physical counts ---
  app.get("/api/counts", (_req, res) => { res.json(stock.listCounts()); });
  app.post("/api/counts", (req, res) => attempt(res, () => ({ id: stock.startCount(z.enum(["Storage", "Lab Wall"]).parse(req.body?.location), who(req)) })));
  app.get("/api/counts/:id", (req, res) => { const c = stock.countDetail(Number(req.params.id)); c ? res.json(c) : res.status(404).json({ error: "Not found" }); });
  app.post("/api/counts/:id/scan", (req, res) => attempt(res, () => stock.countScan(Number(req.params.id), { code: String(req.body?.code || "").slice(0, 400), itemId: Number(req.body?.itemId) || undefined }, who(req))));
  app.patch("/api/counts/:id/scans/:scanId", (req, res) => attempt(res, () => stock.setScanQty(Number(req.params.id), Number(req.params.scanId), z.number().int().min(0).max(200).parse(req.body?.qty))));
  app.post("/api/counts/:id/finish", (req, res) => attempt(res, () => stock.setCountStatus(Number(req.params.id), "review")));
  app.post("/api/counts/:id/reopen", (req, res) => attempt(res, () => stock.setCountStatus(Number(req.params.id), "open")));
  app.post("/api/counts/:id/cancel", (req, res) => attempt(res, () => stock.setCountStatus(Number(req.params.id), "cancelled")));
  app.post("/api/counts/:id/approve", adminOnly, (req, res) => attempt(res, () => stock.approveCount(Number(req.params.id), who(req))));

  // --- Activity, reports, export ---
  app.get("/api/activities", (req, res) => { res.json(storage.getActivities(Math.min(Number(req.query.limit) || 50, 1000))); });
  app.get("/api/activities/implant/:implantId", (req, res) => { res.json(storage.getActivitiesByImplant(Number(req.params.implantId))); });
  app.get("/api/stats", (req: AuthedRequest, res) => { const s = stock.stats(); res.json(isAdmin(req) ? s : { ...s, trashedCost: 0, stockValue: 0 }); });
  app.get("/api/analytics/staff-summary", (_req, res) => { res.json(storage.getStaffActivitySummary()); });
  app.get("/api/analytics/staff/:name", (req, res) => { res.json(storage.getStaffActivities(req.params.name, Math.min(Number(req.query.limit) || 100, 1000))); });
  app.get("/api/export.csv", adminOnly, (_req, res) => {
    res.type("text/csv").attachment(`88-smile-inventory-${new Date().toISOString().slice(0, 10)}.csv`).send(stock.csv());
  });

  // --- Settings (only this key is reachable from the app) ---
  const KEYS = ["low_stock_threshold"];
  app.get("/api/settings/:key", (req, res) => {
    if (!KEYS.includes(req.params.key)) return res.status(404).json({ error: "Unknown setting" });
    res.json({ key: req.params.key, value: storage.getSetting(req.params.key) ?? null });
  });
  app.put("/api/settings/:key", adminOnly, (req, res) => {
    const v = Number(req.body?.value);
    if (!KEYS.includes(String(req.params.key)) || !Number.isInteger(v) || v < 0 || v > 50) return res.status(400).json({ error: "Invalid setting" });
    storage.setSetting(String(req.params.key), String(v));
    res.json({ key: req.params.key, value: String(v) });
  });

  app.use("/api", (_req, res) => { res.status(404).json({ error: "Not found" }); });
  return httpServer;
}
