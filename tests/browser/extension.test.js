import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import test from "node:test";
import { chromium } from "playwright";

const extensionPath = fileURLToPath(
  new URL("../../extension", import.meta.url),
);

test("installed extension: selection-only activeTab injection, conversions, errors, and privacy", async () => {
  const profile = await mkdtemp(path.join(tmpdir(), "howmuchisit-test-"));
  const server = createServer((request, response) => {
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.end(`<!doctype html><html lang="en"><body>
      <h1>Test shop</h1>
      <p id="plain">A chair costs $75.00 today.</p>
      <p id="multi">USD 100 and $50</p>
      <p id="split"><span>$</span><strong>12</strong><sup>.50</sup></p>
      <p id="foreign">EUR 30</p>
      <p id="usd">USD 75</p>
      <div class="price">EUR <span id="foreign-fragment" class="price-value">30</span></div>
      <p id="bare">75.00</p>
      <p id="none">No amount here</p>
      <p id="czech">Cena: 1&nbsp;234,50 Kč</p>
      <span id="alza" class="ads-pb__price-value js-price-box__primary-price__value">27,980,-</span>
      <p id="svg-price" class="price"><svg width="20" height="20"><path d="M1 1L10 10"/></svg>75</p>
      <a id="link" href="/purchase">$30</a>
      <input id="input" value="$75">
      <textarea id="textarea">75.25</textarea>
      <input id="password" type="password" value="750000">
      <div id="dynamic">$15</div>
    </body></html>`);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  let context;
  try {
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
    context.on("weberror", (error) => errors.push(error.error().message));
    context.on("console", (message) => {
      if (
        message.type() === "error" &&
        message.text().startsWith("howmuchisit:")
      ) {
        errors.push(message.text());
      }
    });
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    const extensionId = new URL(worker.url()).host;
    const manifest = await worker.evaluate(() => chrome.runtime.getManifest());
    assert.equal(manifest.content_scripts, undefined);
    assert.deepEqual(manifest.host_permissions, [
      "https://api.frankfurter.dev/*",
    ]);
    assert.ok(manifest.permissions.includes("activeTab"));
    assert.ok(manifest.permissions.includes("scripting"));
    const popup = await context.newPage();
    await popup.setViewportSize({ width: 360, height: 600 });
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    const coffee = popup.getByRole("link", {
      name: "Buy me a coffee (opens in a new tab)",
      exact: true,
    });
    assert.equal(await coffee.isVisible(), true);
    for (const colorScheme of ["light", "dark"]) {
      await popup.emulateMedia({ colorScheme });
      assert.equal(
        await coffee.evaluate((link) => {
          const rect = link.getBoundingClientRect();
          const tabs = document.querySelector(".tabs").getBoundingClientRect();
          return (
            window.scrollY === 0 &&
            rect.top >= 0 &&
            Math.abs(rect.top - tabs.top) <= 1 &&
            rect.bottom <= window.innerHeight &&
            rect.left >= tabs.right &&
            rect.right <= window.innerWidth &&
            document.documentElement.scrollWidth <= window.innerWidth
          );
        }),
        true,
        `coffee link is the third control beside the tabs without overflow in ${colorScheme} mode`,
      );
    }
    await coffee.focus();
    assert.equal(
      await coffee.evaluate((link) => link === document.activeElement),
      true,
    );
    await context.route("https://buymeacoffee.com/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<h1>Support page</h1>",
      }),
    );
    const [supportPage] = await Promise.all([
      context.waitForEvent("page"),
      coffee.press("Enter"),
    ]);
    await supportPage.waitForLoadState();
    assert.equal(supportPage.url(), "https://buymeacoffee.com/ycansener");
    assert.equal(await supportPage.evaluate(() => window.opener), null);
    await supportPage.close();
    assert.equal(
      await popup
        .getByRole("tab", { name: "Smart Cart", exact: true })
        .getAttribute("aria-selected"),
      "true",
      "the support link does not change the selected tab",
    );
    const iconSizes = await popup.evaluate(async () => {
      const manifest = chrome.runtime.getManifest();
      const results = [];
      for (const [size, file] of Object.entries(manifest.icons)) {
        const image = new Image();
        image.src = chrome.runtime.getURL(file);
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const drawing = canvas.getContext("2d");
        drawing.drawImage(image, 0, 0);
        const pixels = drawing.getImageData(
          0,
          0,
          canvas.width,
          canvas.height,
        ).data;
        results.push({
          size: Number(size),
          width: image.naturalWidth,
          height: image.naturalHeight,
          transparentCorner: pixels[3] === 0,
          visible: pixels.some(
            (channel, index) => index % 4 === 3 && channel > 0,
          ),
        });
      }
      return results;
    });
    for (const icon of iconSizes) {
      assert.equal(
        icon.width,
        icon.size,
        "manifest icon has the declared native width",
      );
      assert.equal(
        icon.height,
        icon.size,
        "manifest icon has the declared native height",
      );
      assert.equal(
        icon.transparentCorner,
        true,
        "icon background is transparent",
      );
      assert.equal(icon.visible, true, "icon contains visible artwork");
    }
    const cache = {
      fetchedAt: Date.now(),
      rates: {
        USD: { rate: 1, date: "2026-12-09" },
        EUR: { rate: 0.8, date: "2026-12-09" },
        CZK: { rate: 20, date: "2026-12-09" },
      },
    };
    const rateRequests = [];
    await context.route("https://api.frankfurter.dev/**", async (route) => {
      rateRequests.push({
        url: route.request().url(),
        referer: route.request().headers().referer,
      });
      await route.fulfill({
        json: Object.entries(cache.rates).map(([quote, entry]) => ({
          base: "USD",
          quote,
          ...entry,
        })),
      });
    });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    const original = await page.locator("body").innerHTML();
    const card = page.getByRole("dialog", { name: "howmuchisit work cost" });
    const message = page.locator('[data-howmuchisit="popup"] p').first();
    const close = card.getByRole("button", { name: "Close work cost" });
    const tabId = await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      return tab.id;
    });
    const denied = await worker.evaluate(async (tabId) => {
      try {
        await chrome.scripting.executeScript({
          target: { tabId },
          func: () => Boolean(globalThis.HowMuchIsItContent),
        });
        return false;
      } catch {
        return true;
      }
    }, tabId);
    assert.equal(denied, true, "no page access before a user gesture");

    async function rightClick(selector) {
      await page.bringToFront();
      const box = await page.evaluate(() => {
        const selection = document.getSelection();
        if (!selection?.rangeCount || selection.isCollapsed) return null;
        const rect = selection.getRangeAt(0).getBoundingClientRect();
        return rect.width && rect.height
          ? { x: rect.left + 1, y: rect.top + rect.height / 2 }
          : null;
      });
      if (box) await page.mouse.click(box.x, box.y, { button: "right" });
      else await page.locator(selector).click({ button: "right" });
      await page.keyboard.press("Escape");
    }
    async function invoke(selectionText) {
      await worker.evaluate(
        ({ tabId, selectionText }) =>
          handleContextClick(
            { menuItemId: "howmuchisit-convert", selectionText, frameId: 0 },
            { id: tabId },
          ),
        { tabId, selectionText },
      );
      await card.waitFor();
    }
    async function convert(selector, selectionText = "") {
      if (await card.isVisible()) await close.click();
      await page.locator(selector).scrollIntoViewIfNeeded();
      const selected = await page
        .locator(selector)
        .evaluate((element, text) => {
          document.getSelection().removeAllRanges();
          element.focus();
          if (
            element instanceof HTMLInputElement ||
            element instanceof HTMLTextAreaElement
          ) {
            const start = text ? element.value.indexOf(text) : 0;
            if (start < 0)
              throw new Error("Requested selection is not present");
            element.setSelectionRange(
              start,
              text ? start + text.length : element.value.length,
            );
            return element.value.slice(
              element.selectionStart,
              element.selectionEnd,
            );
          }
          const range = document.createRange();
          range.selectNodeContents(element);
          if (text) {
            const start = element.firstChild.textContent.indexOf(text);
            if (start < 0)
              throw new Error("Requested selection is not present");
            range.setStart(element.firstChild, start);
            range.setEnd(element.firstChild, start + text.length);
          }
          const selection = document.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
          return selection.toString();
        }, selectionText);
      await rightClick(selector);
      await invoke(selected);
      return message.innerText();
    }
    async function save(currency = "USD", enabled = true) {
      await popup.getByRole("tab", { name: "Settings", exact: true }).click();
      await popup.locator("#monthly-pay").fill("3000");
      await popup.locator("#monthly-hours").fill("160");
      await popup.locator("#currency").selectOption(currency);
      await popup.locator("#enabled").setChecked(enabled);
      await popup.getByRole("button", { name: "Save settings" }).click();
      await popup.getByRole("status").filter({ hasText: "Saved." }).waitFor();
    }

    await rightClick("#plain");
    assert.equal(
      await page.locator("[data-howmuchisit]").count(),
      0,
      "right-click alone does not insert UI",
    );
    assert.equal(await page.locator("body").innerHTML(), original);
    const browserCdp = await context.browser().newBrowserCDPSession();
    const { targetInfos } = await browserCdp.send("Target.getTargets", {
      filter: [{ type: "tab" }],
    });
    const targetInfo = targetInfos.find((target) => target.url === page.url());
    assert.ok(targetInfo, "shop has a browser tab target");
    await browserCdp.send("Extensions.triggerAction", {
      id: extensionId,
      targetId: targetInfo.targetId,
    });
    await page.bringToFront();
    await convert("#plain");
    assert.match(await message.innerText(), /Set your pay/);
    assert.equal(
      await card.getByRole("button", { name: "Add to cart" }).isVisible(),
      false,
      "an error card cannot add an item",
    );
    await close.click();
    await save();
    await popup.waitForFunction(async () => {
      const { exchangeRates } = await chrome.storage.local.get("exchangeRates");
      return exchangeRates?.rates?.CZK?.rate === 20;
    });
    assert.match(await popup.locator("#preview").innerText(), /^100 USD is;/);
    await page.waitForTimeout(200);
    assert.equal(await page.locator('[data-howmuchisit="price"]').count(), 0);
    assert.equal(
      await card.isVisible(),
      false,
      "saving settings does not open a card",
    );
    assert.equal(
      await convert("#plain"),
      "75 USD is;\n4 hours of work\n2.5% of your salary",
    );
    assert.equal(
      await page.locator("#plain").innerText(),
      "A chair costs $75.00 today.",
    );
    assert.equal(
      await close.evaluate(
        (button) => button === button.getRootNode().activeElement,
      ),
      true,
    );

    await page.locator("h1").click();
    assert.equal(
      await card.isVisible(),
      true,
      "outside click does not dismiss the card",
    );
    await page.evaluate(() => {
      document.querySelector("#plain").textContent = "$150";
    });
    assert.match(
      await message.innerText(),
      /^75 USD is;/,
      "card is an on-demand snapshot",
    );
    await page.keyboard.press("Escape");
    assert.equal(await card.isVisible(), false);
    assert.equal(
      await message.textContent(),
      "",
      "closing clears conversion text",
    );
    assert.match(await convert("#plain"), /^150 USD is;/);
    assert.match(await convert("#multi"), /More than one price/);
    assert.equal(
      await convert("#multi", "$50"),
      "50 USD is;\n2.67 hours of work\n1.67% of your salary",
    );
    assert.equal(
      await convert("#bare"),
      "75 USD is;\n4 hours of work\n2.5% of your salary",
    );
    assert.equal(await card.locator(".currency").innerText(), "USD assumed");
    assert.equal(
      await convert("#foreign"),
      "\u224837.5 USD is;\n2 hours of work\n1.25% of your salary",
    );
    assert.equal(
      await card.locator(".exchange").innerText(),
      "(converted from 30 EUR (1 EUR = 1.25 USD; Frankfurter; 2026-12-09))",
    );
    assert.match(
      await convert("#foreign-fragment"),
      /^30 USD is;/,
      "only the selected amount is read, not its surrounding currency",
    );
    assert.match(await convert("#none"), /No price found/);
    assert.match(await convert("#split"), /^12.5 USD is;/);
    assert.match(await convert("#svg-price"), /^75 USD is;/);
    assert.match(await convert("#input"), /^75 USD is;/);
    assert.match(await convert("#input", "75"), /^75 USD is;/);
    assert.equal(await card.locator(".currency").innerText(), "USD assumed");
    assert.match(await convert("#textarea"), /^75.25 USD is;/);
    assert.match(
      await convert("#password"),
      /Password fields cannot be converted/,
    );
    const url = page.url();
    assert.match(await convert("#link"), /^30 USD is;/);
    assert.equal(
      page.url(),
      url,
      "right-click conversion does not navigate links",
    );
    await close.click();
    assert.equal(
      await page
        .locator("#link")
        .evaluate((element) => element === document.activeElement),
      true,
      "close restores focus",
    );

    await page.evaluate(() => {
      document.querySelector("#dynamic").textContent = "$25";
    });
    assert.equal(
      await card.isVisible(),
      false,
      "page updates do not open a card",
    );
    assert.match(await convert("#dynamic"), /^25 USD is;/);
    await close.click();
    await save("CZK");
    assert.equal(
      await convert("#usd"),
      "\u22481,500 CZK is;\n80 hours of work\n50% of your salary",
    );
    assert.match(
      await card.locator(".exchange").innerText(),
      /converted from 75 USD \(1 USD = 20 CZK/,
    );
    assert.match(await convert("#czech"), /^1,234.5 CZK is;/);
    assert.equal(
      await card.locator(".exchange").isVisible(),
      false,
      "same-currency prices have no FX hint",
    );
    assert.match(await convert("#alza"), /^27,980 CZK is;/);
    assert.equal(await card.locator(".currency").innerText(), "CZK assumed");
    await close.click();
    await popup.evaluate(async () => {
      const { exchangeRates } = await chrome.storage.local.get("exchangeRates");
      exchangeRates.fetchedAt -= 25 * 60 * 60 * 1000;
      await chrome.storage.local.set({ exchangeRates });
    });
    await context.setOffline(true);
    assert.match(await convert("#usd"), /^\u22481,500 CZK is;/);
    assert.match(
      await card.locator(".exchange").innerText(),
      /cached rates, refresh overdue/,
    );
    await context.setOffline(false);
    await close.click();
    await popup.evaluate(() => chrome.storage.local.remove("exchangeRates"));
    assert.match(await convert("#usd"), /Exchange rates are not available/);
    await close.click();
    await popup.evaluate(
      (exchangeRates) => chrome.storage.local.set({ exchangeRates }),
      cache,
    );
    await convert("#alza");

    await page.setViewportSize({ width: 230, height: 190 });
    await page.waitForFunction(() => {
      const box = document
        .querySelector("#howmuchisit-work-cost")
        .getBoundingClientRect();
      return (
        box.x >= 0 &&
        box.y >= 0 &&
        box.right <= innerWidth &&
        box.bottom <= innerHeight
      );
    });
    const box = await card.boundingBox();
    assert.ok(
      box.x >= 0 &&
        box.y >= 0 &&
        box.x + box.width <= 230 &&
        box.y + box.height <= 190,
      "card stays inside a small viewport",
    );
    await close.click();
    await page.setViewportSize({ width: 1280, height: 720 });
    await save("CZK", false);
    assert.match(await convert("#alza"), /Conversions are paused/);
    await close.click();
    await popup.evaluate(() => {
      chrome.runtime.sendMessage = () =>
        new Promise((resolve, reject) => {
          globalThis.rejectPendingRates = reject;
        });
    });
    await save("CZK");
    await popup.getByRole("button", { name: "Delete saved settings" }).click();
    await popup.getByRole("status").filter({ hasText: "Deleted." }).waitFor();
    await popup.evaluate(() =>
      globalThis.rejectPendingRates(new Error("Delayed rate download failed")),
    );
    assert.match(
      await popup.getByRole("status").innerText(),
      /^Deleted\./,
      "an older rate request cannot overwrite the deletion status",
    );
    assert.match(await convert("#alza"), /Set your pay/);
    await close.click();
    const stored = await popup.evaluate(() => chrome.storage.local.get(null));
    assert.equal(
      stored.settings,
      undefined,
      "deletion removes the private profile",
    );
    assert.deepEqual(
      Object.keys(stored),
      ["exchangeRates"],
      "only the public rate cache remains",
    );
    assert.equal(await page.locator('[data-howmuchisit="price"]').count(), 0);
    assert.deepEqual(
      rateRequests,
      [
        {
          url: "https://api.frankfurter.dev/v2/rates?base=USD",
          referer: undefined,
        },
      ],
      "one background public-table request is reused for every conversion without sending a page URL",
    );
    assert.deepEqual(errors, [], "no extension or page errors");
    assert.equal(
      await page.locator('[data-howmuchisit="popup"]').count(),
      1,
      "repeated injection reuses one card rather than registering duplicate UIs",
    );

    await page.reload();
    assert.equal(await page.locator("[data-howmuchisit]").count(), 0);
    assert.deepEqual(
      await worker.evaluate(async (tabId) => {
        const results = await chrome.scripting.executeScript({
          target: { tabId },
          func: () => Boolean(globalThis.HowMuchIsItContent),
        });
        return results.map((entry) => entry.result);
      }, tabId),
      [false],
      "same-origin navigation retains the grant but does not auto-inject the UI",
    );
    assert.match(await convert("#plain"), /Set your pay/);
    await close.click();
    await page.evaluate(async () => {
      const frame = document.createElement("iframe");
      frame.src = "/frame";
      const loaded = new Promise((resolve) =>
        frame.addEventListener("load", resolve, { once: true }),
      );
      document.body.append(frame);
      await loaded;
    });
    const frameId = await worker.evaluate(async (tabId) => {
      const results = await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        func: () => ({
          path: location.pathname,
          initialized: Boolean(globalThis.HowMuchIsItContent),
        }),
      });
      return results.find(
        (entry) => entry.result.path === "/frame" && !entry.result.initialized,
      )?.frameId;
    }, tabId);
    assert.ok(
      Number.isInteger(frameId),
      "new frames do not auto-inject the UI",
    );
    await worker.evaluate(
      ({ tabId, frameId }) =>
        handleContextClick(
          {
            menuItemId: "howmuchisit-convert",
            selectionText: "$75",
            frameId,
          },
          { id: tabId },
        ),
      { tabId, frameId },
    );
    const frame = page.frames().find((frame) => frame.url().endsWith("/frame"));
    await frame
      .getByRole("dialog", { name: "howmuchisit work cost" })
      .waitFor();
    assert.equal(
      await card.isVisible(),
      false,
      "a same-origin frame request does not open a top-frame card",
    );
    await page.goto(`http://localhost:${server.address().port}`);
    assert.equal(await page.locator("[data-howmuchisit]").count(), 0);
    assert.equal(
      await worker.evaluate(async (tabId) => {
        try {
          await chrome.scripting.executeScript({
            target: { tabId },
            func: () => Boolean(globalThis.HowMuchIsItContent),
          });
          return false;
        } catch {
          return true;
        }
      }, tabId),
      true,
      "navigation to a different origin revokes activeTab access",
    );
  } finally {
    await context?.close();
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await rm(profile, { recursive: true, force: true });
  }
});
