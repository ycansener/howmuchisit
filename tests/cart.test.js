import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const context = vm.createContext({ Intl, URL });
for (const file of ["core.js", "exchange.js", "cart.js"]) {
  vm.runInContext(
    await readFile(new URL(`../extension/${file}`, import.meta.url), "utf8"),
    context,
  );
}
const cart = context.HowMuchIsItCart;
const core = context.HowMuchIsItCore;
const settings = {
  monthlyPay: 3000,
  monthlyHours: 160,
  currency: "USD",
  enabled: true,
};
const cache = {
  fetchedAt: Date.now(),
  rates: {
    USD: { rate: 1, date: "2026-12-12" },
    EUR: { rate: 0.8, date: "2026-12-12" },
    CZK: { rate: 20, date: "2026-12-12" },
  },
};
const item = (
  url = "https://shop.test/products/chair-123",
  amount = 75,
  currency = "USD",
) => ({
  url,
  title: "Chair",
  siteName: "Test shop",
  price: { amount, currency },
  quantity: 1,
});

test("recognizes product URL hints and refuses listing, ambiguous, or unsafe URLs", () => {
  for (const path of [
    "/products/chair-123",
    "/dp/B012345678",
    "/item/12345",
    "/p/chair",
    "/sony-headphones",
    "/12345",
    "/collections/summer/products/chair",
    "/detail?product_id=123",
  ]) {
    assert.equal(
      cart.product(`https://www.shop.test${path}#price`).domain,
      "shop.test",
    );
    assert.ok(
      !cart.product(`https://shop.test${path}#price`).url.includes("#"),
    );
  }
  for (const path of [
    "/",
    "/products",
    "/products/all",
    "/category/sony-headphones",
    "/category?product_id=123",
    "/collections/summer",
    "/search?product_id=123",
    "/?q=chair",
    "/cart/chair-123",
    "/unknown",
  ]) {
    assert.throws(
      () => cart.product(`https://shop.test${path}`),
      /product display page/,
    );
  }
  for (const url of [
    "not a url",
    "https://shop.test/products/%XX",
    "javascript:alert(1)",
    "file:///chair-123",
    "https://user:password@shop.test/products/chair",
  ]) {
    assert.throws(() => cart.product(url), /product display page/);
  }
});

test("repeated additions update the selected unit price and increment quantity without mutating existing items", () => {
  const first = cart.add([], item());
  const next = cart.add(first, item(`${first[0].url}#price`, 80, "EUR"));
  assert.equal(next.length, 1);
  assert.equal(next[0].quantity, 2);
  assert.equal(next[0].price.amount, 80);
  assert.equal(next[0].price.currency, "EUR");
  assert.equal(first[0].quantity, 1);
  assert.equal(first[0].price.amount, 75);
  assert.equal(cart.update(next, first[0].url, 4)[0].quantity, 4);
  assert.equal(cart.remove(next, first[0].url).length, 0);
});

test("validates persisted items, quantities, currencies, duplicates, and numeric limits", () => {
  for (const value of [
    0,
    -1,
    1.5,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    assert.throws(() => cart.quantity(value), /Quantity/);
  }
  assert.throws(() => cart.validate({}), /invalid/);
  assert.throws(() => cart.validate([item(), item()]), /invalid item/);
  assert.throws(
    () =>
      cart.validate([{ ...item(), price: { amount: -1, currency: "USD" } }]),
    /cart price/,
  );
  assert.throws(
    () =>
      cart.validate([{ ...item(), price: { amount: 1, currency: "invalid" } }]),
    /cart price/,
  );
  assert.throws(
    () => cart.update([item()], "https://shop.test/products/missing", 2),
    /no longer/,
  );
  assert.throws(
    () => cart.add([{ ...item(), quantity: Number.MAX_SAFE_INTEGER }], item()),
    /Quantity/,
  );
  assert.throws(
    () =>
      cart.lineAmount({ ...item(undefined, Number.MAX_VALUE), quantity: 2 }),
    /numeric range/,
  );
  assert.equal(cart.validate([item(undefined, 0)])[0].price.amount, 0);
});

test("preserves the original URL for favicon lookup while keeping fragment-free product identity and supporting older carts", () => {
  const originalUrl = `${item().url}#price`;
  const added = cart.add([], item(originalUrl));
  assert.equal(added[0].url, item().url);
  assert.equal(cart.validate(added)[0].faviconPageUrl, originalUrl);
  assert.equal(cart.validate([item()])[0].faviconPageUrl, item().url);
  for (const faviconPageUrl of [
    "https://other.test/products/chair-123",
    "https://shop.test/products/table-456",
    null,
    "javascript:alert(1)",
  ]) {
    assert.throws(() => cart.validate([{ ...item(), faviconPageUrl }]));
  }
});

test("groups by domain, not a shared site name, and sums mixed currencies without rounding work cost", () => {
  const items = [
    { ...item(), quantity: 2 },
    item("https://www.shop.test/products/table", 30, "EUR"),
    item("https://other.test/products/chair", 25),
  ];
  const totals = cart.totals(items, settings, cache);
  assert.equal(totals.groups.length, 2);
  assert.equal(totals.groups[0].items.length, 2);
  assert.equal(totals.groups[0].amount, 187.5);
  assert.equal(totals.amount, 212.5);
  assert.equal(totals.approximate, true);
  assert.equal(totals.stale, false);
  assert.equal(
    core.convertPrice(totals.amount, settings).hours,
    (212.5 / 3000) * 160,
  );
  const tiny = cart.totals([item(undefined, 0.12345, "EUR")], settings, cache);
  assert.ok(Math.abs(tiny.amount - 0.1543125) < Number.EPSILON);
});

test("totals use current pay currency, flag stale rates, and never present partial totals for missing rates", () => {
  assert.equal(cart.totals([item()], settings).amount, 75);
  const changed = cart.totals(
    [item()],
    { ...settings, currency: "CZK", enabled: false },
    cache,
  );
  assert.equal(changed.amount, 1500);
  assert.equal(
    cart.totals([item(undefined, 30, "EUR")], settings, {
      ...cache,
      fetchedAt: 0,
    }).stale,
    true,
  );
  assert.throws(
    () =>
      cart.totals(
        [item(), item("https://other.test/products/table", 30, "EUR")],
        settings,
      ),
    /not available/,
  );
});
