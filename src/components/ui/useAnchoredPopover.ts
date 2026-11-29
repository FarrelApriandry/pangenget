import { useState, useEffect, useCallback, type RefObject } from "react";

export interface PopoverCoords {
  top: number;
  left: number;
  width: number;
  openUpward: boolean;
}

/**
 * Compute viewport-safe portal coordinates anchored to a trigger element,
 * with automatic click-outside and Escape dismissal.
 */
export function useAnchoredPopover(
  isOpen: boolean,
  onClose: () => void,
  triggerRef: RefObject<HTMLElement | null>,
  popoverRef: RefObject<HTMLElement | null>,
  options: { estimatedHeight?: number; minWidth?: number; alignRight?: boolean } = {}
): PopoverCoords | null {
  const { estimatedHeight = 280, minWidth = 180, alignRight = false } = options;
  const [coords, setCoords] = useState<PopoverCoords | null>(null);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const spaceBelow = viewportH - rect.bottom;
    const spaceAbove = rect.top;

    const openUpward = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
    const width = Math.max(rect.width, minWidth);

    let left = alignRight ? rect.right - width : rect.left;
    if (left + width > viewportW - 12) {
      left = Math.max(12, viewportW - width - 12);
    }
    if (left < 12) {
      left = 12;
    }

    const top = openUpward ? rect.top - 6 : rect.bottom + 6;
    setCoords({ top, left, width, openUpward });
  }, [triggerRef, estimatedHeight, minWidth, alignRight]);

  useEffect(() => {
    if (!isOpen) {
      setCoords(null);
      return;
    }

    updatePosition();

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      onClose();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };

    const handleScrollOrResize = (e: Event) => {
      if (e.type === "scroll" && popoverRef.current?.contains(e.target as Node)) {
        return;
      }
      updatePosition();
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleScrollOrResize);
    window.addEventListener("scroll", handleScrollOrResize, true);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleScrollOrResize);
      window.removeEventListener("scroll", handleScrollOrResize, true);
    };
  }, [isOpen, onClose, triggerRef, popoverRef, updatePosition]);

  return coords;
}
