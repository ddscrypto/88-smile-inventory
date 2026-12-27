import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { AlertTriangle, ChevronRight, ClipboardCheck, ScanLine } from "lucide-react";
import type { ReactNode } from "react";
import type { Activity } from "@shared/schema";
import { Skeleton } from "@/components/ui/skeleton";
import { Card } from "@/components/bits";
import { LogoIcon } from "@/components/logo";
import { useSession } from "@/lib/session-context";
import { daysAgo, KIND_LABEL, LINE_LABEL, type Kind, type Level, type LevelsData, type Stats } from "@/lib/inventory";
import { ACTION_LABEL } from "@/pages/activity";

interface StaffSummary { staffName: string; checkouts: number; checkins: number; added: number }
const title = (l: Level) => (l.kind === "mua" ? l.name : `${LINE_LABEL[l.name] || l.name} ${l.size}`);
const plural: Record<Kind, string> = { implant: "implants", mua: "MUAs", tibase: "Ti bases", part: "parts" };

export default function Dashboard() {
  const { isDoctor, staffName } = useSession();
  const { data: s } = useQuery<Stats>({ queryKey: ["/api/stats"] });
  const { data: lv } = useQuery<LevelsData>({ queryKey: ["/api/levels"] });
  const { data: acts = [] } = useQuery<Activity[]>({ queryKey: ["/api/activities"] });
  const { data: staff = [] } = useQuery<StaffSummary[]>({ queryKey: ["/api/analytics/staff-summary"] });
  if (!s || !lv) return <div className="px-4 pt-6 space-y-4"><Skeleton className="h-10 w-40" /><Skeleton className="h-28 rounded-2xl" /><Skeleton className="h-64 rounded-2xl" /></div>;

  const order = lv.levels.filter(l => l.need > 0).sort((a, b) => a.inStock - b.inStock || b.need - a.need);
  const top = [...lv.levels].filter(l => l.inStock).sort((a, b) => b.inStock - a.inStock).slice(0, 5);
  const used = lv.levels.filter(l => l.used90).sort((a, b) => b.used90 - a.used90).slice(0, 5);
  const stale = !s.lastCount || Date.now() - new Date(s.lastCount).getTime() > 45 * 864e5;

  return (
    <div className="px-4 pt-5 pb-8 space-y-5">
      <div className="flex items-center justify-between"><div><h1 className="text-[28px] font-bold tracking-tight leading-tight" data-testid="text-dashboard-title">Dashboard</h1><p className="text-[15px] text-muted-foreground">Signed in as {staffName}</p></div><LogoIcon size={40} /></div>

      {(s.wrongSize > 0 || s.countsToReview > 0 || stale) && <div className="space-y-2">
        {s.wrongSize > 0 && <Notice href="/size-check" tone="red" icon={<AlertTriangle className="w-5 h-5" />} testId="notice-sizes"><b>{s.wrongSize} boxes were saved under the wrong size</b><br />{isDoctor ? "Review and correct them in one tap." : "The app now shows the barcode size."}</Notice>}
        {s.countsToReview > 0 && <Notice href="/counts" tone="blue" icon={<ClipboardCheck className="w-5 h-5" />}><b>A count is ready for {isDoctor ? "your approval" : "approval"}</b></Notice>}
        {stale && !s.countsToReview && <Notice href="/counts" tone="blue" icon={<ClipboardCheck className="w-5 h-5" />} testId="notice-count"><b>{s.lastCount ? `Last counted ${daysAgo(s.lastCount)}` : "The shelves have never been counted"}</b><br />Count them so these numbers can be trusted.</Notice>}
      </div>}

      <Card className="p-5">
        <Link href="/items" className="flex items-end justify-between">
          <span><span className="block text-[15px] text-muted-foreground">Usable boxes in stock</span><span className="block text-[44px] font-bold tracking-tight leading-none mt-1 tabular-nums" data-testid="text-in-stock">{s.inStock}</span></span>
          <ChevronRight className="w-5 h-5 text-muted-foreground mb-1" />
        </Link>
        <p className="text-[15px] text-muted-foreground mt-2">{(Object.keys(KIND_LABEL) as Kind[]).filter(k => s.kinds[k]).map(k => `${s.kinds[k]} ${plural[k]}`).join(", ")}{isDoctor ? ` · about $${Math.round(s.stockValue).toLocaleString()} at cost` : ""}</p>
        <div className="grid grid-cols-3 gap-2 mt-4 text-center">
          <Mini href="/checked-out" n={s.checkedOut} t="Checked out" />
          <Mini href="/items?show=expiring" n={s.expiringSoon} t="Expire in 90 days" warn={s.expiringSoon > 0} />
          <Mini href="/items?show=expiring" n={s.expired} t="Expired" bad={s.expired > 0} />
        </div>
      </Card>

      <Link href="/scan" className="h-14 rounded-2xl bg-primary text-primary-foreground flex items-center justify-center gap-2 text-[17px] font-bold"><ScanLine className="w-5 h-5" />Scan a box</Link>

      <Section title="Reorder" link="/stock" linkText={`All ${order.length}`} show={order.length > 0} testId="low-stock-alert">
        {order.slice(0, 5).map(l => <Line key={l.key} t={title(l)} d={l.inStock ? `${l.inStock} left, target ${l.target}` : "None left"} bad={!l.inStock} n={`Order ${l.need}`} />)}
      </Section>
      <Section title="Top 5 in stock" link="/stock" linkText="By size" show={top.length > 0}>{top.map(l => <Line key={l.key} t={title(l)} n={l.inStock} />)}</Section>
      <Section title="Most used, last 90 days" show={used.length > 0}>{used.map(l => <Line key={l.key} t={title(l)} d={`${l.inStock} left`} n={l.used90} />)}</Section>

      <Card className="p-4 flex items-center justify-between"><span><span className="block text-[16px] font-bold">Surgical discards</span><span className="block text-[14px] text-muted-foreground">{s.trashed ? "Opened but not placed" : "None logged"}</span></span><span className="text-right"><span className="block text-[22px] font-bold tabular-nums">{s.trashed}</span>{isDoctor && s.trashed > 0 && <span className="block text-[14px] text-muted-foreground">${s.trashedCost.toFixed(0)} lost</span>}</span></Card>

      <Section title="Staff activity" link="/staff-report" linkText="Report" show={staff.length > 0}>{staff.slice(0, 4).map(x => <Line key={x.staffName} t={x.staffName === "Unknown" ? "No name recorded" : x.staffName} n={<span className="text-[14px] font-medium text-muted-foreground tabular-nums">{x.checkouts} out, {x.checkins} in, {x.added} added</span>} />)}</Section>
      <Section title="Recent activity" link="/activity" linkText="View all" show={acts.length > 0}>{acts.slice(0, 5).map(a => <Line key={a.id} t={ACTION_LABEL[a.action] || a.action} d={a.staffName === "Unknown" ? "No name recorded" : a.staffName} n={<span className="text-[14px] font-medium text-muted-foreground">{daysAgo(a.timestamp)}</span>} />)}</Section>
    </div>
  );
}

function Notice({ href, tone, icon, children, testId }: { href: string; tone: "red" | "blue"; icon: ReactNode; children: ReactNode; testId?: string }) {
  return <Link href={href} data-testid={testId} className={`rounded-2xl p-4 flex gap-3 items-center text-[15px] leading-snug ${tone === "red" ? "bg-red-50 text-red-800 dark:bg-red-950/50 dark:text-red-200" : "bg-blue-50 text-blue-900 dark:bg-blue-950/50 dark:text-blue-100"}`}><span className="shrink-0">{icon}</span><span className="flex-1">{children}</span><ChevronRight className="w-5 h-5 shrink-0" /></Link>;
}
function Mini({ href, n, t, warn, bad }: { href: string; n: number; t: string; warn?: boolean; bad?: boolean }) {
  return <Link href={href} className="rounded-xl bg-muted/60 px-1 py-3"><span className={`block text-[22px] font-bold tabular-nums ${bad ? "text-red-600 dark:text-red-400" : warn ? "text-amber-700 dark:text-amber-300" : ""}`}>{n}</span><span className="block text-[13px] text-muted-foreground leading-tight">{t}</span></Link>;
}
function Section({ title, link, linkText, show, children, testId }: { title: string; link?: string; linkText?: string; show: boolean; children: ReactNode; testId?: string }) {
  if (!show) return null;
  return <section data-testid={testId}><div className="flex items-center justify-between mb-2"><h2 className="text-[17px] font-bold">{title}</h2>{link && <Link href={link} className="text-[15px] font-medium text-primary py-1">{linkText}</Link>}</div><Card className="divide-y divide-border/50">{children}</Card></section>;
}
function Line({ t, d, n, bad }: { t: string; d?: string; n: ReactNode; bad?: boolean }) {
  return <div className="px-4 py-3 flex items-center justify-between gap-3"><span className="min-w-0"><span className="block text-[16px] font-semibold">{t}</span>{d && <span className={`block text-[14px] ${bad ? "text-red-600 dark:text-red-400 font-semibold" : "text-muted-foreground"}`}>{d}</span>}</span><span className="text-[17px] font-bold tabular-nums shrink-0">{n}</span></div>;
}
