import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Camera, CheckCircle2, ClipboardCheck, PackagePlus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CameraView } from "@/components/camera-view";
import { Card, PageTitle, Stepper } from "@/components/bits";
import { apiRequest } from "@/lib/queryClient";
import { useSession } from "@/lib/session-context";
import { errorText, fmtDate, LOCATIONS, refreshInventory, type Item } from "@/lib/inventory";
import type { CatalogItem } from "@shared/schema";

interface Product { brand: string; ref: string; name: string; size: string; diameter: string; length: string; source: "neodent" | "fda" }
interface Result { code: string; gs1: { gtin?: string; lot?: string; expiration?: string }; product: Product | null; matches: Item[]; sizeInStock: number; useFirst: Item | null }
type Done = { title: string; detail: string; id?: number };

const remembered = () => { try { return localStorage.getItem("inv_location") || ""; } catch { return ""; } };

export default function Scanner() {
  const [camera, setCamera] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [adding, setAdding] = useState(false);
  const [done, setDone] = useState<Done | null>(null);

  const reset = (openCamera = false) => { setResult(null); setAdding(false); setDone(null); setError(""); setTyped(""); setCamera(openCamera); };

  const lookUp = async (code: string) => {
    setCamera(false); setBusy(true); setError(""); setDone(null);
    try { setResult(await (await apiRequest("POST", "/api/scan", { code })).json()); setAdding(false); }
    catch (e) { setError(errorText(e)); }
    setBusy(false);
  };

  const act = async (item: Item, action: "checkout" | "checkin") => {
    setBusy(true); setError("");
    try {
      await apiRequest("POST", `/api/implants/${item.id}/${action}`);
      refreshInventory();
      const left = action === "checkout" ? result!.matches.filter(m => m.status === "in").length - 1 : 0;
      setDone({ title: action === "checkout" ? "Checked out" : "Back in stock", detail: `${item.realName} ${item.realSize}${action === "checkout" ? ` · ${left} left from this lot` : ""}`, id: item.id });
    } catch (e) { setError(errorText(e)); }
    setBusy(false);
  };

  const inStock = result?.matches.filter(m => m.status === "in") || [];
  const out = result?.matches.filter(m => m.status === "out") || [];
  const first = inStock[0] || out[0];

  return (
    <div className="px-4 pt-5 pb-8 space-y-4">
      <PageTitle title="Scan" sub={result && !done ? undefined : "Check a box out, back in, or add new boxes"} />
      {error && <div role="alert" className="rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 px-4 py-3 text-[15px]">{error}</div>}

      {done ? (
        <Card className="p-5 text-center space-y-4" data-testid="scan-done">
          <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
          <div><p className="text-[20px] font-bold">{done.title}</p><p className="text-[15px] text-muted-foreground mt-1">{done.detail}</p></div>
          <Button className="w-full h-12 rounded-xl text-[16px] font-semibold" onClick={() => reset(true)} data-testid="button-scan-next">Scan next box</Button>
          <div className="flex justify-center gap-6">
            {done.id && <Link href={`/implant/${done.id}`} className="text-[15px] font-medium text-primary p-2">View item</Link>}
            <button className="text-[15px] font-medium text-muted-foreground p-2" onClick={() => reset()}>Done</button>
          </div>
        </Card>
      ) : busy ? (
        <Card className="p-10 text-center text-[15px] text-muted-foreground">One moment…</Card>
      ) : !result ? (
        <>
          {camera ? (
            <><CameraView onCode={lookUp} /><Button variant="outline" className="w-full h-11 rounded-xl" onClick={() => setCamera(false)}>Close camera</Button></>
          ) : (
            <button onClick={() => { setError(""); setCamera(true); }} data-testid="button-start-scan" className="w-full rounded-2xl bg-primary text-primary-foreground py-10 flex flex-col items-center gap-3 active:scale-[0.99] transition-transform">
              <Camera className="w-10 h-10" /><span className="text-[18px] font-bold">Open camera</span>
            </button>
          )}
          <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (typed.trim()) lookUp(typed.trim()); }}>
            <Input aria-label="Lot number, REF or barcode text" data-testid="input-manual-qr" value={typed} onChange={e => setTyped(e.target.value)} placeholder="Or type a lot number or REF" className="h-12 rounded-xl text-[16px] bg-card" />
            <Button type="submit" variant="outline" className="h-12 rounded-xl px-5" data-testid="button-manual-submit">Find</Button>
          </form>
          <Link href="/counts"><Card className="p-4 flex items-center gap-3"><ClipboardCheck className="w-5 h-5 text-primary shrink-0" /><span className="text-[15px]"><b>Counting the shelf?</b> Use Physical Count to scan many boxes in a row.</span></Card></Link>
        </>
      ) : adding || !first ? (
        <AddBoxes result={result} onCancel={() => (first ? setAdding(false) : reset())} onDone={d => { refreshInventory(); setDone(d); }} />
      ) : (
        <>
          <Card className="p-5 space-y-4" data-testid="scan-found">
            <div>
              <p className="text-[15px] font-medium text-muted-foreground">{first.brand} {first.realName}</p>
              <p className="text-[30px] font-bold tracking-tight leading-tight" data-testid="text-scan-size">{first.realSize}</p>
              <p className="text-[14px] text-muted-foreground mt-1">REF {first.truth?.ref || first.refNumber} · Lot {result.gs1.lot || first.lotNumber || "—"} · Exp {fmtDate(first.expirationDate)}</p>
            </div>
            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="rounded-xl bg-muted/60 py-3"><p className="text-[22px] font-bold tabular-nums">{inStock.length}</p><p className="text-[13px] text-muted-foreground">from this lot</p></div>
              <div className="rounded-xl bg-muted/60 py-3"><p className="text-[22px] font-bold tabular-nums">{result.sizeInStock}</p><p className="text-[13px] text-muted-foreground">of this size in all</p></div>
            </div>
            {first.expired && <Note tone="red">This box is expired ({fmtDate(first.expirationDate)}). Do not place it.</Note>}
            {!first.expired && result.useFirst && <Note tone="amber">Use this one first: lot {result.useFirst.lotNumber}{result.useFirst.location ? ` in ${result.useFirst.location}` : ""}. Same size, expires {fmtDate(result.useFirst.expirationDate)}.</Note>}
            {inStock.length > 0 && <Button onClick={() => act(inStock[0], "checkout")} className="w-full h-14 rounded-xl text-[17px] font-bold" variant={first.expired ? "outline" : "default"} data-testid="button-checkout"><ArrowUpRight className="w-5 h-5 mr-2" />{first.expired ? "Check out to dispose" : "Check out 1 box"}</Button>}
            {out.length > 0 && <Button onClick={() => act(out[0], "checkin")} className="w-full h-12 rounded-xl text-[16px] font-semibold" variant={inStock.length ? "outline" : "default"} data-testid="button-checkin"><ArrowDownLeft className="w-5 h-5 mr-2" />Put back in stock</Button>}
            <Button onClick={() => setAdding(true)} variant="outline" className="w-full h-12 rounded-xl text-[16px] font-semibold" data-testid="button-add-more"><PackagePlus className="w-5 h-5 mr-2" />Add more from this lot</Button>
          </Card>
          <div className="flex justify-center gap-6">
            <Link href={`/implant/${first.id}`} className="text-[15px] font-medium text-primary p-2" data-testid="button-view-detail">View item</Link>
            <button onClick={() => reset(true)} className="text-[15px] font-medium text-muted-foreground p-2" data-testid="button-scan-another">Scan another</button>
          </div>
        </>
      )}
    </div>
  );
}

function Note({ tone, children }: { tone: "red" | "amber"; children: React.ReactNode }) {
  return <div className={`rounded-xl px-4 py-3 flex gap-2.5 text-[15px] font-medium ${tone === "red" ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300" : "bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"}`}><AlertTriangle className="w-5 h-5 shrink-0" /><span>{children}</span></div>;
}

function AddBoxes({ result, onCancel, onDone }: { result: Result; onCancel: () => void; onDone: (d: Done) => void }) {
  const { isDoctor } = useSession();
  const found = result.matches[0];
  const [product, setProduct] = useState<Partial<Product> | null>(
    result.product?.name ? result.product : found ? { brand: found.brand, name: found.realName, ref: found.truth?.ref || found.refNumber, size: found.realSize, diameter: found.diameter, length: found.length } : null);
  const [qty, setQty] = useState(1);
  const [location, setLocation] = useState(LOCATIONS.includes(found?.location as any) ? found!.location : remembered());
  const [lot, setLot] = useState(result.gs1.lot || found?.lotNumber.replace(/-\d+$/, "") || "");
  const [exp, setExp] = useState(result.gs1.expiration || found?.expirationDate || "");
  const [cost, setCost] = useState("50");
  const [supplier, setSupplier] = useState("");
  const [notes, setNotes] = useState("");
  const [more, setMore] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  if (!product) return <PickProduct onPick={setProduct} onCancel={onCancel} scanned={!!result.gs1.gtin} />;

  const save = async () => {
    if (!location) { setError("Choose where these boxes are kept."); return; }
    setSaving(true); setError("");
    try {
      const { brand = "", name = "", ref = "", size = "", diameter = "", length = "" } = product;
      const r = await (await apiRequest("POST", "/api/implants/add", { code: result.gs1.gtin ? result.code : "", qty, product: { brand, name, ref, size, diameter, length }, lot, expiration: exp, cost, supplier, notes, location })).json();
      try { localStorage.setItem("inv_location", location); } catch {}
      onDone({ title: `Added ${r.added} box${r.added > 1 ? "es" : ""}`, detail: `${name} ${size} · ${location}`, id: r.id });
    } catch (e) { setError(errorText(e)); setSaving(false); }
  };
  const field = "h-12 rounded-xl text-[16px] bg-background";
  return (
    <Card className="p-5 space-y-5" data-testid="add-form">
      <div>
        <p className="text-[15px] font-medium text-muted-foreground">{product.brand} {product.name}</p>
        <p className="text-[30px] font-bold tracking-tight leading-tight" data-testid="text-scan-size">{product.size || "Size not listed"}</p>
        <p className="text-[14px] text-muted-foreground mt-1">REF {product.ref || "—"}{result.gs1.lot ? ` · Lot ${lot} · Exp ${fmtDate(exp)}` : ""}</p>
        {!product.size && <p className="text-[14px] text-amber-700 dark:text-amber-300 mt-1">Check the box label and put the size in the notes.</p>}
      </div>
      {!result.gs1.lot && (
        <div className="grid grid-cols-2 gap-3">
          <label className="text-[14px] font-medium space-y-1.5">Lot number<Input value={lot} onChange={e => setLot(e.target.value)} className={field} data-testid="input-lot" /></label>
          <label className="text-[14px] font-medium space-y-1.5">Expires<Input type="date" value={exp} onChange={e => setExp(e.target.value)} className={field} data-testid="input-expiration" /></label>
        </div>
      )}
      <div className="flex items-center justify-between"><span className="text-[16px] font-semibold">How many boxes?</span><Stepper value={qty} onChange={setQty} min={1} max={50} label="Boxes" /></div>
      <fieldset>
        <legend className="text-[16px] font-semibold mb-2">Where are they kept?</legend>
        <div className="grid grid-cols-2 gap-2">{LOCATIONS.map(l => <button key={l} type="button" aria-pressed={location === l} onClick={() => setLocation(l)} data-testid={`location-${l.replace(" ", "-")}`} className={`h-12 rounded-xl text-[16px] font-semibold border-2 ${location === l ? "border-primary bg-primary/10 text-primary" : "border-border"}`}>{l}</button>)}</div>
      </fieldset>
      {more ? (
        <div className="space-y-3">
          {isDoctor && <label className="block text-[14px] font-medium space-y-1.5">Cost per box ($)<Input inputMode="decimal" value={cost} onChange={e => setCost(e.target.value)} className={field} data-testid="input-cost" /></label>}
          <label className="block text-[14px] font-medium space-y-1.5">Supplier<Input value={supplier} onChange={e => setSupplier(e.target.value)} className={field} data-testid="input-supplier" /></label>
          <label className="block text-[14px] font-medium space-y-1.5">Notes<Input value={notes} onChange={e => setNotes(e.target.value)} className={field} data-testid="input-notes" /></label>
        </div>
      ) : <button type="button" onClick={() => setMore(true)} className="text-[15px] font-medium text-primary py-1">Add supplier{isDoctor ? ", cost" : ""} or notes</button>}
      {error && <p role="alert" className="text-[15px] text-red-600 dark:text-red-400">{error}</p>}
      <Button onClick={save} disabled={saving} className="w-full h-14 rounded-xl text-[17px] font-bold" data-testid="button-save-implant">{saving ? "Saving…" : `Add ${qty} to inventory`}</Button>
      <button onClick={onCancel} className="w-full text-[15px] text-muted-foreground py-2" data-testid="button-cancel-add">Cancel</button>
    </Card>
  );
}

function PickProduct({ onPick, onCancel, scanned }: { onPick: (p: Partial<Product>) => void; onCancel: () => void; scanned: boolean }) {
  const { data: catalog = [] } = useQuery<CatalogItem[]>({ queryKey: ["/api/catalog"] });
  const [q, setQ] = useState("");
  const [own, setOwn] = useState(false);
  const [f, setF] = useState({ brand: "", name: "", size: "", ref: "" });
  const label = (c: CatalogItem): Partial<Product> => {
    const hs = c.line === "Helix Short";
    if (c.platform === "MUA") return { brand: c.brand, ref: c.refNumber, name: `MUA${hs ? " HS" : ""} ${c.surface} GH ${c.diameter}mm`, size: `GH ${c.diameter}mm · ${c.surface}`, diameter: c.diameter, length: c.surface };
    if (c.platform === "Base") return { brand: c.brand, ref: c.refNumber, name: c.surface === "Bridge" ? "HS Titanium Base for Bridge" : "HS Exact Titanium Base", size: `GH ${c.diameter}mm`, diameter: c.diameter, length: c.length };
    const name = c.line === "GM Narrow" ? "Helix GM Narrow" : c.body === c.line ? c.body : `${c.body} ${c.line}`;
    return { brand: c.brand, ref: c.refNumber, name, size: `Ø${c.diameter}×${c.length}mm`, diameter: c.diameter, length: c.length };
  };
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = words.length ? catalog.map(label).filter(p => words.every(w => `${p.name} ${p.size} ${p.ref} ${p.diameter}x${p.length}`.toLowerCase().includes(w))).slice(0, 30) : [];
  return (
    <Card className="p-5 space-y-4" data-testid="pick-product">
      <div><p className="text-[19px] font-bold">{scanned ? "This barcode is not in the product list" : "No box with that number yet"}</p><p className="text-[15px] text-muted-foreground mt-1">Find it by the REF or size printed on the box.</p></div>
      {own ? (
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (f.name.trim()) onPick(f); }}>
          {([["name", "Product name"], ["size", "Size on the box"], ["ref", "REF"], ["brand", "Brand"]] as const).map(([k, l]) => <label key={k} className="block text-[14px] font-medium space-y-1.5">{l}<Input value={f[k]} required={k === "name"} onChange={e => setF({ ...f, [k]: e.target.value })} className="h-12 rounded-xl text-[16px]" data-testid={`own-${k}`} /></label>)}
          <Button type="submit" className="w-full h-12 rounded-xl">Continue</Button>
        </form>
      ) : (
        <>
          <div className="relative"><Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" /><Input aria-label="Search products" autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="109.955 or 5.0x11.5" className="h-12 pl-11 rounded-xl text-[16px]" data-testid="input-pick" /></div>
          <div className="divide-y divide-border/60 -mx-2">
            {list.map(p => <button key={p.ref} onClick={() => onPick(p)} className="w-full text-left px-2 py-3"><span className="block text-[16px] font-semibold">{p.size}</span><span className="block text-[14px] text-muted-foreground">{p.name} · REF {p.ref}</span></button>)}
            {words.length > 0 && !list.length && <p className="px-2 py-3 text-[15px] text-muted-foreground">Nothing matches that.</p>}
          </div>
          <button onClick={() => setOwn(true)} className="text-[15px] font-medium text-primary py-1" data-testid="button-own-product">Enter another brand or part</button>
        </>
      )}
      <button onClick={onCancel} className="w-full text-[15px] text-muted-foreground py-2">Cancel</button>
    </Card>
  );
}
