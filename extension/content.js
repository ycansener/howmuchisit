/* global HowMuchIsItCore, HowMuchIsItExchange, HowMuchIsItCart, HowMuchIsItBrand, chrome */
(() => {
  "use strict";

  if (globalThis.HowMuchIsItContent) return;

  const core = HowMuchIsItCore;
  let cardPoint = { x: 8, y: 8 };
  let cardHost = null;
  let cardMessage = null;
  let cardCurrency = null;
  let cardExchange = null;
  let closeButton = null;
  let cartButton = null;
  let cartStatus = null;
  let cartItem = null;
  let toastHost = null;
  let toastMessage = null;
  let toastPoint = { x: 8, y: 8 };
  let toastTimer = null;
  let previousFocus = null;
  let requestId = 0;

  function closeCard() {
    requestId++;
    hideToast();
    if (cardHost) {
      cardHost.hidden = true;
      cardHost.style.setProperty("display", "none", "important");
      cardMessage.textContent = "";
      cardCurrency.textContent = "";
      cardExchange.textContent = "";
      cartStatus.textContent = "";
      cartButton.hidden = true;
    }
    cartItem = null;
    if (previousFocus?.isConnected)
      previousFocus.focus({ preventScroll: true });
    previousFocus = null;
  }

  function positionOverlay(host, point, besideSelection = false) {
    if (!host || host.hidden) return;
    const width = document.documentElement.clientWidth;
    host.style.setProperty(
      "max-width",
      `${Math.max(1, width - 16)}px`,
      "important",
    );
    const box = host.getBoundingClientRect();
    const left = Math.max(8, Math.min(point.x, width - box.width - 8));
    const preferred = besideSelection
      ? point.y + box.height + 8 <= innerHeight
        ? point.y + 6
        : point.y - box.height - 6
      : point.y;
    const top = Math.max(8, Math.min(preferred, innerHeight - box.height - 8));
    host.style.setProperty("left", `${left}px`, "important");
    host.style.setProperty("top", `${top}px`, "important");
  }

  function positionCard() {
    positionOverlay(cardHost, cardPoint, true);
  }

  function hideToast() {
    clearTimeout(toastTimer);
    toastTimer = null;
    if (!toastHost) return;
    toastHost.hidden = true;
    toastHost.style.setProperty("display", "none", "important");
    toastMessage.textContent = "";
  }

  function showToast(message, error = false, duration = 3000) {
    hideToast();
    if (!toastHost) {
      toastHost = document.createElement("div");
      toastHost.setAttribute("data-howmuchisit", "toast");
      toastHost.style.cssText =
        "all: initial !important; display: none !important; position: fixed !important; z-index: 2147483647 !important; width: 280px !important; max-width: calc(100vw - 16px) !important; pointer-events: none !important;";
      const shadow = toastHost.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent =
        "div { box-sizing: border-box; padding: 12px 14px; border: 1px solid #52786a; border-radius: 10px; background: #172f2b; color: #eef4ed; box-shadow: 0 8px 28px #0004; font: 14px/1.5 system-ui, sans-serif; overflow-wrap: anywhere; }" +
        "div[data-error='true'] { color: #ffb4a4; border-color: #c87768; }";
      toastMessage = document.createElement("div");
      toastMessage.setAttribute("aria-atomic", "true");
      shadow.append(style, toastMessage);
    }
    if (!toastHost.isConnected) document.documentElement.append(toastHost);
    toastMessage.setAttribute("role", error ? "alert" : "status");
    toastMessage.setAttribute("aria-live", error ? "assertive" : "polite");
    toastMessage.dataset.error = String(error);
    toastMessage.textContent = message;
    toastHost.hidden = false;
    toastHost.style.setProperty("display", "block", "important");
    positionOverlay(toastHost, toastPoint);
    if (duration) toastTimer = setTimeout(hideToast, duration);
  }

  async function addToCart() {
    const item = cartItem;
    if (!item) return;
    const box = cardHost.getBoundingClientRect();
    closeCard();
    const currentRequest = requestId;
    toastPoint = { x: box.left, y: box.top };
    showToast("Adding to Smart Cart...", false, 0);
    try {
      const current = HowMuchIsItCart.product(window.top.location.href);
      if (current.url !== new URL(item.url).href.replace(/#.*$/u, "")) {
        throw new Error(
          "The page changed. Select the product price again before adding it.",
        );
      }
      const response = await chrome.runtime.sendMessage({
        type: "howmuchisit:cart-add",
        ...item,
        title: document.title,
        siteName:
          document.querySelector('meta[property="og:site_name"]')?.content ??
          "",
      });
      if (response?.status !== "added") {
        throw new Error(
          response?.message ?? "Smart Cart did not acknowledge this item.",
        );
      }
      if (currentRequest === requestId) {
        showToast(`Added to Smart Cart. Quantity: ${response.quantity}.`);
      }
    } catch (error) {
      if (currentRequest === requestId) showToast(error.message, true, 5000);
    }
  }

  function showCard(
    message,
    currencyNote = "",
    exchangeNote = "",
    item = null,
  ) {
    hideToast();
    if (!cardHost) {
      cardHost = document.createElement("div");
      cardHost.id = "howmuchisit-work-cost";
      cardHost.setAttribute("data-howmuchisit", "popup");
      cardHost.style.cssText =
        "all: initial !important; display: none !important; position: fixed !important; z-index: 2147483647 !important; width: 280px !important; max-width: calc(100vw - 16px) !important;";
      const shadow = cardHost.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent =
        "* { box-sizing: border-box; }" +
        "section { width: 100%; max-height: calc(100vh - 16px); overflow: auto; padding: 14px 16px 18px; border: 1px solid #52786a; border-radius: 14px; background: #172f2b; color: #fff; box-shadow: 0 8px 28px #0004; font: 14px/1.5 system-ui, sans-serif; text-align: left; color-scheme: dark; }" +
        "header { display: flex; align-items: center; gap: 7px; }" +
        ".mark { width: 22px; height: 22px; flex: none; }" +
        ".name { font-size: 13px; font-weight: 650; letter-spacing: -.03em; }" +
        ".currency { font-size: 10px; color: #c1d0c4; }" +
        "button { margin-left: auto; border: 0; border-radius: 6px; background: transparent; color: #fff; font: 22px/1 system-ui, sans-serif; width: 30px; height: 30px; flex: none; cursor: pointer; }" +
        "button:hover { background: #ffffff18; }" +
        "button:focus-visible { outline: 2px solid #d7a773; outline-offset: 2px; }" +
        ".add-cart { display: block; margin: 14px 0 0; width: 100%; height: auto; min-height: 36px; border: 1px solid #52786a; background: #284c40; font: 600 13px/1.5 system-ui, sans-serif; }" +
        ".add-cart:disabled { opacity: .6; cursor: wait; }" +
        "[hidden] { display: none !important; }" +
        "p { margin: 14px 0 0; white-space: pre-line; overflow-wrap: anywhere; font-size: 17px; line-height: 1.7; font-weight: 550; }" +
        ".exchange, .cart-status { font-size: 11px; line-height: 1.5; font-weight: 400; color: #c1d0c4; }" +
        ".cart-status[data-error='true'] { color: #ffb4a4; }";
      const panel = document.createElement("section");
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-label", "howmuchisit work cost");
      const header = document.createElement("header");
      const mark = document.createElement("span");
      mark.className = "mark";
      mark.append(HowMuchIsItBrand.createIcon(document));
      const name = document.createElement("span");
      name.className = "name";
      name.textContent = "howmuchisit";
      cardCurrency = document.createElement("span");
      cardCurrency.className = "currency";
      closeButton = document.createElement("button");
      closeButton.type = "button";
      closeButton.setAttribute("aria-label", "Close work cost");
      closeButton.textContent = "\u00d7";
      closeButton.addEventListener("click", closeCard);
      header.append(mark, name, cardCurrency, closeButton);
      cardMessage = document.createElement("p");
      cardMessage.setAttribute("aria-live", "polite");
      cardExchange = document.createElement("p");
      cardExchange.className = "exchange";
      cartButton = document.createElement("button");
      cartButton.type = "button";
      cartButton.className = "add-cart";
      cartButton.textContent = "Add to cart";
      cartButton.addEventListener("click", (event) => {
        if (!event.isTrusted) {
          cartStatus.textContent =
            "Use the Add to cart button yourself to save this item.";
          cartStatus.dataset.error = "true";
          return;
        }
        addToCart();
      });
      cartStatus = document.createElement("p");
      cartStatus.className = "cart-status";
      cartStatus.setAttribute("role", "status");
      panel.append(header, cardMessage, cardExchange, cartButton, cartStatus);
      shadow.append(style, panel);
    }
    if (!cardHost.isConnected) document.documentElement.append(cardHost);
    cardMessage.textContent = message;
    cardCurrency.textContent = currencyNote;
    cardExchange.textContent = exchangeNote;
    cardExchange.hidden = !exchangeNote;
    cartItem = item;
    cartButton.hidden = !item;
    cartButton.disabled = false;
    cartStatus.textContent = "";
    cardHost.hidden = false;
    cardHost.style.setProperty("display", "block", "important");
    positionCard();
    closeButton.focus({ preventScroll: true });
  }

  function selectionPoint() {
    const active = document.activeElement;
    const selection = document.getSelection();
    const box =
      active instanceof HTMLInputElement ||
      active instanceof HTMLTextAreaElement
        ? active.getBoundingClientRect()
        : selection?.rangeCount
          ? selection.getRangeAt(0).getBoundingClientRect()
          : null;
    return box ? { x: box.left, y: box.bottom } : { x: 8, y: 8 };
  }

  async function convertContext(selectionText) {
    const currentRequest = ++requestId;
    cardPoint = selectionPoint();
    if (!cardHost || cardHost.hidden) previousFocus = document.activeElement;
    try {
      const pageUrl = window.top.location.href;
      if (!selectionText.trim()) {
        throw new Error("Select a single price and try again.");
      }
      const active = document.activeElement;
      if (active instanceof HTMLInputElement && active.type === "password") {
        throw new Error("Password fields cannot be converted.");
      }
      const { settings: saved, exchangeRates } = await chrome.storage.local.get(
        ["settings", "exchangeRates"],
      );
      if (currentRequest !== requestId) return { status: "cancelled" };
      if (!saved) {
        throw new Error(
          "Set your pay, currency, and monthly work hours in the howmuchisit toolbar popup first.",
        );
      }
      const settings = core.validateSettings(saved);
      if (!settings.enabled) {
        throw new Error(
          "Conversions are paused. Enable conversions in the howmuchisit toolbar popup.",
        );
      }
      const price = core.resolvePrice(
        selectionText.trim(),
        settings.currency,
        navigator.language,
      );
      const conversion = HowMuchIsItExchange.convert(
        price,
        settings.currency,
        exchangeRates,
      );
      showCard(
        core.conversionText(
          conversion.amount,
          settings,
          navigator.language,
          price.currency !== settings.currency,
        ),
        price.inferred ? `${settings.currency} assumed` : "",
        HowMuchIsItExchange.note(
          price,
          settings.currency,
          conversion,
          navigator.language,
        ),
        { url: pageUrl, price },
      );
      return { status: "converted" };
    } catch (error) {
      if (currentRequest !== requestId) return { status: "cancelled" };
      showCard(error.message);
      return { status: "error", message: error.message };
    }
  }

  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape" && cardHost && !cardHost.hidden) {
        event.preventDefault();
        event.stopPropagation();
        closeCard();
      } else if (event.key === "Escape" && toastHost && !toastHost.hidden) {
        event.preventDefault();
        event.stopPropagation();
        requestId++;
        hideToast();
      }
    },
    true,
  );
  window.addEventListener("resize", () => {
    positionCard();
    positionOverlay(toastHost, toastPoint);
  });
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (
      message.type !== "howmuchisit:convert" ||
      sender.id !== chrome.runtime.id
    )
      return;
    convertContext(message.selectionText ?? "")
      .then(sendResponse)
      .catch((error) => {
        console.error(
          "howmuchisit: could not display the conversion card.",
          error,
        );
        sendResponse({ status: "unavailable" });
      });
    return true;
  });
  globalThis.HowMuchIsItContent = true;
})();
