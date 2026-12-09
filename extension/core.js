(() => {
  "use strict";

  const currencyCodes = new Set(Intl.supportedValuesOf("currency"));
  const dollarCurrencies = new Set([
    "USD",
    "CAD",
    "AUD",
    "NZD",
    "SGD",
    "HKD",
    "MXN",
    "ARS",
    "CLP",
    "COP",
    "TWD",
    "BBD",
    "BSD",
    "BMD",
    "BND",
    "BZD",
    "FJD",
    "GYD",
    "JMD",
    "KYD",
    "LRD",
    "NAD",
    "SBD",
    "SRD",
    "TTD",
    "XCD",
    "ZWL",
  ]);
  const symbols = {
    US$: "USD",
    CA$: "CAD",
    C$: "CAD",
    AU$: "AUD",
    A$: "AUD",
    NZ$: "NZD",
    S$: "SGD",
    HK$: "HKD",
    MX$: "MXN",
    NT$: "TWD",
    R$: "BRL",
    "CN¥": "CNY",
    "JP¥": "JPY",
    "€": "EUR",
    "£": "GBP",
    "₹": "INR",
    "₺": "TRY",
    "₩": "KRW",
    "₽": "RUB",
    "₫": "VND",
    "₴": "UAH",
    "₪": "ILS",
    "฿": "THB",
    "₱": "PHP",
    "₦": "NGN",
  };
  const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tokens = [
    ...currencyCodes,
    ...Object.keys(symbols),
    "$",
    "¥",
    "￥",
  ].sort((a, b) => b.length - a.length);
  const currencyPattern = `(?:${tokens.map(escapeRegex).join("|")})`;
  const space = "[\\s\\u00a0\\u202f]*";
  const numberPattern = "[0-9]+(?:[.,'’\\u00a0\\u202f ]+[0-9]+)*";
  const pricePattern = new RegExp(
    `(?<prefix>${currencyPattern})${space}(?<leading>${numberPattern})(?:${space}(?<trailingCurrency>${currencyPattern}))?|(?<trailing>${numberPattern})${space}(?<suffix>${currencyPattern})`,
    "gu",
  );

  function resolveCurrency(token, payCurrency) {
    if (token === "$") {
      return dollarCurrencies.has(payCurrency) ? payCurrency : null;
    }
    if (token === "¥" || token === "￥") {
      return ["JPY", "CNY"].includes(payCurrency) ? payCurrency : null;
    }
    return symbols[token] ?? (currencyCodes.has(token) ? token : null);
  }

  function validateSettings(value) {
    if (
      !value ||
      typeof value.monthlyPay !== "number" ||
      !Number.isFinite(value.monthlyPay) ||
      value.monthlyPay <= 0 ||
      typeof value.monthlyHours !== "number" ||
      !Number.isFinite(value.monthlyHours) ||
      value.monthlyHours <= 0 ||
      value.monthlyHours > 744 ||
      !currencyCodes.has(value.currency) ||
      typeof value.enabled !== "boolean"
    ) {
      throw new Error(
        "Enter positive monthly pay, monthly hours between 0 and 744, and a valid currency.",
      );
    }
    return {
      monthlyPay: value.monthlyPay,
      monthlyHours: value.monthlyHours,
      currency: value.currency,
      enabled: value.enabled,
    };
  }

  function parseAmount(raw, currency, locale = "en-US") {
    const compact = raw.replace(/[\s'’]/gu, "");
    if (!/^\d+(?:[.,]\d+)*$/u.test(compact)) return null;
    const punctuation = [...compact.matchAll(/[.,]/gu)];
    let decimal = null;
    if (punctuation.length) {
      const last = punctuation.at(-1);
      const fractionLength = compact.length - last.index - 1;
      const hasBoth = compact.includes(".") && compact.includes(",");
      const digits = new Intl.NumberFormat(locale, {
        style: "currency",
        currency,
      }).resolvedOptions().maximumFractionDigits;
      const localeDecimal = new Intl.NumberFormat(locale)
        .formatToParts(1.1)
        .find((part) => part.type === "decimal")?.value;
      if (
        hasBoth ||
        fractionLength !== 3 ||
        (digits === 3 && last[0] === localeDecimal)
      ) {
        decimal = last.index;
      }
    }
    const integerPart =
      decimal === null ? raw : raw.slice(0, raw.lastIndexOf(compact[decimal]));
    const groups = integerPart.split(/[.,\s'’]+/u);
    if (
      groups.length > 1 &&
      !(
        (groups[0].length <= 3 &&
          groups.slice(1).every((group) => group.length === 3)) ||
        (groups[0].length <= 2 &&
          groups.at(-1).length === 3 &&
          groups.slice(1, -1).every((group) => group.length === 2))
      )
    ) {
      return null;
    }
    const normalized =
      decimal === null
        ? compact.replace(/[.,]/gu, "")
        : compact.slice(0, decimal).replace(/[.,]/gu, "") +
          "." +
          compact.slice(decimal + 1);
    const amount = Number(normalized);
    return Number.isFinite(amount) && amount >= 0 ? amount : null;
  }

  function findPrices(text, payCurrency, locale = "en-US") {
    const prices = [];
    for (const match of text.matchAll(pricePattern)) {
      const { prefix, leading, trailing, suffix, trailingCurrency } =
        match.groups;
      const before = text[match.index - 1] ?? "";
      const after = text[match.index + match[0].length] ?? "";
      if (/[\p{L}\p{N}_.,+\-−]/u.test(before) || /[\p{L}\p{N}_]/u.test(after)) {
        continue;
      }
      const currency = resolveCurrency(prefix ?? suffix, payCurrency);
      if (
        currency !== payCurrency ||
        (trailingCurrency &&
          resolveCurrency(trailingCurrency, payCurrency) !== currency)
      ) {
        continue;
      }
      const amount = parseAmount(leading ?? trailing, currency, locale);
      if (amount === null) continue;
      prices.push({
        start: match.index,
        end: match.index + match[0].length,
        amount,
        currency,
      });
    }
    return prices;
  }

  function convertPrice(amount, settings) {
    validateSettings(settings);
    if (!Number.isFinite(amount) || amount < 0) {
      throw new Error("The price must be a non-negative finite number.");
    }
    const fraction = amount / settings.monthlyPay;
    const seconds = Math.round(fraction * settings.monthlyHours * 3600);
    const percentage = fraction * 100;
    if (!Number.isSafeInteger(seconds) || !Number.isFinite(percentage)) {
      throw new Error("This price is too large to convert accurately.");
    }
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return {
      time: `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`,
      percentage,
    };
  }

  function tooltipText(amount, settings, locale = "en-US") {
    const { time, percentage } = convertPrice(amount, settings);
    const percent =
      percentage > 0 && percentage < 0.01
        ? "<0.01%"
        : new Intl.NumberFormat(locale, {
            style: "percent",
            maximumFractionDigits: 2,
          }).format(percentage / 100);
    return `${time} of work (hours:minutes:seconds)\n${percent} of your monthly work`;
  }

  globalThis.HowMuchIsItCore = Object.freeze({
    currencyCodes: [...currencyCodes].sort(),
    validateSettings,
    parseAmount,
    findPrices,
    convertPrice,
    tooltipText,
  });
})();
