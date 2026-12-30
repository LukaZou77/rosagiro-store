"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import styles from "./ProductBuying.module.css";

// Keep one button mounted, including its pending request and confirmation state.
export function ScrollPurchaseBar({ className, children }: { className: string; children: ReactNode }) {
  const slot = useRef<HTMLDivElement>(null);
  const [reservedHeight, setReservedHeight] = useState(0);

  useEffect(() => {
    const target = slot.current;
    if (!target || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(([entry]) => {
      const rect = entry.boundingClientRect;
      // Preserve the inline footprint so the content does not jump as it docks.
      setReservedHeight(!entry.isIntersecting && rect.bottom <= 0 ? rect.height : 0);
    }, { rootMargin: "0px 0px 100% 0px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  return (
    <div className={styles.purchaseSlot} data-docked={reservedHeight > 0 || undefined} style={{ height: reservedHeight || undefined }} ref={slot}>
      <div className={className}>{children}</div>
    </div>
  );
}
