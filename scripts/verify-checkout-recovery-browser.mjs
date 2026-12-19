import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "playwright";

// Run from the project root with `node scripts/verify-checkout-recovery-browser.mjs`.
// The browser uses the production CheckoutClient source with all requests intercepted.
const mocks = {
  "next/navigation": `const router = { refresh() { globalThis.refreshOrderSnapshot?.(); }, push(path) { globalThis.checkoutNavigationTarget = path; throw Error('simulated navigation failure'); } }; export function usePathname() { return window.location.pathname; } export function useRouter() { return router; }`,
  "next/link": `export default function Link({children, ...props}) { return <a {...props}>{children}</a> }`,
  "next/image": `export function getImageProps(props) { return { props }; } export default function Image(props) { return <img {...props} /> }`,
  "@/components/CustomerSession": `const customer = { name: 'Pessoa Teste', whatsapp: '11999999999' }; const requireCustomerSession = () => true; export function useCustomerSession() { return { customer, requireCustomerSession }; }`
};
const bundle = await build({
  stdin: {
    contents: `
      import { createRoot } from 'react-dom/client';
      import { CheckoutClient } from './components/CheckoutClient';
      import { MercadoPagoPaymentRecovery } from './components/MercadoPagoPaymentRecovery';
      import { OrderConversionTracker } from './components/OrderConversionTracker';
      const orderNumber = location.pathname.split('/')[2];
      const root = createRoot(document.getElementById('root'));
      function renderPage() {
        const paid = Boolean(globalThis.savedOrderPaid);
        root.render(orderNumber ? <>
          <OrderConversionTracker orderNumber={orderNumber} orderStatus={paid ? "PAID" : "PENDING_PAYMENT"} paymentConfirmed={paid} totalCents={1000} items={[]} />
          {paid ? <h1>Pagamento confirmado.</h1> : <div className="order-payment-recovery"><MercadoPagoPaymentRecovery orderNumber={orderNumber} supportHref="https://wa.me/5511999999999" refreshOrderOnFinalState /></div>}
        </> : <CheckoutClient trustSignals={[]} testPayments={new URLSearchParams(location.search).has("testPayments")} />);
      }
      globalThis.orderRefreshCount = 0;
      globalThis.refreshOrderSnapshot = () => { globalThis.orderRefreshCount++; renderPage(); };
      renderPage();
    `,
    loader: "tsx",
    resolveDir: process.cwd()
  },
  bundle: true, format: "iife", platform: "browser", jsx: "automatic", write: false,
  outfile: "checkout-bundle.js",
  define: { "process.env.NODE_ENV": '"development"', "process.env": "{}" },
  plugins: [{
    name: "browser-mocks",
    setup(build) {
      build.onResolve({ filter: /^next\/(navigation|link|image)$/ }, (args) => ({ path: args.path, namespace: "stub" }));
      build.onResolve({ filter: /^(?:@\/components\/|\.\/)CustomerSession$/ }, () => ({
        path: "@/components/CustomerSession", namespace: "stub"
      }));
      build.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({ contents: mocks[args.path], loader: "tsx", resolveDir: process.cwd() }));
    }
  }]
});
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]
});

const number = "RG-TESTE-1001";
const cart = [{ slug: "produto-teste", quantity: 12 }];
const companyDocument = "12.abc.345/01de-35";
const emailAddress = "teste@example.test";
const bundleJs = bundle.outputFiles.find((file) => file.path.endsWith("checkout-bundle.js")).text;
const bundleCss = bundle.outputFiles.find((file) => file.path.endsWith("checkout-bundle.css")).text;
const css = `${await readFile(new URL("../app/globals.css", import.meta.url), "utf8")}\n${bundleCss}`;

function checkoutStep(form, name) {
  return form.locator(`[data-checkout-step="${name}"]`);
}

async function advanceToPayment(form) {
  async function next(step) {
    const mobileBar = form.page().locator(".mobile-checkout-bar");
    if (await mobileBar.isVisible()) await form.page().locator(":focus").blur();
    const controls = await mobileBar.isVisible() ? mobileBar : checkoutStep(form, step);
    await controls.getByRole("button", { name: "Continuar", exact: true }).click();
  }
  await next("contact");
  const address = checkoutStep(form, "address");
  await address.locator('[name="cep"]').fill("01001-000");
  await address.locator('[name="state"]').selectOption("SP");
  await address.locator('[name="city"]').fill("São Paulo");
  await address.locator('[name="street"]').fill("Praça da Sé");
  await address.locator('[name="number"]').fill("1");
  await address.locator('[name="district"]').fill("Sé");
  await next("address");
  await checkoutStep(form, "payment").locator('[name="freightSeparateAccepted"]').check();
  assert.equal(await form.locator('[data-checkout-step="payment"].is-active').count(), 1);
}

async function verifyCepChanges(page, form, releaseDelayedCep, releaseGenericCep) {
  const address = checkoutStep(form, "address");
  const payment = checkoutStep(form, "payment");
  const field = (name) => address.locator(`[name="${name}"]`);
  const continueAddress = address.getByRole("button", { name: "Continuar", exact: true });
  const status = address.locator("#checkout-cep-status");
  const search = address.getByRole("combobox", { name: "Buscar rua pelo ViaCEP" });
  const deliveryFields = ["state", "city", "street", "district", "number", "complement"];

  await payment.getByRole("button", { name: "Voltar", exact: true }).click();
  await field("complement").fill("Fundos");
  await field("cep").fill("8874");
  for (const name of deliveryFields) assert.equal(await field(name).inputValue(), "");
  await continueAddress.click();
  assert.equal(await field("cep").getAttribute("aria-invalid"), "true");

  await field("cep").fill("88745-000");
  await status.filter({ hasText: "Buscando CEP" }).waitFor();
  assert.equal(await continueAddress.isDisabled(), true);
  for (const name of deliveryFields) assert.equal(await field(name).inputValue(), "");
  await field("street").fill("Rua Preenchida Manualmente");
  await field("number").fill("25");
  releaseGenericCep();
  await status.filter({ hasText: "CEP encontrado. Preencha os dados" }).waitFor();
  assert.equal(await field("state").inputValue(), "SC");
  assert.equal(await field("city").inputValue(), "Capivari de Baixo");
  assert.equal(await field("street").inputValue(), "Rua Preenchida Manualmente");
  assert.equal(await field("district").inputValue(), "");
  assert.equal(await field("number").inputValue(), "25");
  assert.equal(await field("complement").inputValue(), "");
  await continueAddress.click();
  assert.equal(await field("district").getAttribute("aria-invalid"), "true");

  await Promise.all([
    page.waitForRequest("https://viacep.com.br/ws/01310100/json/", { timeout: 8_000 }),
    field("cep").fill("01310100")
  ]).catch(async (error) => {
    throw new Error(`Delayed CEP lookup did not start. CEP: ${await field("cep").inputValue()}, status: ${await status.innerText()}`, { cause: error });
  });
  await field("state").selectOption("SP");
  await field("city").fill("São Paulo");
  await field("street").fill("Rua Temporária");
  await field("district").fill("Bela Vista");
  await field("number").fill("10");
  await form.evaluate((node) => node.requestSubmit());
  await form.getByText("Aguarde a consulta do endereço para continuar.", { exact: true }).waitFor();
  assert.equal(await address.evaluate((step) => step.classList.contains("is-active")), true);
  await field("cep").fill("22290-040");
  await field("district").fill("Bairro conferido manualmente");
  await status.filter({ hasText: "Endereço encontrado" }).waitFor();
  const lateResponse = page.waitForResponse("https://viacep.com.br/ws/01310100/json/");
  releaseDelayedCep();
  await (await lateResponse).finished();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  assert.equal(await field("cep").inputValue(), "22290-040");
  assert.equal(await field("state").inputValue(), "RJ");
  assert.equal(await field("street").inputValue(), "Rua General Severiano");
  assert.equal(await field("district").inputValue(), "Bairro conferido manualmente");

  await field("cep").fill("99999-999");
  await status.filter({ hasText: "CEP não encontrado" }).waitFor();
  for (const name of deliveryFields) assert.equal(await field(name).inputValue(), "");
  await field("state").selectOption("SP");
  await field("city").fill("São Paulo");
  await field("street").fill("Rua Entrada Manual");
  await field("district").fill("Centro");
  await field("number").fill("95");
  await field("complement").fill("Apartamento 10");
  await continueAddress.click();
  assert.equal(await payment.evaluate((step) => step.classList.contains("is-active")), true);
  await payment.getByRole("button", { name: "Voltar", exact: true }).click();

  await search.fill("Jardim");
  await address.getByRole("button", { name: /Rua Jardim/ }).click();
  await address.locator(".address-search-status.success").filter({ hasText: "Endereço selecionado" }).waitFor();
  assert.equal(await field("cep").inputValue(), "04543-011");
  assert.equal(await field("street").inputValue(), "Rua Jardim");
  for (const name of ["district", "number", "complement"]) assert.equal(await field(name).inputValue(), "");
  await continueAddress.click();
  assert.equal(await field("number").getAttribute("aria-invalid"), "true");
  await field("number").fill("51");
  await field("district").fill("Vila Olímpia");
  await continueAddress.click();
  assert.equal(await payment.evaluate((step) => step.classList.contains("is-active")), true);
}

try {
  const context = await browser.newContext({ serviceWorkers: "block" });
  const page = await context.newPage();
  const requests = [];
  const createdAttempts = new Set();
  const paymentChecks = [];
  const handoffs = [];
  const pageErrors = [];
  let failNextSummary = false;
  let mockResponse = "non-json";
  let mockPaymentStatus = "PENDING";
  let mockPaymentHeaders = { "X-RosaGiro-Payment-Provider": "MERCADO_PAGO" };
  let mockVerificationState = "review";
  let releaseDelayedCep;
  let releaseGenericCep;
  const delayedCep = new Promise((resolve) => { releaseDelayedCep = resolve; });
  const genericCep = new Promise((resolve) => { releaseGenericCep = resolve; });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await context.route("**/*", async (route) => {
    const { origin, pathname: path } = new URL(route.request().url());
    if (origin === "https://viacep.com.br") {
      if (path === "/ws/01310100/json/") await delayedCep;
      if (path === "/ws/88745000/json/") await genericCep;
      const cepData = {
        "/ws/01001000/json/": { uf: "SP", localidade: "São Paulo", logradouro: "Praça da Sé", bairro: "Sé" },
        "/ws/88745000/json/": { uf: "SC", localidade: "Capivari de Baixo", logradouro: "", bairro: "" },
        "/ws/01310100/json/": { uf: "SP", localidade: "São Paulo", logradouro: "Avenida Paulista", bairro: "Bela Vista" },
        "/ws/22290040/json/": { uf: "RJ", localidade: "Rio de Janeiro", logradouro: "Rua General Severiano", bairro: "Botafogo" }
      };
      return route.fulfill({
        headers: { "access-control-allow-origin": "*" },
        json: cepData[path] || { erro: true }
      });
    }
    if (origin !== "http://127.0.0.1:9242") return route.abort();
    if (path === "/" || path === `/pedido/${number}`) return route.fulfill({ contentType: "text/html; charset=utf-8", body: `<meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/checkout.css"><div id="root"></div><nav class="mobile-tabs"><a href="/">Loja</a></nav><script src="/checkout-bundle.js"></script>` });
    if (path === "/checkout.css") return route.fulfill({ contentType: "text/css", body: css });
    if (path === "/checkout-bundle.js") return route.fulfill({ contentType: "text/javascript", body: bundleJs });
    if (path === "/api/cart/summary") {
      if (failNextSummary) {
        failNextSummary = false;
        return route.fulfill({ status: 503, json: { error: "Resumo temporariamente indisponível." } });
      }
      const { items } = route.request().postDataJSON();
      const lines = items.map((item) => ({
        ...item,
        name: "Produto Teste", brandName: "Marca", available: true, packageValid: true,
        priceCents: 5_000, packagePriceCents: 60_000, packagePieces: 12, packageCount: item.quantity / 12,
        lineTotalCents: item.quantity * 5_000
      }));
      const subtotalCents = lines.reduce((sum, line) => sum + line.lineTotalCents, 0);
      return route.fulfill({ json: {
        lines, subtotalCents, totalCents: subtotalCents, minimumReached: true, packageReady: true, recommendations: []
      } });
    }
    if (path === "/api/address/autocomplete") return route.fulfill({ json: {
      status: "OK",
      suggestions: [{ placeId: "viacep:04543011", mainText: "Rua Jardim", secondaryText: "São Paulo", fullText: "Rua Jardim, São Paulo" }]
    } });
    if (path === "/api/address/place-details") return route.fulfill({ json: {
      status: "OK",
      address: { cep: "04543-011", state: "SP", city: "São Paulo", street: "Rua Jardim", district: "" }
    } });
    if (path === "/api/orders") {
      const request = route.request().postDataJSON();
      requests.push(request);
      if (mockResponse === "non-json") return route.fulfill({ status: 502, contentType: "text/html", body: "<h1>Erro</h1>" });
      if (mockResponse === "rejected") return route.fulfill({ status: 400, json: { error: "Confira o endereço.", orderCreated: false } });
      if (mockResponse === "lost-before-creation") {
        if (!request.checkoutRecoveryKey) return route.abort("connectionreset");
        return route.fulfill({ status: 400, json: {
          error: "O pedido anterior não chegou a ser registrado. Confira seu carrinho e envie o pedido novamente.", orderCreated: false
        } });
      }
      const order = { orderNumber: number, orderCreated: true, redirectTo: `/pedido/${number}`, externalRedirect: false };
      if (mockResponse === "new-mp" || mockResponse === "existing-mp") {
        return route.fulfill({ json: {
          ...order, paymentProvider: "MERCADO_PAGO", externalRedirect: true, firstHandoff: mockResponse === "new-mp",
          redirectTo: "https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=TEST"
        } });
      }
      if (mockResponse === "local") {
        return route.fulfill({ json: { ...order, redirectTo: `/pagamento-simulado/${number}` } });
      }
      if (mockResponse === "lost-after-creation") {
        createdAttempts.add(request.checkoutAttemptId);
        return route.abort("connectionreset");
      }
      if (request.checkoutRecoveryKey) {
        assert.equal(createdAttempts.has(request.checkoutAttemptId), true);
        return route.fulfill({ json: order });
      }
      if (mockResponse === "pending") {
        return route.fulfill({ status: 202, json: { ...order, paymentPending: true, error: "Seu pedido foi salvo." } });
      }
      return route.fulfill({ json: order });
    }
    if (path === `/pedido/${number}/pagamento` && route.request().method() === "GET") {
      handoffs.push(path);
      return route.fulfill({ contentType: "text/html", body: "<h1>Hosted checkout</h1>" });
    }
    if (path === `/pedido/${number}/pagamento` && route.request().method() === "HEAD") {
      if (!mockPaymentHeaders) return route.fulfill({ status: 403 });
      return route.fulfill({ status: 200, headers: {
        "X-RosaGiro-Payment-Status": mockPaymentStatus,
        ...mockPaymentHeaders
      } });
    }
    if (path === `/pedido/${number}/pagamento/verificar` && route.request().method() === "POST") {
      paymentChecks.push(route.request().postDataJSON());
      if (mockVerificationState === "access") return route.fulfill({ status: 403 });
      return route.fulfill({ json: { state: mockVerificationState } });
    }
    return route.abort();
  });
  await context.addInitScript((initialCart) => {
    if (localStorage.getItem("bela-viva-cart") === null) localStorage.setItem("bela-viva-cart", JSON.stringify(initialCart));
    const originalFetch = window.fetch;
    window.fetch = (input, init) =>
      // Exercise the stale-response guard independently of transport cancellation.
      originalFetch(input, String(input).includes("/ws/01310100/") ? { ...init, signal: undefined } : init);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { async writeText(value) {
        if (window.rejectClipboardWrite) throw new Error("Clipboard blocked");
        window.copiedOrderNumber = value;
      } }
    });
  }, cart);

  // On the second phone, the buyer can return to a still-open order after polling has ended.
  const lateOrder = await context.newPage();
  await lateOrder.clock.install();
  await lateOrder.goto(`http://127.0.0.1:9242/pedido/${number}`);
  const lateVerify = lateOrder.getByRole("button", { name: "Verificar pagamento" });
  async function exhaustAutomaticChecks() {
    await lateVerify.waitFor();
    for (let attempt = 0; attempt < 11; attempt++) await lateOrder.clock.fastForward(60_000);
    assert.equal(await lateOrder.evaluate(() => window.orderRefreshCount), 11);
  }
  await exhaustAutomaticChecks();
  const priorRefreshes = await lateOrder.evaluate(() => window.orderRefreshCount);
  await lateOrder.evaluate(() => {
    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await lateOrder.clock.fastForward(2_000);
  assert.equal(await lateOrder.evaluate(() => window.orderRefreshCount), priorRefreshes + 1, "Restoring the order should read its latest status once");
  assert.equal(await lateVerify.count(), 1);
  await lateOrder.evaluate(() => {
    window.savedOrderPaid = true;
    window.dispatchEvent(new Event("focus"));
  });
  await lateOrder.clock.fastForward(2_000);
  assert.equal(await lateOrder.evaluate(() => window.orderRefreshCount), priorRefreshes + 1);
  await lateOrder.clock.fastForward(1_000);
  assert.equal(await lateOrder.evaluate(() => window.orderRefreshCount), priorRefreshes + 2, "Confirmation after reconnect must also reach the open order");
  await lateOrder.getByRole("heading", { name: "Pagamento confirmado." }).waitFor();
  assert.equal(await lateOrder.getByRole("button", { name: "Verificar pagamento" }).count(), 0);
  await lateOrder.clock.fastForward(60_000);
  assert.equal(await lateOrder.evaluate(() => window.orderRefreshCount), priorRefreshes + 2);

  // A buyer who keeps the page in front can still check after the automatic window.
  await lateOrder.reload();
  await exhaustAutomaticChecks();
  mockVerificationState = "access";
  await lateVerify.click();
  const recoverLink = lateOrder.getByRole("link", { name: "Acompanhar pedido", exact: true });
  assert.equal(await recoverLink.getAttribute("href"), `/acompanhar-pedido?pedido=${number}`);
  assert.equal(await lateOrder.getByRole("link", { name: "Continuar pagamento no Mercado Pago" }).count(), 0);
  assert.deepEqual(paymentChecks.splice(0), [{}]);
  await lateOrder.evaluate(() => { window.savedOrderPaid = true; });
  mockVerificationState = "paid";
  await lateVerify.click();
  await lateOrder.getByRole("heading", { name: "Pagamento confirmado." }).waitFor();
  assert.equal(await lateVerify.count(), 0);
  assert.deepEqual(paymentChecks.splice(0), [{}]);
  mockVerificationState = "review";
  await lateOrder.close();

  await page.goto("http://127.0.0.1:9242/");
  const form = page.locator("#checkout-form");
  const email = form.getByRole("textbox", { name: "E-mail", exact: true });
  const document = form.getByRole("textbox", { name: "CPF ou CNPJ", exact: true });
  const continueContact = checkoutStep(form, "contact").getByRole("button", { name: "Continuar", exact: true });
  const confirmationHeading = page.getByRole("heading", { name: "Pedido criado.", exact: true });
  const orderNumber = page.getByRole("textbox", { name: "Número do pedido", exact: true });
  const copyNumber = page.getByRole("button", { name: "Copiar número do pedido", exact: true });
  const orderDetails = page.getByRole("link", { name: "Ver detalhes do pedido", exact: true });
  const trackOrder = page.getByRole("link", { name: "Acompanhar pedido", exact: true });
  const verifyPayment = page.getByRole("button", { name: "Verificar pagamento", exact: true });
  const paymentLink = page.getByRole("link", { name: "Continuar pagamento no Mercado Pago", exact: true });

  await email.fill("teste");
  await continueContact.click();
  assert.equal(await email.getAttribute("aria-invalid"), "true");
  assert.equal(await email.getAttribute("aria-describedby"), "checkout-step-error");
  await email.and(page.locator(":focus")).waitFor();
  await email.fill(emailAddress);
  await document.fill("12.ABC.345/01DE-36");
  await continueContact.click();
  assert.equal(await document.getAttribute("aria-invalid"), "true");
  assert.equal(await document.getAttribute("aria-describedby"), "checkout-document-help checkout-step-error");
  await document.and(page.locator(":focus")).waitFor();
  await document.fill(companyDocument);
  await document.evaluate((input) => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true }));
    input.form.requestSubmit();
  });
  assert.equal(await form.locator('[data-checkout-step="contact"].is-active').count(), 1);

  failNextSummary = true;
  const changedCart = [{ ...cart[0], quantity: 24 }];
  await page.evaluate((items) => {
    localStorage.setItem("bela-viva-cart", JSON.stringify(items));
    window.dispatchEvent(new Event("bela-viva-cart-changed"));
  }, changedCart);
  await page.getByRole("heading", { name: "Resumo indisponível." }).waitFor();
  await page.getByRole("button", { name: "Tentar novamente" }).click();
  await form.waitFor();
  assert.equal(page.url(), "http://127.0.0.1:9242/");
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("bela-viva-cart"))), changedCart);
  assert.equal(await email.inputValue(), emailAddress);
  assert.equal(await document.inputValue(), companyDocument);
  assert.equal(requests.length, 0);
  await advanceToPayment(form);
  await form.evaluate((node) => { node.requestSubmit(); node.requestSubmit(); });

  const verify = page.getByRole("button", { name: "Verificar pedido", exact: true });
  await verify.waitFor();
  assert.equal(await verify.isEnabled(), true);
  assert.equal(requests.length, 1);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("bela-viva-cart"))[0].quantity), 24);
  assert.equal(requests[0].customer.cpf, companyDocument);
  assert.match(requests[0].checkoutAttemptId, /^[0-9a-f-]{36}$/);
  await page.reload();
  await verify.waitFor();
  assert.equal(requests.length, 1);

  mockResponse = "rejected";
  await verify.click();
  await page.getByRole("alert").filter({ hasText: "Confira o endereço." }).waitFor();
  assert.deepEqual(requests[1], requests[0]);
  assert.equal(await form.locator('[name="email"]').inputValue(), emailAddress);
  assert.equal(await form.locator('[name="street"]').inputValue(), "Praça da Sé");
  assert.equal(await form.locator('[name="freightSeparateAccepted"]').isChecked(), true);
  assert.equal(await page.evaluate(() => sessionStorage.getItem("rosagiro:checkout-recovery:v1")), null);
  await verifyCepChanges(page, form, releaseDelayedCep, releaseGenericCep);

  mockResponse = "pending";
  await form.evaluate((node) => node.requestSubmit());
  await confirmationHeading.waitFor();
  assert.equal(await orderNumber.inputValue(), number);
  assert.equal(await orderDetails.getAttribute("href"), `/pedido/${number}`);
  assert.equal(await trackOrder.getAttribute("href"), `/acompanhar-pedido?pedido=${number}`);
  assert.equal(page.url(), "http://127.0.0.1:9242/");
  assert.equal(await page.evaluate(() => window.checkoutNavigationTarget), undefined);
  await copyNumber.click();
  await page.getByRole("status").filter({ hasText: "Número do pedido copiado." }).waitFor();
  assert.equal(await page.evaluate(() => window.copiedOrderNumber), number);
  await page.evaluate(() => { window.rejectClipboardWrite = true; });
  await copyNumber.click();
  await page.getByRole("status").filter({ hasText: "Use a opção de copiar do seu aparelho" }).waitFor();
  assert.equal(await orderNumber.evaluate((input) => input.value.slice(input.selectionStart, input.selectionEnd)), number);
  assert.notEqual(requests[2].checkoutAttemptId, requests[0].checkoutAttemptId);
  assert.deepEqual(requests[2].address, {
    cep: "04543-011", state: "SP", city: "São Paulo", street: "Rua Jardim",
    number: "51", complement: "", district: "Vila Olímpia"
  });
  assert.equal(await page.evaluate(() => localStorage.getItem("bela-viva-cart")), "[]");
  const confirmedRecord = await page.evaluate(() => localStorage.getItem("rosagiro:checkout-recovery:v2"));
  assert.match(confirmedRecord, new RegExp(number));
  assert.doesNotMatch(confirmedRecord, /teste@example.test|12\.abc\.345\/01de-35|Rua Jardim/);
  const sessionReceipt = await page.evaluate(() => sessionStorage.getItem("rosagiro:checkout-recovery:v1"));
  assert.doesNotMatch(sessionReceipt, /teste@example.test|12\.abc\.345\/01de-35|Rua Jardim/);
  await page.reload();
  await orderDetails.waitFor();
  assert.equal(await orderNumber.inputValue(), number);
  assert.equal(await paymentLink.count(), 0);
  assert.equal(paymentChecks.length, 0);
  await verifyPayment.click();
  await page.getByRole("status").filter({ hasText: "Pagamento precisa de conferência" }).waitFor();
  assert.equal(await paymentLink.count(), 0);
  await page.getByRole("link", { name: "Conferir pagamento pelo WhatsApp", exact: true }).waitFor();
  mockPaymentStatus = "MERCADO_PAGO";
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  assert.equal(await paymentLink.count(), 0);
  mockVerificationState = "available";
  await verifyPayment.press("Enter");
  assert.equal(await paymentLink.getAttribute("href"), `/pedido/${number}/pagamento`);
  await page.getByText(/Para Pix, use o código gerado lá/).waitFor();
  assert.deepEqual(paymentChecks, [{}, {}]);

  const paymentCard = page.getByRole("region", { name: "Pagamento pelo Mercado Pago" });
  const originalPaymentCard = await paymentCard.elementHandle();
  mockPaymentStatus = "PROCESSING";
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await paymentCard.getByText("Pagamento em processamento", { exact: true }).waitFor({ timeout: 5_000 });
  assert.equal(await paymentLink.count(), 0);
  await verifyPayment.click();
  await paymentLink.waitFor();

  mockPaymentStatus = "MERCADO_PAGO";
  const neutralStatus = page.waitForResponse((response) =>
    response.url().endsWith(`/pedido/${number}/pagamento`) && response.request().method() === "HEAD"
  );
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const neutralHeaders = await (await neutralStatus).allHeaders();
  assert.equal(neutralHeaders["x-rosagiro-payment-status"], "MERCADO_PAGO");
  assert.equal(await paymentLink.count(), 1);

  mockPaymentStatus = "REVIEW";
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await paymentCard.getByText("Pagamento precisa de conferência").waitFor();
  assert.equal(await paymentLink.count(), 0);

  mockVerificationState = "paid";
  await verifyPayment.click();
  await paymentCard.getByText("Pagamento confirmado", { exact: true }).waitFor();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await paymentCard.getByText("Pagamento precisa de conferência").waitFor();
  assert.equal(await paymentCard.getByText("Pagamento confirmado", { exact: true }).count(), 0);
  assert.equal(await originalPaymentCard.evaluate((card) => card.isConnected), true);
  await originalPaymentCard.dispose();

  mockPaymentStatus = "MERCADO_PAGO";
  mockVerificationState = "available";

  await page.evaluate((initialCart) => {
    localStorage.setItem("bela-viva-cart", JSON.stringify(initialCart));
    localStorage.removeItem("rosagiro:checkout-recovery:v2");
    sessionStorage.removeItem("rosagiro:checkout-recovery:v1");
  }, cart);
  await page.reload();
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === window.sessionStorage && key === "rosagiro:checkout-recovery:v1") throw Error("Storage blocked");
      return save.call(this, key, value);
    };
  });
  mockResponse = "non-json";
  await email.fill(emailAddress);
  await document.fill("280.012.389-38");
  await advanceToPayment(form);
  await form.evaluate((node) => node.requestSubmit());
  await verify.waitFor();
  assert.equal(await page.getByRole("alert").filter({ hasText: "não conseguiu guardar os dados de recuperação" }).count(), 0);
  assert.equal(await page.evaluate(() => sessionStorage.getItem("rosagiro:checkout-recovery:v1")), null);
  assert.match(await page.evaluate(() => localStorage.getItem("rosagiro:checkout-recovery:v2")), /checkoutRecoveryKey/);

  mockResponse = "success";
  await verify.click();
  await confirmationHeading.waitFor();
  assert.equal(page.url(), "http://127.0.0.1:9242/");
  assert.equal(await page.evaluate(() => window.checkoutNavigationTarget), undefined);
  assert.deepEqual(requests[4], requests[3]);
  assert.equal(await orderDetails.getAttribute("href"), `/pedido/${number}`);
  assert.equal(await paymentLink.count(), 0);
  await verifyPayment.click();
  assert.equal(await paymentLink.getAttribute("href"), `/pedido/${number}/pagamento`);
  mockPaymentStatus = "PAID";
  await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
  await page.getByRole("status").filter({ hasText: "Pagamento confirmado." }).waitFor();
  assert.equal(await paymentLink.count(), 0);
  assert.equal(await page.evaluate(() => localStorage.getItem("bela-viva-cart")), "[]");

  await page.clock.install();
  await page.goto(`http://127.0.0.1:9242/pedido/${number}`);
  await verifyPayment.click();
  await paymentLink.waitFor();
  await page.clock.fastForward(90_000);
  const expiredPayment = paymentCard.getByText("Verificação de pagamento expirada", { exact: true });
  await expiredPayment.waitFor({ timeout: 5_000 });
  assert.equal(await paymentLink.count(), 0);

  await verifyPayment.click();
  await paymentLink.waitFor();
  const tabResumeTime = await page.evaluate(() => Date.now() + 90_000);
  // A sleeping tab's wall time may advance without running its payment timer.
  await page.clock.setSystemTime(tabResumeTime);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expiredPayment.waitFor({ timeout: 5_000 });
  assert.equal(await paymentLink.count(), 0);
  await verifyPayment.click();
  await paymentLink.waitFor();
  assert.equal(await paymentLink.getAttribute("href"), `/pedido/${number}/pagamento`);

  const clickAfterExpiryTime = await page.evaluate(() => Date.now() + 90_000);
  await page.clock.setSystemTime(clickAfterExpiryTime);
  await paymentLink.evaluate((link) => link.click());
  await expiredPayment.waitFor({ timeout: 5_000 });
  assert.equal(await paymentLink.count(), 0);
  assert.equal(page.url(), `http://127.0.0.1:9242/pedido/${number}`);

  await page.evaluate((initialCart) => {
    localStorage.setItem("bela-viva-cart", JSON.stringify(initialCart));
    localStorage.removeItem("rosagiro:checkout-recovery:v2");
  }, cart);
  const checkoutUrl = "http://127.0.0.1:9242/";
  async function prepareCheckout(tab, { testPayments = false } = {}) {
    tab.on("pageerror", (error) => pageErrors.push(error.message));
    await tab.goto(testPayments ? checkoutUrl + "?testPayments" : checkoutUrl);
    const checkout = tab.locator("#checkout-form");
    await checkout.getByRole("textbox", { name: "E-mail", exact: true }).fill(emailAddress);
    await checkout.getByRole("textbox", { name: "CPF ou CNPJ", exact: true }).fill(companyDocument);
    await advanceToPayment(checkout);
    return checkout;
  }
  const firstTab = await context.newPage();
  const secondTab = await context.newPage();
  const [firstCheckout, secondCheckout] = await Promise.all([prepareCheckout(firstTab), prepareCheckout(secondTab)]);
  const beforeTabs = requests.length;
  mockResponse = "lost-after-creation";
  await Promise.all([firstCheckout, secondCheckout].map((checkout) => checkout.evaluate((form) => {
    setTimeout(() => { if (form.isConnected) form.requestSubmit(); }, 250);
  })));
  const pendingHeading = (tab) => tab.getByRole("heading", { name: "Pedido aguardando confirmação.", exact: true });
  await Promise.all([pendingHeading(firstTab).waitFor(), pendingHeading(secondTab).waitFor()]);
  assert.equal(requests.length - beforeTabs, 1);
  assert.equal(createdAttempts.size, 1);
  const storedReference = await secondTab.evaluate(() => localStorage.getItem("rosagiro:checkout-recovery:v2"));
  assert.doesNotMatch(storedReference, /teste@example.test|12\.abc\.345\/01de-35|Praça da Sé|Pessoa Teste|11999999999/);
  const { checkoutRecoveryKey, attemptId } = JSON.parse(storedReference);
  assert.equal(attemptId, requests[beforeTabs].checkoutAttemptId);
  assert.match(checkoutRecoveryKey, /^[0-9a-f]{64}$/);
  await Promise.all([firstTab.close(), secondTab.close(), page.close()]);

  const reopened = await context.newPage();
  await reopened.goto(checkoutUrl);
  await pendingHeading(reopened).waitFor();
  assert.equal(await reopened.evaluate(() => sessionStorage.getItem("rosagiro:checkout-recovery:v1")), null);
  mockResponse = "success";
  await reopened.getByRole("button", { name: "Verificar pedido", exact: true }).click();
  await reopened.getByRole("heading", { name: "Pedido criado.", exact: true }).waitFor();
  assert.deepEqual(requests[beforeTabs + 1], { checkoutAttemptId: attemptId, checkoutRecoveryKey });
  assert.equal(requests.length - beforeTabs, 2);
  assert.equal(createdAttempts.size, 1);
  assert.equal(await reopened.evaluate(() => localStorage.getItem("bela-viva-cart")), "[]");
  const reopenedReceipt = await reopened.evaluate(() => localStorage.getItem("rosagiro:checkout-recovery:v2"));
  assert.match(reopenedReceipt, new RegExp(number));
  assert.doesNotMatch(reopenedReceipt, new RegExp(checkoutRecoveryKey));
  assert.deepEqual(Object.keys(JSON.parse(reopenedReceipt)).sort(), ["expiresAt", "orderNumber", "status"]);

  await reopened.evaluate((initialCart) => {
    const key = "rosagiro:checkout-recovery:v2";
    const expired = { ...JSON.parse(localStorage.getItem(key)), expiresAt: Date.now() - 1_000 };
    localStorage.setItem(key, JSON.stringify(expired));
    localStorage.setItem("bela-viva-cart", JSON.stringify(initialCart));
  }, cart);
  await reopened.reload();
  await reopened.locator("#checkout-form").waitFor();
  await reopened.waitForFunction(() => !localStorage.getItem("rosagiro:checkout-recovery:v2"));

  const missingTab = await context.newPage();
  const missingCheckout = await prepareCheckout(missingTab);
  mockResponse = "lost-before-creation";
  const beforeMissing = requests.length;
  await missingCheckout.evaluate((form) => form.requestSubmit());
  await pendingHeading(missingTab).waitFor();
  await missingTab.getByRole("button", { name: "Verificar pedido", exact: true }).waitFor();
  assert.equal(requests.length - beforeMissing, 1);
  await missingTab.close();
  await reopened.reload();
  await reopened.getByRole("button", { name: "Verificar pedido", exact: true }).click();
  await reopened.getByRole("alert").filter({ hasText: "O pedido anterior não chegou a ser registrado." }).waitFor();
  assert.equal(await reopened.locator('[data-checkout-step="contact"].is-active').count(), 1);
  assert.equal(await reopened.evaluate(() => localStorage.getItem("rosagiro:checkout-recovery:v2")), null);
  assert.deepEqual(await reopened.evaluate(() => JSON.parse(localStorage.getItem("bela-viva-cart"))), cart);
  assert.equal(requests.length - beforeMissing, 2);

  await reopened.evaluate((initialCart) => {
    localStorage.removeItem("rosagiro:checkout-recovery:v2");
    localStorage.setItem("bela-viva-cart", JSON.stringify(initialCart));
    sessionStorage.setItem("rosagiro:checkout-recovery:v1", JSON.stringify({
      status: "confirmed",
      order: { orderNumber: "RG-LEGADO-1", redirectTo: "/pedido/RG-LEGADO-1", externalRedirect: false }
    }));
  }, cart);
  await reopened.reload();
  await reopened.getByRole("heading", { name: "Pedido criado.", exact: true }).waitFor();
  assert.equal(await reopened.getByRole("textbox", { name: "Número do pedido", exact: true }).inputValue(), "RG-LEGADO-1");

  await reopened.evaluate(() => sessionStorage.removeItem("rosagiro:checkout-recovery:v1"));
  // Both missing capabilities can occur together in embedded browsers. Check
  // that another tab can recover the *same* order without resending the form.
  const degraded = await prepareCheckout(reopened);
  await reopened.evaluate(() => {
    Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === window.localStorage && key === "rosagiro:checkout-recovery:v2") throw Error("Storage blocked");
      return save.call(this, key, value);
    };
  });
  const beforeFallback = requests.length;
  mockResponse = "lost-after-creation";
  await degraded.evaluate((form) => { form.requestSubmit(); form.requestSubmit(); });
  await pendingHeading(reopened).waitFor();
  assert.equal(requests.length, beforeFallback + 1);
  assert.equal(await reopened.evaluate(() => localStorage.getItem("rosagiro:checkout-recovery:v2")), null);
  await reopened.close();

  const unavailableBackupTab = await context.newPage();
  unavailableBackupTab.on("pageerror", (error) => pageErrors.push(error.message));
  await unavailableBackupTab.addInitScript(() => {
    Object.defineProperty(window, "indexedDB", { configurable: true, value: undefined });
  });
  await unavailableBackupTab.goto(checkoutUrl);
  assert.equal(await unavailableBackupTab.evaluate(() => Boolean(navigator.locks)), true);
  const backupWriteProbe = await unavailableBackupTab.evaluate(() => {
    const key = "rosagiro:checkout-recovery:v2";
    const previous = localStorage.getItem(key);
    localStorage.setItem(key, "write-probe");
    const writable = localStorage.getItem(key) === "write-probe";
    if (previous === null) localStorage.removeItem(key);
    else localStorage.setItem(key, previous);
    return writable;
  });
  assert.equal(backupWriteProbe, true, "The normal checkout storage key must remain writable");
  await pendingHeading(unavailableBackupTab).waitFor({ timeout: 8_000 });
  assert.equal(await unavailableBackupTab.locator("#checkout-form").count(), 0);
  assert.equal(await unavailableBackupTab.locator('button[type="submit"]').count(), 0);
  assert.equal(await unavailableBackupTab.getByRole("button", { name: "Verificar pedido", exact: true }).count(), 0);
  assert.equal(requests.length, beforeFallback + 1, "A tab that cannot inspect the backup must not create another order");
  assert.deepEqual(await unavailableBackupTab.evaluate(() => JSON.parse(localStorage.getItem("bela-viva-cart"))), cart);
  await unavailableBackupTab.close();

  const backupTab = await context.newPage();
  await backupTab.goto(checkoutUrl);
  await pendingHeading(backupTab).waitFor();
  mockResponse = "success";
  await backupTab.getByRole("button", { name: "Verificar pedido", exact: true }).click();
  await backupTab.getByRole("heading", { name: "Pedido criado.", exact: true }).waitFor();
  assert.equal(requests.length, beforeFallback + 2);
  assert.deepEqual(Object.keys(requests.at(-1)).sort(), ["checkoutAttemptId", "checkoutRecoveryKey"]);
  assert.equal(requests.at(-1).checkoutAttemptId, requests[beforeFallback].checkoutAttemptId);
  await backupTab.reload();
  await backupTab.getByRole("heading", { name: "Pedido criado.", exact: true }).waitFor();
  assert.equal(handoffs.length, 0);
  await backupTab.evaluate((initialCart) => {
    localStorage.setItem("bela-viva-cart", JSON.stringify(initialCart));
  }, cart);
  await backupTab.reload();
  await backupTab.getByRole("button", { name: "Iniciar outro pedido", exact: true }).click();
  await backupTab.locator("#checkout-form").waitFor();
  await backupTab.close();

  const noLockTab = await context.newPage();
  const noLockCheckout = await prepareCheckout(noLockTab);
  await noLockTab.evaluate(() => Object.defineProperty(navigator, "locks", { configurable: true, value: undefined }));
  mockResponse = "rejected";
  await noLockCheckout.evaluate((form) => form.requestSubmit());
  await noLockTab.getByRole("alert").filter({ hasText: "Confira o endereço." }).waitFor();
  assert.equal(requests.length, beforeFallback + 3);
  assert.notEqual(requests.at(-1).checkoutAttemptId, requests[beforeFallback].checkoutAttemptId);
  assert.equal(await noLockTab.evaluate(() => localStorage.getItem("rosagiro:checkout-recovery:v2")), null);

  const primaryOnlyTab = await context.newPage();
  await primaryOnlyTab.addInitScript(() => {
    Object.defineProperty(window, "indexedDB", { configurable: true, value: undefined });
  });
  const primaryOnlyCheckout = await prepareCheckout(primaryOnlyTab);
  const beforePrimaryOnly = requests.length;
  await primaryOnlyCheckout.evaluate((form) => form.requestSubmit());
  await primaryOnlyTab.getByRole("alert").filter({ hasText: "Confira o endereço." }).waitFor();
  assert.equal(requests.length, beforePrimaryOnly + 1, "Web Locks and writable local storage still allow checkout without a pending backup");
  assert.equal(await primaryOnlyTab.evaluate(() => localStorage.getItem("rosagiro:checkout-recovery:v2")), null);
  await primaryOnlyTab.close();

  // No shared lock or durable coordination at all: fail closed, preserving the cart.
  const beforeDenied = requests.length;
  await noLockTab.evaluate(() => Object.defineProperty(window, "indexedDB", { configurable: true, value: undefined }));
  await noLockCheckout.evaluate((form) => form.requestSubmit());
  const deniedMessage = "Não foi possível guardar a recuperação do pedido neste navegador.";
  await noLockTab.getByRole("alert").filter({ hasText: deniedMessage }).waitFor();
  assert.match(await noLockTab.getByRole("link", { name: "Falar no WhatsApp", exact: true }).getAttribute("href"), /wa\.me/);
  assert.deepEqual(await noLockTab.evaluate(() => JSON.parse(localStorage.getItem("bela-viva-cart"))), cart);
  assert.equal(await noLockCheckout.locator('[name="email"]').inputValue(), emailAddress);
  assert.equal(requests.length, beforeDenied);
  await noLockTab.close();

  // The local receipt URL is shared by manual transfers and Pix. Only the verified action may offer a transfer.
  const mobile = await context.newPage();
  mobile.setDefaultTimeout(8_000);
  await mobile.setViewportSize({ width: 360, height: 780 });
  const transferLink = (tab) => tab.getByRole("link", { name: "Finalizar pelo WhatsApp", exact: true });
  const localOptions = mobile.getByRole("link", { name: "Ver opções de pagamento", exact: true });
  const details = mobile.getByRole("link", { name: "Ver detalhes do pedido", exact: true });
  const refresh = () => mobile.evaluate(() => window.dispatchEvent(new Event("focus")));
  mockResponse = "local";
  mockPaymentStatus = "PENDING";
  mockPaymentHeaders = { "X-RosaGiro-Payment-Action": "WHATSAPP" };
  const manual = await prepareCheckout(mobile, { testPayments: true });
  await manual.locator('[name="paymentMethod"][value="SIMULATED"]').check();
  await mobile.locator(".mobile-checkout-bar").getByRole("button", { name: "Criar pedido", exact: true }).click();
  await transferLink(mobile).waitFor();
  assert.equal(requests.at(-1).paymentMethod, "SIMULATED");
  assert.equal(await localOptions.count(), 0);
  assert.equal(await details.getAttribute("href"), `/pedido/${number}`);
  const href = new URL(await transferLink(mobile).getAttribute("href"));
  assert.equal(href.origin, "https://wa.me");
  assert.match(href.searchParams.get("text"), new RegExp(number));
  assert.doesNotMatch(href.searchParams.get("text"), /teste@example.test|11999999999|checkoutRecoveryKey/);
  assert.equal(await transferLink(mobile).getAttribute("target"), "_blank");
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (process.env.RG_TRANSFER_SCREENSHOT) await mobile.locator(".checkout-order-confirmed").screenshot({ path: process.env.RG_TRANSFER_SCREENSHOT });
  await mobile.reload();
  await transferLink(mobile).waitFor();
  const shared = await context.newPage();
  await shared.goto(checkoutUrl);
  await transferLink(shared).waitFor();
  await shared.close();
  mockPaymentHeaders = null;
  await refresh();
  await transferLink(mobile).waitFor({ state: "detached" });
  assert.equal(await details.getAttribute("href"), `/pedido/${number}`);
  assert.equal(await localOptions.count(), 0);
  mockPaymentHeaders = { "X-RosaGiro-Payment-Action": "WHATSAPP" };
  await refresh();
  await transferLink(mobile).waitFor();
  mockPaymentStatus = "PAID";
  await refresh();
  await transferLink(mobile).waitFor({ state: "detached" });
  assert.equal(await localOptions.count(), 0);
  assert.equal(requests.length, beforeDenied + 1);

  for (const method of ["PIX", "CREDIT_CARD"]) {
    await mobile.evaluate((initialCart) => {
      sessionStorage.clear();
      localStorage.clear();
      localStorage.setItem("bela-viva-cart", JSON.stringify(initialCart));
    }, cart);
    mockPaymentStatus = "PENDING";
    mockPaymentHeaders = method === "PIX" ? {} : { "X-RosaGiro-Payment-Provider": "MERCADO_PAGO" };
    mockResponse = method === "PIX" ? "local" : "pending";
    const checkout = await prepareCheckout(mobile);
    await checkout.locator(`[name="paymentMethod"][value="${method}"]`).check();
    await checkout.evaluate((form) => form.requestSubmit());
    if (method === "PIX") await localOptions.waitFor();
    else await mobile.getByRole("button", { name: "Verificar pagamento" }).waitFor();
    assert.equal(requests.at(-1).paymentMethod, method);
    assert.equal(await transferLink(mobile).count(), 0);
  }
  console.log("Mobile checkout passed for assisted transfer, shared receipts, access loss, payment confirmation, local Pix and credit card.");
  assert.equal(handoffs.length, 0);
  const beforeChecks = paymentChecks.length;
  const beforeOrders = requests.length;
  mockPaymentStatus = "MERCADO_PAGO";
  mockResponse = "new-mp";
  for (const [method, width, height] of [["PIX", 375, 812], ["CREDIT_CARD", 390, 844]]) {
    await mobile.setViewportSize({ width, height });
    await mobile.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    const checkout = await prepareCheckout(mobile);
    await checkout.locator(`[name="paymentMethod"][value="${method}"]`).check();
    const primary = mobile.locator(".mobile-checkout-bar").getByRole("button", { name: "Ir para o pagamento" });
    await primary.click();
    await mobile.getByRole("heading", { name: "Hosted checkout" }).waitFor();
    assert.equal(requests.at(-1).paymentMethod, method);
    assert.equal(paymentChecks.length, beforeChecks);
    await mobile.goBack();
    await mobile.getByRole("heading", { name: "Pedido criado." }).waitFor();
    assert.equal(await mobile.locator(".mobile-tabs").isVisible(), false);
    assert.deepEqual(await mobile.evaluate(() => JSON.parse(localStorage.getItem("bela-viva-cart"))), []);
    await mobile.reload();
    await mobile.getByRole("button", { name: "Verificar pagamento" }).waitFor();
    const other = await context.newPage();
    await other.goto(checkoutUrl);
    await other.getByRole("heading", { name: "Pedido criado." }).waitFor();
    await other.close();
  }
  await mobile.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  mockResponse = "existing-mp";
  const replay = await prepareCheckout(mobile);
  await replay.evaluate((form) => form.requestSubmit());
  await mobile.getByRole("button", { name: "Verificar pagamento" }).waitFor();
  assert.equal(requests.length - beforeOrders, 3);
  assert.equal(paymentChecks.length, beforeChecks);
  assert.deepEqual(handoffs, Array(2).fill(`/pedido/${number}/pagamento`));
  mockVerificationState = "available";
  for (const path of ["/", `/pedido/${number}`]) {
    await mobile.goto(new URL(path, checkoutUrl).href);
    await mobile.getByRole("button", { name: "Verificar pagamento" }).click();
    const link = mobile.getByRole("link", { name: "Continuar pagamento no Mercado Pago" });
    await link.waitFor();
    for (const [width, height] of [[360, 740], [375, 812], [390, 844], [412, 915], [430, 932]]) {
      await mobile.setViewportSize({ width, height });
      assert.equal(await mobile.locator(".mobile-tabs").isVisible(), false);
      if (path === "/") {
        const bounds = await link.boundingBox();
        assert.ok(bounds && bounds.y >= 0 && bounds.y + bounds.height <= height, "Payment link must fit before scrolling");
      }
      await link.scrollIntoViewIfNeeded();
      await link.click({ trial: true, timeout: 2000 });
    }
  }
  console.log("First Pix and card checkouts opened exactly once. Back, reload, second tab, replay and mobile recovery passed.");
  assert.deepEqual(pageErrors, []);
  console.log("Browser verification passed for CPF and CNPJ, linked errors, composition Enter, summary retry, CEP, persistent confirmation, clipboard, payment verification, simultaneous tabs sharing one attempt, lost response recovery after tab close, v1 receipt compatibility, denied storage and locks, cart preservation and private snapshot cleanup.");
} finally {
  await browser.close();
}
