(() => {
  "use strict";

  const day = 24 * 60 * 60 * 1000;
  const validDate = (date) =>
    typeof date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/u.test(date) &&
    Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date;

  function normalize(rows, fetchedAt = Date.now()) {
    if (!Array.isArray(rows) || !rows.length) {
      throw new Error("The exchange-rate provider returned no rates.");
    }
    const rates = {};
    for (const row of rows) {
      if (typeof row?.quote !== "string" || !/^[A-Z]{3}$/u.test(row.quote))
        continue;
      if (
        row.base !== "USD" ||
        !Number.isFinite(row.rate) ||
        row.rate <= 0 ||
        !validDate(row.date) ||
        Object.hasOwn(rates, row.quote)
      ) {
        throw new Error("The exchange-rate provider returned invalid rates.");
      }
      rates[row.quote] = { rate: row.rate, date: row.date };
    }
    if (rates.USD?.rate !== 1 || Object.keys(rates).length < 2) {
      throw new Error(
        "The exchange-rate response is missing its USD base or quotes.",
      );
    }
    return { fetchedAt, rates };
  }

  function isFresh(cache, now = Date.now()) {
    return (
      cache?.rates?.USD?.rate === 1 &&
      Object.keys(cache.rates).length > 1 &&
      Object.entries(cache.rates).every(
        ([currency, entry]) =>
          /^[A-Z]{3}$/u.test(currency) &&
          Number.isFinite(entry?.rate) &&
          entry.rate > 0 &&
          validDate(entry.date),
      ) &&
      Number.isFinite(cache.fetchedAt) &&
      cache.fetchedAt <= now &&
      now - cache.fetchedAt < day
    );
  }

  function convert(price, targetCurrency, cache, now = Date.now()) {
    if (price.currency === targetCurrency) {
      return { amount: price.amount, rate: 1, dates: [], stale: false };
    }
    if (!cache?.rates || !Number.isFinite(cache.fetchedAt)) {
      throw new Error(
        "Exchange rates are not available. Open howmuchisit settings and save again while online to download them.",
      );
    }
    const source = cache.rates[price.currency];
    const target = cache.rates[targetCurrency];
    for (const [currency, entry] of [
      [price.currency, source],
      [targetCurrency, target],
    ]) {
      if (
        !Number.isFinite(entry?.rate) ||
        entry.rate <= 0 ||
        !validDate(entry.date)
      ) {
        throw new Error(
          `No valid cached exchange rate for ${currency}. Save settings while online to retry; this currency may not be supported by the rate provider.`,
        );
      }
    }
    const rate = target.rate / source.rate;
    const amount = price.amount * rate;
    if (
      !Number.isFinite(rate) ||
      rate <= 0 ||
      !Number.isFinite(amount) ||
      (price.amount > 0 && amount === 0)
    ) {
      throw new Error(
        "This currency conversion is outside the supported numeric range.",
      );
    }
    const dates = [
      ...new Set([
        ...(price.currency === "USD" ? [] : [source.date]),
        ...(targetCurrency === "USD" ? [] : [target.date]),
      ]),
    ];
    return { amount, rate, dates, stale: !isFresh(cache, now) };
  }

  function note(price, targetCurrency, conversion, locale = "en-US") {
    if (price.currency === targetCurrency) return "";
    const source = new Intl.NumberFormat(locale, {
      maximumFractionDigits: 20,
    }).format(price.amount);
    const rate = new Intl.NumberFormat(locale, {
      maximumSignificantDigits: 10,
    }).format(conversion.rate);
    return `(converted from ${source} ${price.currency} (1 ${price.currency} = ${rate} ${targetCurrency}; Frankfurter; ${conversion.dates.join(" / ")}${conversion.stale ? "; cached rates, refresh overdue" : ""}))`;
  }

  globalThis.HowMuchIsItExchange = Object.freeze({
    normalize,
    isFresh,
    convert,
    note,
  });
})();
