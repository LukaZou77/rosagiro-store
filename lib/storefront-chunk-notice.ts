// Must work when the Next runtime itself fails. No automatic navigation,
// reinjection of executable assets or retries of checkout requests.
export const storefrontChunkNotice = String.raw`
(function () {
  if (!/^\/(?:$|produto\/|categoria\/|marcas(?:\/|$)|promocoes\/?$|guias(?:\/|$))/.test(location.pathname)) return;
  var page = location.href;
  function failed(event) {
    var script = event.target;
    if (!(script instanceof HTMLScriptElement) || !script.src || location.href !== page) return;
    var url = new URL(script.src);
    if (url.origin !== location.origin || !/^\/_next\/static\/chunks\/.+\.js$/.test(url.pathname)) return;
    window.removeEventListener("error", failed, true);
    function show() {
      if (location.href !== page || !document.body || document.getElementById("rg-load-notice")) return;
      var box = document.createElement("aside");
      box.id = "rg-load-notice";
      box.setAttribute("role", "status");
      box.innerHTML = '<span>Parte da página não carregou.</span><a>Reabrir página</a><button type="button" aria-label="Fechar aviso">×</button>';
      var link = box.querySelector("a");
      link.href = page.split("#")[0];
      var observer = new MutationObserver(checkPage);
      function dismiss() {
        observer.disconnect();
        window.removeEventListener("popstate", checkPage);
        window.removeEventListener("pagehide", dismiss);
        box.remove();
      }
      function checkPage() {
        if (location.href !== page || !box.isConnected) dismiss();
      }
      link.onclick = function (event) {
        if (location.href !== page) { event.preventDefault(); dismiss(); }
      };
      box.querySelector("button").onclick = dismiss;
      document.body.appendChild(box);
      observer.observe(document.body, { childList: true, subtree: true });
      window.addEventListener("popstate", checkPage);
      window.addEventListener("pagehide", dismiss);
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", show, { once: true });
    else show();
  }
  window.addEventListener("error", failed, true);
  window.addEventListener("load", function () {
    window.removeEventListener("error", failed, true);
  }, { once: true });
})();
`;
