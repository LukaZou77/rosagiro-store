import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import test from "node:test";

const databaseUrl = process.env.PAYMENT_POSTGRES_TEST_URL;

test("PostgreSQL serializes duplicate approvals, manual reconciliation and provider initialization", {
  skip: !databaseUrl && "Set PAYMENT_POSTGRES_TEST_URL to the isolated checkout test database"
}, async (context) => {
  const testUrl = new URL(databaseUrl!);
  assert.equal(testUrl.protocol, "postgresql:");
  assert.equal(testUrl.hostname, "127.0.0.1");
  assert.equal(testUrl.port, "55480");
  assert.equal(testUrl.pathname, "/rg_checkout_test");
  assert.equal(testUrl.username, "rg_checkout_test");
  assert.equal(testUrl.search, "");
  process.env.DATABASE_URL = databaseUrl;
  process.env.PAYMENT_MODE = "mercado_pago_live";
  process.env.MERCADO_PAGO_ACCESS_TOKEN = "payment-postgres-test-token";
  process.env.MERCADO_PAGO_WEBHOOK_SECRET = "payment-postgres-test-secret";
  process.env.NEXT_PUBLIC_SITE_URL = "https://example.test";

  context.mock.module("next/cache", { exports: { unstable_cache: (fn: unknown) => fn } });
  const { prisma } = await import("@/lib/db");
  const { markOrderPaid } = await import("@/lib/orders");
  const { processMercadoPagoWebhook, startOrderPayment } = await import("@/lib/mercado-pago");
  const [identity] = await prisma.$queryRaw<Array<{ database: string; role: string }>>`
    SELECT current_database() AS database, current_user AS role
  `;
  assert.deepEqual(identity, { database: "rg_checkout_test", role: "rg_checkout_test" });

  const prefix = `rg-payment-test-${randomUUID()}`;
  const productSlug = `${prefix}-product`;
  const paidAt = new Date("2026-11-01T14:00:00Z");
  const paymentId = () => BigInt(`0x${randomUUID().replaceAll("-", "").slice(0, 24)}`).toString();
  const providerPaymentId = paymentId();
  const secondApprovalId = paymentId();
  const webhookId = `${prefix}-webhook`;
  const ids: string[] = [];

  async function fixture(label: string, status: "PENDING_PAYMENT" | "SHIPPED", method: "PIX" | "SIMULATED") {
    const order = await prisma.order.create({
      data: {
        orderNumber: `RG-${randomUUID().toUpperCase()}-${label.toUpperCase()}`,
        status,
        customerName: "Cliente teste",
        customerEmail: "payment-test@example.test",
        customerPhone: "+5511912345678",
        customerCpf: "00000000000",
        cep: "01001000",
        state: "SP",
        city: "São Paulo",
        district: "Centro",
        street: "Rua de Teste",
        number: "1",
        subtotalCents: 62_870,
        discountCents: 0,
        shippingCents: 0,
        totalCents: 62_870,
        items: {
          create: {
            productSlug,
            productName: "Produto teste",
            productBrand: "Marca teste",
            productImage: "https://example.test/product.png",
            unitPriceCents: 31_435,
            quantity: 2,
            lineTotalCents: 62_870
          }
        },
        payment: { create: { method, amountCents: 62_870 } }
      }
    });
    ids.push(order.id);
    return order;
  }

  function notify(id: string, eventId: string) {
    const signature = createHmac("sha256", "payment-postgres-test-secret")
      .update(`id:${id};request-id:test-request;ts:123;`).digest("hex");
    return processMercadoPagoWebhook(new Request("https://example.test/api/webhooks/mercado-pago", {
      headers: { "x-request-id": "test-request", "x-signature": `ts=123,v1=${signature}` }
    }), { id: eventId, type: "payment", data: { id } });
  }

  try {
    const order = await fixture("callback", "PENDING_PAYMENT", "PIX");
    await prisma.payment.update({ where: { orderId: order.id }, data: { provider: "MERCADO_PAGO" } });
    const webhookFetch = context.mock.method(globalThis, "fetch", async (input: string) => {
      const id = new URL(input).pathname.split("/").at(-1);
      assert.ok(id === providerPaymentId || id === secondApprovalId);
      return new Response(JSON.stringify({
        id,
        external_reference: order.orderNumber,
        status: "approved",
        live_mode: true,
        currency_id: "BRL",
        captured: true,
        transaction_amount: 628.70,
        date_approved: paidAt.toISOString()
      }));
    });
    const callbacks = await Promise.all(Array.from({ length: 8 }, () =>
      notify(providerPaymentId, webhookId)
    ));
    assert.ok(callbacks.some((result) => result.body.status === "PAID"));
    assert.ok(callbacks.every((result) => result.httpStatus === 200 && ["PAID", "DUPLICATE"].includes(result.body.status)));
    assert.equal(await prisma.paymentWebhookEvent.count({ where: { dedupeKey: `mercado_pago:${webhookId}` } }), 1);
    await notify(secondApprovalId, `${webhookId}-second-approval`);
    assert.deepEqual(await prisma.paymentReviewIssue.findMany({
      where: { orderId: order.id },
      select: { kind: true, providerPaymentId: true }
    }), [{ kind: "MULTIPLE_APPROVALS", providerPaymentId: secondApprovalId }]);

    const confirmed = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { payment: true } });
    assert.equal(confirmed.status, "PAID");
    assert.equal(confirmed.payment?.status, "PAID");
    assert.deepEqual(confirmed.payment?.paidAt, paidAt);
    assert.equal(confirmed.payment?.providerPaymentId, providerPaymentId);
    const metric = await prisma.productDailyMetric.findFirstOrThrow({ where: { productSlug } });
    assert.equal(metric.paidOrderCount, 1);
    assert.equal(metric.paidUnits, 2);
    assert.equal(metric.paidRevenueCents, 62_870);
    assert.equal(await prisma.adminNotification.count({ where: { entityId: order.id, notificationType: "ORDER_PAID" } }), 1);

    const shipped = await fixture("manual", "SHIPPED", "SIMULATED");
    const reconciled = await Promise.all(Array.from({ length: 5 }, () => markOrderPaid(shipped.orderNumber, { source: "manual" })));
    assert.ok(reconciled.every((result) =>
      result.status === "SHIPPED" && result.payment?.status === "PAID" && result.payment.providerStatus === "manual_transfer_confirmed"
    ));
    assert.equal(await prisma.adminNotification.count({ where: { entityId: shipped.id, notificationType: "ORDER_PAID" } }), 1);

    webhookFetch.mock.restore();
    const retry = await fixture("retry", "PENDING_PAYMENT", "PIX");
    const activeId = paymentId();
    const declinedId = paymentId();
    await prisma.payment.update({
      where: { orderId: retry.id },
      data: { provider: "MERCADO_PAGO", providerPaymentId: activeId, providerStatus: "in_process" }
    });
    const retryFetch = context.mock.method(globalThis, "fetch", async (input: string) => {
      const id = new URL(input).pathname.split("/").at(-1);
      assert.ok(id === declinedId || id === activeId);
      return Response.json({
        id, status: "rejected", external_reference: retry.orderNumber, transaction_amount: 628.70,
        live_mode: true, currency_id: "BRL"
      });
    });
    await notify(declinedId, `${webhookId}-old-rejection`);
    assert.equal((await notify(declinedId, `${webhookId}-old-rejection`)).body.status, "DUPLICATE");
    const afterOldRejection = await prisma.payment.findUniqueOrThrow({ where: { orderId: retry.id } });
    assert.equal(afterOldRejection.providerPaymentId, activeId);
    assert.equal(afterOldRejection.providerStatus, "in_process");
    assert.equal(afterOldRejection.status, "PENDING");
    await notify(activeId, `${webhookId}-current-rejection`);
    const afterCurrentRejection = await prisma.payment.findUniqueOrThrow({ where: { orderId: retry.id } });
    assert.equal(afterCurrentRejection.providerPaymentId, activeId);
    assert.equal(afterCurrentRejection.status, "FAILED");
    retryFetch.mock.restore();

    // Exercise the real database locks and cron route against a fake provider.
    // The credentials, references, orders and timestamps are local fixtures only.
    const { GET: tick } = await import("../app/api/cron/mercado-pago-recheck/route");
    const { reconcileMercadoPagoPaymentForOrder: reconcile } = await import("@/lib/mercado-pago");
    const taskUrl = "https://example.test/api/cron/mercado-pago-recheck";
    const slot = Math.floor(Date.now() / 900_000) * 900_000;
    const createdAt = new Date(slot - 600_000);
    async function eligible(label: string) {
      const row = await fixture(label, "PENDING_PAYMENT", "PIX");
      return prisma.order.update({ where: { id: row.id }, data: {
        createdAt, payment: { update: { provider: "MERCADO_PAGO", providerExternalReference: row.orderNumber,
          providerStatus: "preference_created", providerPreferenceId: "pref-" + label } }
      } });
    }
    const missed = await eligible("missed");
    const recovered = paymentId();
    const detail = {
      id: recovered, external_reference: missed.orderNumber, live_mode: true, currency_id: "BRL",
      transaction_amount: 628.70, transaction_amount_refunded: 0, captured: true, status: "approved",
      status_detail: "accredited", date_approved: new Date(slot - 300_000).toISOString()
    };
    const lookup = context.mock.method(globalThis, "fetch", async (input: string | URL, init: RequestInit) => {
      const url = new URL(input);
      assert.equal(url.origin, "https://api.mercadopago.com");
      assert.equal(init.method ?? "GET", "GET");
      assert.equal(init.redirect, "error");
      if (url.pathname === "/v1/payments/search") {
        assert.equal(url.searchParams.get("external_reference"), missed.orderNumber);
        return Response.json({ paging: { total: 1, offset: 0, limit: 50 }, results: [detail] });
      }
      assert.equal(url.pathname, "/v1/payments/" + detail.id);
      return Response.json(detail);
    });

    delete process.env.CRON_SECRET;
    assert.equal((await tick(new Request(taskUrl))).status, 401);
    process.env.CRON_SECRET = "local-synthetic-cron-key";
    assert.equal((await tick(new Request(taskUrl, { headers: { authorization: "Bearer incorrect" } }))).status, 401);
    assert.equal(lookup.mock.callCount(), 0);
    const authorized = () => tick(new Request(taskUrl, { headers: { authorization: "Bearer local-synthetic-cron-key" } }));
    const [first, second] = await Promise.all([authorized(), authorized()]);
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal((await first.json()).paid, 1);
    assert.doesNotMatch(await second.text(), /RG-|synthetic|Bearer/);
    assert.equal(lookup.mock.callCount(), 2);
    await notify(recovered, webhookId + "-late");
    assert.equal((await notify(recovered, webhookId + "-late")).body.status, "DUPLICATE");
    assert.equal((await prisma.order.findUniqueOrThrow({ where: { id: missed.id } })).status, "PAID");
    assert.equal(await prisma.adminNotification.count({ where: { entityId: missed.id, notificationType: "ORDER_PAID" } }), 1);

    const concurrent = await eligible("simultaneous");
    detail.external_reference = concurrent.orderNumber;
    detail.id = paymentId();
    // Both paths verify the same approval, then serialize on the order.
    const verifyAgain = () => reconcile(concurrent.orderNumber, detail.id, 62870, { approvedOnly: true });
    // Wait for every concurrent write even if one assertion fails, before fixture cleanup.
    const results = await Promise.allSettled([verifyAgain(), notify(detail.id, webhookId + "-concurrent"), verifyAgain()]);
    for (const result of results) if (result.status === "rejected") throw result.reason;
    assert.equal(results[1].status, "fulfilled");
    assert.equal(results[1].value.httpStatus, 200);
    const final = await prisma.payment.findUniqueOrThrow({ where: { orderId: concurrent.id } });
    assert.equal(final.status, "PAID");
    assert.equal(final.providerPaymentId, detail.id);
    assert.equal(await prisma.adminNotification.count({ where: { entityId: concurrent.id, notificationType: "ORDER_PAID" } }), 1);
    const blocked = await eligible("drift");
    detail.id = paymentId();
    detail.external_reference = blocked.orderNumber;
    const verifyBlocked = () => reconcile(blocked.orderNumber, detail.id, 62870, { approvedOnly: true });
    detail.date_approved = new Date(createdAt.getTime() - 1).toISOString();
    assert.equal(await verifyBlocked(), "review");
    detail.date_approved = new Date(slot).toISOString();
    await prisma.order.update({ where: { id: blocked.id }, data: { totalCents: 62871 } });
    assert.equal(await verifyBlocked(), "review");
    await prisma.order.update({ where: { id: blocked.id }, data: { totalCents: 62870 } });
    await prisma.paymentReviewIssue.create({ data: { orderId: blocked.id, kind: "PAYMENT_DISPUTE",
      providerPaymentId: paymentId(), expectedCents: 62870, providerStatus: "refunded" } });
    assert.equal(await verifyBlocked(), "review");
    assert.equal((await prisma.payment.findUniqueOrThrow({ where: { orderId: blocked.id } })).status, "PENDING");
    assert.equal(await prisma.adminNotification.count({ where: { entityId: blocked.id } }), 0);
    lookup.mock.restore();

    const legacyPix = await fixture("gateway-race", "PENDING_PAYMENT", "PIX");
    let markGatewayStarted!: () => void;
    let finishGatewayRequest!: () => void;
    const started = new Promise<void>((resolve) => { markGatewayStarted = resolve; });
    const gatewayCanReturn = new Promise<void>((resolve) => { finishGatewayRequest = resolve; });
    const preferenceFetch = context.mock.method(globalThis, "fetch", async (input: string) => {
      assert.equal(input, "https://api.mercadopago.com/checkout/preferences");
      markGatewayStarted();
      await gatewayCanReturn;
      return new Response(JSON.stringify({
        id: `${prefix}-unused-preference`,
        init_point: "https://example.test/pay"
      }));
    });
    const initializing = startOrderPayment(legacyPix.orderNumber);
    try {
      await Promise.race([started, initializing.then(() => assert.fail("Gateway request did not start"))]);
      await markOrderPaid(legacyPix.orderNumber, { source: "manual" });
    } finally {
      finishGatewayRequest();
    }
    const result = await initializing;
    assert.equal(result.redirectTo, `/pedido/${legacyPix.orderNumber}`);
    assert.equal(result.external, false);
    const settled = await prisma.payment.findUniqueOrThrow({ where: { orderId: legacyPix.id } });
    assert.equal(settled.status, "PAID");
    assert.equal(settled.provider, "SIMULATED");
    assert.equal(settled.providerStatus, "manual_pix_confirmed");
    assert.equal(settled.providerPaymentId, `manual-pix-${legacyPix.orderNumber}`);
    assert.equal(settled.providerPreferenceId, null);
    assert.equal((await startOrderPayment(legacyPix.orderNumber)).external, false);
    assert.equal(preferenceFetch.mock.callCount(), 1);
  } finally {
    await prisma.paymentWebhookEvent.deleteMany({ where: { dedupeKey: { startsWith: `mercado_pago:${webhookId}` } } });
    await prisma.adminNotification.deleteMany({ where: { entityId: { in: ids } } });
    await prisma.productDailyMetric.deleteMany({ where: { productSlug } });
    await prisma.order.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  }
});
