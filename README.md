# howmuchisit

A simple browser extension that helps you spend responsibly.

A local-only Chrome and Edge extension that converts a price into **hours of
work** and **the percentage of your salary**. Select a price, right-click the
selection, then choose **How much is it?**. A floating card shows the actual
price used and its work cost. No extension scripts run on ordinary pages until
you invoke the command. Nothing is annotated or changed on page load.
Foreign prices are converted into your salary currency using daily cached
reference rates.

## Try it

1. Open `chrome://extensions` or `edge://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select `C:\Projects\howmuchisit\extension`.
3. Open the extension's toolbar popup. Enter your **net monthly pay**, its
   **currency**, and **total monthly work hours**, then save.
4. Select a single price, including its currency, and right-click the selection.
   Choose **How much is it?**. A selection is required; the extension does not
   read unselected text or an entire input value.
5. Close the card with its X button or Escape. It stays open when clicking
   elsewhere or scrolling. Select the updated price and run the command again
   to update the card.

After updating an existing installation, reload the extension **and existing
tabs** to activate the context menu and remove the old automatic icons.

For example, with net pay of CZK 3,000 and 160 work hours per month:

```text
75 CZK is;
4 hours of work
2.5% of your salary
```

Hours are decimal, rounded to at most two places; small nonzero values are shown
as `<0.01`, not zero. The price line uses localized numbers and the currency
code, without rounding away the fractional amount used for the calculation.
For foreign prices, the salary-currency amount is marked as approximate and a
small hint shows the original amount/currency, exchange rate, provider, and
observation date(s). The work-cost calculation uses the full cached rate, not
the rounded display amount.
The hourly equivalent is `monthly pay / monthly hours`; this is not a budgeting,
tax, or financial-advice tool.

## Scope and privacy

- Manifest V3, plain JavaScript, no runtime dependencies or build step.
- Pay, currency, hours, and the on/off setting stay in `chrome.storage.local`.
  No account, analytics, personal-data backend, or cloud sync.
- Only choosing the selection context-menu command injects the conversion
  scripts into that frame using temporary `activeTab` access. There are no
  static content scripts, always-on right-click listeners, automatic price
  scans, mutation observers, text replacements, or price icon injections.
- Only text supplied by the browser for the selection is parsed. Include the
  currency in your selection: surrounding labels and unselected input text are
  not read. Text split across inline elements works when selected together.
  Password fields are excluded. Images and canvas prices cannot be read.
- Currency codes and localized symbols such as `Kč`, `zł`, and `Ft` work before
  or after an amount. Accented symbols support composed and decomposed Unicode.
  Shared symbols such as `$`, `¥`, and `kr` use your pay currency only when
  compatible. Otherwise ambiguous symbols require an explicit currency code
  rather than guessing which dollar, yen, or krone was intended.
- Unlabelled amounts use your pay currency, with that assumption noted in the
  card. If multiple prices are detected, select a single one. Missing settings,
  paused conversions, and unrecognized prices show actionable card messages.
- Grouped thousands and decimal comma/point are supported, including Alza-style
  `27,980,-`. Negative prices and non-Latin numerals are not supported. A single
  separator followed by three digits normally means thousands; currencies with
  three fractional digits use the browser locale to disambiguate.
- The card is a snapshot, not a live price tracker. Later page or settings
  changes take effect on the next context-menu invocation. Use **Enable
  conversions** to pause conversions or **Delete saved settings** to remove
  the locally stored profile.
- Exchange rates come from [Frankfurter](https://frankfurter.dev/), using one
  fixed USD-based public table for all currency pairs. Cross-rates and all
  financial calculations happen locally. Requests never include your pay,
  hours, selected text, price, browsing URL, or chosen currency.
- The background worker refreshes rates once per 24 hours while conversions
  are enabled, checking the cache on browser startup and when saving settings.
  Browser alarms resume after sleep. Successful downloads reset the daily timer;
  startup or saving settings can retry failed downloads. No network request is
  made for each conversion.
- The last successful table stays cached for offline use. An overdue cache is
  explicitly flagged in the conversion hint. Missing/unsupported rates show an
  error, never a 1:1 guess. Dates reflect provider publications, which may be
  older on weekends/holidays; these indicative rates exclude card/bank fees.
  Deleting settings removes your private profile but retains this public cache.
- Requires `storage`, `contextMenus`, `alarms`, `activeTab`, `scripting`, and
  host access only to `https://api.frankfurter.dev/*` for exchange rates.
  No persistent access to all HTTP(S) pages is requested. Chrome grants
  temporary access to the tab's main-frame origin when you choose the
  context-menu command; injected UI listeners remain until the document is
  unloaded, and access is revoked on navigation to a different origin or tab
  closure. Same-origin frames are supported; cross-origin frames,
  browser-internal pages, extension stores, and built-in PDF viewers are not.
  If injection or conversion delivery fails, a `!` toolbar badge explains
  that you should select a price on a regular web page.
- Pay and hours are never sent to websites. However, the requested price and
  derived work-cost card are inserted into the page DOM, so the page can read
  them. Do not treat the floating card as a private display.

## Development

Requires a current Node.js LTS or newer.

```powershell
cd C:\Projects\howmuchisit
npm ci
npx playwright install chromium
npm run check
```

`npm test` covers parsing, settings validation, currency conversion/cache
validation, daily refresh, and service-worker menu registration/routing.
`npm run test:browser` uses an actual Chromium
extension context to check settings and on-demand cards, including selection,
script injection, and the worker-to-content message path. Chrome DevTools
Protocol triggers the extension action to grant real `activeTab` access without
adding test host permissions. The context-menu handler is then called directly;
the OS menu UI itself is not automated. `npm run format:check` checks source
formatting.

Load `extension` directly after making changes; reload the extension and the
test tab when modifying its scripts. Do not commit real pay information or
browser profiles.

The shared clock-and-coin logo is defined in `extension/brand.js`. After changing
it, run `npm run icons:generate` to regenerate the transparent 16, 32, 48, and
128-pixel PNGs used for the toolbar, extension listing, and native context menu.
