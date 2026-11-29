import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Clock, X } from "lucide-react";
import { useAnchoredPopover } from "./useAnchoredPopover";
import { CustomSelect } from "./CustomSelect";
import { parseDateTimeInput, toDateTimeLocalValue } from "../../utils/date";

const MONTH_NAMES = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

const DAY_HEADERS = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
const QUICK_TIMES = ["09:00", "13:00", "17:00", "23:59"];

interface CustomDateTimePickerProps {
  value: string; // YYYY-MM-DDTHH:mm or ""
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  alignRight?: boolean;
  className?: string;
  ariaLabel?: string;
}

export function CustomDateTimePicker({
  value,
  onChange,
  placeholder = "Pilih tanggal & jam",
  disabled = false,
  alignRight = false,
  className = "",
  ariaLabel = "Pilih tanggal dan jam tenggat",
}: CustomDateTimePickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isMounted, setIsMounted] = useState(false);

  const selectedDate = useMemo(() => (value ? parseDateTimeInput(value) : null), [value]);
  const [viewMonth, setViewMonth] = useState<Date>(() => selectedDate || new Date());

  const triggerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setViewMonth(selectedDate || new Date());
    }
  }, [isOpen, selectedDate]);

  const handleClose = useCallback(() => {
    setIsOpen(false);
  }, []);

  const coords = useAnchoredPopover(isOpen, handleClose, triggerRef, popoverRef, {
    estimatedHeight: 410,
    minWidth: 296,
    alignRight,
  });

  const currentHour = selectedDate ? selectedDate.getHours() : 23;
  const currentMinute = selectedDate ? selectedDate.getMinutes() : 59;

  const calendarDays = useMemo(() => {
    const year = viewMonth.getFullYear();
    const month = viewMonth.getMonth();
    const first = new Date(year, month, 1);
    const last = new Date(year, month + 1, 0);

    let offset = first.getDay() - 1;
    if (offset < 0) offset = 6;

    const cells: Array<{ date: Date; isCurrentMonth: boolean }> = [];
    for (let i = offset - 1; i >= 0; i--) {
      cells.push({ date: new Date(year, month, -i), isCurrentMonth: false });
    }
    for (let d = 1; d <= last.getDate(); d++) {
      cells.push({ date: new Date(year, month, d), isCurrentMonth: true });
    }
    const trailing = (7 - (cells.length % 7)) % 7;
    for (let d = 1; d <= trailing; d++) {
      cells.push({ date: new Date(year, month + 1, d), isCurrentMonth: false });
    }
    return cells;
  }, [viewMonth]);

  const applyDateAndTime = (dateObj: Date, hour: number, minute: number) => {
    const next = new Date(dateObj);
    next.setHours(hour, minute, 0, 0);
    onChange(toDateTimeLocalValue(next));
  };

  const handleSelectDay = (day: Date) => {
    applyDateAndTime(day, currentHour, currentMinute);
  };

  const handleTimeChange = (hour: number, minute: number) => {
    const base = selectedDate || new Date();
    applyDateAndTime(base, hour, minute);
  };

  const applyQuickPreset = (daysFromToday: number, hour: number, minute: number) => {
    const d = new Date();
    d.setDate(d.getDate() + daysFromToday);
    applyDateAndTime(d, hour, minute);
    setViewMonth(d);
  };

  const today = new Date();
  const isSameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

  const formattedDisplay = selectedDate
    ? new Intl.DateTimeFormat("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(selectedDate)
    : "";

  return (
    <>
      <div
        ref={triggerRef}
        className={`w-full flex items-center justify-between gap-1.5 px-2.5 py-1.5 lg:py-2 text-xs sm:text-sm rounded-lg border border-[#d5dcce] dark:border-[#333d29] bg-white dark:bg-[#293121] text-[#333d29] dark:text-[#f5f7f1] hover:border-[#a4ac86] dark:hover:border-[#656d4a] transition-colors ${
          disabled ? "opacity-45 pointer-events-none" : ""
        } ${className}`}
      >
        <button
          type="button"
          onClick={() => !disabled && setIsOpen((prev) => !prev)}
          aria-label={ariaLabel}
          aria-expanded={isOpen}
          className="flex-1 flex items-center gap-2 min-w-0 text-left focus:outline-none cursor-pointer"
        >
          <CalendarIcon size={14} className="shrink-0 text-[#656d4a] dark:text-[#a4ac86]" />
          <span
            className={`truncate ${
              formattedDisplay
                ? "font-medium text-[#333d29] dark:text-[#f5f7f1]"
                : "text-neutral-400 dark:text-neutral-500"
            }`}
          >
            {formattedDisplay || placeholder}
          </span>
        </button>

        {value && !disabled && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange("");
            }}
            className="p-0.5 rounded text-neutral-400 hover:text-rose-500 transition-colors cursor-pointer shrink-0"
            title="Hapus tenggat waktu"
          >
            <X size={13} />
          </button>
        )}
      </div>

      {isOpen &&
        isMounted &&
        coords &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              position: "fixed",
              left: coords.left,
              width: Math.min(320, Math.max(296, coords.width)),
              ...(coords.openUpward
                ? { bottom: window.innerHeight - coords.top }
                : { top: coords.top }),
            }}
            className="z-[125] rounded-2xl border border-[#d3dbc3] dark:border-[#333d29] bg-[#f7f8f4]/98 dark:bg-[#1a1f15]/98 backdrop-blur-md shadow-2xl p-3.5 space-y-3 animate-fade-in text-[#333d29] dark:text-[#f5f7f1]"
          >
            {/* Quick Presets */}
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => applyQuickPreset(0, 17, 0)}
                className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-[#e8ecde] hover:bg-[#d3dbc3] dark:bg-[#293121] dark:hover:bg-[#333d29] transition-colors cursor-pointer"
              >
                Hari Ini 17:00
              </button>
              <button
                type="button"
                onClick={() => applyQuickPreset(1, 9, 0)}
                className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-[#e8ecde] hover:bg-[#d3dbc3] dark:bg-[#293121] dark:hover:bg-[#333d29] transition-colors cursor-pointer"
              >
                Besok 09:00
              </button>
              <button
                type="button"
                onClick={() => applyQuickPreset(1, 23, 59)}
                className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-[#e8ecde] hover:bg-[#d3dbc3] dark:bg-[#293121] dark:hover:bg-[#333d29] transition-colors cursor-pointer"
              >
                Besok 23:59
              </button>
              {value && (
                <button
                  type="button"
                  onClick={() => {
                    onChange("");
                    setIsOpen(false);
                  }}
                  className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 transition-colors cursor-pointer ml-auto"
                >
                  Hapus
                </button>
              )}
            </div>

            {/* Month Header */}
            <div className="flex items-center justify-between pt-1 border-t border-[#d5dcce]/60 dark:border-[#333d29]/60">
              <button
                type="button"
                onClick={() =>
                  setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1))
                }
                className="p-1.5 rounded-lg hover:bg-[#e8ecde] dark:hover:bg-[#293121] transition-colors cursor-pointer"
                aria-label="Bulan sebelumnya"
              >
                <ChevronLeft size={15} />
              </button>
              <span className="text-xs font-extrabold tracking-tight">
                {MONTH_NAMES[viewMonth.getMonth()]} {viewMonth.getFullYear()}
              </span>
              <button
                type="button"
                onClick={() =>
                  setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1))
                }
                className="p-1.5 rounded-lg hover:bg-[#e8ecde] dark:hover:bg-[#293121] transition-colors cursor-pointer"
                aria-label="Bulan berikutnya"
              >
                <ChevronRight size={15} />
              </button>
            </div>

            {/* Day Headers + Grid */}
            <div>
              <div className="grid grid-cols-7 gap-1 mb-1 text-center text-[10px] font-bold text-[#656d4a] dark:text-[#a4ac86]">
                {DAY_HEADERS.map((d) => (
                  <div key={d}>{d}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {calendarDays.map((cell, idx) => {
                  const isSelected = selectedDate ? isSameDay(cell.date, selectedDate) : false;
                  const isTodayCell = isSameDay(cell.date, today);
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleSelectDay(cell.date)}
                      className={`h-8 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center justify-center ${
                        isSelected
                          ? "bg-[#333d29] text-[#f5f7f1] dark:bg-[#a4ac86] dark:text-[#161a12] font-bold shadow-xs"
                          : isTodayCell
                          ? "bg-[#e8ecde] dark:bg-[#293121] text-[#333d29] dark:text-[#f5f7f1] ring-1 ring-[#656d4a]"
                          : cell.isCurrentMonth
                          ? "hover:bg-[#e8ecde]/70 dark:hover:bg-[#293121] text-[#333d29] dark:text-[#f5f7f1]"
                          : "text-neutral-400 dark:text-neutral-600 hover:bg-[#e8ecde]/40 dark:hover:bg-[#293121]/50"
                      }`}
                    >
                      {cell.date.getDate()}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Time Controls */}
            <div className="pt-2.5 border-t border-[#d5dcce]/60 dark:border-[#333d29]/60 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#656d4a] dark:text-[#a4ac86]">
                  <Clock size={13} />
                  <span>Jam</span>
                </div>

                <div className="flex items-center gap-1.5">
                  <CustomSelect
                    ariaLabel="Jam"
                    variant="compact"
                    disablePortal
                    value={String(currentHour).padStart(2, "0")}
                    onChange={(val) => handleTimeChange(Number(val), currentMinute)}
                    className="w-16 font-mono font-bold"
                    options={Array.from({ length: 24 }, (_, h) => {
                      const val = String(h).padStart(2, "0");
                      return { value: val, label: val };
                    })}
                  />
                  <span className="font-bold text-xs">:</span>
                  <CustomSelect
                    ariaLabel="Menit"
                    variant="compact"
                    disablePortal
                    value={String(currentMinute).padStart(2, "0")}
                    onChange={(val) => handleTimeChange(currentHour, Number(val))}
                    className="w-16 font-mono font-bold"
                    options={Array.from({ length: 60 }, (_, m) => {
                      const val = String(m).padStart(2, "0");
                      return { value: val, label: val };
                    })}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1 flex-wrap">
                  {QUICK_TIMES.map((qt) => {
                    const [qh, qm] = qt.split(":").map(Number);
                    const active =
                      selectedDate &&
                      currentHour === qh &&
                      currentMinute === qm;
                    return (
                      <button
                        key={qt}
                        type="button"
                        onClick={() => handleTimeChange(qh || 0, qm || 0)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold border transition-colors cursor-pointer ${
                          active
                            ? "bg-[#333d29] text-[#f5f7f1] border-[#333d29] dark:bg-[#a4ac86] dark:text-[#161a12]"
                            : "bg-white dark:bg-[#20261b] border-[#d5dcce] dark:border-[#333d29] hover:bg-[#e8ecde] dark:hover:bg-[#293121]"
                        }`}
                      >
                        {qt}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="px-3 py-1 rounded-lg text-xs font-bold bg-[#333d29] hover:bg-[#414833] text-[#f5f7f1] transition-colors cursor-pointer shrink-0"
                >
                  Selesai
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
