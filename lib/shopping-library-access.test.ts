import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { NextRequest } from "next/server";
import { createOrderAccessGrant, orderAccessCookieName } from "./order-access-core";

const order = "RG-QA-17";
const customerId = "isolated-customer";
const secret = "library-only-test-key";
const origin = "http://127.0.0.1:54129";
let reads = 0;
mock.module(new URL("./db.ts", import.meta.url).href, {
  exports: { prisma: { order: {
    async findMany(args: { where: { customerId: string; orderNumber?: string | { in: string[] } } }) {
      if (args.where.customerId !== customerId) return [];
      if (typeof args.where.orderNumber === "string") return args.where.orderNumber === order ? [{ orderNumber: order }] : [];
      if (!args.where.orderNumber) return [{ orderNumber: order }];
      assert.deepEqual(args.where.orderNumber.in, [order]);
      reads++;
      return [{ orderNumber: order, createdAt: new Date(0), subtotalCents: 1870, customerPhone: "private", items: [] }];
    }
  } } }
});
const { POST } = await import("../app/api/shopping-library/route");

function request(grant?: string, id = customerId, from = origin, orderNumber?: unknown) {
  const headers = new Headers({ origin: from, host: new URL(origin).host, "content-type": "application/json" });
  if (grant) headers.set("cookie", orderAccessCookieName(order, secret) + "=" + grant);
  return new NextRequest(origin + "/api/shopping-library", {
    method: "POST", headers, body: JSON.stringify({ action: "orders", customerId: id, orderNumber })
  });
}

test("order history requires a valid grant for the exact order and customer, including numeric loopback origins", async () => {
  const original = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = secret;
  try {
    const grant = createOrderAccessGrant(order, secret);
    for (const req of [
      request(), request("forged"), request(grant, "other"),
      request(createOrderAccessGrant("RG-OTHER", secret)),
      request(createOrderAccessGrant(order, secret, { now: 1 }))
    ]) {
      const response = await POST(req);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { orders: [] });
    }
    assert.equal((await POST(request(grant, customerId, "https://example.invalid"))).status, 403);
    assert.equal(reads, 0);
    const response = await POST(request(grant));
    assert.equal(response.status, 200);
    assert.match(response.headers.get("Cache-Control") || "", /no-store/);
    const payload = await response.json();
    assert.equal(reads, 1);
    assert.equal(payload.orders[0].key, order);
    assert.ok(payload.orders[0].accessRemainingMs > 0);
    assert.ok(!JSON.stringify(payload).includes(grant));
    assert.ok(!JSON.stringify(payload).includes("private"));
    const review = (number: unknown, token = grant, id = customerId) => POST(request(token, id, origin, number));
    assert.equal((await review({ in: [order] })).status, 400);
    assert.deepEqual(await (await review("RG-OTHER")).json(), { orders: [] });
    assert.deepEqual(await (await review(order, grant, "other")).json(), { orders: [] });
    assert.deepEqual(await (await review(order, createOrderAccessGrant(order, secret, { now: 1 }))).json(), { orders: [] });
    assert.equal((await (await review(order)).json()).orders[0].key, order);
    // A valid cookie can expire during the second database read.
    const beforeRead = reads;
    const now = Date.now();
    const expires = Number(grant.split(".")[1]);
    const clock = mock.method(Date, "now", () => reads > beforeRead ? expires : now);
    try {
      const slowReview = await review(order);
      assert.equal(reads, beforeRead + 1);
      assert.deepEqual(await slowReview.json(), { orders: [] });
    } finally {
      clock.mock.restore();
    }
  } finally {
    if (original === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = original;
  }
});
