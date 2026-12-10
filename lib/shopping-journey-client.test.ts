import assert from "node:assert/strict";
import test from "node:test";
import { trackShoppingStage } from "./shopping-journey-client";
import { isShoppingStage } from "./shopping-stages";

test("checkout after add is counted only for an add in this session, without cart or form fields", (t) => {
  const names = ["window", "navigator", "sessionStorage", "fetch"] as const;
  const previous = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  t.after(() => names.forEach((name, index) => {
    const descriptor = previous[index];
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }));
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) };
  const requests: RequestInit[] = [];
  const navigator = { globalPrivacyControl: false };
  Object.defineProperty(globalThis, "window", { configurable: true, value: {} });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: navigator });
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: storage });
  Object.defineProperty(globalThis, "fetch", { configurable: true, value: (url: string, init: RequestInit) => {
    assert.equal(url, "/api/analytics/shopping-stages");
    requests.push(init);
    return Promise.resolve();
  } });

  trackShoppingStage("checkout_open");
  trackShoppingStage("cart_add");
  trackShoppingStage("checkout_open");
  navigator.globalPrivacyControl = true;
  trackShoppingStage("recovery_requested");
  const bodies = requests.map((request) => JSON.parse(String(request.body)));
  assert.deepEqual(bodies.map((body) => body.stages), [["checkout_open"], ["cart_add"], ["checkout_open", "checkout_after_add"]]);
  for (let index = 0; index < requests.length; index++) {
    assert.deepEqual(Object.keys(bodies[index]).sort(), ["sessionId", "stages"]);
    assert.equal(bodies[index].sessionId, bodies[0].sessionId);
    assert.equal(requests[index].credentials, "omit");
    assert.equal(requests[index].referrerPolicy, "strict-origin");
  }
  assert.equal(isShoppingStage("toString"), false);
  assert.equal(isShoppingStage("buyer@example.test"), false);
});
