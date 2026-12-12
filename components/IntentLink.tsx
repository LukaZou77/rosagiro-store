"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ComponentProps } from "react";

type IntentLinkProps = Omit<
  ComponentProps<typeof Link>,
  "href" | "prefetch" | "onPointerMove" | "onPointerLeave" | "onPointerCancel" | "onFocus"
> & { href: string };

// Avoid warming every route in a scrolling grid. Restore Next's default
// prefetch for one destination on deliberate hover or keyboard focus.
export function IntentLink({ href, ...props }: IntentLinkProps) {
  const [warmHref, setWarmHref] = useState<string>();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const disabled = props["aria-disabled"] === true || props["aria-disabled"] === "true";

  function cancelHover() {
    clearTimeout(timer.current);
    timer.current = undefined;
  }

  useEffect(() => cancelHover, [href]);

  return (
    <Link
      {...props}
      href={href}
      prefetch={!disabled && warmHref === href ? null : false}
      onPointerMove={(event) => {
        // A stationary pointer can enter a link when the page scrolls underneath it.
        if (disabled || event.pointerType !== "mouse" || event.buttons || warmHref === href || timer.current) return;
        timer.current = setTimeout(() => setWarmHref(href), 120);
      }}
      onPointerLeave={cancelHover}
      onPointerCancel={cancelHover}
      onFocus={(event) => {
        if (!disabled && event.currentTarget.matches(":focus-visible")) setWarmHref(href);
      }}
    />
  );
}
