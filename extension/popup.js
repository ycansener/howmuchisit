/* global HowMuchIsItCore, HowMuchIsItBrand, chrome */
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
