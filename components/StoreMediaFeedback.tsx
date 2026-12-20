"use client";

import { useEffect, useState } from "react";
import { observeMediaProgress } from "./StoreMediaProgress";

// One capture listener for the storefront, including streamed recommendations.
// No extra requests on successful loads or per-card React state.
const selector = [
  ".cart-row img", ".quick-line img", ".completion-item img", "[data-reference] img",
  ".hero-campaign-visual img", ".hero-product img", ".product-image img",
  ".product-gallery-main img", ".product-lightbox-stage img",
  ".product-gallery-thumbs img", ".product-lightbox-thumbs img", ".guide-card-media img"
].join(",");

// The product recommendations stream inside Suspense. Don't annotate their SSR
// images until React has attached the corresponding boundary, even on errors.
const readySections = new WeakSet<Element>();
const mediaReady = "rg:streamed-media-ready";

function usesLocalOptimizer(image: HTMLImageElement) {
  return image.getAttribute("src")?.startsWith("/_next/image?") &&
    (!image.srcset || image.srcset.split(",").every(entry => entry.trim().startsWith("/_next/image?")));
}

export function StreamedMediaReady() {
  useEffect(() => {
    const section = document.querySelector("#conteudo-principal [data-rg-streamed-media]");
    if (!section) return;
    readySections.add(section);
    section.dispatchEvent(new Event(mediaReady, { bubbles: true }));
    return () => { readySections.delete(section); };
  }, []);
  return null;
}

export function StoreMediaFeedback() {
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const progress = observeMediaProgress(setLoading);
    // A broken origin must not cause a second wave of requests for a whole grid.
    let automaticRetries = 0;
    const retried = new WeakSet<HTMLImageElement>();
    const failed = new Map<HTMLImageElement, { remove: () => void; report: () => void }>();
    function reset(image: HTMLImageElement) {
      failed.get(image)?.remove();
      failed.delete(image);
    }

    function showError(image: HTMLImageElement) {
      if (!image.isConnected) return;
      const previous = failed.get(image);
      if (previous) {
        previous.report();
        return;
      }
      const frame = image.closest<HTMLElement>(
        ".hero-campaign-visual, .rg-slide, .product-card, .product-gallery-viewer, .product-lightbox-stage, .guide-card-grid, .cart-row, .quick-line, .completion-item, [data-reference], button"
      );
      if (!frame) return;
      const thumb = frame instanceof HTMLButtonElement;
      const trigger = thumb ? frame : document.createElement("button");
      const oldLabel = trigger.getAttribute("aria-label");
      const overlay = thumb ? document.createElement("span") : trigger;
      const focusTarget = image.closest<HTMLElement>("a,[role='button'],button") ??
        frame.closest(".product-lightbox")?.querySelector<HTMLElement>(".product-lightbox-close");
      overlay.className = "rg-retry-image";
      const small = thumb || frame.matches(".cart-row, .quick-line, .completion-item, [data-reference]");
      const report = () => {
        image.dataset.rgImage = "error";
        trigger.removeAttribute("aria-busy");
        overlay.textContent = small ? "Repetir" : "Tentar de novo";
      };
      report();
      trigger.setAttribute("aria-label", "Tentar carregar a imagem novamente: " + (image.alt || oldLabel || "foto"));
      trigger.type = "button";
      frame.append(overlay);
      // Keep controls out of links and labels, aligned over the failed image.
      let observer: ResizeObserver | undefined;
      if (frame.matches(".guide-card-grid, .cart-row, .quick-line, .completion-item, [data-reference], .product-card")) {
        observer = new ResizeObserver(() => {
          const bounds = frame.getBoundingClientRect();
          const photo = image.getBoundingClientRect();
          overlay.style.top = photo.top - bounds.top + photo.height / 2 + "px";
          overlay.style.left = photo.left - bounds.left + photo.width / 2 + "px";
          overlay.style.maxWidth = Math.max(44, photo.width - 4) + "px";
        });
        observer.observe(frame);
        observer.observe(image);
      }

      let timer: number | undefined;
      function retry(event?: Event) {
        event?.preventDefault();
        event?.stopPropagation();
        window.clearTimeout(timer);
        if (image.dataset.rgImage === "loading") return;
        image.dataset.rgImage = "loading";
        trigger.setAttribute("aria-busy", "true");
        overlay.textContent = small ? "…" : "Carregando…";
        progress.watch(image);
        // WebKit can reuse a failed preload when assigning the same src. For
        // our own optimizer both modes use same-origin credentials. Switching
        // mode starts a fresh selection without altering src, srcset or sizes.
        if (usesLocalOptimizer(image)) {
          image.crossOrigin = image.crossOrigin === "anonymous" ? "use-credentials" : "anonymous";
        } else {
          image.src = image.getAttribute("src") || image.src;
        }
      }

      if (usesLocalOptimizer(image) && !retried.has(image) && automaticRetries < 3) {
        const { src, srcset, sizes, currentSrc } = image;
        timer = window.setTimeout(() => {
          if (automaticRetries >= 3 || !image.isConnected || !image.complete || image.naturalWidth ||
              image.src !== src || image.srcset !== srcset || image.sizes !== sizes || image.currentSrc !== currentSrc ||
              !navigator.onLine || document.hidden || image.closest("[inert]")) return;
          const rect = image.getBoundingClientRect();
          if (!rect.width || !rect.height || rect.bottom <= 0 || rect.right <= 0 ||
              rect.top >= window.innerHeight || rect.left >= window.innerWidth) return;
          retried.add(image);
          automaticRetries++;
          retry();
        }, 900);
      }
      trigger.addEventListener("click", retry, true);
      failed.set(image, { report, remove: () => {
        window.clearTimeout(timer);
        observer?.disconnect();
        trigger.removeEventListener("click", retry, true);
        trigger.removeAttribute("aria-busy");
        if (oldLabel) trigger.setAttribute("aria-label", oldLabel);
        else trigger.removeAttribute("aria-label");
        if (document.activeElement === trigger) focusTarget?.focus({ preventScroll: true });
        overlay.remove();
      } });
    }

    function check(image: HTMLImageElement) {
      if (!image.matches(selector)) return;
      const section = image.closest("[data-rg-streamed-media]");
      if (section && !readySections.has(section)) return;
      if (!image.complete) {
        image.dataset.rgImage = "loading";
        progress.watch(image);
        return;
      }
      progress.finish(image);
      if (image.naturalWidth) {
        reset(image);
        image.dataset.rgImage = "loaded";
      } else showError(image);
    }
    function onImage(event: Event) {
      if (event.target instanceof HTMLImageElement) check(event.target);
    }
    function onMediaReady(event: Event) {
      if (event.target instanceof HTMLElement) event.target.querySelectorAll<HTMLImageElement>(selector).forEach(check);
    }
    const observer = new MutationObserver((changes) => {
      for (const image of failed.keys()) if (!image.isConnected) reset(image);
      if (changes.some(change => change.removedNodes.length)) progress.prune();
      for (const change of changes) {
        for (const node of change.addedNodes) {
          if (node instanceof HTMLImageElement) check(node);
          else if (node instanceof HTMLElement && node.childElementCount) {
            node.querySelectorAll<HTMLImageElement>("img").forEach(check);
          }
        }
      }
    });

    document.addEventListener("error", onImage, true);
    document.addEventListener("load", onImage, true);
    document.addEventListener(mediaReady, onMediaReady);
    const main = document.getElementById("conteudo-principal");
    if (main) {
      main.querySelectorAll<HTMLImageElement>(selector).forEach(check);
      observer.observe(main, { subtree: true, childList: true });
    }
    return () => {
      observer.disconnect();
      progress.dispose();
      document.removeEventListener(mediaReady, onMediaReady);
      document.removeEventListener("error", onImage, true);
      document.removeEventListener("load", onImage, true);
      for (const image of failed.keys()) reset(image);
    };
  }, []);
  return loading ? (
    <div className="rg-media-progress" role="status">
      <span className="rg-visually-hidden">Carregando imagens…</span>
    </div>
  ) : null;
}
