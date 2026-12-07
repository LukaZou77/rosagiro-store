import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const script = fileURLToPath(new URL("./rg-whatsapp-inbox.mjs", import.meta.url));
const token = "local-test-token";

const run = (origin, args = []) => exec(process.execPath, [script, ...args], {
  env: { ...process.env, RG_WHATSAPP_INBOX_ORIGIN: origin, RG_WHATSAPP_READ_TOKEN: token }
});

test("reads only from allowed origins and refuses URL credentials", async () => {
  for (const origin of [
    "https://example.test",
    "http://rosagiro.com.br",
    "http://localhost.example.test",
    "http://user:secret@localhost",
    "http://localhost/redirect"
  ]) {
    await assert.rejects(run(origin), (error) => {
      assert.match(error.stderr, /canonical RosaGiro HTTPS origin or a loopback origin/);
      assert.doesNotMatch(error.stderr, new RegExp(`secret|${token}`));
      return true;
    });
  }
});

test("sends authenticated GET with pagination, opts in to content and refuses redirects", async (t) => {
  const requests = [];
  const server = createServer((request, response) => {
    requests.push({ method: request.method, url: request.url, authorization: request.headers.authorization });
    if (new URL(request.url, "http://localhost").searchParams.get("after") === "9") {
      response.writeHead(302, { Location: "/redirect-target" });
      response.end();
      return;
    }
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({
      ok: true,
      messages: [{ id: "9007199254740993", message: { text: "private text" } }],
      nextCursor: "9007199254740993",
      hasMore: false
    }));
  });
  server.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;

  const metadata = await run(origin, ["--after", "9007199254740992", "--limit", "1"]);
  assert.doesNotMatch(metadata.stdout, /private text/);
  assert.equal(JSON.parse(metadata.stdout).nextCursor, "9007199254740993");
  assert.deepEqual(requests[0], {
    method: "GET",
    url: "/api/integrations/ycloud/inbox?after=9007199254740992&limit=1",
    authorization: `Bearer ${token}`
  });

  const withContent = await run(origin, ["--include-content"]);
  assert.equal(JSON.parse(withContent.stdout).messages[0].message.text, "private text");
  assert.match(requests[1].url, /includeContent=true/);

  await assert.rejects(run(origin, ["--after", "9"]), {
    stderr: "Inbox request failed or attempted a redirect.\n"
  });
  assert.equal(requests.length, 3);
});
