import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(
  new URL("../extension/core.js", import.meta.url),
  "utf8",
);
const context = vm.createContext({ Intl });
vm.runInContext(source, context);
const core = context.HowMuchIsItCore;
const settings = {
  monthlyPay: 3000,
  monthlyHours: 160,
  currency: "USD",
  enabled: true,
};
const prices = (text, currency = "USD", locale = "en-US") =>
  Array.from(core.findPrices(text, currency, locale), (price) => price.amount);

test("converts a price to work time and monthly percentage without a 24h wrap", () => {
  assert.equal(core.convertPrice(75, settings).time, "4:00:00");
  assert.equal(core.convertPrice(75, settings).percentage, 2.5);
  assert.equal(core.convertPrice(3000, settings).time, "160:00:00");
  assert.equal(core.convertPrice(0.01, settings).time, "0:00:02");
  assert.equal(core.convertPrice(0, settings).time, "0:00:00");
  assert.match(core.tooltipText(0.01, settings), /<0.01%/u);
});

test("rejects invalid input and unsafe conversion results", () => {
  for (const monthlyPay of [0, -1, NaN, Infinity, "3000"]) {
    assert.throws(() => core.validateSettings({ ...settings, monthlyPay }));
  }
  for (const monthlyHours of [0, -1, 745, NaN, "160"]) {
    assert.throws(() => core.validateSettings({ ...settings, monthlyHours }));
  }
  assert.throws(() => core.validateSettings({ ...settings, currency: "FAKE" }));
  assert.throws(() => core.validateSettings({ ...settings, enabled: "yes" }));
  assert.throws(() => core.convertPrice(-1, settings));
  assert.throws(() => core.convertPrice(Number.MAX_VALUE, settings));
});

test("recognizes matching codes and symbols, multiple prices, and zero", () => {
  assert.deepEqual(prices("$75.00 or USD 100; 25 USD; US$0"), [75, 100, 25, 0]);
  assert.deepEqual(prices("€75.50; EUR 25; 12,50 €", "EUR"), [75.5, 25, 12.5]);
  assert.deepEqual(prices("₺150,50", "TRY", "tr-TR"), [150.5]);
  assert.deepEqual(prices("75 USD and 100 USD"), [75, 100]);
});

test("skips foreign currencies and resolves ambiguous symbols conservatively", () => {
  assert.deepEqual(prices("EUR 30; €30; £30; CA$30; AU$30; R$30; $30"), [30]);
  assert.deepEqual(prices("$30; CA$40; US$50", "CAD"), [30, 40]);
  assert.deepEqual(prices("$30; ¥30", "EUR"), []);
  assert.deepEqual(
    prices("¥500; ￥600; JP¥700; CN¥800", "JPY"),
    [500, 600, 700],
  );
  assert.deepEqual(prices("$30 CAD; $40 USD"), [40]);
  assert.deepEqual(prices("USD 40 EUR"), []);
});

test("handles international grouping and decimal separators", () => {
  assert.deepEqual(
    prices("$1,234.56; USD 1.234,56; USD 1 234,56; USD 1'234.56"),
    [1234.56, 1234.56, 1234.56, 1234.56],
  );
  assert.deepEqual(
    prices("1\u202f234,56 €; 1\u00a0234 €", "EUR", "fr-FR"),
    [1234.56, 1234],
  );
  assert.deepEqual(prices("INR 1,23,456.78", "INR"), [123456.78]);
  assert.equal(core.parseAmount("1,234", "USD"), 1234);
  assert.equal(core.parseAmount("1.234", "EUR", "de-DE"), 1234);
  assert.equal(core.parseAmount("1.234", "KWD", "en-US"), 1.234);
});

test("does not annotate bare numbers, negative amounts, malformed groups, or code substrings", () => {
  for (const text of [
    "75",
    "USD",
    "abcUSD 20",
    "20 USDsuffix",
    "-$20",
    "−€20",
    "USD -20",
    "$1,23,45",
    "$12 34",
    "SKU_USD20",
  ]) {
    assert.deepEqual(prices(text), [], text);
  }
});

test("returns offsets into original text including whitespace and suffix", () => {
  const text = "Buy for € 1.234,56 today";
  const [price] = core.findPrices(text, "EUR", "de-DE");
  assert.equal(text.slice(price.start, price.end), "€ 1.234,56");
});
