/* global HowMuchIsItCore, HowMuchIsItExchange, HowMuchIsItBrand, chrome */
(() => {
  "use strict";

  const core = HowMuchIsItCore;
  let contextTarget = null;
  let contextPoint = { x: 8, y: 8 };
  let cardPoint = contextPoint;
  let cardHost = null;
  let cardMessage = null;
  let cardCurrency = null;
  let cardExchange = null;
  let closeButton = null;
  let previousFocus = null;
  let requestId = 0;

  function closeCard() {
    requestId++;
    if (cardHost) {
      cardHost.hidden = true;
      cardHost.style.setProperty("display", "none", "important");
      cardMessage.textContent = "";
      cardCurrency.textContent = "";
      cardExchange.textContent = "";
    }
    if (previousFocus?.isConnected)
      previousFocus.focus({ preventScroll: true });
    previousFocus = null;
  }

  function positionCard() {
    if (!cardHost || cardHost.hidden) return;
    const width = document.documentElement.clientWidth;
    cardHost.style.setProperty(
      "max-width",
      `${Math.max(1, width - 16)}px`,
      "important",
    );
    const box = cardHost.getBoundingClientRect();
    const left = Math.max(8, Math.min(cardPoint.x, width - box.width - 8));
    const preferred =
      cardPoint.y + box.height + 8 <= innerHeight
        ? cardPoint.y + 6
        : cardPoint.y - box.height - 6;
    const top = Math.max(8, Math.min(preferred, innerHeight - box.height - 8));
    cardHost.style.setProperty("left", `${left}px`, "important");
    cardHost.style.setProperty("top", `${top}px`, "important");
  }

  function showCard(message, currencyNote = "", exchangeNote = "") {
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
        "p { margin: 14px 0 0; white-space: pre-line; overflow-wrap: anywhere; font-size: 17px; line-height: 1.7; font-weight: 550; }" +
        ".exchange { font-size: 11px; line-height: 1.5; font-weight: 400; color: #c1d0c4; }";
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
      panel.append(header, cardMessage, cardExchange);
      shadow.append(style, panel);
    }
    if (!cardHost.isConnected) document.documentElement.append(cardHost);
    cardMessage.textContent = message;
    cardCurrency.textContent = currencyNote;
    cardExchange.textContent = exchangeNote;
    cardExchange.hidden = !exchangeNote;
    cardHost.hidden = false;
    cardHost.style.setProperty("display", "block", "important");
    positionCard();
    closeButton.focus({ preventScroll: true });
  }

  function isPriceElement(element) {
    return (
      /price/i.test(element.localName) ||
      [...element.attributes].some(
        (attribute) =>
          /price/i.test(attribute.name) || /price/i.test(attribute.value),
      )
    );
  }

  function targetText(target) {
    if (!target?.isConnected) {
      throw new Error(
        "Right-click the current price, or select a single amount first.",
      );
    }
    let fallback = "";
    for (
      let element = target;
      element &&
      element !== document.body &&
      element !== document.documentElement;
      element = element.parentElement
    ) {
      if (element instanceof HTMLInputElement) {
        if (element.type === "password") {
          throw new Error("Password fields cannot be converted.");
        }
        return element.value;
      }
      if (element instanceof HTMLTextAreaElement) return element.value;
      if (element instanceof HTMLSelectElement) {
        return element.selectedOptions[0]?.textContent ?? "";
      }
      const text =
        typeof element.innerText === "string"
          ? element.innerText
          : (element.textContent ?? "");
      if (!/\d/u.test(text)) continue;
      fallback = text;
      if (
        element.matches("button, [role='button']") ||
        (![
          "inline",
          "contents",
          "inline-block",
          "inline-flex",
          "inline-grid",
        ].includes(getComputedStyle(element).display) &&
          (!element.parentElement || !isPriceElement(element.parentElement)))
      ) {
        return text;
      }
    }
    return fallback;
  }

  async function convertContext(selectionText) {
    const currentRequest = ++requestId;
    const target = contextTarget;
    cardPoint = contextPoint;
    if (!cardHost || cardHost.hidden) previousFocus = document.activeElement;
    try {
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
      if (target instanceof HTMLInputElement && target.type === "password") {
        throw new Error("Password fields cannot be converted.");
      }
      const text = selectionText.trim() || targetText(target);
      const price = core.resolvePrice(
        text,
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
      );
      return { status: "converted" };
    } catch (error) {
      if (currentRequest !== requestId) return { status: "cancelled" };
      showCard(error.message);
      return { status: "error", message: error.message };
    }
  }

  document.addEventListener(
    "contextmenu",
    (event) => {
      const path = event.composedPath();
      if (cardHost && path.includes(cardHost)) return;
      contextTarget = path.find((node) => node instanceof Element) ?? null;
      if (event.clientX === 0 && event.clientY === 0 && contextTarget) {
        const box = contextTarget.getBoundingClientRect();
        contextPoint = { x: box.left, y: box.bottom };
      } else {
        contextPoint = { x: event.clientX, y: event.clientY };
      }
    },
    true,
  );
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape" && cardHost && !cardHost.hidden) {
        event.preventDefault();
        event.stopPropagation();
        closeCard();
      }
    },
    true,
  );
  window.addEventListener("resize", positionCard);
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
})();
