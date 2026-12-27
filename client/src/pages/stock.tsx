import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Copy, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Card, Chips, PageTitle, Stepper } from "@/components/bits";
import { apiRequest } from "@/lib/queryClient";
import { useSession } from "@/lib/session-context";
import { useToast } from "@/hooks/use-toast";
import { fmtDate, LINES, LINE_LABEL, refreshInventory, type Item, type Level, type LevelsData } from "@/lib/inventory";

const blank = (key: string): Level => { const [name, size] = key.split("|"); return { key, name, size, kind: "implant", refs: [], inStock: 0, expired: 0, target: 0, custom: false, need: 0, used90: 0, usedYear: 0, nextExpiry: "" }; };
const by = (k: "diameter" | "length") => (a: any, b: any) => parseFloat(a) - parseFloat(b);

export default function StockPage() {
  const { data, isLoading } = useQuery<LevelsData>({ queryKey: ["/api/levels"] });
  const [tab, setTab] = useState<"sizes" | "reorder">("sizes");
  const [line, setLine] = useState(LINES[0]);
  const [open, setOpen] = useState<string | null>(null);
  const levels = data?.levels || [];
  const map = new Map(levels.map(l => [l.key, l]));
  const order = levels.filter(l => l.need > 0);
  const chart = (data?.chart || []).filter(c => c.name === line);
  const dias = Array.from(new Set(chart.map(c => c.diameter))).sort(by("diameter"));
  const lens = Array.from(new Set(chart.map(c => c.length))).sort(by("length"));
  const parts = levels.filter(l => l.kind !== "implant");

  return (
    <div className="px-4 pt-5 pb-8 space-y-4">
      <PageTitle title="Stock" sub="Usable boxes, expired ones not counted" />
      <div className="grid grid-cols-2 p-1 rounded-xl bg-muted" role="tablist">
        {(["sizes", "reorder"] as const).map(t => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} data-testid={`tab-${t}`} className={`h-11 rounded-lg text-[15px] font-semibold ${tab === t ? "bg-card shadow-sm" : "text-muted-foreground"}`}>{t === "sizes" ? "By size" : `Reorder (${order.length})`}</button>)}
      </div>
      {isLoading ? <Skeleton className="h-80 rounded-2xl" /> : tab === "reorder" ? <Reorder list={order} onOpen={setOpen} /> : (
        <>
          <Chips value={line} onChange={setLine} options={LINES.map(l => ({ v: l, label: LINE_LABEL[l], n: levels.filter(x => x.name === l).reduce((s, x) => s + x.inStock, 0) }))} />
          <Card className="p-2 overflow-x-auto">
            <table className="w-full border-separate border-spacing-1 text-center table-fixed" data-testid="size-grid">
              <thead><tr><th className="w-12 text-[13px] font-medium text-muted-foreground text-left pl-1">mm</th>{dias.map(d => <th key={d} className="h-9 text-[14px] font-bold">Ø{d.replace(/\.0$/, "")}</th>)}</tr></thead>
              <tbody>{lens.map(len => (
                <tr key={len}><th className="text-[14px] font-bold text-left pl-1">{len.replace(/\.0$/, "")}</th>
                  {dias.map(d => {
                    const c = chart.find(x => x.diameter === d && x.length === len);
                    if (!c) return <td key={d} />;
                    const l = map.get(c.key) || blank(c.key);
                    const tone = !l.target && !l.inStock ? "bg-muted/40 text-muted-foreground/70" : l.inStock === 0 ? "bg-red-600 text-white" : l.need ? "bg-amber-200 text-amber-950 dark:bg-amber-700 dark:text-white" : "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/60 dark:text-emerald-100";
                    return <td key={d}><button onClick={() => setOpen(c.key)} aria-label={`${d} by ${len}, ${l.inStock} in stock`} data-testid={`cell-${d}-${len}`} className={`w-full h-11 rounded-lg text-[17px] font-bold tabular-nums ${tone}`}>{!l.target && !l.inStock ? "–" : l.inStock}</button></td>;
                  })}</tr>
              ))}</tbody>
            </table>
          </Card>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted-foreground">
            <Key c="bg-emerald-200 dark:bg-emerald-800" t="Enough" /><Key c="bg-amber-300 dark:bg-amber-700" t="Low" /><Key c="bg-red-600" t="Out" /><Key c="bg-muted" t="Not stocked" />
          </div>
          {parts.length > 0 && <div><h2 className="text-[17px] font-bold mb-2 mt-2">MUAs, bases and parts</h2><Card className="divide-y divide-border/50">{parts.map(l => <Row key={l.key} l={l} onOpen={setOpen} right={<b className={`text-[18px] tabular-nums ${l.need ? "text-amber-700 dark:text-amber-300" : ""}`}>{l.inStock}</b>} />)}</Card></div>}
        </>
      )}
      <Dialog open={!!open} onOpenChange={o => !o && setOpen(null)}>
        <DialogContent className="max-w-sm w-[calc(100%-2rem)] rounded-2xl max-h-[85vh] overflow-y-auto">{open && <Detail key={open} level={map.get(open) || blank(open)} close={() => setOpen(null)} />}</DialogContent>
      </Dialog>
    </div>
  );
}
const Key = ({ c, t }: { c: string; t: string }) => <span className="flex items-center gap-1.5"><span className={`w-3.5 h-3.5 rounded ${c}`} />{t}</span>;

function Row({ l, right, onOpen }: { l: Level; right: React.ReactNode; onOpen: (k: string) => void }) {
  const title = l.kind === "mua" ? l.name : `${LINE_LABEL[l.name] || l.name}${l.size ? ` ${l.size}` : ""}`;
  return <button onClick={() => onOpen(l.key)} className="w-full text-left px-4 py-3 flex items-center gap-3"><span className="flex-1 min-w-0"><span className="block text-[16px] font-semibold">{title}</span><span className="block text-[13px] text-muted-foreground">{l.refs.length ? `REF ${l.refs.join(", ")}` : ""}</span></span>{right}</button>;
}

function Reorder({ list, onOpen }: { list: Level[]; onOpen: (k: string) => void }) {
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();
  const total = list.reduce((s, l) => s + l.need, 0);
  const sorted = [...list].sort((a, b) => a.inStock - b.inStock || b.need - a.need);
  const copy = async () => {
    const text = `88 Smile Designs implant order\n${sorted.map(l => `${l.need} x ${l.kind === "mua" ? l.name : `${l.name} ${l.size}`}${l.refs.length ? ` (REF ${l.refs.join(" or ")})` : ""}`).join("\n")}\nTotal: ${total}`;
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { toast({ title: "Could not copy", variant: "destructive" }); }
  };
  if (!list.length) return <Card className="p-8 text-center"><p className="text-[17px] font-semibold">Nothing to reorder</p><p className="text-[15px] text-muted-foreground mt-1">Every size you stock is at its target.</p></Card>;
  return (
    <>
      <div className="flex items-center justify-between gap-3"><p className="text-[15px]"><b className="tabular-nums">{total}</b> boxes across {list.length} sizes</p><Button onClick={copy} variant="outline" className="h-11 rounded-xl" data-testid="button-copy-order">{copied ? <Check className="w-4 h-4 mr-2" /> : <Copy className="w-4 h-4 mr-2" />}{copied ? "Copied" : "Copy order list"}</Button></div>
      <Card className="divide-y divide-border/50" data-testid="reorder-list">{sorted.map(l => <Row key={l.key} l={l} onOpen={onOpen} right={<span className="text-right shrink-0"><span className="block text-[17px] font-bold tabular-nums">Order {l.need}</span><span className={`block text-[13px] ${l.inStock ? "text-muted-foreground" : "text-red-600 dark:text-red-400 font-semibold"}`}>{l.inStock ? `${l.inStock} of ${l.target}` : "None left"}</span></span>} />)}</Card>
    </>
  );
}

function Detail({ level: l, close }: { level: Level; close: () => void }) {
  const { isDoctor } = useSession();
  const { toast } = useToast();
  const { data: all = [] } = useQuery<Item[]>({ queryKey: ["/api/implants"] });
  const [target, setTarget] = useState(l.target);
  const boxes = all.filter(i => i.sizeKey === l.key && i.status === "in").sort((a, b) => (a.expirationDate || "9").localeCompare(b.expirationDate || "9"));
  const save = async (t: number | null) => {
    try { await apiRequest("PUT", "/api/levels", { key: l.key, target: t }); refreshInventory(); toast({ title: t === null ? "Back to the standard target" : `Target set to ${t}` }); close(); }
    catch { toast({ title: "Could not save", variant: "destructive" }); }
  };
  return (
    <>
      <DialogHeader className="text-left"><DialogTitle className="text-[22px]">{l.size || l.name}</DialogTitle><DialogDescription className="text-[15px]">{l.name}{l.refs.length ? ` · REF ${l.refs.join(", ")}` : ""}</DialogDescription></DialogHeader>
      <div className="grid grid-cols-3 gap-2 text-center">
        {[[l.inStock, "usable"], [l.target, "target"], [l.used90, "used, 90 days"]].map(([n, t]) => <div key={t} className="rounded-xl bg-muted/60 py-3 px-1"><p className="text-[22px] font-bold tabular-nums">{n}</p><p className="text-[13px] text-muted-foreground">{t}</p></div>)}
      </div>
      {isDoctor && <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-[15px] font-semibold">Keep at least</span><Stepper value={target} onChange={setTarget} label="Target" />
        {target !== l.target && <Button className="w-full h-12 rounded-xl" onClick={() => save(target)} data-testid="button-save-target">Save target</Button>}
        {l.custom && target === l.target && <button className="text-[14px] text-primary font-medium py-2" onClick={() => save(null)}>Use the standard target instead</button>}</div>}
      <div>
        <p className="text-[15px] font-semibold mb-1">{boxes.length ? "Boxes, first to expire on top" : "No boxes in stock"}</p>
        <div className="divide-y divide-border/50">{boxes.map(b => <Link key={b.id} href={`/implant/${b.id}`} className="flex justify-between gap-3 py-2.5 text-[15px]"><span className="min-w-0"><b>{b.lotNumber || "No lot"}</b><span className="block text-[13px] text-muted-foreground">{b.location || "No location"}</span></span><span className={b.expired ? "text-red-600 dark:text-red-400 font-semibold" : "text-muted-foreground"}>{b.expired ? "Expired " : ""}{fmtDate(b.expirationDate)}</span></Link>)}</div>
      </div>
    </>
  );
}
