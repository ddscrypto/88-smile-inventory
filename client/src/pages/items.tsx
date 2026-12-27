import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ChevronDown, ChevronRight, Plus, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, Chips, PageTitle, SizeWarning } from "@/components/bits";
import { daysUntil, fmtDate, KIND_COLOR, KIND_LABEL, LOCATIONS, matchesSearch, type Item } from "@/lib/inventory";

type Show = "in" | "out" | "expiring" | "nowhere" | "wrong" | "trashed";

export default function ItemsPage() {
  const { data: all = [], isLoading } = useQuery<Item[]>({ queryKey: ["/api/implants"] });
  const [q, setQ] = useState("");
  const [show, setShow] = useState<Show>(() => (window.location.href.match(/show=(\w+)/)?.[1] as Show) || "in");
  const [open, setOpen] = useState<string | null>(null);
  const tests: Record<Show, (i: Item) => boolean> = {
    in: i => i.status === "in", out: i => i.status === "out", trashed: i => i.status === "trashed",
    expiring: i => i.status === "in" && !!i.expirationDate && daysUntil(i.expirationDate) <= 90,
    nowhere: i => i.status === "in" && !LOCATIONS.includes(i.location as any), wrong: i => !!i.truth?.sizeWrong,
  };
  const n = (s: Show) => all.filter(tests[s]).length;
  const options = ([["in", "In stock"], ["out", "Out"], ["expiring", "Expiring"], ["nowhere", "No location"], ["wrong", "Size wrong"], ["trashed", "Discarded"]] as [Show, string][]).map(([v, label]) => ({ v, label, n: n(v) })).filter(o => o.v === "in" || o.v === "out" || o.n || o.v === show);
  const list = all.filter(i => (q.trim() ? matchesSearch(i, q) : tests[show](i)));
  const groups = new Map<string, Item[]>();
  list.forEach(i => groups.set(i.sizeKey, [...(groups.get(i.sizeKey) || []), i]));
  const sorted = Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));

  return (
    <div className="px-4 pt-5 pb-24 space-y-4">
      <PageTitle title="Items" sub={isLoading ? "" : q ? `${list.length} found` : `${list.length} boxes, ${groups.size} sizes`} />
      <div className="relative"><Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" /><Input type="search" aria-label="Search items" value={q} onChange={e => setQ(e.target.value)} placeholder="Size, lot, REF: try 5x11.5" className="h-12 pl-11 rounded-xl text-[16px] bg-card" data-testid="input-items-search" /></div>
      {!q && <Chips value={show} onChange={v => { setShow(v); setOpen(null); }} options={options} />}
      {isLoading ? [1, 2, 3, 4].map(i => <Skeleton key={i} className="h-[72px] rounded-2xl" />) : !list.length ? (
        <Card className="p-10 text-center"><p className="text-[17px] font-semibold">{q ? "Nothing matches that" : "No boxes here"}</p>{show === "in" && !q && <Link href="/scan" className="inline-block mt-2 text-[15px] font-medium text-primary">Scan your first box</Link>}</Card>
      ) : (
        <div className="space-y-2">{sorted.map(([key, g]) => {
          const expanded = open === key || (!!q && sorted.length === 1), i = g[0], bad = g.filter(x => x.expired).length;
          const warn = g.filter(x => x.truth?.sizeWrong).length;
          return (
            <Card key={key} data-testid="item-group">
              <button className="w-full text-left p-4 flex items-center gap-3" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : key)}>
                <span className="flex-1 min-w-0"><span className="block text-[18px] font-bold leading-snug">{i.realSize || i.realName}</span><span className="block text-[14px] text-muted-foreground">{i.realName}</span>
                  {(bad > 0 || warn > 0) && <span className="block text-[13px] font-semibold text-red-600 dark:text-red-400 mt-0.5">{[bad && `${bad} expired`, warn && `${warn} saved under a wrong size`].filter(Boolean).join(" · ")}</span>}</span>
                <span className={`text-[12px] font-semibold px-2 py-0.5 rounded-full ${KIND_COLOR[i.kind]}`}>{KIND_LABEL[i.kind]}</span>
                <span className="text-[22px] font-bold tabular-nums w-9 text-right">{g.length}</span>
                <ChevronDown className={`w-5 h-5 text-muted-foreground transition-transform ${expanded ? "rotate-180" : ""}`} />
              </button>
              {expanded && <div className="border-t border-border/50 divide-y divide-border/40">{[...g].sort((a, b) => (a.expirationDate || "9").localeCompare(b.expirationDate || "9")).map(x => (
                <Link key={x.id} href={`/implant/${x.id}`} className="flex items-center gap-3 px-4 py-3" data-testid={`item-card-${x.id}`}>
                  <span className="flex-1 min-w-0"><span className="block text-[15px] font-semibold">Lot {x.lotNumber || "—"}</span><span className={`block text-[13px] ${x.expired ? "text-red-600 dark:text-red-400 font-semibold" : "text-muted-foreground"}`}>{x.expired ? "Expired" : "Exp"} {fmtDate(x.expirationDate)} · {x.location || "No location"}{x.status !== "in" ? ` · ${x.status === "out" ? "Out" : "Discarded"}` : ""}</span><SizeWarning item={x} /></span>
                  <ChevronRight className="w-4 h-4 text-muted-foreground" />
                </Link>))}</div>}
            </Card>);
        })}</div>
      )}
      <Link href="/scan" aria-label="Add boxes" className="fixed bottom-20 right-5 w-14 h-14 rounded-full bg-primary text-primary-foreground shadow-lg flex items-center justify-center z-40" data-testid="fab-add-item"><Plus className="w-6 h-6" strokeWidth={2.5} /></Link>
    </div>
  );
}
