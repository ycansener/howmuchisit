/* global HowMuchIsItCore, HowMuchIsItExchange */
(() => {
  "use strict";

  const productPageMessage =
    "Open the product display page, select its price, and try Add to cart again.";
  const currencies = new Set(HowMuchIsItCore.currencyCodes);

  function product(value) {
    let url;
    let parts;
    try {
      if (typeof value !== "string") throw new Error(productPageMessage);
      url = new URL(value);
      parts = url.pathname
        .split("/")
        .filter(Boolean)
        .map((part) => decodeURIComponent(part));
    } catch {
      throw new Error(productPageMessage);
    }
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password
    ) {
      throw new Error(productPageMessage);
    }
    const last = parts.at(-1) ?? "";
    const listing =
      /^(search|s|category|categories|catalog|listing|listings|cart|checkout|basket|wishlist|account|login)$/iu;
    if (
      parts.some((part) =>
        /^(search|s|cart|checkout|basket|account|login)$/iu.test(part),
      ) ||
      [...url.searchParams.keys()].some((key) =>
        /^(q|query|search)$/iu.test(key),
      )
    ) {
      throw new Error(productPageMessage);
    }
    const explicit = parts.some(
      (part, index) =>
        /^(products?|items?|dp|p|pd|sku)$/iu.test(part) &&
        parts[index + 1]?.length >= 2 &&
        !listing.test(parts[index + 1]) &&
        !/^(all|index|featured)$/iu.test(parts[index + 1]),
    );
    const identifier = [...url.searchParams].some(
      ([key, id]) =>
        /^(product_?id|item_?id|sku|pid|asin)$/iu.test(key) && id.trim(),
    );
    if (
      !explicit &&
      parts.some(
        (part) => listing.test(part) || /^(collections?)$/iu.test(part),
      )
    ) {
      throw new Error(productPageMessage);
    }
    const descriptive =
      /[\p{L}]{2}[-_][\p{L}\p{N}]{2}/u.test(last) ||
      /^\d{4,}(?:\.[a-z]+)?$/iu.test(last) ||
      (/^[a-z\d]{6,}$/iu.test(last) &&
        /[a-z]/iu.test(last) &&
        /\d/u.test(last)) ||
      /^[\p{L}\p{N}_-]{5,}\.html?$/iu.test(last);
    if (!explicit && !identifier && !descriptive) {
      throw new Error(productPageMessage);
    }
    url.hash = "";
    return {
      url: url.href,
      domain: url.hostname.replace(/^www\./iu, ""),
      name: (last || [...url.searchParams.values()][0] || "Product")
        .replace(/[-_]/gu, " ")
        .slice(0, 200),
    };
  }

  function quantity(value) {
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new Error(
        "Quantity must be a positive whole number within the supported range.",
      );
    }
    return value;
  }

  function price(value) {
    if (
      !Number.isFinite(value?.amount) ||
      value.amount < 0 ||
      !currencies.has(value.currency)
    ) {
      throw new Error(
        "The cart price must be a non-negative amount with a valid currency.",
      );
    }
    return {
      amount: value.amount,
      currency: value.currency,
      inferred: value.inferred === true,
    };
  }

  function validate(value) {
    if (value === undefined) return [];
    if (!Array.isArray(value))
      throw new Error("The saved Smart Cart is invalid.");
    const urls = new Set();
    return value.map((item) => {
      const details = product(item?.url);
      const faviconPageUrl =
        item.faviconPageUrl === undefined ? details.url : item.faviconPageUrl;
      if (
        product(faviconPageUrl).url !== details.url ||
        urls.has(details.url) ||
        typeof item.title !== "string" ||
        !item.title.trim() ||
        item.title.length > 200 ||
        typeof item.siteName !== "string" ||
        item.siteName.length > 100
      ) {
        throw new Error("The saved Smart Cart contains an invalid item.");
      }
      urls.add(details.url);
      return {
        url: details.url,
        faviconPageUrl: new URL(faviconPageUrl).href,
        title: item.title,
        siteName: item.siteName,
        price: price(item.price),
        quantity: quantity(item.quantity),
      };
    });
  }

  function add(items, value) {
    const details = product(value.url);
    const unitPrice = price(value.price);
    const existing = items.find((item) => item.url === details.url);
    const item = {
      url: details.url,
      faviconPageUrl: new URL(value.url).href,
      title:
        typeof value.title === "string" && value.title.trim()
          ? value.title.trim().slice(0, 200)
          : details.name,
      siteName:
        typeof value.siteName === "string"
          ? value.siteName.trim().slice(0, 100)
          : "",
      price: unitPrice,
      quantity: quantity(existing ? existing.quantity + 1 : 1),
    };
    return existing
      ? items.map((old) => (old.url === item.url ? item : old))
      : [...items, item];
  }

  function update(items, url, value) {
    const count = quantity(value);
    if (!items.some((item) => item.url === url))
      throw new Error("This item is no longer in Smart Cart.");
    return items.map((item) =>
      item.url === url ? { ...item, quantity: count } : item,
    );
  }

  function remove(items, url) {
    if (!items.some((item) => item.url === url))
      throw new Error("This item is no longer in Smart Cart.");
    return items.filter((item) => item.url !== url);
  }

  function groups(items) {
    const sites = new Map();
    for (const item of items) {
      const { domain } = product(item.url);
      if (!sites.has(domain))
        sites.set(domain, { domain, siteName: item.siteName, items: [] });
      const site = sites.get(domain);
      if (!site.siteName) site.siteName = item.siteName;
      site.items.push(item);
    }
    return [...sites.values()];
  }

  function lineAmount(item) {
    const amount = item.price.amount * item.quantity;
    if (!Number.isFinite(amount))
      throw new Error(
        "The cart amount is outside the supported numeric range.",
      );
    return amount;
  }

  function totals(items, settings, cache) {
    HowMuchIsItCore.validateSettings(settings);
    let amount = 0;
    let stale = false;
    let approximate = false;
    const sites = groups(items).map((site) => {
      let subtotal = 0;
      let converted = false;
      for (const item of site.items) {
        const result = HowMuchIsItExchange.convert(
          { amount: lineAmount(item), currency: item.price.currency },
          settings.currency,
          cache,
        );
        subtotal += result.amount;
        stale ||= result.stale;
        converted ||= item.price.currency !== settings.currency;
      }
      amount += subtotal;
      approximate ||= converted;
      HowMuchIsItCore.convertPrice(subtotal, settings);
      return { ...site, amount: subtotal, approximate: converted };
    });
    HowMuchIsItCore.convertPrice(amount, settings);
    return { amount, stale, approximate, groups: sites };
  }

  function money(amount, currency, locale) {
    return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 20 }).format(amount)} ${currency}`;
  }

  globalThis.HowMuchIsItCart = Object.freeze({
    product,
    quantity,
    validate,
    add,
    update,
    remove,
    groups,
    lineAmount,
    totals,
    money,
  });
})();
