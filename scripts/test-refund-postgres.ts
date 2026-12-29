import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const databaseUrl = process.env.PAYMENT_POSTGRES_TEST_URL;

test("real PostgreSQL refund projection: historical, replay, race, partial to full, outage and dispute", {
  skip: !databaseUrl && "Requires the isolated loopback checkout test database"
}, async context => {
  const url = new URL(databaseUrl!);
  assert.deepEqual([url.protocol, url.hostname, url.port, url.username, url.pathname, url.search, url.hash],
    ["postgresql:", "127.0.0.1", "55480", "rg_checkout_test", "/rg_checkout_test", "", ""]);
  process.env.DATABASE_URL = databaseUrl;
  process.env.PAYMENT_MODE = "mercado_pago_live";
  process.env.MERCADO_PAGO_ACCESS_TOKEN = "fake";
  process.env.MERCADO_PAGO_WEBHOOK_SECRET = "local-only";
  process.env.NEXT_PUBLIC_SITE_URL = "https://example.test";
  const { prisma } = await import("@/lib/db");
  const { syncMercadoPagoRefunds: sync } = await import("@/lib/mercado-pago-refund-sync");
  const ids: string[] = [];
  const payments = new Map<string, Record<string, unknown>>();
  let unavailable = false;
  context.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(init.method, "GET");
    assert.equal(init.redirect, "error");
    const u = new URL(url);
    assert.equal(u.origin, "https://api.mercadopago.com");
    if (u.pathname === "/users/me") return Response.json({ id: 777 });
    const pid = u.pathname.split("/")[3];
    const payment = payments.get(pid);
    if (unavailable || !payment) return new Response(null, { status: 503 });
    return Response.json(u.pathname.endsWith("/refunds") ? payment.refunds : payment);
  });
  async function make(index: number) {
    const id = BigInt("0x" + randomUUID().replaceAll("-", "").slice(0, 20)).toString();
    const orderNumber = "RG-" + randomUUID().toUpperCase();
    const receipt = { id, collector_id: 777, status: "approved", status_detail: "accredited",
      currency_id: "BRL", live_mode: true, transaction_amount: 100.99, captured: true,
      operation_type: "regular_payment", external_reference: orderNumber, transaction_amount_refunded: 0, refunds: [] };
    const full = index < 7;
    const order = await prisma.order.create({ data: {
      orderNumber, status: index < 6 ? "CANCELED" : "PAID",
      customerName: "Test", customerEmail: "test@example.test", customerPhone: "11000000000", customerCpf: "00000000000",
      city: "Teste", street: "Teste", number: "1", state: "SP", cep: "01001000", district: "Teste",
      subtotalCents: 10099, totalCents: 10099, shippingCents: 0, discountCents: 0,
      payment: { create: { status: "PAID", provider: "MERCADO_PAGO", method: index % 2 ? "CREDIT_CARD" : "PIX",
        providerPaymentId: id, providerExternalReference: orderNumber, amountCents: 10099, paidAt: new Date(),
        providerPayload: receipt, providerStatus: "approved",
        syncError: index < 3 ? "Mercado Pago retornou refunded." : null } },
      ...(index < 3 ? {} : { paymentReviewIssues: { create: { kind: "PAYMENT_DISPUTE", providerPaymentId: id,
        providerStatus: full ? "refunded" : "approved" } } })
    } });
    ids.push(order.id);
    const amount = full ? 100.99 : 25.37;
    payments.set(id, { ...receipt, status: full ? "refunded" : "approved",
      status_detail: full ? "refunded" : "partially_refunded", transaction_amount_refunded: amount,
      refunds: [{ payment_id: id, id: 11, status: "approved", amount }] });
    return id;
  }
  try {
    const [who] = await prisma.$queryRaw<Array<{ db: string; role: string }>>`SELECT current_database() AS db, current_user AS role`;
    assert.deepEqual(who, { db: "rg_checkout_test", role: "rg_checkout_test" });
    for (let i = 0; i < 11; i++) await make(i);
    const originals = () => prisma.order.findMany({ where: { id: { in: ids } }, orderBy: { id: "asc" }, include: { payment: true } });
    const initial = await originals();
    await Promise.all([sync(), sync()]);
    const rows = await prisma.paymentRefund.findMany({ where: { providerPaymentId: { in: [...payments.keys()] } } });
    assert.equal(rows.length, 11);
    assert.equal(rows.filter(r => r.state === "FULL" && r.refundedCents === 10099).length, 7);
    assert.equal(rows.filter(r => r.state === "PARTIAL" && r.refundedCents === 2537).length, 4);
    const id = [...payments.keys()].at(-1)!;
    const values = payments.get(id)!;
    const where = { providerPaymentId: id };
    const read = () => prisma.paymentRefund.findUniqueOrThrow({ where });
    const due = async () => {
      await prisma.paymentRefund.update({ where, data: { nextCheckAt: new Date(0) } });
      await sync(id);
      return read();
    };
    const previous = await read();
    await sync(id);
    assert.deepEqual(await read(), previous);
    unavailable = true;
    const failed = await due();
    assert.equal(failed.state, "REVIEW");
    assert.equal(failed.refundedCents, 2537);
    assert.deepEqual(failed.verifiedAt, previous.verifiedAt);
    unavailable = false;
    const more = { payment_id: id, id: 12, status: "in_process", amount: 75.62 };
    (values.refunds as unknown[]).push(more);
    assert.equal((await due()).pendingCents, 7562);
    more.status = "approved";
    values.transaction_amount_refunded = 100.99;
    values.status = "in_mediation";
    assert.equal((await due()).state, "DISPUTE");
    assert.equal((await read()).refundedCents, 2537);
    values.status = "refunded";
    values.status_detail = "refunded";
    assert.equal((await due()).state, "FULL");
    assert.equal((await read()).refundedCents, 10099);
    values.status = "approved";
    values.status_detail = "partially_refunded";
    (values.refunds as unknown[]).pop();
    values.transaction_amount_refunded = 25.37;
    assert.equal((await due()).state, "REVIEW");
    assert.equal((await read()).refundedCents, 10099);
    assert.deepEqual(await originals(), initial);
  } finally {
    await prisma.order.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  }
});
