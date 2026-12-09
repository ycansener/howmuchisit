# howmuchisit

A simple browser extension that helps you spend responsibly.

A local-only Chrome and Edge extension that adds a small `*` after prices.
Hover or keyboard-focus the marker to see **hours:minutes:seconds of work** and
**the percentage of total monthly work** that the price represents. Prices are
never replaced.

## Try it

1. Open `chrome://extensions` or `edge://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select `C:\Projects\howmuchisit\extension`.
3. Open the extension's toolbar popup. Enter your **net monthly pay**, its
   **currency**, and **total monthly work hours**, then save.
4. Visit a shopping page and hover a price's `*`. Existing tabs update when
   settings change; tabs opened before the extension was installed need a reload.

For example, with net pay of USD 3,000 and 160 work hours per month, USD 75 costs
`4:00:00` of work and `2.5%` of monthly work. Hours do not wrap at 24.
The hourly equivalent is `monthly pay / monthly hours`; this is not a budgeting,
tax, or financial-advice tool.

## Scope and privacy

- Manifest V3, plain JavaScript, no runtime dependencies or build step.
- Pay, currency, hours, and the on/off setting are saved in `chrome.storage.local`
  only. No account, backend, analytics, exchange-rate calls, or cloud sync.
- Only prices matching the pay currency are annotated. Explicit foreign codes
  and symbols are skipped. A bare `$` uses the selected dollar currency; a bare
  yen symbol uses JPY or CNY when selected. The page's actual country cannot
  always be inferred, so prefer explicit currency codes on ambiguous sites.
- Supports ISO currency codes, common currency symbols, decimal comma/point,
  grouped thousands, and prices split across adjacent inline elements.
- Detects dynamically inserted or updated prices. Form fields, editable areas,
  code blocks, and hidden content are left alone.
- The tooltip is also available on keyboard focus, with Escape to dismiss.
  Clicking/tapping a marker does not follow a containing link.
- Use **Show price markers** to disable annotations, or **Delete saved settings**
  to remove the locally stored profile and current markers.
- Website access is needed to read rendered prices and insert markers on
  HTTP(S) pages. Browser-internal pages, extension stores, PDFs, canvas/images,
  and shadow DOM are not supported. Sites can restrict extension access.
- Price detection is heuristic, not a guarantee of every price on every site.
  Negative prices and non-Latin numerals are not supported. When a single
  separator is followed by three digits, it normally means thousands; currencies
  with three fractional digits use the browser locale to disambiguate.
- The extension never sends pay or hours to a website. However, annotations are
  inserted into the page DOM, so the page can observe markers and derived
  conversion labels. Do not treat a page with annotations as a private display.

## Development

Requires a current Node.js LTS or newer.

```powershell
cd C:\Projects\howmuchisit
npm ci
npx playwright install chromium
npm run check
```

`npm test` covers parsing, settings validation, and conversions.
`npm run test:browser` uses an actual Chromium extension context to check popup
settings, tooltip interaction, live DOM updates, and persistence.
`npm run format:check` checks source formatting.

Load `extension` directly after making changes; reload the extension and the
test tab when modifying its scripts. Do not commit real pay information or
browser profiles.
