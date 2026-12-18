import type { ReactNode } from "react";

export function WhatsAppLink({
  href,
  className,
  children,
  ariaLabel,
  inquiry
}: {
  href: string;
  className?: string;
  children: ReactNode;
  ariaLabel?: string;
  inquiry?: { name: string; code?: string; pack?: string };
}) {
  return (
    <a href={href} className={className} aria-label={ariaLabel} target="_blank" rel="noopener noreferrer"
      data-rg-inquiry={inquiry?.name} data-rg-code={inquiry?.code || undefined} data-rg-pack={inquiry?.pack}
      aria-haspopup={inquiry ? "dialog" : undefined}>
      {children}
    </a>
  );
}
