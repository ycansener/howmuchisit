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

test("converts a price to decimal work hours and salary percentage", () => {
  assert.equal(core.convertPrice(75, settings).hours, 4);
  assert.equal(core.convertPrice(75, settings).percentage, 2.5);
  assert.equal(core.convertPrice(3000, settings).hours, 160);
  assert.equal(core.convertPrice(28.125, settings).hours, 1.5);
  assert.equal(core.convertPrice(0, settings).hours, 0);
});

test("formats only work hours and salary percentage without losing small values", () => {
  assert.equal(
    core.costText(75, settings),
    "4 hours of work\n2.5% of your salary",
  );
  assert.equal(
    core.costText(18.75, settings),
    "1 hour of work\n0.63% of your salary",
  );
  assert.equal(
    core.costText(28.125, settings),
    "1.5 hours of work\n0.94% of your salary",
  );
  assert.equal(
    core.costText(0.01, settings),
    "<0.01 hours of work\n<0.01% of your salary",
  );
  assert.equal(
    core.costText(0, settings),
    "0 hours of work\n0% of your salary",
  );
  assert.equal(
    core.costText(28.125, settings, "cs-CZ"),
    "1,5 hours of work\n0,94\u00a0% of your salary",
  );
});

test("includes the actual price and currency above the conversion without currency rounding", () => {
  assert.equal(
    core.conversionText(75, settings),
    "75 USD is;\n4 hours of work\n2.5% of your salary",
  );
  assert.equal(
    core.conversionText(27980, { ...settings, currency: "CZK" }).split("\n")[0],
    "27,980 CZK is;",
  );
  assert.equal(
    core.conversionText(1.2345, settings).split("\n")[0],
    "1.2345 USD is;",
  );
  assert.equal(
    core
      .conversionText(1234.5, { ...settings, currency: "CZK" }, "cs-CZ")
      .split("\n")[0],
    "1\u00a0234,5 CZK is;",
  );
});

test("resolves requested source currencies and reports ambiguous or missing amounts", () => {
  assert.equal(core.resolvePrice("$75.00", "USD").amount, 75);
  assert.equal(core.resolvePrice("75 Kč", "CZK").amount, 75);
  assert.equal(core.resolvePrice("27,980,-", "CZK").amount, 27980);
  assert.equal(core.resolvePrice("75.25", "USD").inferred, true);
  assert.equal(core.resolvePrice("0", "USD").amount, 0);
  for (const text of ["$75 and $100", "75; 100"]) {
    assert.throws(() => core.resolvePrice(text, "USD"), /single price/);
  }
  assert.equal(core.resolvePrice("EUR 75", "USD").currency, "EUR");
  assert.equal(core.resolvePrice("75 Kč", "USD").currency, "CZK");
  assert.equal(core.resolvePrice("$75 CAD", "CZK").currency, "CAD");
  assert.throws(
    () => core.resolvePrice("$75 and EUR 100", "USD"),
    /single price/,
  );
  assert.throws(() => core.resolvePrice("$75", "CZK"), /ambiguous/);
  assert.throws(() => core.resolvePrice("USD 75 Kč", "CZK"), /Conflicting/);
  for (const text of ["", "nothing", "20%", "-75"]) {
    assert.throws(() => core.resolvePrice(text, "USD"), /No price found/);
  }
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

test("recognizes localized currency symbols before and after the amount", () => {
  for (const [currency, symbol] of [
    ["CZK", "Kč"],
    ["PLN", "zł"],
    ["HUF", "Ft"],
    ["RON", "lei"],
    ["MNT", "₮"],
    ["PYG", "₲"],
  ]) {
    assert.deepEqual(
      prices(`${symbol} 1 234,50; 75,25 ${symbol}; 10 ${currency}`, currency),
      [1234.5, 75.25, 10],
      currency,
    );
    assert.deepEqual(prices(`75 ${symbol}`), [], `${symbol} is not USD`);
  }
});

test("resolves shared currency symbols only for a compatible pay currency", () => {
  assert.deepEqual(prices("$30", "ZWL"), [30]);
  for (const currency of ["SEK", "NOK", "DKK", "ISK"]) {
    assert.deepEqual(prices("kr 100; 200 kr; USD 300", currency), [100, 200]);
  }
  assert.deepEqual(prices("kr 100; 200 kr", "EUR"), []);
  assert.deepEqual(prices("75 Kč; 100 zł; 200 Ft; 300 CZK", "CZK"), [75, 300]);
  assert.deepEqual(prices("Kč 75 USD; USD 75 Kč", "CZK"), []);
});

test("preserves accented symbol offsets and rejects symbols inside words", () => {
  for (const symbol of ["Kč", "Kč".normalize("NFD")]) {
    const text = `Cena: 1\u00a0234,50 ${symbol} dnes`;
    const [price] = core.findPrices(text, "CZK", "cs-CZ");
    assert.ok(price, symbol);
    assert.equal(price.amount, 1234.5);
    assert.equal(text.slice(price.start, price.end), `1\u00a0234,50 ${symbol}`);
  }
  for (const text of [
    "Kčíslo 75",
    "75 Kčíslo",
    "abcKč 75",
    "75 zloty",
    "75 Kč\u0301",
  ]) {
    assert.deepEqual(prices(text, "CZK"), [], text);
  }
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

test("finds unlabelled amounts with the same grouping and decimal rules", () => {
  const text = "Was 1\u00a0234,50; now 75.25; free 0; TOTAL 25; PRICE 100";
  const found = Array.from(core.findBarePrices(text, "CZK", "cs-CZ"));
  assert.deepEqual(
    found.map((price) => price.amount),
    [1234.5, 75.25, 0, 25, 100],
  );
  assert.equal(text.slice(found[0].start, found[0].end), "1\u00a0234,50");
  assert.ok(found.every((price) => price.currency === "CZK" && price.inferred));
});

test("never infers amounts already accompanied by any recognized currency", () => {
  const found = core.findBarePrices(
    "75; USD 100; €200; 300 Kč; $400 CAD; Kč 500 USD",
    "USD",
  );
  assert.deepEqual(
    Array.from(found, (price) => price.amount),
    [75],
  );
});

test("recognizes foreign currency labels independently of layout or amount position", () => {
  assert.equal(core.hasForeignCurrency("EUR\n75", "USD"), true);
  assert.equal(core.hasForeignCurrency("75Kč", "USD"), true);
  assert.equal(core.hasForeignCurrency("GBP 75", "USD"), true);
  assert.equal(core.hasForeignCurrency("$75", "USD"), false);
  assert.equal(core.hasForeignCurrency("75 Kč", "CZK"), false);
  assert.equal(core.hasForeignCurrency("SKU A123; Price 75", "USD"), false);
});

test("does not infer percentages, identifiers, negatives, dates, or malformed amounts", () => {
  for (const text of [
    "20%",
    "20 %",
    "4/5",
    "2026-12-09",
    "SKU A123",
    "123ABC",
    "-75",
    "- 75",
    "+75",
    "−75",
    "1,23,45",
    "12 34",
  ]) {
    assert.deepEqual(Array.from(core.findBarePrices(text, "USD")), [], text);
  }
});
