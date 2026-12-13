/* global HowMuchIsItCore, HowMuchIsItCart, HowMuchIsItBrand, chrome */
(() => {
  "use strict";

  const core = HowMuchIsItCore;
  document
    .querySelector("[data-brand-icon]")
    .append(HowMuchIsItBrand.createIcon(document));
  const form = document.querySelector("#settings-form");
  const pay = document.querySelector("#monthly-pay");
  const hours = document.querySelector("#monthly-hours");
  const currency = document.querySelector("#currency");
  const enabled = document.querySelector("#enabled");
  const status = document.querySelector("#status");
  const preview = document.querySelector("#preview");
  const save = form.querySelector('button[type="submit"]');
  const reset = document.querySelector("#reset");
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  const cartGroups = document.querySelector("#cart-groups");
  const cartEmpty = document.querySelector("#cart-empty");
  const cartTotal = document.querySelector("#cart-total");
  const cartStatus = document.querySelector("#cart-status");
  const cartClear = document.querySelector("#cart-clear");
  const cartConfirm = document.querySelector("#cart-confirm");
  const cart = HowMuchIsItCart;
  let cartBusy = false;
  let cartRevision = 0;
  let settingsRevision = 0;
  const names = new Intl.DisplayNames(navigator.languages, {
    type: "currency",
  });

  for (const code of core.currencyCodes) {
    currency.add(new Option(`${code} - ${names.of(code)}`, code));
  }

  function showStatus(message, error = false) {
    status.textContent = message;
    status.dataset.error = String(error);
  }

  function showPreview(settings) {
    preview.textContent = core.conversionText(
      100,
      settings,
      navigator.language,
    );
    preview.hidden = false;
  }

  function showCartStatus(message, error = false) {
    cartStatus.textContent = message;
    cartStatus.dataset.error = String(error);
  }

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  async function mutateCart(message, success) {
    if (cartBusy) return;
    cartBusy = true;
    cartGroups.querySelectorAll("button, input").forEach((control) => {
      control.disabled = true;
    });
    cartClear.disabled = true;
    try {
      const response = await chrome.runtime.sendMessage(message);
      if (response?.status !== "updated") {
        throw new Error(
          response?.message ?? "Smart Cart did not acknowledge the change.",
        );
      }
      showCartStatus(success);
    } catch (error) {
      showCartStatus(`Could not update cart: ${error.message}`, true);
    } finally {
      cartBusy = false;
      await renderCart();
    }
  }

  async function renderCart() {
    const revision = ++cartRevision;
    try {
      const { smartCart, settings, exchangeRates } =
        await chrome.storage.local.get([
          "smartCart",
          "settings",
          "exchangeRates",
        ]);
      if (revision !== cartRevision || cartBusy) return;
      const items = cart.validate(smartCart);
      cartEmpty.hidden = items.length > 0;
      cartClear.disabled = !items.length;
      const sites = cart.groups(items);
      const sections = sites.map((site) => {
        const section = node("section", undefined, "cart-site");
        section.dataset.domain = site.domain;
        const heading = node("div", undefined, "cart-site-heading");
        const icon = node("span", undefined, "cart-site-icon");
        icon.setAttribute("aria-hidden", "true");
        const fallback = node(
          "span",
          [...(site.siteName || site.domain)][0].toUpperCase(),
          "cart-site-fallback",
        );
        const image = node("img");
        image.alt = "";
        image.width = 24;
        image.height = 24;
        image.addEventListener("load", () => {
          fallback.hidden = true;
        });
        image.addEventListener("error", () => {
          image.hidden = true;
          fallback.hidden = false;
          icon.title = "Website icon unavailable";
        });
        const favicon = new URL(chrome.runtime.getURL("_favicon/"));
        favicon.searchParams.set("pageUrl", site.items[0].faviconPageUrl);
        favicon.searchParams.set("size", "32");
        image.src = favicon.href;
        icon.append(fallback, image);
        const name = node("h3", site.siteName || site.domain);
        if (site.siteName)
          name.append(node("span", site.domain, "cart-domain"));
        heading.append(
          icon,
          name,
          node(
            "span",
            `${site.items.length} item${site.items.length === 1 ? "" : "s"}`,
            "cart-item-count",
          ),
        );
        section.append(heading);
        for (const item of site.items) {
          const row = node("article", undefined, "cart-item");
          row.dataset.url = item.url;
          row.append(node("h4", item.title, "cart-product-name"));
          const prices = node("dl", undefined, "cart-prices");
          const unit = node("div");
          unit.append(
            node("dt", "Unit price"),
            node(
              "dd",
              cart.money(
                item.price.amount,
                item.price.currency,
                navigator.language,
              ),
              "cart-unit-price",
            ),
          );
          const line = node("div");
          line.append(
            node("dt", "Item total"),
            node(
              "dd",
              cart.money(
                cart.lineAmount(item),
                item.price.currency,
                navigator.language,
              ),
              "cart-line-price",
            ),
          );
          prices.append(unit, line);
          row.append(prices);
          if (item.price.inferred)
            row.append(node("p", "Currency assumed", "cart-note"));
          const label = node("label", "Quantity", "cart-quantity");
          const quantity = node("input");
          quantity.type = "number";
          quantity.min = "1";
          quantity.max = String(Number.MAX_SAFE_INTEGER);
          quantity.step = "1";
          quantity.value = String(item.quantity);
          quantity.setAttribute("aria-label", `Quantity for ${item.title}`);
          quantity.addEventListener("change", () =>
            mutateCart(
              {
                type: "howmuchisit:cart-quantity",
                url: item.url,
                quantity: quantity.valueAsNumber,
              },
              "Quantity updated.",
            ),
          );
          label.append(quantity);
          const actions = node("div", undefined, "cart-actions");
          const open = node("a", "Open product");
          open.href = item.url;
          open.target = "_blank";
          open.rel = "noopener noreferrer";
          const remove = node("button", "Remove", "cart-remove");
          remove.type = "button";
          remove.addEventListener("click", () =>
            mutateCart(
              { type: "howmuchisit:cart-remove", url: item.url },
              "Item removed.",
            ),
          );
          actions.append(open, remove);
          const controls = node("div", undefined, "cart-item-controls");
          controls.append(label, actions);
          row.append(controls);
          section.append(row);
        }
        section.append(node("div", "", "cart-subtotal"));
        return section;
      });
      cartGroups.replaceChildren(...sections);
      cartTotal.hidden = !items.length;
      cartTotal.dataset.error = "false";
      if (items.length) {
        try {
          if (!settings)
            throw new Error("Save your pay settings to see cart totals.");
          const totals = cart.totals(items, settings, exchangeRates);
          const [money, time, salary] = core
            .conversionText(
              totals.amount,
              settings,
              navigator.language,
              totals.approximate,
            )
            .split("\n");
          const metrics = node("dl", undefined, "cart-metrics");
          for (const [label, value] of [
            ["Work time", time.replace(/ of work$/u, "")],
            ["Salary share", salary.replace(/ of your salary$/u, "")],
          ]) {
            const metric = node("div");
            metric.append(node("dt", label), node("dd", value));
            metrics.append(metric);
          }
          cartTotal.replaceChildren(
            node("p", "Cart total", "cart-total-label"),
            node("strong", money.replace(/ is;$/u, ""), "cart-total-money"),
            metrics,
          );
          if (totals.stale)
            cartTotal.append(
              node("p", "Cached exchange rates are overdue.", "cart-note"),
            );
          totals.groups.forEach((site, index) => {
            const money = core
              .conversionText(
                site.amount,
                settings,
                navigator.language,
                site.approximate,
              )
              .split("\n")[0]
              .replace(/ is;$/u, "");
            sections[index]
              .querySelector(".cart-subtotal")
              .replaceChildren(node("span", "Subtotal"), node("strong", money));
          });
        } catch (error) {
          cartTotal.textContent = `Total unavailable: ${error.message}`;
          cartTotal.dataset.error = "true";
        }
      }
    } catch (error) {
      if (revision !== cartRevision) return;
      cartGroups.replaceChildren();
      cartTotal.hidden = true;
      cartClear.disabled = false;
      showCartStatus(`Could not load cart: ${error.message}`, true);
    }
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => {
      tabs.forEach((other) => {
        const selected = other === tab;
        other.setAttribute("aria-selected", String(selected));
        other.tabIndex = selected ? 0 : -1;
        document.getElementById(other.getAttribute("aria-controls")).hidden =
          !selected;
      });
      if (tab.id === "cart-tab") renderCart();
    });
    tab.addEventListener("keydown", (event) => {
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? tabs.length - 1
            : event.key === "ArrowRight"
              ? (index + 1) % tabs.length
              : event.key === "ArrowLeft"
                ? (index + tabs.length - 1) % tabs.length
                : null;
      if (next === null) return;
      event.preventDefault();
      tabs[next].focus();
      tabs[next].click();
    });
  });
  cartClear.addEventListener("click", () => cartConfirm.showModal());
  document
    .querySelector("#cart-cancel")
    .addEventListener("click", () => cartConfirm.close());
  document
    .querySelector("#cart-confirm-clear")
    .addEventListener("click", () => {
      cartConfirm.close();
      mutateCart({ type: "howmuchisit:cart-clear" }, "Cart emptied.");
    });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (
      area === "local" &&
      (changes.smartCart || changes.settings || changes.exchangeRates)
    ) {
      renderCart();
    }
  });
  renderCart();

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const revision = ++settingsRevision;
    save.disabled = true;
    try {
      const settings = core.validateSettings({
        monthlyPay: pay.valueAsNumber,
        monthlyHours: hours.valueAsNumber,
        currency: currency.value,
        enabled: enabled.checked,
      });
      core.convertPrice(100, settings);
      await chrome.storage.local.set({ settings });
      if (revision !== settingsRevision) return;
      showPreview(settings);
      showStatus(
        "Saved. Your next right-click conversion will use these settings.",
      );
      chrome.runtime
        .sendMessage({ type: "howmuchisit:refresh-rates" })
        .then((response) => {
          if (revision !== settingsRevision) return;
          if (response?.status === "error") {
            showStatus(
              `Saved. Exchange rates could not be updated: ${response.message} Cached rates remain available; save again to retry.`,
              true,
            );
          }
        })
        .catch((error) => {
          if (revision !== settingsRevision) return;
          showStatus(
            `Saved. Could not request daily exchange rates: ${error.message}`,
            true,
          );
        });
    } catch (error) {
      showStatus(`Could not save: ${error.message}`, true);
    } finally {
      save.disabled = false;
    }
  });

  reset.addEventListener("click", async () => {
    settingsRevision++;
    reset.disabled = true;
    try {
      await chrome.storage.local.remove("settings");
      form.reset();
      preview.hidden = true;
      showStatus(
        "Deleted. Set up your pay again to use right-click conversions.",
      );
    } catch (error) {
      showStatus(`Could not delete settings: ${error.message}`, true);
    } finally {
      reset.disabled = false;
    }
  });

  save.disabled = true;
  chrome.storage.local
    .get("settings")
    .then(({ settings }) => {
      if (!settings) return;
      const valid = core.validateSettings(settings);
      pay.value = String(valid.monthlyPay);
      hours.value = String(valid.monthlyHours);
      currency.value = valid.currency;
      enabled.checked = valid.enabled;
      showPreview(valid);
    })
    .catch((error) => {
      showStatus(`Could not load settings: ${error.message}`, true);
    })
    .finally(() => {
      save.disabled = false;
    });
})();
