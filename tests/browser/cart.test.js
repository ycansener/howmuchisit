import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import test from "node:test";
import { chromium } from "playwright";

test("Smart Cart: product-only additions, site groups, quantities, links, persistence, and current work-cost totals", async () => {
  const profile = await mkdtemp(path.join(tmpdir(), "howmuchisit-cart-test-"));
  const server = createServer((request, response) => {
    if (request.url === "/favicon.png") {
      const image = request.headers.host.startsWith("localhost:")
        ? "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAL0lEQVR4nO3OIQEAAAgDMJoRgP7UgRg3E/Ornb6kEhAQEBAQEBAQEBAQEBAQSAcebVV8iOP3cYMAAAAASUVORK5CYII="
        : "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAL0lEQVR4nO3OIQEAAAgDMDJRj3r0ghg3E/Ornr2kEhAQEBAQEBAQEBAQEBAQSAceSzXAiGuvRhsAAAAASUVORK5CYII=";
      response.setHeader("Content-Type", "image/png");
      response.end(Buffer.from(image, "base64"));
      return;
    }
    const table = request.url.includes("table");
    const lamp = request.url.includes("lamp");
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.end(`<!doctype html><html lang="en"><head>
      <title>${table ? "Table" : lamp ? "Lamp" : "Chair"}</title>
      <link rel="icon" href="/favicon.png" type="image/png">
      <meta property="og:site_name" content="Test shop">
      </head><body><h1>Test shop</h1>
      <p id="price">${table ? "30 EUR" : lamp ? "25 USD" : "75 USD"}</p>
      <button id="focus-target">Continue shopping</button>
      </body></html>`);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  let context;
  try {
    const extensionPath = fileURLToPath(
      new URL("../../extension", import.meta.url),
    );
    context = await chromium.launchPersistentContext(profile, {
      channel: "chromium",
      headless: true,
      locale: "en-US",
      args: [
        "--enable-unsafe-extension-debugging",
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
      ],
    });
    const errors = [];
    context.on("weberror", (event) => errors.push(event.error().message));
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    const extensionId = new URL(worker.url()).host;
    const rates = {
      fetchedAt: Date.now(),
      rates: {
        USD: { rate: 1, date: "2026-12-12" },
        EUR: { rate: 0.8, date: "2026-12-12" },
        CZK: { rate: 20, date: "2026-12-12" },
      },
    };
    let rateRequests = 0;
    await context.route("https://api.frankfurter.dev/**", (route) => {
      rateRequests++;
      return route.fulfill({
        json: Object.entries(rates.rates).map(([quote, entry]) => ({
          base: "USD",
          quote,
          ...entry,
        })),
      });
    });
    const popup = await context.newPage();
    const popupExternalRequests = [];
    popup.on("request", (request) => {
      if (/^https?:/u.test(request.url()))
        popupExternalRequests.push(request.url());
    });
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    const settingsTab = popup.getByRole("tab", {
      name: "Settings",
      exact: true,
    });
    const cartTab = popup.getByRole("tab", { name: "Smart Cart", exact: true });
    const total = popup.locator("#cart-total");
    const cartStatus = popup.locator("#cart-status");
    assert.equal(await cartTab.getAttribute("aria-selected"), "true");
    assert.deepEqual(
      (await popup.getByRole("tab").allTextContents()).map((name) =>
        name.trim(),
      ),
      ["Smart Cart", "Settings"],
    );
    assert.equal(await popup.locator("#cart-empty").isVisible(), true);
    assert.equal(await popup.locator("#settings-panel").isVisible(), false);
    await cartTab.focus();
    await cartTab.press("ArrowRight");
    assert.equal(await settingsTab.getAttribute("aria-selected"), "true");
    await settingsTab.press("ArrowLeft");
    assert.equal(await cartTab.getAttribute("aria-selected"), "true");
    await cartTab.press("ArrowRight");
    await popup.locator("#monthly-pay").fill("3000");
    await popup.locator("#monthly-hours").fill("160");
    await popup.locator("#currency").selectOption("USD");
    await popup.getByRole("button", { name: "Save settings" }).click();
    await popup.locator("#status").filter({ hasText: "Saved." }).waitFor();
    await popup.waitForFunction(async () => {
      const { exchangeRates } = await chrome.storage.local.get("exchangeRates");
      return exchangeRates?.rates?.EUR?.rate === 0.8;
    });
    const page = await context.newPage();
    const origin = `http://127.0.0.1:${server.address().port}`;
    await page.goto(`${origin}/search?q=chair`);
    const tabId = await worker.evaluate(
      async () =>
        (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id,
    );
    const cdp = await context.browser().newBrowserCDPSession();
    async function grant() {
      const { targetInfos } = await cdp.send("Target.getTargets", {
        filter: [{ type: "tab" }],
      });
      const target = targetInfos.find((target) => target.url === page.url());
      assert.ok(target);
      await cdp.send("Extensions.triggerAction", {
        id: extensionId,
        targetId: target.targetId,
      });
      await page.bringToFront();
    }
    await grant();
    const card = page.getByRole("dialog", { name: "howmuchisit work cost" });
    const add = card.getByRole("button", { name: "Add to cart" });
    const addStatus = card.getByRole("status");
    const toast = page.locator('[data-howmuchisit="toast"]');
    async function showPrice() {
      await page.bringToFront();
      await page.locator("#focus-target").focus();
      const selectionText = await page.locator("#price").evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const selection = document.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        return selection.toString();
      });
      await worker.evaluate(
        ({ tabId, selectionText }) =>
          handleContextClick(
            { menuItemId: "howmuchisit-convert", selectionText, frameId: 0 },
            { id: tabId },
          ),
        { tabId, selectionText },
      );
      await add.waitFor();
    }
    async function addItem(quantity = 1) {
      if (!(await add.isVisible())) await showPrice();
      const before = await card.boundingBox();
      await add.click();
      assert.equal(
        await card.isVisible(),
        false,
        "Add to cart closes the card",
      );
      assert.equal(
        await page
          .locator("#focus-target")
          .evaluate((element) => element === document.activeElement),
        true,
        "Add to cart restores focus just like X",
      );
      await toast
        .getByRole("status")
        .filter({ hasText: `Quantity: ${quantity}.` })
        .waitFor();
      const after = await toast.boundingBox();
      assert.ok(
        Math.abs(after.x - before.x) <= 1 && Math.abs(after.y - before.y) <= 1,
        "feedback appears where the card was",
      );
    }
    async function waitTotal(text) {
      const [, money, time, salary] = text.split("\n");
      await popup.waitForFunction(
        ({ money, time, salary }) => {
          const total = document.querySelector("#cart-total");
          const metrics = total.querySelectorAll(".cart-metrics dd");
          return (
            total.querySelector(".cart-total-money")?.textContent === money &&
            metrics[0]?.textContent === time &&
            metrics[1]?.textContent === salary
          );
        },
        {
          money: money.replace(/ is;$/u, ""),
          time: time.replace(/ of work$/u, ""),
          salary: salary.replace(/ of your salary$/u, ""),
        },
      );
    }
    async function checkFavicon(site, color, pageUrl) {
      const image = site.locator(".cart-site-icon img");
      const url = new URL(await image.getAttribute("src"));
      assert.equal(url.protocol, "chrome-extension:");
      assert.equal(url.hostname, extensionId);
      assert.equal(url.pathname, "/_favicon/");
      assert.equal(url.searchParams.get("pageUrl"), pageUrl);
      assert.equal(await image.getAttribute("alt"), "");
      assert.equal(
        await site.locator(".cart-site-icon").getAttribute("aria-hidden"),
        "true",
      );
      const pixel = await image.evaluate(async (image) => {
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 32;
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0, 32, 32);
        return [...context.getImageData(16, 16, 1, 1).data];
      });
      assert.deepEqual(pixel, color, "the saved website's cached icon loads");
      assert.equal(
        await site.locator(".cart-site-fallback").isVisible(),
        false,
      );
    }
    await showPrice();
    await add.click();
    await toast
      .getByRole("alert")
      .filter({ hasText: "Open the product display page" })
      .waitFor();
    assert.equal(
      await card.isVisible(),
      false,
      "listing-page errors also close the card",
    );
    await page.keyboard.press("Escape");
    assert.equal(await toast.isVisible(), false, "Escape dismisses the toast");
    assert.equal(
      (await popup.evaluate(() => chrome.storage.local.get("smartCart")))
        .smartCart,
      undefined,
    );

    await page.goto(`${origin}/products/chair-123#price`);
    await showPrice();
    await page
      .locator('[data-howmuchisit="popup"]')
      .evaluate((host) => host.shadowRoot.querySelector(".add-cart").click());
    await addStatus
      .filter({ hasText: "Use the Add to cart button yourself" })
      .waitFor();
    assert.equal(
      (await popup.evaluate(() => chrome.storage.local.get("smartCart")))
        .smartCart,
      undefined,
    );
    await addItem();
    await toast.waitFor({ state: "hidden", timeout: 5000 });
    assert.equal(
      await toast.getByRole("status", { includeHidden: true }).textContent(),
      "",
      "the brief toast clears itself",
    );
    await addItem(2);
    await showPrice();
    assert.equal(
      await toast.isVisible(),
      false,
      "a new conversion dismisses the old toast",
    );
    await card.getByRole("button", { name: "Close work cost" }).click();
    await cartTab.click();
    await waitTotal("Total\n150 USD is;\n8 hours of work\n5% of your salary");
    const firstSite = popup.locator(".cart-site").first();
    await checkFavicon(
      firstSite,
      [50, 123, 196, 255],
      `${origin}/products/chair-123#price`,
    );
    await firstSite.locator(".cart-site-icon img").evaluate((image) => {
      image.src = chrome.runtime.getURL("missing-favicon.png");
    });
    await firstSite.locator(".cart-site-fallback").waitFor();
    assert.equal(
      await firstSite.locator(".cart-site-icon img").isVisible(),
      false,
      "an unavailable icon does not leave a broken image",
    );
    assert.equal(
      await firstSite.locator(".cart-site-fallback").innerText(),
      "T",
    );
    await cartTab.click();
    await checkFavicon(
      firstSite,
      [50, 123, 196, 255],
      `${origin}/products/chair-123#price`,
    );
    const chair = popup.locator(".cart-item").filter({ hasText: "Chair" });
    assert.equal(await chair.getByRole("spinbutton").inputValue(), "2");
    assert.equal(await chair.locator(".cart-unit-price").innerText(), "75 USD");
    assert.equal(
      await chair.locator(".cart-line-price").innerText(),
      "150 USD",
    );
    const originalItems = await popup.evaluate(
      async () => (await chrome.storage.local.get("smartCart")).smartCart,
    );
    const longTitle =
      "Chair with a very long product name for a small extension popup "
        .repeat(3)
        .trim();
    await popup.evaluate(
      ({ items, title }) =>
        chrome.storage.local.set({
          smartCart: [
            {
              ...items[0],
              title,
              price: { ...items[0].price, amount: 1234567.89123 },
            },
          ],
        }),
      { items: originalItems, title: longTitle },
    );
    await popup.waitForFunction(
      (title) =>
        document.querySelector(".cart-product-name").textContent === title,
      longTitle,
    );
    await popup.setViewportSize({ width: 360, height: 600 });
    for (const colorScheme of ["light", "dark"]) {
      await popup.emulateMedia({ colorScheme });
      const layout = await chair.evaluate((row) => {
        const name = row.querySelector("h4").getBoundingClientRect();
        const unit = row
          .querySelector(".cart-unit-price")
          .getBoundingClientRect();
        const price = row
          .querySelector(".cart-line-price")
          .getBoundingClientRect();
        const quantity = row.querySelector("input").getBoundingClientRect();
        const box = row.getBoundingClientRect();
        return {
          titleAbovePrices: name.bottom <= unit.top,
          separatePriceColumns: unit.right <= price.left,
          countInsideCard:
            quantity.left >= box.left && quantity.right <= box.right,
          noHorizontalOverflow:
            row.scrollWidth <= row.clientWidth &&
            document.documentElement.scrollWidth <= innerWidth,
        };
      });
      assert.deepEqual(
        layout,
        {
          titleAbovePrices: true,
          separatePriceColumns: true,
          countInsideCard: true,
          noHorizontalOverflow: true,
        },
        `product names, price columns, and quantity remain readable in ${colorScheme} mode`,
      );
    }
    await popup.evaluate(
      (smartCart) => chrome.storage.local.set({ smartCart }),
      originalItems,
    );
    await waitTotal("Total\n150 USD is;\n8 hours of work\n5% of your salary");
    assert.equal(
      await chair.getByRole("link").getAttribute("href"),
      `${origin}/products/chair-123`,
    );
    const [opened] = await Promise.all([
      context.waitForEvent("page"),
      chair.getByRole("link", { name: "Open product" }).click(),
    ]);
    await opened.waitForLoadState();
    assert.equal(opened.url(), `${origin}/products/chair-123`);
    assert.equal(await opened.evaluate(() => window.opener), null);
    await opened.close();
    await chair.getByRole("spinbutton").fill("3");
    await chair.getByRole("spinbutton").press("Tab");
    await popup.waitForFunction(
      () => document.querySelector("#cart-status").textContent,
    );
    assert.match(await cartStatus.innerText(), /Quantity updated\./);
    await waitTotal(
      "Total\n225 USD is;\n12 hours of work\n7.5% of your salary",
    );
    await chair.getByRole("spinbutton").fill("0");
    await chair.getByRole("spinbutton").press("Tab");
    await cartStatus.filter({ hasText: "Quantity must be" }).waitFor();
    assert.equal(
      (await popup.evaluate(() => chrome.storage.local.get("smartCart")))
        .smartCart[0].quantity,
      3,
    );
    await waitTotal(
      "Total\n225 USD is;\n12 hours of work\n7.5% of your salary",
    );

    await page.goto(`${origin}/products/table-456`);
    await showPrice();
    await addItem();
    await waitTotal(
      "Total\n\u2248262.5 USD is;\n14 hours of work\n8.75% of your salary",
    );
    assert.equal(await popup.locator(".cart-site").count(), 1);
    assert.equal(await popup.locator(".cart-item").count(), 2);
    const table = popup.locator(".cart-item").filter({ hasText: "Table" });
    assert.equal(await table.locator(".cart-unit-price").innerText(), "30 EUR");
    assert.equal(await table.locator(".cart-line-price").innerText(), "30 EUR");

    const other = `http://localhost:${server.address().port}`;
    await page.goto(`${other}/products/lamp-789`);
    await grant();
    await showPrice();
    await addItem();
    await waitTotal(
      "Total\n\u2248287.5 USD is;\n15.33 hours of work\n9.58% of your salary",
    );
    assert.equal(
      await popup.locator(".cart-site").count(),
      2,
      "identical site names cannot merge different domains",
    );
    assert.match(
      await popup.locator(".cart-site").first().innerText(),
      /Test shop[\s\S]*127\.0\.0\.1/,
    );
    assert.match(
      await popup.locator(".cart-site").last().innerText(),
      /Test shop[\s\S]*localhost/,
    );
    await checkFavicon(
      firstSite,
      [50, 123, 196, 255],
      `${origin}/products/chair-123#price`,
    );
    await checkFavicon(
      popup.locator(".cart-site").last(),
      [214, 75, 63, 255],
      `${other}/products/lamp-789`,
    );
    await showPrice();
    await page.evaluate(() =>
      history.pushState({}, "", "/products/different-123"),
    );
    await add.click();
    await toast
      .getByRole("alert")
      .filter({ hasText: "The page changed" })
      .waitFor();
    assert.equal(
      (await popup.evaluate(() => chrome.storage.local.get("smartCart")))
        .smartCart.length,
      3,
    );

    await popup.evaluate(() => chrome.storage.local.remove("exchangeRates"));
    await total.filter({ hasText: "Total unavailable" }).waitFor();
    assert.equal(
      await popup.locator(".cart-item").count(),
      3,
      "unavailable totals do not prevent cart management",
    );
    await popup.evaluate(
      (exchangeRates) => chrome.storage.local.set({ exchangeRates }),
      { ...rates, fetchedAt: 0 },
    );
    await total
      .filter({ hasText: "Cached exchange rates are overdue." })
      .waitFor();
    await popup.evaluate(
      (exchangeRates) => chrome.storage.local.set({ exchangeRates }),
      rates,
    );
    await settingsTab.click();
    await popup.locator("#currency").selectOption("CZK");
    await popup.getByRole("button", { name: "Save settings" }).click();
    await popup.waitForFunction(
      async () =>
        (await chrome.storage.local.get("settings")).settings.currency ===
        "CZK",
    );
    await cartTab.click();
    await waitTotal(
      "Total\n\u22485,750 CZK is;\n306.67 hours of work\n191.67% of your salary",
    );
    await settingsTab.click();
    await popup.reload();
    assert.equal(await cartTab.getAttribute("aria-selected"), "true");
    await waitTotal(
      "Total\n\u22485,750 CZK is;\n306.67 hours of work\n191.67% of your salary",
    );
    await popup
      .locator(".cart-item")
      .filter({ hasText: "Lamp" })
      .getByRole("button", { name: "Remove", exact: true })
      .click();
    await waitTotal(
      "Total\n\u22485,250 CZK is;\n280 hours of work\n175% of your salary",
    );
    assert.equal(await popup.locator(".cart-site").count(), 1);
    await chair.getByRole("button", { name: "Remove", exact: true }).click();
    await waitTotal(
      "Total\n\u2248750 CZK is;\n40 hours of work\n25% of your salary",
    );
    const emptyCart = popup.getByRole("button", {
      name: "Empty cart",
      exact: true,
    });
    const beforeEmpty = await popup.evaluate(() =>
      chrome.storage.local.get(null),
    );
    await emptyCart.click();
    const confirmation = popup.getByRole("alertdialog", {
      name: "Empty Smart Cart?",
    });
    await confirmation.waitFor();
    assert.equal(
      await confirmation
        .getByRole("button", { name: "Cancel" })
        .evaluate((button) => button === document.activeElement),
      true,
      "confirmation defaults to the non-destructive action",
    );
    await confirmation.getByRole("button", { name: "Cancel" }).click();
    assert.deepEqual(
      (await popup.evaluate(() => chrome.storage.local.get("smartCart")))
        .smartCart,
      beforeEmpty.smartCart,
    );
    await emptyCart.click();
    await popup.keyboard.press("Escape");
    assert.equal(await confirmation.isVisible(), false);
    assert.deepEqual(
      (await popup.evaluate(() => chrome.storage.local.get("smartCart")))
        .smartCart,
      beforeEmpty.smartCart,
    );
    await emptyCart.click();
    await confirmation
      .getByRole("button", { name: "Empty cart", exact: true })
      .click();
    await popup.locator("#cart-empty").waitFor();
    assert.equal(await total.isVisible(), false);
    assert.equal(
      (await popup.evaluate(() => chrome.storage.local.get("smartCart")))
        .smartCart,
      undefined,
    );
    const afterEmpty = await popup.evaluate(() =>
      chrome.storage.local.get(null),
    );
    assert.deepEqual(afterEmpty.settings, beforeEmpty.settings);
    assert.deepEqual(afterEmpty.exchangeRates, beforeEmpty.exchangeRates);
    assert.equal(await emptyCart.isDisabled(), true);
    assert.equal(
      rateRequests,
      1,
      "cart actions reuse the exchange cache without per-item rate requests",
    );
    assert.deepEqual(errors, []);
    assert.deepEqual(
      popupExternalRequests,
      [],
      "cart icons never request websites or third-party favicon services",
    );
  } finally {
    await context?.close();
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await rm(profile, { recursive: true, force: true });
  }
});
