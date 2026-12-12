import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(
  new URL("../extension/background.js", import.meta.url),
  "utf8",
);
const exchangeSource = await readFile(
  new URL("../extension/exchange.js", import.meta.url),
  "utf8",
);

function worker() {
  const listeners = {};
  const menus = [];
  const messages = [];
  const injections = [];
  const badges = [];
  const titles = [];
  const errors = [];
  const data = {};
  const requests = [];
  const alarms = new Map();
  let resets = 0;
  const event = (name) => ({
    addListener(listener) {
      listeners[name] = listener;
    },
  });
  const chrome = {
    runtime: {
      id: "test-extension",
      onInstalled: event("installed"),
      onStartup: event("startup"),
      onMessage: event("message"),
    },
    storage: {
      local: {
        async get() {
          return { ...data };
        },
        async set(values) {
          Object.assign(data, values);
        },
      },
    },
    alarms: {
      onAlarm: event("alarm"),
      async get(name) {
        return alarms.get(name);
      },
      async create(name, properties) {
        alarms.set(name, properties);
      },
    },
    contextMenus: {
      onClicked: event("clicked"),
      removeAll(callback) {
        resets++;
        callback();
      },
      create(properties, callback) {
        menus.push(properties);
        callback();
      },
    },
    tabs: {
      async sendMessage(...args) {
        assert.equal(injections.length, messages.length + 1);
        messages.push(args);
        return { status: "converted" };
      },
    },
    scripting: {
      async executeScript(options) {
        injections.push(options);
      },
    },
    action: {
      async setBadgeText(badge) {
        badges.push(badge);
      },
      async setTitle(title) {
        titles.push(title);
      },
    },
  };
  const context = vm.createContext({
    chrome,
    AbortSignal,
    fetch: async (...args) => {
      requests.push(args);
      return {
        ok: true,
        async json() {
          return [
            { base: "USD", quote: "USD", rate: 1, date: "2026-12-09" },
            { base: "USD", quote: "CZK", rate: 20, date: "2026-12-09" },
          ];
        },
      };
    },
    importScripts() {
      vm.runInContext(exchangeSource, context);
    },
    console: {
      error(...args) {
        errors.push(args);
      },
    },
  });
  vm.runInContext(source, context);
  return {
    chrome,
    listeners,
    menus,
    messages,
    injections,
    badges,
    titles,
    errors,
    data,
    requests,
    alarms,
    context,
    refresh: () => vm.runInContext("refreshExchangeRates()", context),
    resets: () => resets,
  };
}

test("registers only the HTTP(S) selection menu without injecting on install or startup", async () => {
  const w = worker();
  await w.listeners.installed();
  await w.listeners.startup();
  assert.equal(w.resets(), 2);
  assert.equal(w.menus.length, 2);
  for (const menu of w.menus) {
    assert.equal(menu.title, "How much is it?");
    assert.deepEqual(Array.from(menu.contexts), ["selection"]);
    assert.deepEqual(Array.from(menu.documentUrlPatterns), [
      "http://*/*",
      "https://*/*",
    ]);
  }
  assert.equal(w.injections.length, 0);
  assert.deepEqual(w.errors, []);
});

test("injects before routing selected text only to the clicked tab and frame", async () => {
  const w = worker();
  await w.listeners.clicked(
    {
      menuItemId: "howmuchisit-convert",
      selectionText: "75 Kč",
      frameId: 7,
    },
    { id: 12 },
  );
  assert.deepEqual(JSON.parse(JSON.stringify(w.messages)), [
    [
      12,
      { type: "howmuchisit:convert", selectionText: "75 Kč" },
      { frameId: 7 },
    ],
  ]);
  assert.equal(w.badges[0].text, "");
  assert.deepEqual(JSON.parse(JSON.stringify(w.injections)), [
    {
      target: { tabId: 12, frameIds: [7] },
      files: ["core.js", "exchange.js", "brand.js", "content.js"],
    },
  ]);
  await w.listeners.clicked(
    { menuItemId: "howmuchisit-convert", selectionText: "10 USD" },
    { id: 0 },
  );
  assert.equal(w.messages[1][0], 0);
  assert.equal(w.messages[1][1].selectionText, "10 USD");
  assert.equal(w.messages[1][2].frameId, 0);
  assert.deepEqual(Array.from(w.injections[1].target.frameIds), [0]);
  await w.listeners.clicked({ menuItemId: "unrelated" }, { id: 12 });
  assert.equal(w.messages.length, 2);
  assert.equal(w.injections.length, 2);
});

test("rejects missing or blank selections without injecting or reading the page", async () => {
  const w = worker();
  for (const selectionText of [undefined, "", " \n "]) {
    await w.listeners.clicked(
      { menuItemId: "howmuchisit-convert", selectionText },
      { id: 12 },
    );
  }
  assert.equal(w.injections.length, 0);
  assert.equal(w.messages.length, 0);
  assert.equal(w.errors.length, 3);
  assert.ok(w.badges.every((badge) => badge.text === "!"));
});

test("reports denied injection without trying to message an inaccessible frame", async () => {
  const w = worker();
  w.chrome.scripting.executeScript = async () => {
    throw new Error("Cannot access contents of this page");
  };
  await w.listeners.clicked(
    { menuItemId: "howmuchisit-convert", selectionText: "75 USD" },
    { id: 12 },
  );
  assert.equal(w.messages.length, 0);
  assert.equal(w.errors.length, 1);
  assert.equal(w.badges[0].text, "!");
  assert.match(w.titles[0].title, /Protected pages and cross-origin frames/);
});

test("reports unavailable receivers with an actionable badge instead of failing silently", async () => {
  const w = worker();
  w.chrome.tabs.sendMessage = async () => {
    throw new Error("No receiver");
  };
  await w.listeners.clicked(
    { menuItemId: "howmuchisit-convert", selectionText: "75 USD" },
    { id: 12 },
  );
  assert.equal(w.errors.length, 1);
  assert.equal(w.badges[0].text, "!");
  assert.match(w.titles[0].title, /Select a price and try again/);
});

test("menu registration errors are logged and do not produce duplicate fallback menus", async () => {
  const w = worker();
  w.chrome.runtime.lastError = { message: "Registration failed" };
  await w.listeners.installed();
  assert.equal(w.menus.length, 0);
  assert.equal(w.errors.length, 1);
});

test("fetches one anonymous daily snapshot, deduplicates concurrent requests, and schedules refresh", async () => {
  const w = worker();
  await w.listeners.installed();
  assert.equal(
    w.requests.length,
    0,
    "no rate request before settings are configured",
  );
  w.data.settings = { enabled: true };
  await Promise.all([w.refresh(), w.refresh(), w.refresh()]);
  assert.equal(w.requests.length, 1);
  assert.equal(
    w.requests[0][0],
    "https://api.frankfurter.dev/v2/rates?base=USD",
  );
  assert.equal(w.requests[0][1].credentials, "omit");
  assert.equal(w.requests[0][1].referrerPolicy, "no-referrer");
  assert.equal(w.data.exchangeRates.rates.CZK.rate, 20);
  await w.listeners.startup();
  assert.equal(
    w.requests.length,
    1,
    "fresh cache survives worker/browser restarts",
  );
  assert.equal(w.alarms.get("howmuchisit-daily-rates").periodInMinutes, 1440);
  w.data.exchangeRates.fetchedAt -= 25 * 60 * 60 * 1000;
  await w.listeners.alarm({ name: "howmuchisit-daily-rates" });
  assert.equal(w.requests.length, 2, "stale snapshot is refreshed");
});

test("keeps the previous snapshot on refresh failure and exposes a visible error to settings", async () => {
  const w = worker();
  w.data.settings = { enabled: true };
  await w.refresh();
  w.data.exchangeRates.fetchedAt -= 25 * 60 * 60 * 1000;
  const previous = w.data.exchangeRates;
  w.context.fetch = async () => ({ ok: false, status: 503 });
  const response = await new Promise((resolve) => {
    assert.equal(
      w.listeners.message(
        { type: "howmuchisit:refresh-rates" },
        { id: "test-extension" },
        resolve,
      ),
      true,
    );
  });
  assert.equal(response.status, "error");
  assert.match(response.message, /HTTP 503/);
  assert.equal(w.data.exchangeRates, previous);
  assert.equal(w.errors.length, 1);
});
