import type { Express, Request, Response, NextFunction } from "express";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import { storage } from "./storage";

const COOKIE = "inv_session";
const HOURS = 12;
const DEFAULT_PIN = "8888"; // used only until Dr. Destine sets a new one in Settings
const hash = (v: string) => createHash("sha256").update(v).digest("hex");

let secret = storage.getSetting("session_secret");
if (!secret) { secret = randomBytes(32).toString("hex"); storage.setSetting("session_secret", secret); }

interface Session { staffId: number | null; exp: number; v: string }
export interface AuthedRequest extends Request { staff?: { id: number; name: string; role: string } }

const pinHash = () => storage.getSetting("app_pin_hash") || hash(DEFAULT_PIN);
const version = () => pinHash().slice(0, 8); // changing the PIN signs everyone out
const sign = (body: string) => createHmac("sha256", secret!).update(body).digest("base64url");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

function read(req: Request): Session | null {
  const raw = (req.headers.cookie || "").split(/;\s*/).find(c => c.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1);
  if (!raw) return null;
  const [body, sig] = raw.split(".");
  if (!body || !sig || !same(sig, sign(body))) return null;
  try {
    const s = JSON.parse(Buffer.from(body, "base64url").toString()) as Session;
    return s.exp > Date.now() && s.v === version() ? s : null;
  } catch { return null; }
}

function write(res: Response, staffId: number | null) {
  const body = Buffer.from(JSON.stringify({ staffId, exp: Date.now() + HOURS * 3600e3, v: version() })).toString("base64url");
  const secure = process.env.INSECURE_COOKIE ? "" : " Secure;";
  res.setHeader("Set-Cookie", `${COOKIE}=${body}.${sign(body)}; Path=/; HttpOnly;${secure} SameSite=Lax; Max-Age=${HOURS * 3600}`);
}

// PIN guessing protection
const fails = new Map<string, number[]>();
const recent = (k: string) => { const l = (fails.get(k) || []).filter(t => t > Date.now() - 15 * 60e3); fails.set(k, l); return l; };
function blocked(req: Request) { return recent(req.ip || "?").length >= 10 || recent("all").length >= 200; }
function fail(req: Request) { recent(req.ip || "?").push(Date.now()); recent("all").push(Date.now()); }

export const isAdmin = (req: AuthedRequest) => req.staff?.role === "dentist";
export function adminOnly(req: AuthedRequest, res: Response, next: NextFunction) {
  return isAdmin(req) ? next() : res.status(403).json({ error: "Only Dr. Destine can do this" });
}

export function setupAuth(app: Express) {
  app.set("trust proxy", 1);
  const me = (req: Request) => {
    const s = read(req);
    const staff = s?.staffId ? storage.getStaffById(s.staffId) : undefined;
    return { unlocked: !!s, staff: staff ? { id: staff.id, name: staff.name, role: staff.role } : null };
  };

  app.get("/api/auth/me", (req, res) => { res.json(me(req)); });

  app.post("/api/auth/unlock", (req, res) => {
    if (blocked(req)) return res.status(429).json({ error: "Too many tries. Wait 15 minutes." });
    if (!same(hash(String(req.body?.pin ?? "")), pinHash())) { fail(req); return res.status(401).json({ error: "Incorrect PIN" }); }
    write(res, null);
    res.json({ unlocked: true, staff: null });
  });

  app.post("/api/auth/logout", (req, res) => {
    if (read(req)) write(res, null);
    res.json({ ok: true });
  });

  app.use("/api", (req: AuthedRequest, res, next) => {
    const m = me(req);
    if (!m.unlocked) return res.status(401).json({ error: "Locked" });
    if (m.staff) req.staff = m.staff;
    // Before choosing a name, only the name list is available
    if (!m.staff && !(req.path === "/staff" && req.method === "GET") && req.path !== "/auth/staff") return res.status(401).json({ error: "Sign in first" });
    next();
  });

  app.post("/api/auth/staff", (req, res) => {
    const staff = storage.getStaffById(Number(req.body?.id));
    if (!staff) return res.status(404).json({ error: "Staff not found" });
    const adminPin = storage.getSetting("admin_pin_hash");
    if (staff.role === "dentist" && adminPin) {
      if (!req.body?.pin) return res.status(403).json({ error: "PIN needed", needPin: true });
      if (blocked(req)) return res.status(429).json({ error: "Too many tries. Wait 15 minutes." });
      if (!same(hash(String(req.body.pin)), adminPin)) { fail(req); return res.status(403).json({ error: "Incorrect PIN", needPin: true }); }
    }
    write(res, staff.id);
    res.json({ unlocked: true, staff: { id: staff.id, name: staff.name, role: staff.role } });
  });

  app.get("/api/auth/pins", adminOnly, (_req, res) => {
    res.json({ appPinChanged: !!storage.getSetting("app_pin_hash"), adminPinSet: !!storage.getSetting("admin_pin_hash") });
  });

  app.post("/api/auth/pins", adminOnly, (req: AuthedRequest, res) => {
    const { which, pin } = req.body || {};
    if (which === "admin" && pin === "") { storage.setSetting("admin_pin_hash", ""); return res.json({ ok: true }); }
    if (!/^\d{4}$/.test(String(pin))) return res.status(400).json({ error: "PIN must be 4 digits" });
    if (which === "app") { storage.setSetting("app_pin_hash", hash(pin)); write(res, req.staff!.id); }
    else if (which === "admin") storage.setSetting("admin_pin_hash", hash(pin));
    else return res.status(400).json({ error: "Unknown PIN" });
    res.json({ ok: true });
  });
}
