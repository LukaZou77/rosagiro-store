import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "playwright";

// Run from the project root with `node scripts/verify-checkout-recovery-browser.mjs`.
// The browser uses the production CheckoutClient source with all requests intercepted.
const mocks = {
  "next/navigation": `export function useRouter() { return { push(path) { globalThis.checkoutNavigationTarget = path; throw Error('simulated navigation failure'); } }; }`,
  "next/link": `export default function Link({children, ...props}) { return <a {...props}>{children}</a> }`,
  "next/image": `export default function Image(props) { return <img {...props} /> }`,
  "@/components/CustomerSession": `const customer = { name: 'Pessoa Teste', whatsapp: '11999999999' }; const requireCustomerSession = () => true; export function useCustomerSession() { return { customer, requireCustomerSession }; }`
};
const bundle = await build({
  stdin: {
    contents: `
      import { createRoot } from 'react-dom/client';
      import { CheckoutClient } from './components/CheckoutClient';
      import { MercadoPagoPaymentRecovery } from './components/MercadoPagoPaymentRecovery';
      const orderNumber = location.pathname.split('/')[2];
      const screen = orderNumber
        ? <MercadoPagoPaymentRecovery orderNumber={orderNumber} supportHref="https://wa.me/5511999999999" refreshOrderOnFinalState />
        : <CheckoutClient trustSignals={[]} testPayments={false} />;
      createRoot(document.getElementById('root')).render(screen);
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
      build.onResolve({ filter: /^(next\/(navigation|link|image)|@\/components\/CustomerSession)$/ }, (args) => ({ path: args.path, namespace: "stub" }));
      build.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({ contents: mocks[args.path], loader: "tsx", resolveDir: process.cwd() }));
    }
  }]
});
const browser = await chromium.launch({ channel: "chrome", headless: true });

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
  await checkoutStep(form, "contact").getByRole("button", { name: "Continuar", exact: true }).click();
  const address = checkoutStep(form, "address");
  await address.locator('[name="cep"]').fill("01001-000");
  await address.locator('[name="state"]').selectOption("SP");
  await address.locator('[name="city"]').fill("São Paulo");
  await address.locator('[name="street"]').fill("Praça da Sé");
  await address.locator('[name="number"]').fill("1");
  await address.locator('[name="district"]').fill("Sé");
  await address.getByRole("button", { name: "Continuar", exact: true }).click();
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

  const delayedRequest = page.waitForRequest("https://viacep.com.br/ws/01310100/json/");
  await field("cep").fill("01310-100");
  await delayedRequest;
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
  const page = await browser.newPage();
  const requests = [];
  const paymentChecks = [];
  const pageErrors = [];
  let failNextSummary = false;
  let mockResponse = "non-json";
  let mockPaymentStatus = "PENDING";
  let mockVerificationState = "review";
  let releaseDelayedCep;
  let releaseGenericCep;
  const delayedCep = new Promise((resolve) => { releaseDelayedCep = resolve; });
  const genericCep = new Promise((resolve) => { releaseGenericCep = resolve; });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.route("**/*", async (route) => {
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
    if (path === "/" || path === `/pedido/${number}`) return route.fulfill({ contentType: "text/html", body: `<link rel="stylesheet" href="/checkout.css"><div id="root"></div><script src="/checkout-bundle.js"></script>` });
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
      requests.push(route.request().postDataJSON());
      if (mockResponse === "non-json") return route.fulfill({ status: 502, contentType: "text/html", body: "<h1>Erro</h1>" });
      if (mockResponse === "rejected") return route.fulfill({ status: 400, json: { error: "Confira o endereço.", orderCreated: false } });
      const order = { orderNumber: number, orderCreated: true, redirectTo: `/pedido/${number}`, externalRedirect: false };
      if (mockResponse === "pending") {
        return route.fulfill({ status: 202, json: { ...order, paymentPending: true, error: "Seu pedido foi salvo." } });
      }
      return route.fulfill({ json: order });
    }
    if (path === `/pedido/${number}/pagamento` && route.request().method() === "HEAD") {
      return route.fulfill({ status: 200, headers: {
        "X-RosaGiro-Payment-Status": mockPaymentStatus,
        "X-RosaGiro-Payment-Provider": "MERCADO_PAGO"
      } });
    }
    if (path === `/pedido/${number}/pagamento/verificar` && route.request().method() === "POST") {
      paymentChecks.push(route.request().postDataJSON());
      return route.fulfill({ json: { state: mockVerificationState } });
    }
    return route.abort();
  });
  await page.addInitScript((initialCart) => {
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
  assert.equal(await trackOrder.getAttribute("href"), "/acompanhar-pedido");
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
  const confirmedRecord = await page.evaluate(() => sessionStorage.getItem("rosagiro:checkout-recovery:v1"));
  assert.doesNotMatch(confirmedRecord, /teste@example.test|12\.abc\.345\/01de-35|Rua Jardim/);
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
  await page.getByRole("alert").filter({ hasText: "não conseguiu guardar os dados de recuperação" }).waitFor();
  assert.equal(await page.evaluate(() => sessionStorage.getItem("rosagiro:checkout-recovery:v1")), null);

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
  assert.deepEqual(pageErrors, []);
  console.log("Browser verification passed for CPF and CNPJ, linked errors, composition Enter, summary retry, checkout recovery, CEP changes and selection, stale and pending lookups, manual fallback, submitted address, persistent order confirmation, clipboard, explicit payment check, stale continuation after processing or review, expiring continuation on the order page and after tab resume, protected link, storage denial, and cart and private snapshot cleanup.");
} finally {
  await browser.close();
}
