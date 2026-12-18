"use client";

import { useLayoutEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useShopScope } from "./ShopScope";
import { InquiryDialog } from "./InquiryDialog";
import { productInquiry, type Inquiry } from "./inquiry";

type Visit = { inquiry: Inquiry; opener: HTMLAnchorElement; scope: string; path: string };

// One listener for the entire server-rendered grid, including streamed cards.
// The original href still works without JS, in a new tab, or with a modifier.
export function ProductInquiry() {
  const path = usePathname();
  const scope = useShopScope();
  const [visit, setVisit] = useState<Visit | null>(null);
  useLayoutEffect(() => {
    function open(event: MouseEvent) {
      if (!scope || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey ||
        event.altKey || event.shiftKey || !(event.target instanceof Element)) return;
      const link = event.target.closest<HTMLAnchorElement>("a[data-rg-inquiry]");
      if (!link) return;
      const { rgInquiry, rgCode, rgPack } = link.dataset;
      const inquiry = productInquiry(link.href, { rgInquiry, rgCode, rgPack });
      if (!inquiry) return;
      event.preventDefault();
      setVisit({ opener: link, inquiry, scope, path });
    }
    // Run before the document-level outbound analytics capture.
    window.addEventListener("click", open, true);
    return () => window.removeEventListener("click", open, true);
  }, [scope, path]);

  if (!visit) return null;
  if (visit.scope !== scope || visit.path !== path) {
    setVisit(null);
    return null;
  }
  return <InquiryDialog inquiry={visit.inquiry} opener={visit.opener} onDismiss={() => setVisit(null)} />;
}
