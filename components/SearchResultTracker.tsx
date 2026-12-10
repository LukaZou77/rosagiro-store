"use client";

import { useEffect } from "react";
import { trackShoppingStage } from "@/lib/shopping-journey-client";

export function SearchResultTracker({ found }: { found: boolean }) {
  useEffect(() => {
    trackShoppingStage(found ? "search_match" : "search_empty");
  }, [found]);
  return null;
}
