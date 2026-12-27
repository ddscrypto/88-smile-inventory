import { useEffect, useRef, useState } from "react";

/** Four-digit entry. onSubmit returns an error message, or nothing when accepted. */
export function PinPad({ onSubmit }: { onSubmit: (pin: string) => Promise<string | void> }) {
  const [pin, setPin] = useState(["", "", "", ""]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  useEffect(() => { refs.current[0]?.focus(); }, []);

  const change = async (i: number, value: string) => {
    if (!/^\d*$/.test(value) || busy) return;
    const digits = value.length > 1 ? value.slice(0, 4).split("").concat(["", "", "", ""]).slice(0, 4) : pin.map((d, k) => (k === i ? value : d));
    setPin(digits); setError("");
    if (value && i < 3) refs.current[i + 1]?.focus();
    if (digits.every(Boolean)) {
      setBusy(true);
      const err = await onSubmit(digits.join(""));
      setBusy(false);
      if (err) { setError(err); setPin(["", "", "", ""]); refs.current[0]?.focus(); }
    }
  };
  return (
    <div className="flex flex-col items-center">
      <div className="flex gap-3" data-testid="pin-container">
        {pin.map((d, i) => (
          <input key={i} ref={el => { refs.current[i] = el; }} type="password" inputMode="numeric" autoComplete="off" aria-label={`PIN digit ${i + 1}`} value={d}
            onChange={e => change(i, e.target.value)} onKeyDown={e => { if (e.key === "Backspace" && !pin[i] && i > 0) refs.current[i - 1]?.focus(); }}
            data-testid={`pin-input-${i}`}
            className={`w-14 h-14 text-center text-2xl font-bold rounded-xl border-2 bg-card outline-none focus:border-primary ${error ? "border-red-500" : d ? "border-primary" : "border-border"}`} />
        ))}
      </div>
      <p role="alert" className="text-[15px] text-red-600 dark:text-red-400 h-6 mt-3" data-testid="pin-error">{error}</p>
    </div>
  );
}
