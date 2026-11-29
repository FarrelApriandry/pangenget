import { useState, useRef, useEffect, useCallback, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { useAnchoredPopover } from "./useAnchoredPopover";

export interface CustomSelectOption {
  value: string;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
}

interface CustomSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: CustomSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  variant?: "default" | "compact" | "ghost";
  alignRight?: boolean;
  disablePortal?: boolean;
  className?: string;
  ariaLabel?: string;
}

export function CustomSelect({
  value,
  onChange,
  options,
  placeholder = "Pilih...",
  disabled = false,
  variant = "default",
  alignRight = false,
  disablePortal = false,
  className = "",
  ariaLabel,
}: CustomSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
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
    estimatedHeight: Math.min(260, options.length * 36 + 16),
    minWidth: variant === "ghost" ? 190 : 160,
    alignRight,
  });

  const selectedOption = options.find((opt) => opt.value === value);

  const toggleOpen = () => {
    if (disabled) return;
    setIsOpen((prev) => {
      const next = !prev;
      if (next) {
        const idx = options.findIndex((o) => o.value === value);
        setHighlightedIndex(idx >= 0 ? idx : 0);
      }
      return next;
    });
  };

  const selectOption = (opt: CustomSelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;

    if (!isOpen) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        const idx = options.findIndex((o) => o.value === value);
        setHighlightedIndex(idx >= 0 ? idx : 0);
        setIsOpen(true);
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % Math.max(1, options.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev - 1 + options.length) % Math.max(1, options.length));
    } else if (e.key === "Home") {
      e.preventDefault();
      setHighlightedIndex(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setHighlightedIndex(options.length - 1);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const target = options[highlightedIndex];
      if (target) selectOption(target);
    } else if (e.key === "Tab") {
      setIsOpen(false);
    }
  };

  const variantClasses =
    variant === "ghost"
      ? "px-2 py-1 text-xs font-semibold rounded-lg text-[#333d29] dark:text-[#f5f7f1] hover:bg-[#e8ecde]/70 dark:hover:bg-[#20261b]"
      : variant === "compact"
      ? "px-2.5 py-1.5 text-xs rounded-xl border border-[#d3dbc3] dark:border-[#333d29] bg-white dark:bg-[#161a12] text-[#333d29] dark:text-[#f5f7f1] hover:border-[#a4ac86] dark:hover:border-[#656d4a]"
      : "w-full px-2.5 py-1.5 lg:py-2 text-xs sm:text-sm rounded-lg border border-[#d5dcce] dark:border-[#333d29] bg-white dark:bg-[#293121] text-[#333d29] dark:text-[#f5f7f1] hover:border-[#a4ac86] dark:hover:border-[#656d4a]";

  const menuNode =
    isOpen && isMounted && coords ? (
      <div
        ref={popoverRef}
        role="listbox"
        style={
          disablePortal
            ? {
                position: "absolute",
                left: 0,
                right: 0,
                ...(coords.openUpward ? { bottom: "calc(100% + 4px)" } : { top: "calc(100% + 4px)" }),
              }
            : {
                position: "fixed",
                left: coords.left,
                width: coords.width,
                ...(coords.openUpward
                  ? { bottom: window.innerHeight - coords.top }
                  : { top: coords.top }),
              }
        }
        className="z-[140] max-h-56 overflow-y-auto rounded-xl border border-[#d3dbc3] dark:border-[#333d29] bg-[#f7f8f4]/98 dark:bg-[#1a1f15]/98 backdrop-blur-md shadow-xl p-1.5 animate-fade-in"
      >
        {options.map((opt, idx) => {
          const isSelected = opt.value === value;
          const isHighlighted = idx === highlightedIndex;
          return (
            <button
              key={opt.value}
              type="button"
              role="option"
              aria-selected={isSelected}
              disabled={opt.disabled}
              onMouseEnter={() => setHighlightedIndex(idx)}
              onClick={() => selectOption(opt)}
              className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs sm:text-sm transition-colors cursor-pointer disabled:opacity-40 ${
                isSelected
                  ? "bg-[#333d29] text-[#f5f7f1] dark:bg-[#a4ac86] dark:text-[#161a12] font-bold"
                  : isHighlighted
                  ? "bg-[#e8ecde] dark:bg-[#293121] text-[#333d29] dark:text-[#f5f7f1]"
                  : "text-[#333d29] dark:text-[#d3dbc3] hover:bg-[#e8ecde]/70 dark:hover:bg-[#293121]/80"
              }`}
            >
              <span className="flex items-center gap-2 min-w-0 truncate">
                {opt.icon && <span className="shrink-0">{opt.icon}</span>}
                <span className="truncate">{opt.label}</span>
              </span>
              {isSelected && <Check size={13} className="shrink-0 stroke-[2.75]" />}
            </button>
          );
        })}
      </div>
    ) : null;

  return (
    <div className={disablePortal ? "relative inline-block" : "contents"}>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleOpen}
        onKeyDown={handleKeyDown}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
        className={`inline-flex items-center justify-between gap-2 transition-colors focus:outline-none focus:ring-2 focus:ring-[#656d4a]/40 disabled:opacity-45 disabled:pointer-events-none cursor-pointer ${variantClasses} ${className}`}
      >
        <span className="flex items-center gap-1.5 min-w-0 truncate">
          {selectedOption?.icon && <span className="shrink-0">{selectedOption.icon}</span>}
          <span className="truncate">
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          size={14}
          className={`shrink-0 text-[#656d4a] dark:text-[#a4ac86] transition-transform duration-150 ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      {disablePortal ? menuNode : menuNode ? createPortal(menuNode, document.body) : null}
    </div>
  );
}
