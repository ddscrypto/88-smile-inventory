import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, PageTitle } from "@/components/bits";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { errorText, fmtDate } from "@/lib/inventory";

interface Data { counts: { id: number; location: string; status: string; started_by: string; started_at: string; boxes: number; result: string | null }[]; locations: { name: string; inApp: number }[]; noLocation: number }

export default function CountsPage() {
  const { data } = useQuery<Data>({ queryKey: ["/api/counts"] });
  const [, go] = useLocation();
  const { toast } = useToast();
  const start = async (location: string) => {
    try { go(`/counts/${(await (await apiRequest("POST", "/api/counts", { location })).json()).id}`); } catch (e) { toast({ title: "Could not start", description: errorText(e), variant: "destructive" }); }
  };
  const live = (l: string) => data?.counts.find(c => c.location === l && ["open", "review"].includes(c.status));
  return (
    <div className="px-4 pt-5 pb-8 space-y-5">
      <PageTitle title="Physical count" sub="Scan every box on a shelf. The app shows what is missing or extra." />
      <div className="space-y-3">{data?.locations.map(l => { const c = live(l.name); return (
        <Card key={l.name} className="p-4 flex items-center gap-3">
          <div className="flex-1"><p className="text-[18px] font-bold">{l.name}</p><p className="text-[14px] text-muted-foreground">{c ? (c.status === "review" ? "Counted, waiting for approval" : `In progress · ${c.boxes} scanned`) : `App says ${l.inApp} boxes`}</p></div>
          <Button className="h-12 rounded-xl px-5 text-[16px] font-semibold" variant={c?.status === "review" ? "outline" : "default"} onClick={() => start(l.name)} data-testid={`count-${l.name.replace(" ", "-")}`}>{c ? (c.status === "review" ? "Review" : "Continue") : "Start"}</Button>
        </Card>); })}</div>
      {!!data?.noLocation && <Link href="/items?show=nowhere"><Card className="p-4 text-[15px]"><b>{data.noLocation} boxes have no shelf.</b> Counting both shelves will place them automatically.</Card></Link>}
      {data?.counts.some(c => c.status === "approved") && <div><h2 className="text-[17px] font-bold mb-2">Past counts</h2><Card className="divide-y divide-border/50">{data.counts.filter(c => c.status === "approved").map(c => <Link key={c.id} href={`/counts/${c.id}`} className="flex items-center gap-3 px-4 py-3"><span className="flex-1"><span className="block text-[15px] font-semibold">{c.location} · {c.boxes} boxes</span><span className="block text-[13px] text-muted-foreground">{fmtDate(c.started_at)} by {c.started_by}</span></span><ChevronRight className="w-4 h-4 text-muted-foreground" /></Link>)}</Card></div>}
    </div>
  );
}
