import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

type Query = {
  where: { recipient: string; id: { gt: bigint } };
  orderBy: { id: string };
  take: number;
  select: { message: boolean };
};

const recipient = "+5511970792390";
const receivedAt = new Date("2026-12-07T19:00:00.000Z");
const rows = [
  { id: 9007199254740993n, sender: "+5500000000001", recipient, messageType: "text", receivedAt },
  { id: 9007199254740994n, sender: "+5500000000002", recipient, messageType: "text", receivedAt }
];
const findMany = mock.fn(async (args: Query) => rows
  .filter((row) => row.recipient === args.where.recipient && row.id > args.where.id.gt)
  .slice(0, args.take)
  .map((row) => args.select.message ? { ...row, message: { text: "test message" } } : row));

mock.module(new URL("../../../../../lib/db.ts", import.meta.url).href, {
  exports: { prisma: { yCloudInboundMessage: { findMany } } }
});
const { GET } = await import("./route");

function request(query = "", authorization = "Bearer local-test-token") {
  return new Request(`https://rosagiro.com.br/api/integrations/ycloud/inbox${query}`, {
    headers: authorization ? { Authorization: authorization } : {}
  });
}

beforeEach(() => {
  process.env.RG_WHATSAPP_READ_TOKEN = "local-test-token";
  findMany.mock.resetCalls();
});

test("requires the configured bearer before querying and disables caching on failures", async () => {
  for (const authorization of ["", "Bearer wrong", "Basic local-test-token"]) {
    const response = await GET(request("", authorization));
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  }
  delete process.env.RG_WHATSAPP_READ_TOKEN;
  assert.equal((await GET(request())).status, 503);
  assert.equal(findMany.mock.callCount(), 0);
});

test("validates cursor, batch and content parameters before querying", async () => {
  for (const query of [
    "?after=9223372036854775808", "?after=-1", "?limit=0", "?limit=101", "?limit=1.5", "?limit=1&limit=2",
    "?includeContent=1", "?recipient=%2B5500000000001"
  ]) {
    assert.equal((await GET(request(query))).status, 400, query);
  }
  assert.equal(findMany.mock.callCount(), 0);
});

test("returns one ascending page of the configured recipient with a lossless cursor and opt-in content", async () => {
  const firstResponse = await GET(request("?after=9007199254740992&limit=1"));
  const first = await firstResponse.json();
  assert.equal(firstResponse.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(findMany.mock.calls[0].arguments[0].where, { recipient, id: { gt: 9007199254740992n } });
  assert.deepEqual(findMany.mock.calls[0].arguments[0].orderBy, { id: "asc" });
  assert.equal(findMany.mock.calls[0].arguments[0].select.message, false);
  assert.deepEqual(first, {
    ok: true,
    messages: [{ ...rows[0], id: "9007199254740993", receivedAt: receivedAt.toISOString() }],
    nextCursor: "9007199254740993",
    hasMore: true
  });

  const second = await (await GET(request(`?after=${first.nextCursor}&limit=1&includeContent=true`))).json();
  assert.deepEqual(second, {
    ok: true,
    messages: [{ ...rows[1], id: "9007199254740994", receivedAt: receivedAt.toISOString(), message: { text: "test message" } }],
    nextCursor: "9007199254740994",
    hasMore: false
  });

  const empty = await (await GET(request(`?after=${second.nextCursor}`))).json();
  assert.deepEqual(empty, { ok: true, messages: [], nextCursor: second.nextCursor, hasMore: false });
});

test("fails closed when storage throws and keeps private details out of the body", async () => {
  findMany.mock.mockImplementationOnce(async () => { throw new Error("private database details"); });
  const response = await GET(request());
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(await response.json(), { ok: false });
});
