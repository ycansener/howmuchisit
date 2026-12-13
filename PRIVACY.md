# Privacy Policy for howmuchisit

**Effective date: December 13, 2026**

This policy explains how the howmuchisit browser extension handles information.
The extension is maintained by [@ycansener](https://github.com/ycansener) and
converts prices into working time and a percentage of your monthly pay.

## Summary

Your pay, work hours, settings, and explicitly saved Smart Cart items stay in
your browser. The extension does not send them, selected text, or browsing
activity to the developer. It has no
accounts, analytics, advertising, tracking, or developer-operated backend.
It contacts a third-party service to download public exchange rates.
Conversion results are displayed within the webpage and can be read by that
page.

## Information processed on your device

### Settings

When you save settings, the extension stores your net monthly pay, pay currency,
monthly work hours, and whether conversions are enabled in `chrome.storage.local`
in your browser profile. These settings are used to calculate and display work
costs. The extension does not use browser cloud-sync storage or transmit these
settings to the developer or the exchange-rate provider.

### Page content and conversions

Select a price and right-click the selection, then choose **How much is it?**.
Only that action injects the conversion scripts into the selected frame using
temporary `activeTab` access. No extension scripts or right-click listeners are
automatically loaded into ordinary webpages.

For price calculations, the extension processes only the selected text supplied
by the browser for the command, not surrounding text or unselected form-control
values. It captures the current page URL with the conversion snapshot so a later
Smart Cart addition can be associated with the correct product. It reads
selection or focused-control geometry to position the card and remembers the
previously focused element so closing the card can restore focus. Password
inputs are excluded. Once injected, the UI and its message, resize, and Escape
key listeners remain available in that document until it is unloaded; repeated
commands reuse the same UI.

This processing happens locally. The extension does not automatically scan
pages for prices or record browsing history. Outside items you explicitly add to
Smart Cart, it does not save selected text, prices, or conversion history. It
uses your browser's language and locale locally to interpret and format amounts.

### Smart Cart

When you click **Add to cart** on a work-cost card, the extension checks the
current page URL for product-page hints and stores the product URL, selected unit
price and currency, quantity, page title, and site name when available from the
page's `og:site_name` metadata. These records are stored in `chrome.storage.local`
and used to group items, calculate totals, and provide links back to products.
Adding the same URL again updates its selected price and increases its quantity.

The extension does not send these records to the developer, Frankfurter, or
other stores, or fetch product pages to refresh prices. The site name and title
are read from the page only when adding an item. Product links omit fragments but
retain query parameters, which may contain tracking or other site-specific
information. The original page URL, including its fragment, is also retained
locally for favicon lookup. Avoid saving links containing information you do not
want retained in your browser profile.

Choosing **Open product** navigates a new browser tab to the saved URL. That
website receives a normal visit and any information in the URL under its own
privacy practices. Salary settings and cart totals are not attached to that link
by the extension. Smart Cart does not place orders or submit payment information.

Website icons in Smart Cart are requested from Chrome's built-in favicon
service using a saved product URL. This uses local browser favicon data (or a
browser-provided default icon), not a third-party icon service or an automatic
request to each saved website. The extension does not enumerate your browsing
history to display these icons.

### Results visible to websites

The floating conversion card is inserted into the webpage's document. The
website can read the displayed price, currency, working time, salary percentage,
and exchange-rate information. Although your saved pay and hours are not
directly exposed, these results may allow a website to infer information about
your pay or hourly earnings. The page can also observe the Add to cart button
and its confirmation or error toast, including the saved quantity for that product. The full cart is
displayed in the extension popup, not injected into websites. Do not treat the
floating card as a private display.

## Exchange-rate requests

The extension downloads a public USD-based exchange-rate table from
[Frankfurter](https://frankfurter.dev/) at
`https://api.frankfurter.dev/v2/rates?base=USD`.

While saved settings have conversions enabled, it checks for updates on browser
startup, when settings are saved, and through a daily browser alarm. A successful
download is cached for 24 hours; startup or saving settings can retry a failed
download. The last successful table remains available for offline use.
Individual conversions use the local cache rather than making a request for
each price.

Every user requests the same table. Requests do not include your pay, work hours,
chosen currency, selected text, price, or browsing URL. The extension explicitly
omits credentials and the HTTP referrer from these requests.

As with any internet connection, Frankfurter and its hosting or network providers
can receive your IP address and ordinary connection or HTTP metadata, such as
request time and browser-supplied headers. Their handling of that information is
governed by their own policies; the developer does not control their logging or
retention.

## Sharing and other services

The developer does not receive, sell, rent, or transfer your locally stored
settings, cart records, or processed page content. The extension does not use personal
information for advertising, profiling, creditworthiness, lending, or purposes
unrelated to its price-to-work-cost and Smart Cart functionality.

If you choose an external link, such as **Buy me a coffee**, your browser opens
that third-party website. No salary settings or conversion data are attached to
the link by the extension. Information you provide there, including any payment
information, is handled by that service under its own policies. External
websites are not loaded by the extension merely to display the link.

GitHub hosts this policy and the project's support pages. Visiting those pages
or submitting a support request is subject to GitHub's privacy practices.
Information you voluntarily include in a support request is available to its
recipients and is not automatically collected by the extension.

## Permissions

- **Storage:** saves your settings, Smart Cart items, and the public exchange-rate
  cache locally.
- **Context menus:** provides **How much is it?** when text is selected.
- **Alarms:** schedules exchange-rate refreshes.
- **Favicons:** reads browser-cached website icons for the sites saved in
  Smart Cart. This does not grant persistent access to webpages.
- **Access to `api.frankfurter.dev`:** downloads public exchange rates.
- **Active tab:** allows temporary access to the current tab's main-frame
  origin after you invoke the extension, instead of requesting persistent access
  to every website. Access is revoked when the tab closes or navigates to a
  different origin. The extension uses it for the selection conversion command,
  not to monitor or transmit browsing activity.
- **Scripting:** injects the conversion UI into the requested frame only when
  you choose the selection context-menu command. Cross-origin frames and
  browser-protected pages are not supported.

## Retention and your controls

Your settings and Smart Cart records remain locally stored until you replace or
delete them, or the browser removes the extension's data. The public exchange-rate table and its
download timestamp remain cached until replaced or removed.

- Use **Delete saved settings** in the toolbar popup to remove your saved pay,
  currency, work hours, and enabled setting. This retains Smart Cart items and
  the public rate cache.
- Use **Remove** for individual Smart Cart items or **Empty cart** in the
  Smart Cart tab, followed by confirmation, to remove all cart records. Removing cart records does not
  remove your pay settings or the public exchange-rate cache.
- Clear **Enable conversions** and save to pause conversions and prevent new
  scheduled rate downloads while disabled. A download already in progress may
  finish.
- Close an existing card with its X button or Escape. Deleting settings does not
  automatically remove a card already displayed; close it or reload the page.
- Restrict site access, disable the extension, or uninstall it through your
  browser's extension settings. Uninstalling removes its local extension storage
  through the browser. Device or browser-profile backups, if any, are outside
  the extension's control.

Local browser storage is not a secure vault. Anyone or any software with access
to your browser profile or device may be able to access it.

## Changes to this policy

Updates will be published in this file with a revised effective date. Material
changes to information handling will be reflected here when the extension's
behavior changes.

## Contact

For privacy questions, contact the maintainer through the
[howmuchisit GitHub issue tracker](https://github.com/ycansener/howmuchisit/issues).
Issues are public: do not include your salary, selected page content, payment
details, or other sensitive information.
