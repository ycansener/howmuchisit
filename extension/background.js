/* global chrome, importScripts, HowMuchIsItExchange, HowMuchIsItCart */
"use strict";

importScripts("core.js", "exchange.js", "cart.js");

const menuId = "howmuchisit-convert";
const ratesAlarm = "howmuchisit-daily-rates";
let ratesRefresh = null;
let cartMutation = Promise.resolve();

function changeCart(message, sender) {
  const adding = message.type === "howmuchisit:cart-add";
  if (adding) {
    if (!Number.isInteger(sender.tab?.id)) {
      throw new Error("Add items from a product's work-cost card.");
    }
    const current = HowMuchIsItCart.product(sender.tab.url);
    if (
      new URL(message.url).origin !== new URL(sender.url).origin ||
      HowMuchIsItCart.product(message.url).url !== current.url
    ) {
      throw new Error(
        "The page changed. Select the product price again before adding it.",
      );
    }
  } else if (sender.url !== chrome.runtime.getURL("popup.html")) {
    throw new Error("Manage Smart Cart from the extension popup.");
  }
  const result = cartMutation.then(async () => {
    if (message.type === "howmuchisit:cart-clear") {
      await chrome.storage.local.remove("smartCart");
      return { status: "updated" };
    }
    const { smartCart } = await chrome.storage.local.get("smartCart");
    const items = HowMuchIsItCart.validate(smartCart);
    let next;
    if (adding)
      next = HowMuchIsItCart.add(items, { ...message, url: sender.tab.url });
    else if (message.type === "howmuchisit:cart-quantity")
      next = HowMuchIsItCart.update(items, message.url, message.quantity);
    else next = HowMuchIsItCart.remove(items, message.url);
    await chrome.storage.local.set({ smartCart: next });
    return {
      status: adding ? "added" : "updated",
      quantity: adding
        ? next.find(
            (item) => item.url === HowMuchIsItCart.product(message.url).url,
          ).quantity
        : undefined,
    };
  });
  // A rejected mutation must not block later requests; its caller still receives the error.
  cartMutation = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

async function fetchRatesIfDue() {
  const { settings, exchangeRates } = await chrome.storage.local.get([
    "settings",
    "exchangeRates",
  ]);
  if (!settings?.enabled) return { status: "paused" };
  if (HowMuchIsItExchange.isFresh(exchangeRates)) return { status: "ready" };
  const response = await fetch(
    "https://api.frankfurter.dev/v2/rates?base=USD",
    {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!response.ok)
    throw new Error(`Exchange-rate download failed (HTTP ${response.status}).`);
  const cache = HowMuchIsItExchange.normalize(await response.json());
  await chrome.storage.local.set({ exchangeRates: cache });
  await chrome.alarms.create(ratesAlarm, {
    periodInMinutes: 24 * 60,
    delayInMinutes: 24 * 60,
  });
  return { status: "updated" };
}

function refreshExchangeRates() {
  ratesRefresh ??= fetchRatesIfDue().finally(() => {
    ratesRefresh = null;
  });
  return ratesRefresh;
}

async function initialize() {
  registerContextMenu();
  try {
    if (!(await chrome.alarms.get(ratesAlarm))) {
      await chrome.alarms.create(ratesAlarm, { periodInMinutes: 24 * 60 });
    }
    await refreshExchangeRates();
  } catch (error) {
    console.error(
      "howmuchisit: could not refresh daily exchange rates.",
      error,
    );
  }
}

function registerContextMenu() {
  chrome.contextMenus.removeAll(() => {
    if (chrome.runtime.lastError) {
      console.error(
        "howmuchisit: could not reset the context menu.",
        chrome.runtime.lastError.message,
      );
      return;
    }
    chrome.contextMenus.create(
      {
        id: menuId,
        title: "How much is it?",
        contexts: ["selection"],
        documentUrlPatterns: ["http://*/*", "https://*/*"],
      },
      () => {
        if (chrome.runtime.lastError) {
          console.error(
            "howmuchisit: could not create the context menu.",
            chrome.runtime.lastError.message,
          );
        }
      },
    );
  });
}

async function handleContextClick(info, tab) {
  if (info.menuItemId !== menuId) return;
  if (!Number.isInteger(tab?.id)) {
    console.error("howmuchisit: no tab is available for this conversion.");
    return;
  }
  try {
    if (!info.selectionText?.trim()) {
      throw new Error("Select a single price before choosing How much is it?.");
    }
    const frameId = info.frameId ?? 0;
    await chrome.scripting.executeScript({
      target: { tabId: tab.id, frameIds: [frameId] },
      files: ["core.js", "exchange.js", "cart.js", "brand.js", "content.js"],
    });
    const response = await chrome.tabs.sendMessage(
      tab.id,
      {
        type: "howmuchisit:convert",
        selectionText: info.selectionText,
      },
      { frameId },
    );
    if (!["converted", "error", "cancelled"].includes(response?.status)) {
      throw new Error("The page did not acknowledge the conversion request.");
    }
    await chrome.action.setBadgeText({ tabId: tab.id, text: "" });
    await chrome.action.setTitle({
      tabId: tab.id,
      title: "howmuchisit settings",
    });
  } catch (error) {
    console.error("howmuchisit: could not open the conversion card.", error);
    await chrome.action.setBadgeText({ tabId: tab.id, text: "!" });
    await chrome.action.setTitle({
      tabId: tab.id,
      title:
        "howmuchisit: Select a price and try again on a regular web page. Protected pages and cross-origin frames are not supported.",
    });
  }
}

chrome.runtime.onInstalled.addListener(initialize);
chrome.runtime.onStartup.addListener(initialize);
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ratesAlarm) {
    return refreshExchangeRates().catch((error) => {
      console.error(
        "howmuchisit: could not refresh daily exchange rates.",
        error,
      );
    });
  }
});
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return;
  if (
    [
      "howmuchisit:cart-add",
      "howmuchisit:cart-quantity",
      "howmuchisit:cart-remove",
      "howmuchisit:cart-clear",
    ].includes(message.type)
  ) {
    Promise.resolve()
      .then(() => changeCart(message, sender))
      .then(sendResponse)
      .catch((error) =>
        sendResponse({ status: "error", message: error.message }),
      );
    return true;
  }
  if (message.type !== "howmuchisit:refresh-rates") return;
  refreshExchangeRates()
    .then(sendResponse)
    .catch((error) => {
      console.error("howmuchisit: could not refresh exchange rates.", error);
      sendResponse({ status: "error", message: error.message });
    });
  return true;
});
chrome.contextMenus.onClicked.addListener((info, tab) =>
  handleContextClick(info, tab).catch((error) => {
    console.error("howmuchisit: could not report a context-menu error.", error);
  }),
);
