import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";

// From the project root, run node scripts/verify-order-recovery-browser.mjs.
const origin = "http://127.0.0.1:9245";
const recoveryUrl = origin + "/acompanhar-pedido";
const orderNumber = "RG-QA-1001";
const orderPath = "/pedido/" + orderNumber;
const olderOrderNumber = "RG-QA-1000";
const olderOrderPath = "/pedido/" + olderOrderNumber;
const phone = "(11) 99999-9999";
const serverTime = new Date("2026-11-19T15:00:00Z");
const buyerTime = new Date("2026-11-19T17:00:00Z");
const retry = "Não foi possível consultar agora. Tente novamente.";
const verifyAction = "Já enviei, ver meus pedidos";
const pending = {
  state: "pending",
  expiresAt: "2026-11-19T15:00:20Z",
  whatsappHref: "https://wa.me/5500000000000?text=teste"
};
const verified = {
  state: "verified",
  orders: [{ orderNumber, createdAt: serverTime.toISOString(), refundLabel: "Reembolso parcial · outro em andamento" }],
  nextCursor: null
};

const bundle = await build({
  stdin: {
    contents: `import { createRoot } from "react-dom/client";
      import { OrderRecoveryClient } from "./components/OrderRecoveryClient";
      import { CopyOrderNumber } from "./components/CopyOrderNumber";
      createRoot(document.getElementById("root")).render(location.pathname.startsWith("/pedido/")
        ? <CopyOrderNumber orderNumber={location.pathname.split("/").at(-1)} />
        : <OrderRecoveryClient available={true} orderNumber={new URLSearchParams(location.search).get("pedido") ?? undefined} />);`,
    loader: "tsx",
    resolveDir: process.cwd()
  },
  bundle: true,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  write: false,
  outfile: "recovery.js"
});
const output = (extension) => bundle.outputFiles.find((file) => file.path.endsWith(extension)).text;
const browser = await chromium.launch({ channel: "chrome", headless: true });
const pageErrors = [];

async function createDevice(width) {
  const context = await browser.newContext({
    viewport: { width, height: 850 },
    permissions: ["clipboard-read", "clipboard-write"]
  });
  const mock = { state: "idle", nextError: "", actions: [] };
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/recovery.js") return route.fulfill({ contentType: "text/javascript", body: output(".js") });
    if (url.pathname === "/recovery.css") return route.fulfill({ contentType: "text/css", body: output(".css") });
    if (url.pathname === "/acompanhar-pedido" || url.pathname === orderPath || url.pathname === olderOrderPath) {
      return route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: '<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/recovery.css"><div id="root"></div><script src="/recovery.js"></script>'
      });
    }
    if (url.pathname !== "/api/pedidos/recuperar") return route.fulfill({ status: 204 });

    const payload = request.postDataJSON();
    mock.actions.push(payload.action);
    const failure = mock.nextError;
    mock.nextError = "";
    if (failure === "offline") return route.abort("internetdisconnected");
    if (failure === "gateway") return route.fulfill({ status: 503, contentType: "text/html", body: "<!DOCTYPE html>" });
    const headers = { date: serverTime.toUTCString() };
    if (payload.action === "iniciar") {
      assert.equal(payload.whatsapp, phone);
      mock.state = "pending";
      return route.fulfill({
        json: pending,
        headers: { ...headers, "set-cookie": "rg_order_recovery=fixture; Path=/api/pedidos/recuperar; HttpOnly; SameSite=Lax" }
      });
    }
    const hasSession = (await request.headerValue("cookie"))?.includes("rg_order_recovery=fixture");
    const state = hasSession ? mock.state : "idle";
    if (payload.action === "consultar") {
      if (state === "verified" && payload.orderNumber === olderOrderNumber) {
        return route.fulfill({ json: { orderHref: olderOrderPath }, headers });
      }
      const screens = { idle: { state: "idle" }, pending, verified };
      return route.fulfill({ json: screens[state], headers });
    }
    assert.equal(payload.action, "abrir");
    assert.equal(payload.orderNumber, orderNumber);
    if (state === "verified" && failure !== "unavailable") return route.fulfill({ json: { orderHref: orderPath } });
    return route.fulfill({ status: 403, json: { error: "Não foi possível abrir o pedido. Confirme seu WhatsApp novamente." } });
  });
  return { context, mock };
}

async function openRecovery({ context }, knownOrderNumber) {
  const page = await context.newPage();
  page.setDefaultTimeout(5_000);
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.clock.install({ time: buyerTime });
  await page.goto(knownOrderNumber ? `${recoveryUrl}?pedido=${knownOrderNumber}` : recoveryUrl);
  return page;
}

function phoneField(page) {
  return page.getByRole("textbox", { name: "WhatsApp do pedido" });
}

async function startRecovery(page) {
  await phoneField(page).fill(phone);
  await page.getByRole("button", { name: "Confirmar meu WhatsApp" }).click();
  const link = page.getByRole("link", { name: "Abrir WhatsApp" });
  assert.equal(await link.getAttribute("href"), pending.whatsappHref);
  assert.equal(await link.getAttribute("target"), "_blank");
}

try {
  const mobile = await createDevice(375);
  mobile.mock.nextError = "offline";
  let page = await openRecovery(mobile);
  assert.equal(await page.getByRole("alert").textContent(), retry);
  await startRecovery(page);
  await page.close();

  page = await openRecovery(mobile);
  await page.getByRole("heading", { name: "Envie a mensagem pelo WhatsApp" }).waitFor();
  await page.getByText(/Não o use para pagar via Pix/).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  for (const failure of ["offline", "gateway"]) {
    mobile.mock.nextError = failure;
    const previousActions = mobile.mock.actions.length;
    await page.getByRole("button", { name: verifyAction }).click();
    assert.equal(await page.getByRole("alert").textContent(), retry);
    assert.deepEqual(mobile.mock.actions.slice(previousActions), ["consultar"]);
  }
  await page.getByRole("button", { name: verifyAction }).click();
  assert.match(await page.getByRole("status").textContent(), /pelo WhatsApp usado na compra/);
  mobile.mock.state = "verified";
  await page.getByRole("button", { name: verifyAction }).click();
  await page.getByRole("heading", { name: "Seus pedidos" }).waitFor();
  await page.getByText(verified.orders[0].refundLabel).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.close();

  page = await openRecovery(mobile);
  await page.getByRole("button", { name: "Ver pedido " + orderNumber }).click();
  await page.waitForURL(origin + orderPath);
  await page.getByRole("button", { name: "Copiar número do pedido" }).click();
  await page.getByRole("status").filter({ hasText: "Número do pedido copiado." }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), orderNumber);

  const desktop = await createDevice(1280);
  page = await openRecovery(desktop);
  await phoneField(page).waitFor();
  assert.equal(await page.getByRole("heading", { name: "Seus pedidos" }).count(), 0);
  await startRecovery(page);
  desktop.mock.state = "verified";
  await page.getByRole("button", { name: verifyAction }).click();
  await page.getByText(verified.orders[0].refundLabel).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const order = page.getByRole("button", { name: "Ver pedido " + orderNumber });
  desktop.mock.nextError = "unavailable";
  await order.click();
  assert.equal(await page.getByRole("alert").textContent(), "Não foi possível abrir o pedido. Confirme seu WhatsApp novamente.");
  assert.equal(await order.isVisible(), true);
  desktop.mock.state = "idle";
  await order.click();
  assert.match(await page.getByRole("status").textContent(), /verificação expirou/);
  assert.equal(await order.count(), 0);
  assert.equal(await phoneField(page).inputValue(), phone);
  await startRecovery(page);

  // The buyer's clock is two hours ahead. The fresh link must still work for the server's remaining TTL.
  await page.clock.fastForward(25_000);
  await page.getByRole("heading", { name: "Código expirado" }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Abrir WhatsApp" }).count(), 0);
  desktop.mock.state = "idle";
  await page.getByRole("button", { name: verifyAction }).click();
  await phoneField(page).waitFor();

  const knownOrderDevice = await createDevice(375);
  page = await openRecovery(knownOrderDevice, olderOrderNumber);
  await startRecovery(page);
  await page.close();
  page = await openRecovery(knownOrderDevice, olderOrderNumber);
  await page.getByRole("link", { name: "Abrir WhatsApp" }).waitFor();
  knownOrderDevice.mock.state = "verified";
  const actionsBeforeVerification = knownOrderDevice.mock.actions.length;
  await page.getByRole("button", { name: verifyAction }).click();
  await page.waitForURL(origin + olderOrderPath);
  assert.deepEqual(knownOrderDevice.mock.actions.slice(actionsBeforeVerification), ["consultar"]);

  page = await openRecovery(knownOrderDevice, olderOrderNumber);
  await page.waitForURL(origin + olderOrderPath);

  const unrelatedOrderNumber = "RG-NOT-MY-ORDER";
  page = await openRecovery(knownOrderDevice, unrelatedOrderNumber);
  await page.getByText(/Não foi possível localizar o pedido do link/).waitFor();
  assert.equal(await page.getByRole("button", { name: "Ver pedido " + unrelatedOrderNumber }).count(), 0);
  await page.getByRole("button", { name: "Ver pedido " + orderNumber }).click();
  await page.waitForURL(origin + orderPath);

  assert.deepEqual(pageErrors, []);
  console.log("Order recovery browser checks passed for reopen, new device, direct older order, wrong order, copy, offline, stale verification and code expiry.");
} finally {
  await browser.close();
}
