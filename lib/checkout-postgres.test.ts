import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes, randomInt, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { after, afterEach, before, beforeEach, describe, mock, test } from "node:test";
import { NextRequest } from "next/server";
import type { Prisma } from "@/src/generated/prisma/client";
import { orderAccessCookieName, verifyOrderAccessGrant } from "./order-access-core";
import { checkoutAttemptIdFromDigest } from "./checkout-recovery-key";
import { RECOVERY_API, RECOVERY_COOKIE, RECOVERY_PAGE_SIZE, recoveryTokenHash } from "./order-recovery-core";
import { MAX_WHOLESALE_LINE_QUANTITY, checkoutPriceChangedNotice } from "./wholesale-order";
import { RG_WHATSAPP_RECIPIENT } from "./ycloud-account";

const checkoutOrigin = "https://checkout.example.test";
const preferenceEndpoint = "https://api.mercadopago.com/checkout/preferences";
const dbTestsEnabled = process.env.RG_RUN_DB_TESTS === "1";

function requireLocalCheckoutDatabase() {
  let database: URL;
  try {
    database = new URL(process.env.DATABASE_URL ?? "");
  } catch {
    throw new Error("Checkout DB tests require the isolated local DATABASE_URL.");
  }
  assert.ok(
    database.protocol === "postgresql:" && database.hostname === "127.0.0.1" &&
    database.port === "55480" && ["/rg_checkout_test", "/rg_offers_test"].includes(database.pathname) &&
    database.username === "rg_checkout_test" && !database.search && !database.hash,
    "Checkout DB tests require 127.0.0.1:55480 with rg_checkout_test or rg_offers_test without connection options."
  );
}

type CheckoutResult = {
  orderNumber?: string;
  orderCreated?: boolean;
  redirectTo?: string;
  externalRedirect?: boolean;
  firstHandoff?: boolean;
  paymentPending?: boolean;
  error?: string;
};

type Preference = {
  id: string;
  redirect: string;
  item: { unit_price?: number; quantity?: number; currency_id?: string };
  metadata: { freight_charge_mode?: string; payment_method_requested?: string };
  externalReference: string;
};

type ProviderReply = (preference: Preference) => Promise<Response> | Response;
type SavedOrder = Prisma.OrderGetPayload<{ include: { items: true; payment: true } }>;

function successfulPreference({ id, redirect }: Preference) {
  return Response.json({ id, init_point: redirect }, { status: 200 });
}

const checkoutEnvironment = {
  PAYMENT_MODE: "mercado_pago_live",
  MERCADO_PAGO_ACCESS_TOKEN: "checkout-integration-test-token",
  MERCADO_PAGO_WEBHOOK_SECRET: "checkout-integration-test-webhook",
  NEXT_PUBLIC_SITE_URL: checkoutOrigin,
  SESSION_SECRET: "checkout-integration-test-session-secret",
  YCLOUD_WEBHOOK_SECRET: "checkout-integration-test-ycloud-secret",
  VERCEL_ENV: "preview",
  VERCEL_TARGET_ENV: "preview",
  ENABLE_SIMULATED_PAYMENTS: "false"
};

describe("checkout API with isolated PostgreSQL", {
  skip: dbTestsEnabled ? false : "Set RG_RUN_DB_TESTS=1 to run against the isolated local database."
}, () => {
  let prisma: typeof import("./db").prisma;
  let postOrder: typeof import("../app/api/orders/route").POST;
  let providerReply: ProviderReply = successfulPreference;
  let preferences: Preference[] = [];
  let unexpectedFetches = 0;
  let addressFailure: boolean;
  let beforeAddressValidation: (() => Promise<void>) | undefined;
  const originalFetch = globalThis.fetch;
  const originalEnv = Object.entries(checkoutEnvironment).map(([key]) => [key, process.env[key]] as const);

  before(async () => {
    requireLocalCheckoutDatabase();
    globalThis.fetch = interceptFetch;
    mock.module(new URL("./google-address.ts", import.meta.url).href, {
      exports: {
        validateCheckoutAddress: async () => {
          await beforeAddressValidation?.();
          if (addressFailure) throw new Error("Injected transient address lookup failure.");
          return {
            status: "NOT_CHECKED",
            provider: null,
            formattedAddress: null,
            placeId: null,
            granularity: null,
            latitude: null,
            longitude: null,
            message: null,
            checkedAt: null
          };
        }
      }
    });
    mock.module(new URL("./store-profile.ts", import.meta.url).href, {
      exports: {
        configuredMercadoPagoInstallments: () => 12,
        getStoreProfile: async () => ({ mercadoPagoMaxInstallments: 12 }),
        getPublicPixPaymentAccount: () => null
      }
    });
    ({ prisma } = await import("./db"));
    ({ POST: postOrder } = await import("../app/api/orders/route"));
    assert.equal(unexpectedFetches, 0, "Checkout attempted an outbound request during import.");
  });

  beforeEach(() => {
    Object.assign(process.env, checkoutEnvironment);
    addressFailure = false;
    beforeAddressValidation = undefined;
    providerReply = successfulPreference;
    preferences = [];
    unexpectedFetches = 0;
  });

  afterEach(() => {
    for (const [key, value] of originalEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    assert.equal(unexpectedFetches, 0, "Checkout attempted an unexpected outbound request.");
  });

  after(async () => {
    try {
      await prisma?.$disconnect();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  const interceptFetch: typeof fetch = async (input, init) => {
    if (String(input) !== preferenceEndpoint || init?.method !== "POST") {
      unexpectedFetches += 1;
      throw new Error("Outbound network is disabled in checkout integration tests.");
    }
    const body = JSON.parse(String(init.body)) as {
      items: Preference["item"][];
      metadata: Preference["metadata"];
      external_reference: string;
    };
    const id = `checkout-test-${randomUUID()}`;
    const preference = {
      id,
      redirect: `https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=${id}`,
      item: body.items[0],
      metadata: body.metadata,
      externalReference: body.external_reference
    };
    preferences.push(preference);
    return providerReply(preference);
  };

  function requestFor(body: string) {
    return new Request(`${checkoutOrigin}/api/orders`, {
      method: "POST",
      headers: { origin: checkoutOrigin, "content-type": "application/json" },
      body
    });
  }

  async function postRaw(body: string) {
    const response = await postOrder(requestFor(body));
    return { status: response.status, cookie: response.headers.get("set-cookie"), body: await response.json() as CheckoutResult };
  }

  const post = (payload: unknown) => postRaw(JSON.stringify(payload));

  function assertGrantedOrder(result: Awaited<ReturnType<typeof post>>) {
    assert.equal(result.body.orderCreated, true);
    assert.ok(result.body.orderNumber, "A persisted order must have an order number.");
    assert.ok(result.cookie, "A persisted order must include an access cookie.");
    const cookieName = orderAccessCookieName(result.body.orderNumber, process.env.SESSION_SECRET);
    const cookieValue = result.cookie.split(";")[0].slice(cookieName.length + 1);
    assert.ok(result.cookie.startsWith(`${cookieName}=`), "The cookie must be scoped to the returned order.");
    assert.equal(verifyOrderAccessGrant(result.body.orderNumber, cookieValue, process.env.SESSION_SECRET), true);
    assert.match(result.cookie, /HttpOnly/i);
    assert.match(result.cookie, /SameSite=Lax/i);
    return result.body.orderNumber;
  }

  function assertPending(result: Awaited<ReturnType<typeof post>>) {
    assert.equal(result.status, 202);
    const orderNumber = assertGrantedOrder(result);
    assert.equal(result.body.firstHandoff, undefined);
    assert.doesNotMatch(result.cookie!, /rg_payment_continuation=/);
    assert.equal(result.body.redirectTo, `/pedido/${orderNumber}`);
    assert.equal(result.body.externalRedirect, false);
    assert.equal(result.body.paymentPending, true);
    return orderNumber;
  }

  function assertNoAccess(result: Awaited<ReturnType<typeof post>>) {
    assert.equal(result.cookie, null);
    assert.equal(result.body.orderNumber, undefined);
    assert.equal(result.body.redirectTo, undefined);
  }

  function assertConflict(result: Awaited<ReturnType<typeof post>>) {
    assert.equal(result.status, 409);
    assertNoAccess(result);
    assert.equal(result.body.orderCreated, undefined);
  }

  async function withFixture(run: (fixture: {
    productId: string;
    payload: (quantity?: number, reviewedSubtotalCents?: number, checkoutAttemptId?: string) => ReturnType<typeof buildPayload>;
    orders: () => Promise<SavedOrder[]>;
  }) => Promise<void>) {
    const prefix = `rg-checkout-test-${randomUUID()}`;
    const productId = `${prefix}-product`;
    const customerEmail = `${prefix}@example.test`;
    const attempts = new Set<string>();
    const phone = `55119${randomInt(10_000_000, 100_000_000)}`;
    assert.equal(await prisma.customer.count({ where: { whatsappDigits: phone } }), 0, "Fixture phone collided with existing data.");

    function readOrders() {
      return prisma.order.findMany({ where: { customerEmail }, include: { items: true, payment: true } });
    }

    try {
      await prisma.product.create({
        data: {
          id: productId,
          slug: prefix,
          name: prefix,
          subcategory: "Teste",
          priceCents: 251,
          baseBoxPriceCents: 50_000,
          baseBoxPieces: 200,
          wholesalePackage: "Embalagem fechada com 200 unidades",
          weightGrams: 10,
          image: "/test/checkout.webp",
          descriptionPt: "Produto sintético para validação do checkout.",
          skinType: "",
          finish: "",
          volume: "",
          rating: 0,
          reviewCount: 0,
          stockStatus: "Em estoque",
          brand: { create: { id: `${prefix}-brand`, slug: prefix, name: prefix, logo: "/test/checkout.webp", origin: "BR", descriptionPt: "" } },
          category: { create: { id: `${prefix}-category`, slug: prefix, label: prefix, note: "" } },
          inventory: { create: { quantity: 1_000 } }
        }
      });
      await run({
        productId,
        payload(quantity = 200, reviewedSubtotalCents = 50_000, checkoutAttemptId = randomUUID()) {
          attempts.add(checkoutAttemptId);
          return buildPayload({ checkoutAttemptId, prefix, customerEmail, phone, quantity, reviewedSubtotalCents });
        },
        orders: readOrders
      });
    } finally {
      const orderIds = (await readOrders()).map(({ id }) => id);
      await prisma.$transaction([
        prisma.adminNotification.deleteMany({ where: { entityType: "ORDER", entityId: { in: orderIds } } }),
        prisma.order.deleteMany({ where: { id: { in: orderIds }, customerEmail } }),
        prisma.checkoutAttempt.deleteMany({ where: { id: { in: [...attempts] } } }),
        prisma.productDailyMetric.deleteMany({ where: { productId } }),
        prisma.product.deleteMany({ where: { id: productId, slug: prefix } }),
        prisma.brand.deleteMany({ where: { id: `${prefix}-brand`, slug: prefix } }),
        prisma.category.deleteMany({ where: { id: `${prefix}-category`, slug: prefix } }),
        prisma.customer.deleteMany({ where: { name: prefix, whatsappDigits: phone } })
      ]);
    }
  }

  function buildPayload({
    checkoutAttemptId, prefix, customerEmail, phone, quantity, reviewedSubtotalCents
  }: { checkoutAttemptId: string; prefix: string; customerEmail: string; phone: string; quantity: number; reviewedSubtotalCents: number }) {
    return {
      checkoutAttemptId,
      items: [{ slug: prefix, quantity }],
      reviewedSubtotalCents,
      customer: { name: prefix, email: customerEmail, phone, cpf: "28001238938" },
      address: {
        cep: "01001000",
        state: "SP",
        city: "Cidade Teste",
        district: "Bairro Teste",
        street: "Rua Teste",
        number: "1",
        complement: ""
      },
      freightSeparateAccepted: true,
      paymentMethod: "PIX"
    };
  }

  test("eight concurrent submissions create one order, notification, metric increment and provider preference without queuing pg queries", async (t) => {
    const warnings: string[] = [];
    const onWarning = (warning: Error) => {
      if (warning.message.includes("Calling client.query() when the client is already executing")) warnings.push(warning.message);
    };
    process.on("warning", onWarning);
    t.after(() => { process.off("warning", onWarning); });
    await withFixture(async ({ productId, payload, orders }) => {
      const request = payload();
      providerReply = async (preference) => {
        await delay(30);
        return successfulPreference(preference);
      };
      const results = await Promise.all(Array.from({ length: 8 }, () => post(request)));
      const saved = await orders();
      assert.deepEqual(warnings, []);
      assert.equal(saved.length, 1);
      const order = saved[0];
      for (const result of results) {
        assert.ok(result.status === 200 || result.status === 202, `Unexpected concurrent checkout status ${result.status}.`);
        assert.equal(assertGrantedOrder(result), order.orderNumber);
        if (result.status === 202) assertPending(result);
        else {
          assert.equal(result.body.externalRedirect, true);
          assert.equal(result.body.redirectTo, preferences[0]?.redirect);
        }
      }
      assert.ok(results.some(({ status }) => status === 200), "The provider claim winner must return the saved redirect.");
      assert.equal(results.filter((result) => result.body.firstHandoff).length, 1);
      assert.equal(results.filter((result) => result.cookie?.includes("rg_payment_continuation=")).length, 1);
      assert.equal(order.checkoutAttemptId, request.checkoutAttemptId);
      assert.equal(order.status, "PENDING_PAYMENT");
      assert.equal(order.subtotalCents, 50_000);
      assert.equal(order.totalCents, 50_000);
      assert.equal(order.shippingCents, 0);
      assert.equal(order.shippingMethod, "PADRAO");
      assert.equal(order.shippingQuoteStatus, "SEPARATE_PAYMENT");
      const freight = order.shippingQuoteSnapshot as Record<string, unknown>;
      assert.equal(freight.customerAccepted, true);
      assert.equal(freight.chargeMode, "OUTSIDE_WEBSITE");
      assert.equal(freight.freightAmountCents, null);
      assert.equal(freight.collectedOnWebsiteCents, 0);
      assert.equal(order.items.length, 1);
      assert.equal(order.items[0].productBrand, request.items[0].slug);
      assert.equal(order.items[0].quantity, 200);
      assert.equal(order.items[0].packagePieces, 200);
      assert.equal(order.items[0].packageCount, 1);
      assert.equal(order.items[0].packagePriceCents, 50_000);
      assert.equal(order.items[0].unitPriceCents, 250);
      assert.equal(order.items[0].lineTotalCents, 50_000);
      assert.equal(order.payment?.amountCents, 50_000);
      assert.equal(order.payment?.status, "PENDING");
      assert.ok(order.payment?.initializationStartedAt);
      assert.equal(preferences.length, 1);
      assert.equal(order.payment.providerPreferenceId, preferences[0].id);
      assert.equal(preferences[0].item.unit_price, 500);
      assert.equal(preferences[0].item.quantity, 1);
      assert.equal(preferences[0].item.currency_id, "BRL");
      assert.equal(preferences[0].metadata.freight_charge_mode, "OUTSIDE_WEBSITE");
      assert.equal(preferences[0].metadata.payment_method_requested, "PIX");
      assert.equal(preferences[0].externalReference, order.orderNumber);
      assert.equal(await prisma.adminNotification.count({
        where: { entityType: "ORDER", entityId: order.id, notificationType: "NEW_ORDER" }
      }), 1);
      assert.deepEqual(await prisma.productDailyMetric.findMany({
        where: { productId }, select: { orderCount: true, orderedUnits: true }
      }), [{ orderCount: 1, orderedUnits: 200 }]);
      assert.equal(await prisma.inventory.findUnique({ where: { productId } }).then((stock) => stock?.quantity), 1_000);
      const attempt = await prisma.checkoutAttempt.findUniqueOrThrow({ where: { id: request.checkoutAttemptId } });
      assert.equal(attempt.status, "CREATED");
      assert.equal(attempt.requestHash, order.checkoutRequestHash);
    });
  });

  for (const method of ["PIX", "CREDIT_CARD"]) {
    test(`${method} opens the new preference exactly once with the two cookies from checkout`, async () => {
      const { GET } = await import("../app/pedido/[orderNumber]/pagamento/route");
      await withFixture(async ({ payload, orders }) => {
        const request = { ...payload(), paymentMethod: method };
        const response = await postOrder(requestFor(JSON.stringify(request)));
        const result = await response.json() as CheckoutResult;
        assert.equal(response.status, 200);
        assert.equal(result.firstHandoff, true);
        const orderNumber = result.orderNumber!;
        const url = `${checkoutOrigin}/pedido/${orderNumber}`;
        const cookies = response.headers.getSetCookie();
        assert.equal(cookies.length, 2);
        assert.ok(cookies.some((item) => item.startsWith("rg_payment_continuation=") &&
          item.includes(`Path=/pedido/${orderNumber}/pagamento`) && /HttpOnly/i.test(item) && /SameSite=Strict/i.test(item)));
        const cookie = cookies.map((item) => item.split(";")[0]).join("; ");
        const open = () => GET(new Request(`${url}/pagamento`, { headers: { cookie } }), { params: Promise.resolve({ orderNumber }) });
        assert.equal((await open()).headers.get("location"), preferences[0].redirect);
        assert.equal((await open()).headers.get("location"), url);
        const [saved] = await orders();
        assert.equal(saved.payment?.continuationVersion, 1);
        assert.equal(saved.status, "PENDING_PAYMENT");
        assert.equal(preferences.length, 1);
      });
    });
  }

  test("a lost client response can be replayed after inventory changes, with the same saved preference", async () => {
    await withFixture(async ({ productId, payload, orders }) => {
      const request = payload();
      // Simulate a client that never receives the successful response.
      assert.equal((await postOrder(requestFor(JSON.stringify(request)))).status, 200);
      const [first] = await orders();
      assert.ok(first);
      await prisma.inventory.update({ where: { productId }, data: { quantity: 0 } });
      const replay = await post(request);
      assert.equal(replay.status, 200);
      assert.equal(assertGrantedOrder(replay), first.orderNumber);
      assert.equal(replay.body.redirectTo, preferences[0]?.redirect);
      assert.equal(replay.body.firstHandoff, undefined);
      assert.doesNotMatch(replay.cookie!, /rg_payment_continuation=/);
      assert.equal(preferences.length, 1);
      assert.equal((await orders()).length, 1);
    });
  });

  function recoveryPayload() {
    const checkoutRecoveryKey = randomBytes(32).toString("hex");
    const checkoutAttemptId = checkoutAttemptIdFromDigest(Uint8Array.from(createHash("sha256").update(checkoutRecoveryKey).digest()));
    return { checkoutAttemptId, checkoutRecoveryKey };
  }

  function waitForAddressValidation() {
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    const entered = new Promise<void>((resolve) => {
      beforeAddressValidation = async () => {
        resolve();
        await blocked;
      };
    });
    return { entered, release };
  }

  test("only the cross-tab recovery secret restores an existing order cookie after a lost response", async () => {
    await withFixture(async ({ payload, orders }) => {
      const proof = recoveryPayload();
      assert.equal((await post(payload(200, 50_000, proof.checkoutAttemptId))).status, 200);
      const [order] = await orders();
      const wrongKey = await post({ ...proof, checkoutRecoveryKey: randomBytes(32).toString("hex") });
      assert.equal(wrongKey.status, 400);
      assert.equal(wrongKey.body.orderCreated, undefined);
      assertNoAccess(wrongKey);
      const onlyId = await post({ checkoutAttemptId: proof.checkoutAttemptId });
      assertConflict(onlyId);
      const recovered = await post(proof);
      assert.equal(assertGrantedOrder(recovered), order.orderNumber);
      assert.equal((await orders()).length, 1);
      assert.equal(preferences.length, 1);
    });
  });

  test("recovery that reaches PostgreSQL before a delayed original response fences the old attempt", async () => {
    await withFixture(async ({ payload, orders }) => {
      const proof = recoveryPayload();
      const request = payload(200, 50_000, proof.checkoutAttemptId);
      const { entered, release } = waitForAddressValidation();
      const original = post(request);
      try {
        await entered;
        const closed = await post(proof);
        assert.equal(closed.status, 400);
        assert.equal(closed.body.orderCreated, false);
        assertNoAccess(closed);
      } finally {
        release();
      }
      const late = await original;
      assert.equal(late.status, 400);
      assert.equal(late.body.orderCreated, false);
      assertNoAccess(late);
      assert.equal((await orders()).length, 0);
      assert.equal(preferences.length, 0);
      const replacement = await post(payload());
      assert.equal(replacement.status, 200);
      assert.equal((await orders()).length, 1);
      assert.equal(preferences.length, 1);
    });
  });

  test("recovery during a delayed provider response confirms the committed order once", async () => {
    await withFixture(async ({ payload, orders }) => {
      const proof = recoveryPayload();
      const request = payload(200, 50_000, proof.checkoutAttemptId);
      let release!: () => void;
      const blocked = new Promise<void>((resolve) => { release = resolve; });
      const entered = new Promise<void>((resolve) => {
        providerReply = async (preference) => {
          resolve();
          await blocked;
          return successfulPreference(preference);
        };
      });
      const original = post(request);
      let recoveredNumber;
      try {
        await entered;
        recoveredNumber = assertPending(await post(proof));
      } finally {
        release();
      }
      assert.equal(assertGrantedOrder(await original), recoveredNumber);
      assert.equal((await orders()).length, 1);
      assert.equal(preferences.length, 1);
    });
  });

  test("changing a submitted attempt payload responds 409 without order access", async () => {
    await withFixture(async ({ payload, orders }) => {
      const request = payload();
      const first = await post(request);
      assert.equal(first.status, 200);
      const orderNumber = assertGrantedOrder(first);
      const changed = await post({ ...request, items: [{ ...request.items[0], quantity: 400 }] });
      assertConflict(changed);
      assert.equal(JSON.stringify(changed.body).includes(orderNumber), false);
      assert.equal((await orders()).length, 1);
      assert.equal(preferences.length, 1);
    });
  });

  test("switching gateway modes never creates a second preference for an existing order", async () => {
    await withFixture(async ({ payload, orders }) => {
      const request = payload();
      process.env.PAYMENT_MODE = "mercado_pago_sandbox";
      providerReply = ({ id, redirect }) => Response.json({ id, sandbox_init_point: redirect });
      const initial = await post(request);
      assert.equal(initial.status, 200);
      const orderNumber = assertGrantedOrder(initial);
      assert.equal(initial.body.externalRedirect, true);
      assert.equal(initial.body.redirectTo, preferences[0]?.redirect);
      const [first] = await orders();
      assert.equal(first.payment?.providerPreferenceId, preferences[0]?.id);
      assert.equal(first.payment?.providerInitPoint, null);
      assert.equal(first.payment?.providerSandboxInitPoint, initial.body.redirectTo);
      process.env.PAYMENT_MODE = "mercado_pago_live";
      providerReply = successfulPreference;

      const retries = await Promise.all(Array.from({ length: 4 }, () => post(request)));
      for (const retry of retries) assert.equal(assertPending(retry), orderNumber);
      assert.equal((await orders()).length, 1);
      assert.equal(preferences.length, 1);
    });
  });

  test("a live preference in flight blocks manual confirmation and cannot change a canceled order", async () => {
    await withFixture(async ({ payload, orders }) => {
      const { markOrderPaid } = await import("./orders");
      let notifyStarted = () => {};
      let releaseProvider = () => {};
      const providerStarted = new Promise<void>((resolve) => { notifyStarted = resolve; });
      const providerReleased = new Promise<void>((resolve) => { releaseProvider = resolve; });
      providerReply = async (preference) => {
        notifyStarted();
        await providerReleased;
        return successfulPreference(preference);
      };
      const checkout = post(payload());
      let originalOrder: SavedOrder;
      try {
        await Promise.race([
          providerStarted,
          checkout.then(() => assert.fail("Checkout returned before contacting the preference provider."))
        ]);
        [originalOrder] = await orders();
        assert.ok(originalOrder);
        assert.equal(originalOrder.payment?.provider, "MERCADO_PAGO");
        assert.equal(originalOrder.payment.providerPreferenceId, null);
        await assert.rejects(markOrderPaid(originalOrder.orderNumber, { source: "manual" }), { status: 403 });
        await prisma.order.update({ where: { id: originalOrder.id }, data: { status: "CANCELED" } });
      } finally {
        releaseProvider();
        await checkout;
      }

      const result = await checkout;
      assert.ok(result.status === 200 || result.status === 202);
      assert.equal(assertGrantedOrder(result), originalOrder.orderNumber);
      assert.equal(result.body.redirectTo, `/pedido/${originalOrder.orderNumber}`);
      assert.equal(result.body.externalRedirect, false);
      const [canceled] = await orders();
      assert.equal(canceled.status, "CANCELED");
      assert.deepEqual(canceled.payment, originalOrder.payment);
      assert.equal(preferences.length, 1);
    });
  });

  for (const [outcome, reply] of [
    ["times out", () => { throw new DOMException("Provider timeout", "TimeoutError"); }],
    ["returns non-JSON", () => new Response("Invalid upstream body", { status: 200 })]
  ] satisfies Array<[string, ProviderReply]>) {
    test(`a provider that ${outcome} leaves one persisted payment claim and a usable order link`, async () => {
      await withFixture(async ({ payload, orders }) => {
        const request = payload();
        providerReply = reply;
        const orderNumber = assertPending(await post(request));
        const [order] = await orders();
        assert.equal(order.orderNumber, orderNumber);
        assert.equal(order.status, "PENDING_PAYMENT");
        assert.equal(order.payment?.status, "PENDING");
        assert.equal(order.payment?.providerPreferenceId, null);
        assert.ok(order.payment?.initializationStartedAt);
        providerReply = successfulPreference;
        assert.equal(assertPending(await post(request)), orderNumber);
        assert.equal(preferences.length, 1);
        assert.equal((await orders()).length, 1);
      });
    });
  }

  test("an unknown failure omits a no-order guarantee and can be retried under the same ID", async () => {
    await withFixture(async ({ payload, orders }) => {
      const request = payload();
      addressFailure = true;
      const failed = await post(request);
      assert.equal(failed.status, 500);
      assertNoAccess(failed);
      assert.equal(failed.body.orderCreated, undefined);
      assert.equal((await orders()).length, 0);
      assert.equal(preferences.length, 0);
      addressFailure = false;
      const retry = await post(request);
      assert.equal(retry.status, 200);
      assertGrantedOrder(retry);
      assert.equal((await orders()).length, 1);
    });
  });

  async function assertBusinessRejection(request: unknown, message: RegExp) {
    const rejection = await post(request);
    assert.equal(rejection.status, 400);
    assertNoAccess(rejection);
    assert.equal(rejection.body.orderCreated, false);
    assert.match(rejection.body.error ?? "", message);
    return rejection;
  }

  test("the R$500 minimum is terminal for an attempt even after correcting the price", async () => {
    await withFixture(async ({ productId, payload, orders }) => {
      await prisma.product.update({ where: { id: productId }, data: { baseBoxPriceCents: 49_999 } });
      const request = payload(200, 49_999);
      const message = /pedido mínimo.*R\$\s*500,00/i;
      const first = await assertBusinessRejection(request, message);
      await prisma.product.update({ where: { id: productId }, data: { baseBoxPriceCents: 50_000 } });
      assert.deepEqual((await assertBusinessRejection(request, message)).body, first.body);
      assert.equal((await orders()).length, 0);
      assert.equal(preferences.length, 0);
      const attempt = await prisma.checkoutAttempt.findUniqueOrThrow({ where: { id: request.checkoutAttemptId } });
      assert.equal(attempt.status, "REJECTED");
      assert.equal(attempt.statusCode, 400);
      assert.equal(attempt.error, first.body.error);
      const corrected = await post(payload());
      assert.equal(corrected.status, 200);
      assertGrantedOrder(corrected);
      assert.equal((await orders()).length, 1);
    });
  });

  test("a partial package is terminal, and a corrected cart requires a fresh attempt", async () => {
    await withFixture(async ({ payload, orders }) => {
      const request = payload(199);
      const message = /embalagem fechada com 200 unidades/i;
      const first = await assertBusinessRejection(request, message);
      assert.deepEqual((await assertBusinessRejection(request, message)).body, first.body);
      assertConflict(await post({ ...request, items: [{ ...request.items[0], quantity: 200 }] }));
      const attempt = await prisma.checkoutAttempt.findUniqueOrThrow({ where: { id: request.checkoutAttemptId } });
      assert.equal(attempt.status, "REJECTED");
      assert.equal((await orders()).length, 0);
      assert.equal(preferences.length, 0);
      const corrected = await post(payload(200));
      assert.equal(corrected.status, 200);
      assertGrantedOrder(corrected);
      assert.equal((await orders()).length, 1);
    });
  });

  test("summary and checkout agree on complete packages above 999 units and preserve the sale terms", async () => {
    await withFixture(async ({ productId, payload, orders }) => {
      await prisma.product.update({ where: { id: productId }, data: { baseBoxPriceCents: 50_001 } });
      const request = payload(1_000, 250_005);
      const { POST: summarizeCart } = await import("../app/api/cart/summary/route");
      const summaryResponse = await summarizeCart(new Request(`${checkoutOrigin}/api/cart/summary`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ items: request.items })
      }));
      assert.equal(summaryResponse.status, 200);
      const summary = await summaryResponse.json();
      assert.equal(summary.packageReady, true);
      assert.equal(summary.lines.length, 1);
      assert.equal(summary.lines[0].quantity, 1_000);
      assert.equal(summary.lines[0].stockQuantity, 1_000);
      assert.equal(summary.lines[0].packagePriceCents, 50_001);
      assert.equal(summary.lines[0].priceCents, 250);
      assert.equal(summary.totalCents, 250_005);

      const aboveStoredStock = await post(payload(1_200, 300_006));
      assert.equal(aboveStoredStock.status, 200);
      const largeOrder = (await orders()).find(({ orderNumber }) => orderNumber === aboveStoredStock.body.orderNumber);
      assert.ok(largeOrder);
      assert.equal(largeOrder.items[0].quantity, 1_200);
      assert.equal(largeOrder.totalCents, 300_006);
      const result = await post(request);
      assert.equal(result.status, 200);
      assertGrantedOrder(result);
      await prisma.product.update({
        where: { id: productId },
        data: { baseBoxPieces: 100, baseBoxPriceCents: 35_000 }
      });
      const order = (await orders()).find(({ orderNumber }) => orderNumber === result.body.orderNumber);
      assert.ok(order);
      assert.equal(order.totalCents, summary.totalCents);
      assert.equal(order.payment?.amountCents, summary.totalCents);
      assert.equal(order.items[0].quantity, 1_000);
      assert.equal(order.items[0].packagePieces, 200);
      assert.equal(order.items[0].packageCount, 5);
      assert.equal(order.items[0].packagePriceCents, 50_001);
      assert.equal(order.items[0].unitPriceCents, 250);
      assert.equal(order.items[0].lineTotalCents, summary.totalCents);
      assert.equal((await prisma.inventory.findUnique({ where: { productId } }))?.quantity, 1_000);
    });
  });

  test("promotion checkout recalculates stale browser prices and preserves the saved package and payment amount after pause", async () => {
    await withFixture(async ({ productId, payload, orders }) => {
      await prisma.product.update({ where: { id: productId }, data: {
        priceCents: 1_000,
        baseBoxPieces: 6,
        baseBoxPriceCents: 6_000,
        wholesalePackage: "Embalagem fechada com 6 unidades; preço da embalagem: R$ 60,00.",
        promotionEnabled: false,
        promotionPackagePriceCents: 5_500
      } });
      const original = payload(60, 55_000);
      const request = { ...original, totalCents: 1, items: [{
        ...original.items[0], priceCents: 1, packagePriceCents: 1, lineTotalCents: 1,
        promotionEnabled: false, promotionPackagePriceCents: 1
      }] };
      const { POST: summarizeCart } = await import("../app/api/cart/summary/route");
      const summarize = async () => {
        const response = await summarizeCart(new Request(`${checkoutOrigin}/api/cart/summary`, {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ items: request.items })
        }));
        assert.equal(response.status, 200);
        return response.json();
      };
      assert.equal((await summarize()).totalCents, 60_000);
      await prisma.product.update({ where: { id: productId }, data: { promotionEnabled: true } });
      const promoted = await summarize();
      assert.equal(promoted.lines[0].packagePriceCents, 5_500);
      assert.equal(promoted.lines[0].priceCents, 917);
      assert.equal(promoted.totalCents, 55_000);

      // Persist first; initialize payment only after the promotion is paused.
      const { createOrder, parseCheckoutPayload } = await import("./orders");
      const { checkoutAttemptFromPayload } = await import("./checkout-attempt");
      await createOrder(parseCheckoutPayload(request), checkoutAttemptFromPayload(request));
      assert.equal(preferences.length, 0);
      await prisma.product.update({ where: { id: productId }, data: { promotionEnabled: false } });
      assert.equal((await summarize()).totalCents, 60_000);
      const resumed = await post(request);
      assert.equal(resumed.status, 200);
      const [saved] = await orders();
      assert.equal(assertGrantedOrder(resumed), saved.orderNumber);
      assert.equal(saved.subtotalCents, 55_000);
      assert.equal(saved.totalCents, 55_000);
      assert.equal(saved.payment?.amountCents, 55_000);
      assert.equal(saved.items[0].quantity, 60);
      assert.equal(saved.items[0].packagePieces, 6);
      assert.equal(saved.items[0].packageCount, 10);
      assert.equal(saved.items[0].packagePriceCents, 5_500);
      assert.equal(saved.items[0].unitPriceCents, 917);
      assert.equal(saved.items[0].lineTotalCents, 55_000);
      assert.notEqual(saved.items[0].lineTotalCents, saved.items[0].unitPriceCents * saved.items[0].quantity);
      assert.equal(preferences.length, 1);
      assert.equal(preferences[0].item.unit_price, 550);
      assert.equal(preferences[0].item.quantity, 1);

      const fresh = await post(payload(60, 60_000));
      assert.equal(fresh.status, 200);
      const refreshedOrder = (await orders()).find(({ orderNumber }) => orderNumber === fresh.body.orderNumber);
      assert.ok(refreshedOrder);
      assert.equal(refreshedOrder.totalCents, 60_000);
      assert.equal(refreshedOrder.items[0].packagePriceCents, 6_000);
      assert.equal(refreshedOrder.payment?.amountCents, 60_000);
      assert.equal(preferences[1].item.unit_price, 600);
    });
  });

  test("a paused promotion requires confirming the new subtotal before creating an order or starting payment", async () => {
    await withFixture(async ({ productId, payload, orders }) => {
      await prisma.product.update({ where: { id: productId }, data: {
        baseBoxPriceCents: 60_000, promotionEnabled: true, promotionPackagePriceCents: 55_000
      } });
      const request = payload(200, 55_000);
      const { POST: summarizeCart } = await import("../app/api/cart/summary/route");
      const summarize = async () => (await summarizeCart(new Request(`${checkoutOrigin}/api/cart/summary`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ items: request.items })
      }))).json();
      assert.equal((await summarize()).subtotalCents, request.reviewedSubtotalCents);
      await prisma.product.update({ where: { id: productId }, data: { promotionEnabled: false } });
      const rejection = await post(request);
      assert.equal(rejection.status, 422);
      assertNoAccess(rejection);
      assert.deepEqual(rejection.body, { error: checkoutPriceChangedNotice, orderCreated: false });
      assert.deepEqual((await post(request)).body, rejection.body);
      assert.equal((await orders()).length, 0);
      assert.equal(preferences.length, 0);

      const refreshed = await summarize();
      assert.equal(refreshed.subtotalCents, 60_000);
      assertConflict(await post({ ...request, reviewedSubtotalCents: refreshed.subtotalCents }));
      const confirmed = await post(payload(200, refreshed.subtotalCents));
      assert.equal(confirmed.status, 200);
      assertGrantedOrder(confirmed);
      const [saved] = await orders();
      assert.equal(saved.totalCents, 60_000);
      assert.equal(saved.items[0].packagePriceCents, 60_000);
      assert.equal(saved.payment?.amountCents, 60_000);
      assert.equal(preferences[0].item.unit_price, 600);
    });
  });

  test("clients without a reviewed subtotal must refresh, and already created legacy orders keep their amount", async () => {
    await withFixture(async ({ productId, payload, orders }) => {
      const quoted = payload();
      const legacy = { ...quoted, reviewedSubtotalCents: undefined };
      for (const reviewedSubtotalCents of [undefined, "50000", 0, 50_000.5]) {
        await assertBusinessRejection({ ...legacy, reviewedSubtotalCents }, /atualize a página do checkout/i);
      }
      assert.equal((await orders()).length, 0);
      assert.equal(preferences.length, 0);

      const { createOrder, parseCheckoutPayload } = await import("./orders");
      const { checkoutAttemptFromPayload } = await import("./checkout-attempt");
      const saved = await createOrder(parseCheckoutPayload(quoted), checkoutAttemptFromPayload(legacy));
      await prisma.product.update({ where: { id: productId }, data: { baseBoxPriceCents: 60_000 } });
      const resumed = await post(legacy);
      assert.equal(resumed.status, 200);
      assert.equal(assertGrantedOrder(resumed), saved.orderNumber);
      assert.equal((await orders()).length, 1);
      assert.equal(preferences[0].item.unit_price, 500);
    });
  });

  test("malformed and out-of-range cart rows cannot create a partial or rounded order", async () => {
    await withFixture(async ({ productId, payload, orders }) => {
      const invalidRows = [
        { quantity: 200.5 },
        { quantity: MAX_WHOLESALE_LINE_QUANTITY + 1 },
        { quantity: true },
        null
      ];
      for (const invalid of invalidRows) {
        const request = payload();
        const [line] = request.items;
        await assertBusinessRejection({
          ...request,
          items: [line, invalid === null ? null : { ...line, ...invalid }]
        }, /revise os itens do carrinho/i);
      }
      const overflow = payload(MAX_WHOLESALE_LINE_QUANTITY);
      await assertBusinessRejection({
        ...overflow,
        items: [...overflow.items, { ...overflow.items[0], quantity: 1 }]
      }, /quantidade de um produto ultrapassa o limite/i);
      assert.equal((await orders()).length, 0);
      assert.equal(preferences.length, 0);

      const legacy = payload();
      const [line] = legacy.items;
      const valid = await post({ ...legacy, items: [{ ...line, quantity: "200" }] });
      assert.equal(valid.status, 200);
      assertGrantedOrder(valid);
      assert.equal((await orders())[0].items[0].quantity, 200);
      assert.equal((await prisma.inventory.findUnique({ where: { productId } }))?.quantity, 1_000);
    });
  });

  test("unmanaged inventory permits complete packages without changing the stock or the saved order", async () => {
    await withFixture(async ({ productId, payload, orders }) => {
      await prisma.inventory.update({ where: { productId }, data: { quantity: 199 } });
      const request = payload();
      const first = await post(request);
      assert.equal(first.status, 200);
      const orderNumber = assertGrantedOrder(first);
      assert.equal((await prisma.inventory.findUniqueOrThrow({ where: { productId } })).quantity, 199);
      await prisma.inventory.update({ where: { productId }, data: { quantity: 1_000 } });
      const replay = await post(request);
      assert.equal(replay.status, 200);
      assert.equal(assertGrantedOrder(replay), orderNumber);
      const attempt = await prisma.checkoutAttempt.findUniqueOrThrow({ where: { id: request.checkoutAttemptId } });
      assert.equal(attempt.status, "CREATED");
      assert.equal((await orders()).length, 1);
      assert.equal(preferences.length, 1);
      assert.equal((await prisma.inventory.findUniqueOrThrow({ where: { productId } })).quantity, 1_000);
    });
  });

  test("malformed JSON, a missing key, and a non-v4 key cannot create an order", async () => {
    await withFixture(async ({ payload, orders }) => {
      const request = payload();
      const results = [
        await postRaw("{"),
        await post({ ...request, checkoutAttemptId: undefined }),
        await post({ ...request, checkoutAttemptId: "00000000-0000-0000-0000-000000000000" })
      ];
      for (const result of results) {
        assert.equal(result.status, 400);
        assertNoAccess(result);
      }
      assert.equal((await orders()).length, 0);
      assert.equal(preferences.length, 0);
    });
  });

  test("an overlong customer name is a definite validation error and a corrected checkout succeeds", async () => {
    await withFixture(async ({ payload, orders }) => {
      const request = payload();
      await assertBusinessRejection({
        ...request, customer: { ...request.customer, name: "x".repeat(81) }
      }, /80 caracteres/i);
      assert.equal((await orders()).length, 0);
      assert.equal(preferences.length, 0);
      const corrected = await post(payload());
      assert.equal(corrected.status, 200);
      assertGrantedOrder(corrected);
      assert.equal((await orders()).length, 1);
    });
  });

  test("missing provider configuration fails before creating an order or consuming the key", async () => {
    await withFixture(async ({ payload, orders }) => {
      const request = payload();
      delete process.env.MERCADO_PAGO_ACCESS_TOKEN;
      const failure = await post(request);
      assert.equal(failure.status, 503);
      assert.equal(failure.body.orderCreated, undefined);
      assertNoAccess(failure);
      assert.equal((await orders()).length, 0);
      assert.equal(preferences.length, 0);
      assert.equal(await prisma.checkoutAttempt.count({ where: { id: request.checkoutAttemptId } }), 0);
      process.env.MERCADO_PAGO_ACCESS_TOKEN = checkoutEnvironment.MERCADO_PAGO_ACCESS_TOKEN;
      const retry = await post(request);
      assert.equal(retry.status, 200);
      assertGrantedOrder(retry);
    });
  });

  test("manual checkout saves a pending order and opens the protected payment guide without provider calls", async () => {
    await withFixture(async ({ payload, orders }) => {
      process.env.PAYMENT_MODE = "manual";
      const request = payload();
      const result = await post(request);
      assert.equal(result.status, 200);
      const orderNumber = assertGrantedOrder(result);
      assert.equal(result.body.redirectTo, `/pagamento-simulado/${orderNumber}`);
      assert.equal(result.body.externalRedirect, false);
      assert.equal(assertPending(await post(request)), orderNumber);
      const saved = await orders();
      assert.equal(saved.length, 1);
      assert.equal(saved[0].status, "PENDING_PAYMENT");
      assert.equal(saved[0].payment?.status, "PENDING");
      assert.equal(saved[0].payment?.paidAt, null);
      assert.equal(saved[0].payment?.providerPreferenceId, null);
      assert.equal(preferences.length, 0);
    });
  });

  test("signed legacy WhatsApp proof restores only the intended order and fails closed on collisions", async () => {
    const { POST: webhook } = await import("../app/api/webhooks/ycloud/route");
    const { startOrderRecovery, canOpenRecoveredOrder, consultOrderRecovery } = await import("./order-recovery");
    const { SESSION_SECRET: secret, YCLOUD_WEBHOOK_SECRET: webhookSecret } = checkoutEnvironment;
    const prefix = `RG-MOBILE-${randomUUID()}`;
    const customerEmail = `${prefix}@example.test`;
    const subscriber = `8${randomInt(1_000_000, 10_000_000)}`;
    const phone = "55859" + subscriber;
    const legacy = "5585" + subscriber;
    const base = {
      customerName: prefix, customerEmail, customerCpf: "28001238938",
      cep: "01001000", state: "SP", city: "Cidade Teste", district: "Bairro Teste", street: "Rua Teste", number: "1",
      subtotalCents: 54_000, discountCents: 0, shippingCents: 0, totalCents: 54_000
    };
    const hashes: string[] = [];
    async function challenge(previous?: string) {
      const { token, state } = await startOrderRecovery(phone, secret, previous);
      const hash = recoveryTokenHash(token)!;
      hashes.push(hash);
      return { token, hash, text: new URL(state.whatsappHref).searchParams.get("text")! };
    }
    async function send(text: string, sender = legacy, signingKey = webhookSecret) {
      const body = JSON.stringify({
        id: randomUUID(), type: "whatsapp.inbound_message.received",
        whatsappInboundMessage: {
          id: randomUUID(), type: "text", from: "+" + sender, to: RG_WHATSAPP_RECIPIENT, text: { body: text }
        }
      });
      const time = Math.floor(Date.now() / 1000);
      const signature = createHmac("sha256", signingKey).update(`${time}.${body}`).digest("hex");
      return (await webhook(new Request(checkoutOrigin + "/api/webhooks/ycloud", {
        method: "POST", body, headers: { "YCloud-Signature": `t=${time},s=${signature}` }
      }))).status;
    }
    try {
      await prisma.order.create({ data: { ...base, customerPhone: phone, orderNumber: prefix } });
      const old = await challenge();
      const current = await challenge(old.token);
      const canOpen = () => canOpenRecoveredOrder(current.token, prefix);
      assert.equal(await send(old.text), 204);
      assert.equal(await send(current.text, legacy, "invalid"), 401);
      assert.equal(await send(current.text, "5586" + subscriber), 204);
      assert.equal(await send(current.text, "55859" + subscriber.slice(1)), 204);
      assert.equal(await canOpen(), false);
      assert.equal(await canOpenRecoveredOrder(old.token, prefix), false);
      assert.equal(await send(current.text), 204);
      assert.equal(await canOpen(), true);
      assert.deepEqual(await consultOrderRecovery(current.token, secret, { cursor: null, orderNumber: prefix }), { orderNumber: prefix });
      const verified = async () => (await prisma.orderRecoveryChallenge.findUniqueOrThrow({
        where: { tokenHash: current.hash }
      })).verifiedAt;
      const firstVerification = await verified();
      await send(current.text);
      assert.deepEqual(await verified(), firstVerification);
      const other = prefix + "-LEGACY";
      await prisma.order.create({ data: { ...base, customerPhone: legacy.slice(2), orderNumber: other } });
      assert.equal(await canOpenRecoveredOrder(current.token, other), false);
      const conflict = await challenge();
      await send(conflict.text);
      assert.equal(await canOpenRecoveredOrder(conflict.token, prefix), false);
      await send(conflict.text, phone);
      assert.equal(await canOpenRecoveredOrder(conflict.token, prefix), true);
      assert.equal(await canOpenRecoveredOrder(conflict.token, other), false);
      const expired = await challenge();
      await prisma.orderRecoveryChallenge.update({ where: { tokenHash: expired.hash }, data: { expiresAt: new Date(0) } });
      await send(expired.text, phone);
      assert.equal((await prisma.orderRecoveryChallenge.findUniqueOrThrow({ where: { tokenHash: expired.hash } })).verifiedAt, null);
    } finally {
      await prisma.order.deleteMany({ where: { customerEmail } });
      await prisma.orderRecoveryChallenge.deleteMany({ where: { tokenHash: { in: hashes } } });
    }
  });

  test("WhatsApp lookup opens the verified buyer's old linked order and only lists owned orders for a mismatched link", async () => {
    const { POST: recover } = await import("../app/api/pedidos/recuperar/route");
    const { startOrderRecovery, verifyInboundOrderRecovery } = await import("./order-recovery");
    const secret = checkoutEnvironment.SESSION_SECRET;
    const prefix = `RG-LOOKUP-${randomUUID()}`;
    const customerEmail = `${prefix}@example.test`;
    const phone = `55119${randomInt(10_000_000, 100_000_000)}`;
    const differentPhone = `${phone.slice(0, -1)}${phone.endsWith("0") ? "1" : "0"}`;
    const oldestOrder = `${prefix}-OLD`;
    const unmatchedOrder = `${prefix}-UNMATCHED`;
    const recentOrders = Array.from({ length: RECOVERY_PAGE_SIZE }, (_, index) => `${prefix}-${index}`);
    const order = {
      customerName: prefix, customerEmail, customerPhone: phone, customerCpf: "28001238938",
      cep: "01001000", state: "SP", city: "Cidade Teste", district: "Bairro Teste", street: "Rua Teste", number: "1",
      subtotalCents: 50_000, discountCents: 0, shippingCents: 0, totalCents: 50_000
    };
    const { token, state } = await startOrderRecovery(phone, secret);
    const tokenHash = recoveryTokenHash(token);
    assert.ok(tokenHash);

    function consult(params: { orderNumber?: string; cursor?: string } = {}) {
      return recover(new NextRequest(checkoutOrigin + RECOVERY_API, {
        method: "POST",
        headers: { origin: checkoutOrigin, "content-type": "application/json", cookie: `${RECOVERY_COOKIE}=${token}` },
        body: JSON.stringify({ action: "consultar", ...params })
      }));
    }

    try {
      await prisma.order.createMany({ data: [
        { ...order, orderNumber: oldestOrder, customerPhone: phone.slice(2), createdAt: new Date("2026-01-01T00:00:00Z") },
        ...recentOrders.map((orderNumber) => ({ ...order, orderNumber })),
        { ...order, orderNumber: unmatchedOrder, customerPhone: differentPhone }
      ] });
      const pending = await consult({ orderNumber: oldestOrder });
      assert.equal(pending.headers.get("set-cookie"), null);
      assert.equal((await pending.json()).state, "pending");
      assert.equal(state.state, "pending");
      const text = new URL(state.whatsappHref).searchParams.get("text");
      assert.ok(text);
      await verifyInboundOrderRecovery({
        eventId: prefix, providerMessageId: prefix, sender: `+${phone}`, recipient: RG_WHATSAPP_RECIPIENT,
        messageType: "text", message: { text: { body: text } }
      });

      const firstPage = await (await consult()).json();
      assert.equal(firstPage.state, "verified");
      assert.deepEqual(firstPage.orders.map(({ orderNumber }: { orderNumber: string }) => orderNumber).sort(), recentOrders.slice().sort());
      assert.ok(firstPage.nextCursor);
      const secondPage = await (await consult({ cursor: firstPage.nextCursor })).json();
      assert.deepEqual(secondPage.orders.map(({ orderNumber }: { orderNumber: string }) => orderNumber), [oldestOrder]);

      const linked = await consult({ orderNumber: oldestOrder });
      assert.deepEqual(await linked.json(), { orderHref: `/pedido/${oldestOrder}` });
      const grant = linked.cookies.get(orderAccessCookieName(oldestOrder, secret));
      assert.equal(grant?.httpOnly, true);
      assert.equal(verifyOrderAccessGrant(oldestOrder, grant?.value, secret), true);

      for (const orderNumber of [unmatchedOrder, `${prefix}-MISSING`]) {
        const fallback = await consult({ orderNumber });
        assert.equal(fallback.headers.get("set-cookie"), null);
        assert.deepEqual(await fallback.json(), firstPage);
      }
    } finally {
      await prisma.$transaction([
        prisma.order.deleteMany({ where: { customerEmail } }),
        prisma.orderRecoveryChallenge.deleteMany({ where: { tokenHash } })
      ]);
    }
  });
});
