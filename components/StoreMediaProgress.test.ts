import assert from "node:assert/strict";
import test from "node:test";
import { observeMediaProgress } from "./StoreMediaProgress";

test("page media progress ignores fast, hidden and stale requests and cleans up timers", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const observed = new Set<Element>();
  let notify: IntersectionObserverCallback;
  const mockObserver = class {
    constructor(callback: IntersectionObserverCallback) { notify = callback; }
    observe(image: Element) { observed.add(image); }
    unobserve(image: Element) { observed.delete(image); }
    disconnect() { observed.clear(); }
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, "IntersectionObserver");
  Object.defineProperty(globalThis, "IntersectionObserver", { value: mockObserver, configurable: true });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "IntersectionObserver", original);
    else Reflect.deleteProperty(globalThis, "IntersectionObserver");
  });
  const events: boolean[] = [];
  const progress = observeMediaProgress(value => events.push(value));
  const image = () => ({ matches: () => true, closest: () => null, isConnected: true }) as unknown as HTMLImageElement;
  const show = (target: Element, visible = true) => notify(
    [{ target, isIntersecting: visible, intersectionRatio: Number(visible) } as IntersectionObserverEntry],
    {} as IntersectionObserver,
  );
  const fast = image(), slow = image(), other = image();
  progress.watch(fast);
  show(fast);
  t.mock.timers.tick(84);
  progress.finish(fast);
  show(fast); // delayed observer callback after load
  progress.watch(slow);
  show(slow, false);
  t.mock.timers.tick(500);
  assert.ok(!events.includes(true));

  show(slow);
  progress.watch(other);
  show(other);
  t.mock.timers.tick(85);
  assert.equal(events.at(-1), true);
  progress.finish(other);
  assert.equal(events.at(-1), true);
  t.mock.timers.tick(3915);
  assert.equal(events.at(-1), false);
  progress.finish(slow);

  progress.watch(other);
  show(other);
  t.mock.timers.tick(100);
  assert.equal(events.at(-1), true);
  Object.assign(other, { isConnected: false });
  progress.prune();
  assert.equal(events.at(-1), false);
  assert.equal(observed.size, 0);

  progress.watch(slow);
  show(slow);
  const size = events.length;
  progress.dispose();
  t.mock.timers.tick(5000);
  assert.equal(events.length, size);
  assert.equal(observed.size, 0);
});
