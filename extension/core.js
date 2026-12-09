(() => {
  "use strict";

  const currencyCodes = new Set(Intl.supportedValuesOf("currency"));
  const currencyAliases = {
    // Keep the legacy dollar alias that current Intl data no longer supplies.
    $: "ZWL",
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
  const symbolCurrencies = new Map();

  function registerSymbol(symbol, currency) {
    for (const token of new Set([
      symbol.normalize("NFC"),
      symbol.normalize("NFD"),
    ])) {
      if (!symbolCurrencies.has(token)) symbolCurrencies.set(token, new Set());
      symbolCurrencies.get(token).add(currency);
    }
  }

  for (const currency of currencyCodes) {
    for (const currencyDisplay of ["symbol", "narrowSymbol"]) {
      const symbol = new Intl.NumberFormat("en", {
        style: "currency",
        currency,
        currencyDisplay,
      })
        .formatToParts(0)
        .find((part) => part.type === "currency").value;
      if (symbol !== currency) registerSymbol(symbol, currency);
    }
  }
  for (const [symbol, currency] of Object.entries(currencyAliases)) {
    registerSymbol(symbol, currency);
  }
  for (const currency of ["JPY", "CNY"]) registerSymbol("￥", currency);

  const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tokens = [
    ...new Set([...currencyCodes, ...symbolCurrencies.keys()]),
  ].sort((a, b) => b.length - a.length);
  const currencyPattern = `(?:${tokens.map(escapeRegex).join("|")})`;
  const currencyTokenPattern = new RegExp(
    `(?<![\\p{L}\\p{M}_])${currencyPattern}(?![\\p{L}\\p{M}_])`,
    "gu",
  );
  const space = "[\\s\\u00a0\\u202f]*";
  const numberPattern = "[0-9]+(?:[.,'’\\u00a0\\u202f ]+[0-9]+)*";
  const pricePattern = new RegExp(
    `(?<prefix>${currencyPattern})${space}(?<leading>${numberPattern})(?:${space}(?<trailingCurrency>${currencyPattern}))?|(?<trailing>${numberPattern})${space}(?<suffix>${currencyPattern})`,
    "gu",
  );

  function resolveCurrency(token, payCurrency) {
    if (currencyCodes.has(token)) return token;
    return symbolCurrencies.get(token)?.has(payCurrency) ? payCurrency : null;
  }

  function resolveSourceCurrency(token, payCurrency) {
    if (currencyCodes.has(token)) return token;
    const compatible = symbolCurrencies.get(token);
    if (compatible?.has(payCurrency)) return payCurrency;
    if (compatible?.size === 1) return [...compatible][0];
    throw new Error(
      `The currency symbol "${token}" is ambiguous. Select a price with an explicit currency code, such as USD or EUR.`,
    );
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

  function hasPriceBoundaries(text, start, end) {
    return (
      !/[\p{L}\p{M}\p{N}_.,+\-−]/u.test(text[start - 1] ?? "") &&
      !/[\p{L}\p{M}\p{N}_]/u.test(text[end] ?? "")
    );
  }

  function findPrices(
    text,
    payCurrency,
    locale = "en-US",
    includeForeign = false,
  ) {
    const prices = [];
    for (const match of text.matchAll(pricePattern)) {
      const { prefix, leading, trailing, suffix, trailingCurrency } =
        match.groups;
      if (
        !hasPriceBoundaries(text, match.index, match.index + match[0].length)
      ) {
        continue;
      }
      const resolve = includeForeign ? resolveSourceCurrency : resolveCurrency;
      const hint =
        includeForeign && currencyCodes.has(trailingCurrency)
          ? trailingCurrency
          : payCurrency;
      const currency = resolve(prefix ?? suffix, hint);
      if (
        (!includeForeign && currency !== payCurrency) ||
        (trailingCurrency &&
          resolve(trailingCurrency, payCurrency) !== currency)
      ) {
        if (includeForeign)
          throw new Error(
            "Conflicting currencies found. Select a single price with one currency.",
          );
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

  function findBarePrices(text, payCurrency, locale = "en-US") {
    const labelled = [...text.matchAll(pricePattern)]
      .filter((match) =>
        hasPriceBoundaries(text, match.index, match.index + match[0].length),
      )
      .map((match) => ({
        start: match.index,
        end: match.index + match[0].length,
      }));
    const prices = [];
    for (const match of text.matchAll(new RegExp(numberPattern, "gu"))) {
      const start = match.index;
      const end = start + match[0].length;
      if (labelled.some((price) => start < price.end && end > price.start)) {
        continue;
      }
      const before = text.slice(0, start);
      const after = text.slice(end);
      if (
        /[\p{L}\p{M}\p{N}_.,]$/u.test(before) ||
        /[\p{Sc}+\-−/]\s*$/u.test(before) ||
        /^[\p{L}\p{M}\p{N}_]/u.test(after) ||
        /^\s*[%‰\p{Sc}/\-−]/u.test(after)
      ) {
        continue;
      }
      const amount = parseAmount(match[0], payCurrency, locale);
      if (amount === null) continue;
      prices.push({
        start,
        end,
        amount,
        currency: payCurrency,
        inferred: true,
      });
    }
    return prices;
  }

  function hasForeignCurrency(text, payCurrency) {
    return [...text.matchAll(currencyTokenPattern)].some(
      (match) => resolveCurrency(match[0], payCurrency) !== payCurrency,
    );
  }

  function resolvePrice(text, payCurrency, locale = "en-US") {
    const labelled = findPrices(text, payCurrency, locale, true);
    const prices = labelled.length
      ? labelled
      : findBarePrices(text, payCurrency, locale);
    if (prices.length > 1) {
      throw new Error(
        "More than one price found. Select a single price and try again.",
      );
    }
    if (!prices.length) {
      throw new Error("No price found. Select a single amount and try again.");
    }
    return prices[0];
  }

  function convertPrice(amount, settings) {
    validateSettings(settings);
    if (!Number.isFinite(amount) || amount < 0) {
      throw new Error("The price must be a non-negative finite number.");
    }
    const fraction = amount / settings.monthlyPay;
    const hours = fraction * settings.monthlyHours;
    const percentage = fraction * 100;
    if (
      !Number.isFinite(hours) ||
      hours > Number.MAX_SAFE_INTEGER ||
      !Number.isFinite(percentage)
    ) {
      throw new Error("This price is too large to convert accurately.");
    }
    return { hours, percentage };
  }

  function costText(amount, settings, locale = "en-US") {
    const { hours, percentage } = convertPrice(amount, settings);
    const numbers = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
    const time =
      hours > 0 && hours < 0.01
        ? `<${numbers.format(0.01)}`
        : numbers.format(hours);
    const unit =
      new Intl.PluralRules("en", { maximumFractionDigits: 2 }).select(hours) ===
      "one"
        ? "hour"
        : "hours";
    const percent =
      percentage > 0 && percentage < 0.01
        ? `<${new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 }).format(0.0001)}`
        : new Intl.NumberFormat(locale, {
            style: "percent",
            maximumFractionDigits: 2,
          }).format(percentage / 100);
    return `${time} ${unit} of work\n${percent} of your salary`;
  }

  function conversionText(
    amount,
    settings,
    locale = "en-US",
    approximate = false,
  ) {
    const cost = costText(amount, settings, locale);
    const price = new Intl.NumberFormat(locale, {
      maximumFractionDigits: approximate
        ? new Intl.NumberFormat(locale, {
            style: "currency",
            currency: settings.currency,
          }).resolvedOptions().maximumFractionDigits
        : 20,
    }).format(amount);
    return `${approximate ? "\u2248" : ""}${price} ${settings.currency} is;\n${cost}`;
  }

  globalThis.HowMuchIsItCore = Object.freeze({
    currencyCodes: [...currencyCodes].sort(),
    validateSettings,
    parseAmount,
    findPrices,
    findBarePrices,
    hasForeignCurrency,
    resolvePrice,
    convertPrice,
    costText,
    conversionText,
  });
})();
