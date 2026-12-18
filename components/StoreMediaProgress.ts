// Keep lazy, off-screen images from holding the page indicator open. The local
// placeholders and retry controls stay available after the four-second cap.
export function observeMediaProgress(setLoading: (loading: boolean) => void) {
  const pending = new Set<HTMLImageElement>();
  const visible = new Set<HTMLImageElement>();
  let start: ReturnType<typeof setTimeout> | undefined;
  let limit: ReturnType<typeof setTimeout> | undefined;

  function stop() {
    clearTimeout(start);
    clearTimeout(limit);
    start = limit = undefined;
  }

  function update() {
    if (!visible.size) {
      if (start !== undefined) {
        stop();
        setLoading(false);
      }
    } else if (start === undefined) {
      start = setTimeout(() => setLoading(true), 85);
      limit = setTimeout(() => setLoading(false), 4000);
    }
  }

  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const image = entry.target as HTMLImageElement;
      if (!pending.has(image)) continue;
      if (entry.isIntersecting && entry.intersectionRatio > 0 && !image.closest("[inert]")) visible.add(image);
      else visible.delete(image);
    }
    update();
  });

  function finish(image: HTMLImageElement) {
    if (!pending.delete(image)) return;
    observer.unobserve(image);
    if (visible.delete(image)) update();
  }

  return {
    watch(image: HTMLImageElement) {
      if (!image.matches(".hero-campaign-visual img, .hero-product img, .product-image img, .product-gallery-main img, .product-lightbox-stage img")) return;
      pending.add(image);
      observer.observe(image);
    },
    finish,
    prune() {
      for (const image of pending) if (!image.isConnected) finish(image);
    },
    dispose() {
      stop();
      observer.disconnect();
      pending.clear();
      visible.clear();
    }
  };
}
