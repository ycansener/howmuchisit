import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(
  new URL("../extension/exchange.js", import.meta.url),
  "utf8",
);
const context = vm.createContext({ Intl });
vm.runInContext(source, context);
const fx = context.HowMuchIsItExchange;
const now = Date.parse("2026-12-09T12:00:00Z");
const rows = [
  { base: "USD", quote: "USD", rate: 1, date: "2026-12-09" },
  { base: "USD", quote: "EUR", rate: 0.8, date: "2026-12-08" },
  { base: "USD", quote: "CZK", rate: 20, date: "2026-12-09" },
];

test("cross-converts locally through the cached USD base without rounding the calculation", () => {
  const cache = fx.normalize(rows, now);
  assert.equal(
    fx.convert({ amount: 75, currency: "USD" }, "CZK", cache, now).amount,
    1500,
  );
  const converted = fx.convert(
    { amount: 30, currency: "EUR" },
    "CZK",
    cache,
    now,
  );
  assert.equal(converted.rate, 25);
  assert.equal(converted.amount, 750);
  assert.equal(converted.stale, false);
  assert.equal(
    fx.note({ amount: 30, currency: "EUR" }, "CZK", converted),
    "(converted from 30 EUR (1 EUR = 25 CZK; Frankfurter; 2026-12-08 / 2026-12-09))",
  );
  assert.ok(
    Math.abs(
      fx.convert({ amount: 0.12345, currency: "EUR" }, "USD", cache, now)
        .amount - 0.1543125,
    ) < Number.EPSILON,
  );
});

test("same-currency conversion needs no rates; missing/unsupported rates never silently use 1:1", () => {
  assert.equal(fx.convert({ amount: 75, currency: "CZK" }, "CZK").amount, 75);
  assert.equal(fx.note({ amount: 75, currency: "CZK" }, "CZK", {}), "");
  assert.throws(
    () => fx.convert({ amount: 75, currency: "EUR" }, "CZK"),
    /not available/,
  );
  assert.throws(
    () =>
      fx.convert(
        { amount: 75, currency: "ZWL" },
        "CZK",
        fx.normalize(rows, now),
      ),
    /ZWL/,
  );
});

test("marks offline/overdue cached conversions explicitly and expires freshness after 24 hours", () => {
  const cache = fx.normalize(rows, now);
  assert.equal(fx.isFresh(cache, now + 23 * 60 * 60 * 1000), true);
  assert.equal(fx.isFresh(cache, now + 24 * 60 * 60 * 1000), false);
  assert.equal(fx.isFresh(cache, now - 1), false);
  const price = { amount: 30, currency: "EUR" };
  const converted = fx.convert(price, "CZK", cache, now + 25 * 60 * 60 * 1000);
  assert.equal(converted.amount, 750);
  assert.match(
    fx.note(price, "CZK", converted),
    /cached rates, refresh overdue/,
  );
});

test("rejects malformed, zero, negative, duplicate, or non-USD-base rates", () => {
  for (const rate of [0, -1, Infinity, "20"]) {
    assert.throws(
      () => fx.normalize([rows[0], { ...rows[2], rate }], now),
      /invalid rates/,
    );
  }
  assert.throws(() => fx.normalize([], now), /no rates/);
  assert.throws(() => fx.normalize([rows[2]], now), /missing/);
  assert.throws(() => fx.normalize([...rows, rows[2]], now), /invalid rates/);
  assert.throws(
    () => fx.normalize([rows[0], { ...rows[2], date: "2026-02-31" }], now),
    /invalid rates/,
  );
  assert.throws(
    () => fx.normalize([rows[0], { ...rows[2], base: "EUR" }], now),
    /invalid rates/,
  );
});
