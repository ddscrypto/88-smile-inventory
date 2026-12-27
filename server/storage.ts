import {
  type Staff, type InsertStaff, staffMembers,
  type Implant, type InsertImplant, implants,
  type Activity, type InsertActivity, activityLog,
  type CatalogItem, type InsertCatalog, catalogItems,
  appSettings,
} from "@shared/schema";
import { drizzle } from "drizzle-orm/better-sqlite3";
import Database from "better-sqlite3";
import { eq, desc, like, or, sql } from "drizzle-orm";
import { existsSync, mkdirSync, readdirSync, unlinkSync } from "fs";
import { dirname, join } from "path";
import { allProducts } from "./products";

// Use /data/data.db on Render (persistent disk) or local data.db in dev
const DB_PATH = process.env.DB_PATH || (process.env.NODE_ENV === "production" ? "/data/data.db" : "data.db");
export const sqlite = new Database(DB_PATH);
sqlite.pragma("journal_mode = WAL");

export const db = drizzle(sqlite);

/** One copy per day next to the live database, newest 14 kept. */
export function backup(label = new Date().toISOString().slice(0, 10)) {
  const dir = join(dirname(DB_PATH), "backups");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${label}.db`);
  if (existsSync(file)) return;
  sqlite.prepare("VACUUM INTO ?").run(file);
  const daily = readdirSync(dir).filter(f => /^\d{4}-/.test(f)).sort();
  for (const f of daily.slice(0, -14)) unlinkSync(join(dir, f));
}

export interface IStorage {
  // Staff
  getStaff(): Staff[];
  getStaffById(id: number): Staff | undefined;
  createStaff(staff: InsertStaff): Staff;
  deleteStaff(id: number): void;
  updateStaff(id: number, data: Partial<InsertStaff>): Staff | undefined;

  // Catalog
  getCatalog(): CatalogItem[];
  getCatalogByLine(line: string): CatalogItem[];
  searchCatalog(query: string): CatalogItem[];

  // Implants
  getImplants(): Implant[];
  getImplantById(id: number): Implant | undefined;
  getImplantByQr(qrData: string): Implant | undefined;
  getImplantByLot(lotNumber: string): Implant | undefined;
  searchImplants(query: string): Implant[];
  createImplant(implant: InsertImplant): Implant;
  updateImplant(id: number, data: Partial<InsertImplant>): Implant | undefined;
  deleteImplant(id: number): void;

  // Activity
  getActivities(limit?: number): Activity[];
  getActivitiesByImplant(implantId: number): Activity[];
  createActivity(activity: InsertActivity): Activity;

  // Settings
  getSetting(key: string): string | undefined;
  setSetting(key: string, value: string): void;

}

export class DatabaseStorage implements IStorage {
  constructor() {
    sqlite.exec(`
      CREATE TABLE IF NOT EXISTS staff_members (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'assistant'
      );
      CREATE TABLE IF NOT EXISTS catalog_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        brand TEXT NOT NULL,
        line TEXT NOT NULL,
        body TEXT NOT NULL,
        surface TEXT NOT NULL,
        diameter TEXT NOT NULL,
        length TEXT NOT NULL,
        ref_number TEXT NOT NULL,
        connection TEXT NOT NULL DEFAULT 'Grand Morse',
        platform TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS implants (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        qr_data TEXT NOT NULL,
        catalog_id INTEGER,
        brand TEXT NOT NULL DEFAULT '',
        product_name TEXT NOT NULL DEFAULT '',
        lot_number TEXT NOT NULL DEFAULT '',
        ref_number TEXT NOT NULL DEFAULT '',
        size TEXT NOT NULL DEFAULT '',
        diameter TEXT NOT NULL DEFAULT '',
        length TEXT NOT NULL DEFAULT '',
        expiration_date TEXT NOT NULL DEFAULT '',
        supplier TEXT NOT NULL DEFAULT '',
        cost TEXT NOT NULL DEFAULT '',
        location TEXT NOT NULL DEFAULT '',
        quantity INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'in',
        added_by TEXT NOT NULL DEFAULT '',
        added_at TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS activity_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        implant_id INTEGER NOT NULL,
        action TEXT NOT NULL,
        staff_name TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);

    // Add catalog_id column if missing (migration for existing DBs)
    try {
      sqlite.exec(`ALTER TABLE implants ADD COLUMN catalog_id INTEGER`);
    } catch {}

    // Add pin column to staff_members if missing (migration for staff passwords)
    try {
      sqlite.exec(`ALTER TABLE staff_members ADD COLUMN pin TEXT NOT NULL DEFAULT ''`);
    } catch {}

    // Seed staff
    const staffCount = (sqlite.prepare("SELECT COUNT(*) as c FROM staff_members").get() as any).c;
    if (staffCount === 0) {
      sqlite.exec(`
        INSERT INTO staff_members (name, role) VALUES ('Dr. Destine', 'dentist');
        INSERT INTO staff_members (name, role) VALUES ('Aline', 'assistant');
        INSERT INTO staff_members (name, role) VALUES ('Noemy', 'assistant');
        INSERT INTO staff_members (name, role) VALUES ('Myrella', 'assistant');
        INSERT INTO staff_members (name, role) VALUES ('Sasha', 'assistant');
        INSERT INTO staff_members (name, role) VALUES ('Damaris', 'assistant');
        INSERT INTO staff_members (name, role) VALUES ('Hanny', 'assistant');
        INSERT INTO staff_members (name, role) VALUES ('Amanda', 'assistant');
      `);
    }

    // Migration: add last_action_at column to implants
    try { sqlite.exec(`ALTER TABLE implants ADD COLUMN last_action_at TEXT NOT NULL DEFAULT ''`); } catch {}

    // Migration: create webauthn_credentials table
    sqlite.exec(`CREATE TABLE IF NOT EXISTS webauthn_credentials (
      staff_id INTEGER PRIMARY KEY,
      credential_id TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    )`);

    // Safety copy of the database exactly as it was before the size-chart correction
    try { backup("before-v3"); } catch (e) { console.error("backup failed", e); }

    sqlite.exec(`
      CREATE TABLE IF NOT EXISTS usage_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT, implant_id INTEGER NOT NULL, outcome TEXT NOT NULL, staff_name TEXT NOT NULL DEFAULT '', at TEXT NOT NULL,
        qr_data TEXT NOT NULL DEFAULT '', product_name TEXT NOT NULL DEFAULT '', size TEXT NOT NULL DEFAULT '', ref_number TEXT NOT NULL DEFAULT '', lot_number TEXT NOT NULL DEFAULT '',
        expiration_date TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT '', cost TEXT NOT NULL DEFAULT '', added_by TEXT NOT NULL DEFAULT '', added_at TEXT NOT NULL DEFAULT '', original TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS stock_targets (size_key TEXT PRIMARY KEY, target INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS barcode_keeps (implant_id INTEGER PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS count_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT, location TEXT NOT NULL, status TEXT NOT NULL, started_by TEXT NOT NULL, started_at TEXT NOT NULL,
        finished_at TEXT, plan TEXT, approved_at TEXT, approved_by TEXT, result TEXT
      );
      CREATE TABLE IF NOT EXISTS count_scans (
        id INTEGER PRIMARY KEY AUTOINCREMENT, session_id INTEGER NOT NULL, box_key TEXT NOT NULL, qr_data TEXT NOT NULL, product TEXT, qty INTEGER NOT NULL DEFAULT 1,
        staff_name TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL, UNIQUE(session_id, box_key)
      );
    `);
    this.syncCatalog();
  }

  /** The catalog is reference data. Sizes always come from the verified product list, matched by REF. */
  private syncCatalog() {
    const find = sqlite.prepare("SELECT id FROM catalog_items WHERE ref_number = ?");
    const insert = sqlite.prepare("INSERT INTO catalog_items (brand, line, body, surface, diameter, length, ref_number, connection, platform) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
    const update = sqlite.prepare("UPDATE catalog_items SET brand = ?, line = ?, body = ?, surface = ?, diameter = ?, length = ?, connection = ?, platform = ? WHERE ref_number = ?");
    sqlite.transaction(() => {
      for (const p of allProducts()) {
        if (p.kind === "part") continue;
        const connection = p.line === "Helix Short" ? "Helix Short" : "Grand Morse";
        const platform = p.kind === "mua" ? "MUA" : p.kind === "tibase" ? "Base" : p.line === "Helix Short" ? "HS" : p.line === "GM Narrow" ? "GM Narrow" : "GM";
        const length = p.kind === "mua" ? "MUA" : p.length;
        if (find.get(p.ref)) update.run(p.brand, p.line, p.body, p.surface, p.diameter, length, connection, platform, p.ref);
        else insert.run(p.brand, p.line, p.body, p.surface, p.diameter, length, p.ref, connection, platform);
      }
    })();
  }

  // Staff
  getStaff(): (Staff & { hasPin: boolean })[] {
    return db.select().from(staffMembers).all().map(s => ({
      ...s,
      pin: "", // never expose pin hash to client
      hasPin: s.pin !== "",
    }));
  }
  getStaffById(id: number): Staff | undefined { return db.select().from(staffMembers).where(eq(staffMembers.id, id)).get(); }
  createStaff(staff: InsertStaff): Staff { return db.insert(staffMembers).values(staff).returning().get(); }
  deleteStaff(id: number): void { db.delete(staffMembers).where(eq(staffMembers.id, id)).run(); }
  updateStaff(id: number, data: Partial<InsertStaff>): Staff | undefined {
    const existing = this.getStaffById(id);
    if (!existing) return undefined;
    db.update(staffMembers).set(data).where(eq(staffMembers.id, id)).run();
    return this.getStaffById(id);
  }

  // Catalog
  getCatalog(): CatalogItem[] { return db.select().from(catalogItems).all(); }
  getCatalogByLine(line: string): CatalogItem[] { return db.select().from(catalogItems).where(eq(catalogItems.line, line)).all(); }
  searchCatalog(query: string): CatalogItem[] {
    const p = `%${query}%`;
    return db.select().from(catalogItems).where(
      or(like(catalogItems.body, p), like(catalogItems.line, p), like(catalogItems.refNumber, p), like(catalogItems.diameter, p), like(catalogItems.length, p))
    ).all();
  }

  // Implants
  getImplants(): Implant[] { return db.select().from(implants).all(); }
  getImplantById(id: number): Implant | undefined { return db.select().from(implants).where(eq(implants.id, id)).get(); }
  getImplantByQr(qrData: string): Implant | undefined { return db.select().from(implants).where(eq(implants.qrData, qrData)).get(); }
  getImplantByLot(lotNumber: string): Implant | undefined { return db.select().from(implants).where(eq(implants.lotNumber, lotNumber)).get(); }
  searchImplants(query: string): Implant[] {
    const p = `%${query}%`;
    return db.select().from(implants).where(
      or(like(implants.brand, p), like(implants.productName, p), like(implants.lotNumber, p), like(implants.refNumber, p), like(implants.supplier, p), like(implants.qrData, p))
    ).all();
  }
  createImplant(implant: InsertImplant): Implant { return db.insert(implants).values(implant).returning().get(); }
  updateImplant(id: number, data: Partial<InsertImplant>): Implant | undefined {
    const existing = this.getImplantById(id);
    if (!existing) return undefined;
    db.update(implants).set(data).where(eq(implants.id, id)).run();
    return this.getImplantById(id);
  }
  deleteImplant(id: number): void { db.delete(implants).where(eq(implants.id, id)).run(); }

  // Activity
  getActivities(limit = 50): Activity[] { return db.select().from(activityLog).orderBy(desc(activityLog.id)).limit(limit).all(); }
  getActivitiesByImplant(implantId: number): Activity[] { return db.select().from(activityLog).where(eq(activityLog.implantId, implantId)).orderBy(desc(activityLog.id)).all(); }
  createActivity(activity: InsertActivity): Activity { return db.insert(activityLog).values(activity).returning().get(); }

  // Settings
  getSetting(key: string): string | undefined {
    const row = db.select().from(appSettings).where(eq(appSettings.key, key)).get();
    return row?.value;
  }
  setSetting(key: string, value: string): void {
    const existing = this.getSetting(key);
    if (existing !== undefined) {
      db.update(appSettings).set({ value }).where(eq(appSettings.key, key)).run();
    } else {
      db.insert(appSettings).values({ key, value }).run();
    }
  }

  // Analytics: staff activity summary
  getStaffActivitySummary(): { staffName: string; totalActions: number; checkouts: number; checkins: number; added: number; lastActive: string }[] {
    const rows = sqlite.prepare(`
      SELECT 
        staff_name,
        COUNT(*) as total,
        SUM(CASE WHEN action = 'checked_out' THEN 1 ELSE 0 END) as checkouts,
        SUM(CASE WHEN action = 'checked_in' THEN 1 ELSE 0 END) as checkins,
        SUM(CASE WHEN action = 'added' THEN 1 ELSE 0 END) as added,
        MAX(timestamp) as last_active
      FROM activity_log
      GROUP BY staff_name
      ORDER BY total DESC
    `).all() as any[];
    return rows.map(r => ({
      staffName: r.staff_name,
      totalActions: r.total,
      checkouts: r.checkouts,
      checkins: r.checkins,
      added: r.added,
      lastActive: r.last_active,
    }));
  }

  // Analytics: staff activity for a specific person
  getStaffActivities(staffName: string, limit = 100): Activity[] {
    return sqlite.prepare(`
      SELECT * FROM activity_log WHERE staff_name = ? ORDER BY id DESC LIMIT ?
    `).all(staffName, limit) as any[];
  }

}

export const storage = new DatabaseStorage();
