import { useState, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { Clock, ChevronDown } from "lucide-react";
import { useAnchoredPopover } from "./useAnchoredPopover";

interface CustomTimePickerProps {
  value: string; // HH:mm
  onChange: (value: string) => void;
  disabled?: boolean;
  presets?: string[];
  suffix?: string;
  alignRight?: boolean;
  className?: string;
  ariaLabel?: string;
}

export function CustomTimePicker({
  value,
  onChange,
  disabled = false,
  presets = ["09:00", "13:00", "17:00", "23:59"],
  suffix,
  alignRight = false,
  className = "",
  ariaLabel = "Pilih jam",
}: CustomTimePickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isMounted, setIsMounted] = useState(false);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const handleClose = useCallback(() => {
    setIsOpen(false);
  }, []);

  const coords = useAnchoredPopover(isOpen, handleClose, triggerRef, popoverRef, {
    estimatedHeight: 280,
    minWidth: 224,
    alignRight,
  });

  const [rawH, rawM] = (value || "09:00").split(":");
  const hourStr = String(Math.min(23, Math.max(0, Number(rawH) || 0))).padStart(2, "0");
  const minuteStr = String(Math.min(59, Math.max(0, Number(rawM) || 0))).padStart(2, "0");

  const setHour = (h: string) => onChange(`${h}:${minuteStr}`);
  const setMinute = (m: string) => onChange(`${hourStr}:${m}`);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => !disabled && setIsOpen((prev) => !prev)}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={isOpen}
        className={`inline-flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs rounded-xl border border-[#d3dbc3] dark:border-[#333d29] bg-white dark:bg-[#161a12] text-[#333d29] dark:text-[#f5f7f1] hover:border-[#a4ac86] dark:hover:border-[#656d4a] transition-colors focus:outline-none focus:ring-2 focus:ring-[#656d4a]/40 disabled:opacity-45 disabled:pointer-events-none cursor-pointer ${className}`}
      >
        <span className="flex items-center gap-1.5 font-mono font-semibold tabular-nums">
          <Clock size={12} className="text-[#656d4a] dark:text-[#a4ac86]" />
          <span>
            {hourStr}:{minuteStr}
          </span>
          {suffix && <span className="font-sans text-[10px] text-neutral-400">{suffix}</span>}
        </span>
        <ChevronDown
          size={13}
          className={`text-[#656d4a] dark:text-[#a4ac86] transition-transform duration-150 ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      {isOpen &&
        isMounted &&
        coords &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              position: "fixed",
              left: coords.left,
              width: Math.max(224, coords.width),
              ...(coords.openUpward
                ? { bottom: window.innerHeight - coords.top }
                : { top: coords.top }),
            }}
            className="z-[130] rounded-2xl border border-[#d3dbc3] dark:border-[#333d29] bg-[#f7f8f4]/98 dark:bg-[#1a1f15]/98 backdrop-blur-md shadow-2xl p-3 space-y-2.5 animate-fade-in text-[#333d29] dark:text-[#f5f7f1]"
          >
            {presets.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {presets.map((p) => {
                  const active = `${hourStr}:${minuteStr}` === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => {
                        onChange(p);
                        setIsOpen(false);
                      }}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold border transition-colors cursor-pointer ${
                        active
                          ? "bg-[#333d29] text-[#f5f7f1] border-[#333d29] dark:bg-[#a4ac86] dark:text-[#161a12]"
                          : "bg-white dark:bg-[#20261b] border-[#d5dcce] dark:border-[#333d29] hover:bg-[#e8ecde] dark:hover:bg-[#293121]"
                      }`}
                    >
                      {p}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-[#d5dcce]/60 dark:border-[#333d29]/60">
              <div>
                <div className="text-[10px] font-bold uppercase text-[#656d4a] dark:text-[#a4ac86] text-center mb-1">
                  Jam
                </div>
                <div className="h-40 overflow-y-auto space-y-0.5 pr-1">
                  {Array.from({ length: 24 }, (_, i) => {
                    const h = String(i).padStart(2, "0");
                    const selected = h === hourStr;
                    return (
                      <button
                        key={h}
                        type="button"
                        onClick={() => setHour(h)}
                        className={`w-full py-1 rounded-lg text-xs font-mono font-semibold transition-colors cursor-pointer ${
                          selected
                            ? "bg-[#333d29] text-[#f5f7f1] dark:bg-[#a4ac86] dark:text-[#161a12] font-bold"
                            : "hover:bg-[#e8ecde] dark:hover:bg-[#293121]"
                        }`}
                      >
                        {h}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="text-[10px] font-bold uppercase text-[#656d4a] dark:text-[#a4ac86] text-center mb-1">
                  Menit
                </div>
                <div className="h-40 overflow-y-auto space-y-0.5 pr-1">
                  {Array.from({ length: 60 }, (_, i) => {
                    const m = String(i).padStart(2, "0");
                    const selected = m === minuteStr;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMinute(m)}
                        className={`w-full py-1 rounded-lg text-xs font-mono font-semibold transition-colors cursor-pointer ${
                          selected
                            ? "bg-[#333d29] text-[#f5f7f1] dark:bg-[#a4ac86] dark:text-[#161a12] font-bold"
                            : "hover:bg-[#e8ecde] dark:hover:bg-[#293121]"
                        }`}
                      >
                        {m}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-1 border-t border-[#d5dcce]/60 dark:border-[#333d29]/60">
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="px-3 py-1 rounded-lg text-xs font-bold bg-[#333d29] hover:bg-[#414833] text-[#f5f7f1] transition-colors cursor-pointer"
              >
                OK
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
