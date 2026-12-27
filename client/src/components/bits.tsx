import type { ReactNode } from "react";
import { Minus, Plus } from "lucide-react";
import type { Item } from "@/lib/inventory";

export function PageTitle({ title, sub, right }: { title: string; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div><h1 className="text-[28px] font-bold tracking-tight leading-tight" data-testid="text-page-title">{title}</h1>{sub && <p className="text-[15px] text-muted-foreground mt-0.5">{sub}</p>}</div>
      {right}
    </div>
  );
}
export const Card = ({ children, className = "", ...p }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) => <div {...p} className={`rounded-2xl bg-card border border-border/60 ${className}`}>{children}</div>;

export function Stepper({ value, onChange, min = 0, max = 99, label }: { value: number; onChange: (n: number) => void; min?: number; max?: number; label: string }) {
  const b = "w-11 h-11 flex items-center justify-center rounded-xl bg-muted disabled:opacity-40 active:scale-95 transition-transform";
  return (
    <div className="flex items-center gap-1" role="group" aria-label={label}>
      <button type="button" className={b} disabled={value <= min} onClick={() => onChange(value - 1)} aria-label={`Fewer: ${label}`}><Minus className="w-4 h-4" /></button>
      <span className="w-10 text-center text-[18px] font-bold tabular-nums" data-testid="stepper-value">{value}</span>
      <button type="button" className={b} disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`More: ${label}`}><Plus className="w-4 h-4" /></button>
    </div>
  );
}
export function Chips<T extends string>({ value, options, onChange }: { value: T; options: { v: T; label: string; n?: number }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex gap-2 overflow-x-auto -mx-4 px-4 pb-1 no-scrollbar">
      {options.map(o => (
        <button key={o.v} onClick={() => onChange(o.v)} aria-pressed={value === o.v} data-testid={`chip-${o.v}`}
          className={`shrink-0 h-10 px-4 rounded-full text-[14px] font-semibold ${value === o.v ? "bg-foreground text-background" : "bg-card border border-border/70 text-muted-foreground"}`}>
          {o.label}{o.n !== undefined && <span className="ml-1.5 tabular-nums opacity-70">{o.n}</span>}
        </button>
      ))}
    </div>
  );
}
export function SizeWarning({ item }: { item: Item }) {
  if (!item.truth?.sizeWrong) return null;
  return <p className="text-[13px] font-medium text-red-600 dark:text-red-400" data-testid={`size-warning-${item.id}`}>Was entered as {item.productName !== item.truth.name ? `${item.productName} ` : ""}{item.size}</p>;
}
