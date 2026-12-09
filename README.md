# howmuchisit

A simple browser extension that helps you spend responsibly.

A local-only Chrome and Edge extension that converts a price into **hours of
work** and **the percentage of your salary**. Select a price or right-click its
text/control, then choose **How much is it?**. A floating card shows the actual
price used and its work cost. Nothing is annotated or changed on page load.
Foreign prices are converted into your salary currency using daily cached
reference rates.

## Try it

1. Open `chrome://extensions` or `edge://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select `C:\Projects\howmuchisit\extension`.
3. Open the extension's toolbar popup. Enter your **net monthly pay**, its
   **currency**, and **total monthly work hours**, then save.
4. Select a single price and right-click, or right-click the price's text/control
   directly. Choose **How much is it?**.
5. Close the card with its X button or Escape. It stays open when clicking
   elsewhere or scrolling. Run the menu command again to read an updated price.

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
- A lightweight listener remembers the right-clicked element and position.
  Only choosing the context-menu command reads the requested text and settings,
  performs a conversion, and inserts the floating card. There is no automatic
  price scanning, mutation observer, text replacement, or price icon injection.
- Selected text takes priority over the clicked control. Without a selection,
  reads the clicked element's visible text or input/textarea value. Password
  fields are excluded. Inline fragments and nearby `price`-named containers
  help reconstruct split prices. Images and canvas prices cannot be read.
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
- Requires `storage`, `contextMenus`, `alarms`, access to
  `https://api.frankfurter.dev/*`, and content-script access to HTTP(S)
  pages/frames. Browser-internal pages, extension stores, and built-in PDF
  viewers are not supported. Sites/browser settings can restrict access.
  If a tab cannot receive a request, a `!` toolbar badge asks you to reload
  the tab and check site access.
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
extension context to check settings and on-demand cards, including actual
right-click target capture and the worker-to-content message path. The native
menu click is simulated by calling its worker handler; the OS menu UI itself
is not automated. `npm run format:check` checks source formatting.

Load `extension` directly after making changes; reload the extension and the
test tab when modifying its scripts. Do not commit real pay information or
browser profiles.

The shared clock-and-coin logo is defined in `extension/brand.js`. After changing
it, run `npm run icons:generate` to regenerate the transparent 16, 32, 48, and
128-pixel PNGs used for the toolbar, extension listing, and native context menu.
