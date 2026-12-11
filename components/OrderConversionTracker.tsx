"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  purchaseStatusPollDelay,
  shouldPollPurchaseConfirmation
} from "@/lib/purchase-analytics";

type OrderConversionTrackerProps = {
  orderNumber: string;
  orderStatus: string;
  paymentConfirmed: boolean;
  totalCents: number;
  items: Array<{ productSlug: string; productName: string; productBrand: string; productSkuName: string | null; unitPriceCents: number; quantity: number }>;
};

const MIN_POLL_RESTART_INTERVAL_MS = 30_000;

export function OrderConversionTracker({ orderNumber, orderStatus, paymentConfirmed }: OrderConversionTrackerProps) {
  const router = useRouter();

  useEffect(() => {
    if (!shouldPollPurchaseConfirmation(orderStatus, paymentConfirmed)) return;

    let attempt = 0;
    let cancelled = false;
    let timeoutId: number | undefined;
    let lastRestartAt = -Infinity;

    function canRefresh() {
      return !cancelled && document.visibilityState === "visible" && navigator.onLine !== false;
    }

    function clearScheduledRefresh() {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      timeoutId = undefined;
    }

    function scheduleRefresh() {
      clearScheduledRefresh();
      if (!canRefresh()) return;
      const delay = purchaseStatusPollDelay(attempt);
      if (delay === null) return;

      timeoutId = window.setTimeout(() => {
        timeoutId = undefined;
        if (!canRefresh()) return;
        attempt += 1;
        router.refresh();
        scheduleRefresh();
      }, delay);
    }

    function scheduleReturnCheck() {
      if (!canRefresh()) {
        clearScheduledRefresh();
        return;
      }
      // Confirmation can arrive just after the first read on a returning phone.
      // Resume bounded polling, coalescing focus, restore and connectivity events.
      const now = performance.now();
      if (now - lastRestartAt >= MIN_POLL_RESTART_INTERVAL_MS) {
        lastRestartAt = now;
        attempt = 0;
      } else if (timeoutId !== undefined) {
        return;
      }
      scheduleRefresh();
    }

    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) scheduleReturnCheck();
    }

    document.addEventListener("visibilitychange", scheduleReturnCheck);
    window.addEventListener("focus", scheduleReturnCheck);
    window.addEventListener("pageshow", handlePageShow);
    window.addEventListener("online", scheduleReturnCheck);
    window.addEventListener("offline", clearScheduledRefresh);
    scheduleRefresh();
    return () => {
      cancelled = true;
      clearScheduledRefresh();
      document.removeEventListener("visibilitychange", scheduleReturnCheck);
      window.removeEventListener("focus", scheduleReturnCheck);
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("online", scheduleReturnCheck);
      window.removeEventListener("offline", clearScheduledRefresh);
    };
  }, [orderNumber, orderStatus, paymentConfirmed, router]);

  return null;
}
