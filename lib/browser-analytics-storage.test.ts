import test from "node:test";
import assert from "node:assert/strict";
import { getAnalyticsSessionId, getAnalyticsVisitorId } from "./browser-analytics";

test("storage property access can throw before getItem in restricted browsers", () => {
  const keys = ["window", "localStorage", "sessionStorage"];
  const previous = keys.map(key => Object.getOwnPropertyDescriptor(globalThis, key));
  try {
    Object.defineProperty(globalThis, "window", { configurable: true, value: globalThis });
    for (const key of keys.slice(1)) {
      Object.defineProperty(globalThis, key, {
        configurable: true,
        get() { throw new DOMException("Storage disabled", "SecurityError"); }
      });
    }
    assert.ok(getAnalyticsSessionId());
    assert.ok(getAnalyticsVisitorId());
  } finally {
    keys.forEach((key, index) => {
      const descriptor = previous[index];
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});
