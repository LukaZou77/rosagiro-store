"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardList, House, LayoutGrid, MessageCircle, ShoppingCart, Sparkles } from "lucide-react";
import { useCartBadge, openQuickCart } from "@/components/CartCount";
import { WhatsAppLink } from "@/components/WhatsAppLink";
import { orderTrackingPath } from "@/lib/site-config";

const navItems = [
  {
    href: "/",
    label: "Início",
    icon: House,
    isActive: (pathname: string) => pathname === "/"
  },
  {
    href: "/promocoes",
    label: "Ofertas",
    icon: Sparkles,
    isActive: (pathname: string) => pathname.startsWith("/promocoes")
  },
  {
    href: "/categoria/all",
    label: "Categorias",
    icon: LayoutGrid,
    isActive: (pathname: string) => pathname.startsWith("/categoria") || pathname.startsWith("/marcas")
  },
  {
    href: "/carrinho",
    label: "Carrinho",
    icon: ShoppingCart,
    isActive: (pathname: string) => pathname.startsWith("/carrinho") || pathname.startsWith("/checkout")
  },
  {
    href: orderTrackingPath,
    label: "Pedidos",
    icon: ClipboardList,
    isActive: (pathname: string) =>
      pathname === orderTrackingPath ||
      pathname.startsWith("/pedido/") ||
      pathname.startsWith("/pagamento-simulado/")
  }
];

export function MobileStoreNav({ whatsappHref }: { whatsappHref: string }) {
  const pathname = usePathname();
  const count = useCartBadge();

  return (
    <nav className="mobile-tabs" aria-label="Navegação principal">
      {navItems.map((item) => {
        const Icon = item.icon;
        const active = item.isActive(pathname);

        return (
          <Link prefetch={item.href === "/categoria/all" ? null : false} onClick={item.href === "/carrinho" ? openQuickCart : undefined} href={item.href} aria-current={active ? "page" : undefined} key={item.href}>
            <Icon aria-hidden="true" />
            {item.href === "/carrinho" ? <b className="rg-mobile-quantity" aria-label={`${count} no carrinho`}>{count}</b> : null}
            <span>{item.label}</span>
          </Link>
        );
      })}
      <WhatsAppLink
        className="mobile-tab-whatsapp"
        href={whatsappHref}
        ariaLabel="Abrir atendimento no WhatsApp"
      >
        <MessageCircle aria-hidden="true" />
        <span>WhatsApp</span>
      </WhatsAppLink>
    </nav>
  );
}
