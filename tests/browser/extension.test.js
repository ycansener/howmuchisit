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

test("installed extension: settings, page annotations, tooltips, updates, and privacy", async () => {
  const profile = await mkdtemp(path.join(tmpdir(), "howmuchisit-test-"));
  const server = createServer((request, response) => {
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.end(`<!doctype html><html lang="en"><body>
      <h1>Test shop</h1>
      <p id="plain">A chair costs $75.00 today.</p>
      <p id="multi">USD 100 and $50</p>
      <p id="split"><span>$</span><strong>12</strong><sup>.50</sup></p>
      <p id="foreign">EUR 30; CA$30; £20</p>
      <p id="hidden" hidden>$10</p>
      <div id="hidden-parent" style="display: none"><p id="hidden-child">$10</p></div>
      <div contenteditable="true"><p id="editable">$10</p></div>
      <pre id="code">$10</pre>
      <a id="link" href="/purchase">$30</a>
      <input id="input" value="$20">
      <p id="live">$15</p>
    </body></html>`);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  let context;
  try {
    context = await chromium.launchPersistentContext(profile, {
      channel: "chromium",
      headless: true,
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
      ],
    });
    const errors = [];
    context.on("weberror", (error) => errors.push(error.error().message));
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    const marker = '[data-howmuchisit="price"]';
    await page.waitForTimeout(300);
    assert.equal(
      await page.locator(marker).count(),
      0,
      "no profile means no markers",
    );

    const extensionId =
      (await context.backgroundPages())[0]?.url().split("/")[2] ??
      (await context.serviceWorkers())[0]?.url().split("/")[2];
    // A Manifest V3 extension without a worker is discoverable in Chromium internals.
    let id = extensionId;
    if (!id) {
      const internals = await context.newPage();
      await internals.goto("chrome://extensions-internals");
      const text = await internals.locator("body").innerText();
      const entries = JSON.parse(text);
      id = entries.find((entry) => entry.name === "howmuchisit")?.id;
      await internals.close();
    }
    assert.ok(id, "extension is installed");
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${id}/popup.html`);
    await popup.locator("#monthly-pay").fill("3000");
    await popup.locator("#monthly-hours").fill("160");
    await popup.locator("#currency").selectOption("USD");
    await popup.getByRole("button", { name: "Save settings" }).click();
    await popup.getByRole("status").filter({ hasText: "Saved." }).waitFor();
    await page.locator(`#plain ${marker}`).waitFor();
    assert.equal(
      await page.locator("#plain").innerText(),
      "A chair costs $75.00* today.",
    );
    assert.equal(await page.locator(`#multi ${marker}`).count(), 2);
    assert.equal(await page.locator(`#split ${marker}`).count(), 1);
    assert.equal(await page.locator(`#foreign ${marker}`).count(), 0);
    for (const selector of ["#hidden", "#editable", "#code"]) {
      assert.equal(await page.locator(`${selector} ${marker}`).count(), 0);
    }
    assert.equal(await page.locator("#input").inputValue(), "$20");
    assert.equal(await page.locator("#split strong").innerText(), "12");
    const star = page.locator(`#plain ${marker}`);
    assert.match(await star.getAttribute("aria-label"), /4:00:00.*\n2.5%/u);
    await star.hover();
    const tooltip = page.locator('[data-howmuchisit="tooltip"]');
    await tooltip.waitFor({ state: "visible" });
    assert.ok((await tooltip.boundingBox()).width > 0);
    await page.waitForTimeout(250);
    assert.equal(
      await tooltip.isVisible(),
      true,
      "hover does not trigger a rescan",
    );
    await page.keyboard.press("Escape");
    await tooltip.waitFor({ state: "hidden" });
    await star.focus();
    await tooltip.waitFor({ state: "visible" });
    await page.locator(`#link ${marker}`).click();
    assert.equal(new URL(page.url()).pathname, "/");

    await page.evaluate(() => {
      document.querySelector("#hidden-child").firstChild.data = "$20";
      document.querySelector("#editable").firstChild.data = "$20";
    });
    await page.waitForTimeout(250);
    assert.equal(await page.locator(`#hidden-child ${marker}`).count(), 0);
    assert.equal(await page.locator(`#editable ${marker}`).count(), 0);

    await page.evaluate(() => {
      document.querySelector("#live").firstChild.data = "$150";
      document.querySelector("#hidden").hidden = false;
      const added = document.createElement("p");
      added.id = "added";
      added.textContent = "$300";
      document.body.append(added);
    });
    await page.waitForFunction(() =>
      document
        .querySelector("#live [data-howmuchisit]")
        ?.getAttribute("aria-label")
        ?.includes("8:00:00"),
    );
    await page.locator(`#added ${marker}`).waitFor();
    await page.locator(`#hidden ${marker}`).waitFor();
    await page.waitForTimeout(350);
    assert.equal(
      await page.locator(`#live ${marker}`).count(),
      1,
      "no duplicate stars",
    );

    await popup.locator("#monthly-pay").fill("6000");
    await popup.getByRole("button", { name: "Save settings" }).click();
    await page.waitForFunction(() =>
      document
        .querySelector("#plain [data-howmuchisit]")
        ?.getAttribute("aria-label")
        ?.includes("2:00:00"),
    );
    await popup.reload();
    assert.equal(await popup.locator("#monthly-pay").inputValue(), "6000");
    await popup.locator("#enabled").uncheck();
    await popup.getByRole("button", { name: "Save settings" }).click();
    await page.waitForFunction(
      () => !document.querySelector('[data-howmuchisit="price"]'),
    );
    assert.equal(
      await page.locator("#plain").innerText(),
      "A chair costs $75.00 today.",
    );
    await popup.locator("#enabled").check();
    await popup.getByRole("button", { name: "Save settings" }).click();
    await page.locator(`#plain ${marker}`).waitFor();
    await popup.getByRole("button", { name: "Delete saved settings" }).click();
    await popup.getByRole("status").filter({ hasText: "Deleted." }).waitFor();
    await page.waitForFunction(
      () => !document.querySelector('[data-howmuchisit="price"]'),
    );
    const stored = await popup.evaluate(() => chrome.storage.local.get(null));
    assert.deepEqual(stored, {});
    assert.deepEqual(errors, []);
  } finally {
    await context?.close();
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await rm(profile, { recursive: true, force: true });
  }
});
