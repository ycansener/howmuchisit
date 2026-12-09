/* global HowMuchIsItCore, chrome */
(() => {
  "use strict";

  const core = HowMuchIsItCore;
  const form = document.querySelector("#settings-form");
  const pay = document.querySelector("#monthly-pay");
  const hours = document.querySelector("#monthly-hours");
  const currency = document.querySelector("#currency");
  const enabled = document.querySelector("#enabled");
  const status = document.querySelector("#status");
  const preview = document.querySelector("#preview");
  const save = form.querySelector('button[type="submit"]');
  const reset = document.querySelector("#reset");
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
    const price = new Intl.NumberFormat(navigator.language, {
      style: "currency",
      currency: settings.currency,
    }).format(100);
    preview.textContent = `${price} costs:\n${core.tooltipText(100, settings, navigator.language)}`;
    preview.hidden = false;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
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
      showPreview(settings);
      showStatus("Saved. Open pages update automatically.");
    } catch (error) {
      showStatus(`Could not save: ${error.message}`, true);
    } finally {
      save.disabled = false;
    }
  });

  reset.addEventListener("click", async () => {
    reset.disabled = true;
    try {
      await chrome.storage.local.remove("settings");
      form.reset();
      preview.hidden = true;
      showStatus("Deleted. Price markers have been removed.");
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
