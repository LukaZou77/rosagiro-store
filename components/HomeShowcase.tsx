"use client";

import { Children, useState, useSyncExternalStore, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

const listWidth = "(min-width: 680px) and (max-width: 959px)";

function subscribe(listener: () => void) {
  const query = window.matchMedia(listWidth);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

function getLayout() {
  return window.matchMedia(listWidth).matches ? "list" : "carousel";
}

export function HomeShowcase({ children }: { children: ReactNode }) {
  const layout = useSyncExternalStore(subscribe, getLayout, () => "static");
  const carousel = layout === "carousel";
  const slides = Children.toArray(children);
  const [index, setIndex] = useState(0);
  const count = slides.length;
  const move = (step: number) => setIndex((current) => (current + step + count) % count);

  return (
    <aside
      className="hero-commerce-panel rg-showcase"
      data-carousel={carousel || undefined}
      aria-roledescription={carousel ? "carrossel" : undefined}
      aria-label="Produtos em destaque"
      onKeyDown={(event) => {
        if (!carousel || event.altKey || event.ctrlKey || event.metaKey || count < 2) return;
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const target = event.target as HTMLElement;
        const next = event.key === "Home" ? 0 : event.key === "End" ? count - 1 :
          (index + (event.key === "ArrowRight" ? 1 : -1) + count) % count;
        const parent = event.currentTarget;
        setIndex(next);
        if (target.closest(".rg-slide, .rg-dot")) {
          const selector = target.closest(".rg-dot") ? ".rg-dot" : ".hero-product";
          requestAnimationFrame(() => parent.querySelectorAll<HTMLElement>(selector)[next]?.focus({ preventScroll: true }));
        }
      }}
    >
      <div className="panel-heading">
        <p className="eyebrow">No catálogo</p>
        <strong>Destaques e campeões de venda</strong>
      </div>
      <div className="rg-slides" aria-live="polite" aria-atomic="true">
        {slides.map((slide, number) => (
          <div
            className="rg-slide"
            role="group"
            aria-label={`${number + 1} de ${count}`}
            data-active={number === index || undefined}
            inert={carousel && number !== index}
            onFocus={layout === "list" ? () => setIndex(number) : undefined}
            key={number}
          >
            {slide}
          </div>
        ))}
      </div>
      {count > 1 ? (
        <div className="rg-slide-actions">
          {slides.map((_, number) => (
            <button
              type="button"
              className="rg-dot"
              aria-label={`Ver destaque ${number + 1}`}
              aria-pressed={number === index}
              onClick={() => setIndex(number)}
              key={number}
            />
          ))}
          <button type="button" aria-label="Destaque anterior" onClick={() => move(-1)}><ChevronLeft size={19} aria-hidden /></button>
          <button type="button" aria-label="Próximo destaque" onClick={() => move(1)}><ChevronRight size={19} aria-hidden /></button>
        </div>
      ) : null}
    </aside>
  );
}
