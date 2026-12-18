"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { PackageCheck, ZoomIn, ChevronLeft, ChevronRight, X } from "lucide-react";
import { isSourceBoardImage, OptimizedProductImage } from "@/components/OptimizedProductImage";
import {
  canUseGalleryHoverPointer,
  createAnimationFrameBatcher,
  galleryZoomPercent,
  type GalleryZoomBounds,
  type GalleryZoomPoint
} from "@/components/ProductGalleryPerformance";
import { isProductPackageImage } from "@/lib/product-package-images";

const PRODUCT_IMAGE_SELECT_EVENT = "rosagiro:select-product-image";

type ProductGalleryProps = {
  images: string[];
  productName: string;
};

type ProductGalleryCarouselProps = {
  gallery: string[];
  productName: string;
};

export function ProductGallery({ images, productName }: ProductGalleryProps) {
  const gallery = useMemo(() => Array.from(new Set(images.filter(Boolean))), [images]);
  const galleryKey = gallery.join("|");

  return <ProductGalleryCarousel gallery={gallery} key={galleryKey} productName={productName} />;
}

function ProductGalleryCarousel({ gallery, productName }: ProductGalleryCarouselProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const skipTap = useRef(false);
  const [isZooming, setIsZooming] = useState(false);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const mainRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);
  const hoverZoomEnabledRef = useRef(false);
  const zoomBoundsRef = useRef<GalleryZoomBounds | null>(null);
  const zoomingRef = useRef(false);
  const zoomFrameBatcherRef = useRef<ReturnType<typeof createAnimationFrameBatcher<GalleryZoomPoint>> | null>(null);

  const activeIndex = gallery[selectedIndex] ? selectedIndex : 0;
  const activeImage = gallery[activeIndex] || "";
  const activeIsPackageImage = isProductPackageImage(activeImage);
  const activeIsSourceBoardImage = isSourceBoardImage(activeImage);
  const activeIsBoardImage = activeIsPackageImage || activeIsSourceBoardImage;
  const hasCarousel = gallery.length > 1;

  const resetZoomTracking = useCallback(() => {
    zoomFrameBatcherRef.current?.cancel();
    zoomBoundsRef.current = null;
    hoverZoomEnabledRef.current = false;
    zoomingRef.current = false;
    setIsZooming(false);
  }, []);

  const measureZoomBounds = useCallback(() => {
    const target = mainRef.current;
    if (!target) return null;
    const hoverZoomEnabled =
      window.matchMedia("(hover: hover) and (pointer: fine)").matches &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    hoverZoomEnabledRef.current = hoverZoomEnabled;
    if (!hoverZoomEnabled) {
      zoomBoundsRef.current = null;
      return null;
    }

    const rect = target.getBoundingClientRect();
    const bounds = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    zoomBoundsRef.current = bounds;
    return bounds;
  }, []);

  useEffect(() => {
    const hoverQuery = window.matchMedia("(hover: hover) and (pointer: fine)");
    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const invalidateZoomGeometry = () => resetZoomTracking();

    window.addEventListener("resize", invalidateZoomGeometry, { passive: true });
    window.addEventListener("scroll", invalidateZoomGeometry, { passive: true, capture: true });
    hoverQuery.addEventListener("change", invalidateZoomGeometry);
    reducedMotionQuery.addEventListener("change", invalidateZoomGeometry);

    return () => {
      window.removeEventListener("resize", invalidateZoomGeometry);
      window.removeEventListener("scroll", invalidateZoomGeometry, true);
      hoverQuery.removeEventListener("change", invalidateZoomGeometry);
      reducedMotionQuery.removeEventListener("change", invalidateZoomGeometry);
      zoomFrameBatcherRef.current?.dispose();
      zoomFrameBatcherRef.current = null;
    };
  }, [resetZoomTracking]);

  useEffect(() => {
    if (!isLightboxOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus({ preventScroll: true });

    function handleDocumentKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Tab") {
        const dialog = document.querySelector(".product-lightbox");
        const focusableElements = Array.from(
          dialog?.querySelectorAll<HTMLElement>("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])") || [],
        ).filter((element) => !element.hasAttribute("disabled"));
        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (firstElement && lastElement) {
          if (event.shiftKey && document.activeElement === firstElement) {
            event.preventDefault();
            lastElement.focus();
          } else if (!event.shiftKey && document.activeElement === lastElement) {
            event.preventDefault();
            firstElement.focus();
          }
        }
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setIsLightboxOpen(false);
        resetZoomTracking();
        window.setTimeout(() => {
          (lastFocusedRef.current || mainRef.current)?.focus({ preventScroll: true });
        }, 0);
      }
      if (hasCarousel && event.key === "ArrowLeft") {
        event.preventDefault();
        resetZoomTracking();
        setSelectedIndex((current) => (current - 1 + gallery.length) % gallery.length);
      }
      if (hasCarousel && event.key === "ArrowRight") {
        event.preventDefault();
        resetZoomTracking();
        setSelectedIndex((current) => (current + 1 + gallery.length) % gallery.length);
      }
    }

    document.addEventListener("keydown", handleDocumentKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleDocumentKeyDown);
    };
  }, [gallery.length, hasCarousel, isLightboxOpen, resetZoomTracking]);

  useEffect(() => {
    function handleSkuImageSelect(event: Event) {
      const image = (event as CustomEvent<{ image?: string }>).detail?.image;
      if (!image) return;
      const nextIndex = gallery.indexOf(image);
      if (nextIndex < 0) return;
      resetZoomTracking();
      setSelectedIndex(nextIndex);
    }

    window.addEventListener(PRODUCT_IMAGE_SELECT_EVENT, handleSkuImageSelect);
    return () => window.removeEventListener(PRODUCT_IMAGE_SELECT_EVENT, handleSkuImageSelect);
  }, [gallery, resetZoomTracking]);

  function selectImage(index: number) {
    resetZoomTracking();
    setSelectedIndex(index);
  }

  function moveImage(step: number) {
    if (!hasCarousel) return;
    resetZoomTracking();
    setSelectedIndex((current) => (current + step + gallery.length) % gallery.length);
  }

  function openLightbox() {
    if (skipTap.current) {
      skipTap.current = false;
      return;
    }
    if (!activeImage) return;
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      lastFocusedRef.current = document.activeElement;
    }
    resetZoomTracking();
    setIsLightboxOpen(true);
  }

  function closeLightbox() {
    setIsLightboxOpen(false);
    resetZoomTracking();
    window.setTimeout(() => {
      (lastFocusedRef.current || mainRef.current)?.focus({ preventScroll: true });
    }, 0);
  }

  function handleMainKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Enter" || event.key === " ") {
      skipTap.current = false;
      event.preventDefault();
      openLightbox();
      return;
    }
    if (hasCarousel && event.key === "ArrowLeft") {
      event.preventDefault();
      moveImage(-1);
    }
    if (hasCarousel && event.key === "ArrowRight") {
      event.preventDefault();
      moveImage(1);
    }
  }

  function handlePointerEnter(event: PointerEvent<HTMLDivElement>) {
    if (!canUseGalleryHoverPointer(event)) {
      resetZoomTracking();
      return;
    }
    if (isLightboxOpen || activeIsBoardImage) return;
    measureZoomBounds();
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!canUseGalleryHoverPointer(event)) {
      resetZoomTracking();
      return;
    }
    if (isLightboxOpen) return;
    if (activeIsBoardImage) return;
    const bounds = zoomBoundsRef.current || measureZoomBounds();
    if (!bounds || !hoverZoomEnabledRef.current) return;

    if (!zoomFrameBatcherRef.current) {
      zoomFrameBatcherRef.current = createAnimationFrameBatcher<GalleryZoomPoint>({
        requestFrame: (callback) => window.requestAnimationFrame(callback),
        cancelFrame: (handle) => window.cancelAnimationFrame(handle),
        flush: (point) => {
          const target = mainRef.current;
          const currentBounds = zoomBoundsRef.current;
          if (!target || !currentBounds || !hoverZoomEnabledRef.current) return;
          const position = galleryZoomPercent(currentBounds, point);
          if (!position) return;
          target.style.setProperty("--zoom-x", `${position.x.toFixed(2)}%`);
          target.style.setProperty("--zoom-y", `${position.y.toFixed(2)}%`);
        }
      });
    }
    zoomFrameBatcherRef.current.schedule({ clientX: event.clientX, clientY: event.clientY });
    if (!zoomingRef.current) {
      zoomingRef.current = true;
      setIsZooming(true);
    }
  }

  function stopZoom() {
    resetZoomTracking();
  }

  if (!activeImage) {
    return (
      <div className="product-gallery-main placeholder">
        <span className="product-image-unavailable">Imagem indisponível</span>
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label={`Galeria de imagens de ${productName}`}
      onTouchStart={(event) => {
        skipTap.current = false;
        const touch = event.touches[0];
        swipe.current = hasCarousel && event.touches.length === 1 &&
          (event.target as Element).closest(".product-gallery-main, .product-lightbox-stage") &&
          !(event.target as Element).closest("button") ? { x: touch.clientX, y: touch.clientY } : null;
      }}
      onTouchCancel={() => { swipe.current = null; }}
      onTouchEnd={(event) => {
        const origin = swipe.current;
        swipe.current = null;
        const end = event.changedTouches[0];
        if (!origin || !end || event.touches.length) return;
        const dx = end.clientX - origin.x;
        if (Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(end.clientY - origin.y) * 1.5) {
          skipTap.current = true;
          moveImage(dx < 0 ? 1 : -1);
        }
      }}
      className={`product-gallery ${hasCarousel ? "has-carousel" : "single-image"}`}
    >
      <span className="rg-visually-hidden" role="status">Imagem {activeIndex + 1} de {gallery.length}</span>
      {hasCarousel ? (
        <div className="product-gallery-thumbs"
          onKeyDown={(event) => {
            if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
            const current = buttons.indexOf(event.target as HTMLButtonElement);
            const step = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
            const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 :
              (current + step + buttons.length) % buttons.length;
            buttons[next]?.focus();
            selectImage(next);
          }} aria-label="Imagens do produto">
          {gallery.map((image, index) => (
            <button
              aria-label={
                isProductPackageImage(image)
                  ? `Ver embalagem fechada de ${productName}`
                  : `Ver imagem ${index + 1} de ${productName}`
              }
              aria-pressed={index === activeIndex}
              className={`${index === activeIndex ? "active" : ""} ${isProductPackageImage(image) || isSourceBoardImage(image) ? "board-thumb" : ""}`}
              key={image}
              onClick={() => selectImage(index)}
              type="button"
            >
              <OptimizedProductImage src={image} alt="" width={72} height={72} sizes="72px" loading="lazy" />
            </button>
          ))}
        </div>
      ) : null}
      <div className={`product-gallery-viewer ${activeIsBoardImage ? "board-viewer" : ""}`}>
        {hasCarousel ? (
          <button
            aria-label="Imagem anterior"
            className="product-gallery-arrow previous"
            onClick={() => moveImage(-1)}
            type="button"
          >
            <ChevronLeft aria-hidden size={21} />
          </button>
        ) : null}
        <div
          aria-label={`Ver imagem ampliada de ${productName}`}
          aria-live="polite"
          className={`product-gallery-main ${isZooming && !activeIsBoardImage ? "zooming" : ""} ${activeIsBoardImage ? "source-board-main" : ""}`}
          onClick={openLightbox}
          onKeyDown={handleMainKeyDown}
          onPointerEnter={handlePointerEnter}
          onPointerLeave={stopZoom}
          onPointerMove={handlePointerMove}
          ref={mainRef}
          role="button"
          tabIndex={0}
        >
          <OptimizedProductImage
            alt={productName}
            key={activeImage}
            className="product-gallery-image"
            draggable={false}
            fill
            priority
            sizes="(min-width: 1280px) 48vw, (min-width: 960px) 698px, 100vw"
            src={activeImage}
          />
          {!activeIsBoardImage ? <span className="product-gallery-zoom-hint"><ZoomIn size={18} aria-hidden /></span> : null}
          {hasCarousel && !activeIsBoardImage ? <span className="product-gallery-count">{activeIndex + 1}/{gallery.length}</span> : null}
        </div>
        {activeIsBoardImage ? (
          <div className="product-gallery-board-meta">
            {activeIsPackageImage ? (
              <span className="product-gallery-package-badge">
                <PackageCheck size={15} strokeWidth={2.2} aria-hidden="true" />
                Embalagem fechada
              </span>
            ) : null}
            {hasCarousel ? <span className="product-gallery-count">{activeIndex + 1}/{gallery.length}</span> : null}
            <a className="product-board-original-link" href={activeImage} rel="noreferrer" target="_blank">
              Abrir imagem HD original
            </a>
          </div>
        ) : null}
        {hasCarousel ? (
          <button
            aria-label="Próxima imagem"
            className="product-gallery-arrow next"
            onClick={() => moveImage(1)}
            type="button"
          >
            <ChevronRight aria-hidden size={21} />
          </button>
        ) : null}
      </div>
      {isLightboxOpen ? (
        <div
          aria-label={`Imagem ampliada de ${productName}`}
          aria-modal="true"
          className="product-lightbox"
          onClick={closeLightbox}
          role="dialog"
        >
          <div className={`product-lightbox-panel ${activeIsBoardImage ? "board-lightbox" : ""} ${hasCarousel ? "has-carousel" : ""}`} onClick={(event) => event.stopPropagation()}>
            <div className="product-lightbox-header">
              <div>
                <strong>{productName}</strong>
                {activeIsPackageImage ? <span>Embalagem fechada do fabricante</span> : null}
                {hasCarousel ? <span role="status">Imagem {activeIndex + 1} de {gallery.length}</span> : null}
                {activeIsBoardImage ? (
                  <a className="product-board-original-link" href={activeImage} rel="noreferrer" target="_blank">
                    Abrir imagem HD original
                  </a>
                ) : null}
              </div>
              <button
                aria-label="Fechar imagem ampliada"
                className="product-lightbox-close"
                onClick={closeLightbox}
                ref={closeButtonRef}
                type="button"
              >
                <X aria-hidden size={21} />
              </button>
            </div>
            <div className="product-lightbox-stage">
              {hasCarousel ? (
                <button
                  aria-label="Imagem anterior"
                  className="product-lightbox-arrow previous"
                  onClick={() => moveImage(-1)}
                  type="button"
                >
                  <ChevronLeft aria-hidden size={21} />
                </button>
              ) : null}
              <OptimizedProductImage
                alt={productName}
                key={activeImage}
                className="product-lightbox-image"
                draggable={false}
                height={1200}
                sizes="96vw"
                src={activeImage}
                width={1200}
              />
              {hasCarousel ? (
                <button
                  aria-label="Próxima imagem"
                  className="product-lightbox-arrow next"
                  onClick={() => moveImage(1)}
                  type="button"
                >
                  <ChevronRight aria-hidden size={21} />
                </button>
              ) : null}
            </div>
            {hasCarousel ? (
              <div className="product-lightbox-thumbs" aria-label="Imagens ampliadas do produto">
                {gallery.map((image, index) => (
                  <button
                    aria-label={
                      isProductPackageImage(image)
                        ? `Ver embalagem fechada ampliada de ${productName}`
                        : `Ver imagem ampliada ${index + 1} de ${productName}`
                    }
                    aria-pressed={index === activeIndex}
                    className={`${index === activeIndex ? "active" : ""} ${isProductPackageImage(image) || isSourceBoardImage(image) ? "board-thumb" : ""}`}
                    key={image}
                    onClick={() => selectImage(index)}
                    type="button"
                  >
                    <OptimizedProductImage src={image} alt="" width={72} height={72} sizes="72px" loading="lazy" />
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
