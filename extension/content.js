/* global HowMuchIsItCore, chrome */
(() => {
  "use strict";

  const core = HowMuchIsItCore;
  const markerAttribute = "data-howmuchisit";
  const excludedTags = new Set([
    "SCRIPT",
    "STYLE",
    "NOSCRIPT",
    "TEXTAREA",
    "INPUT",
    "SELECT",
    "OPTION",
    "PRE",
    "CODE",
    "SVG",
    "MATH",
    "IFRAME",
    "TEMPLATE",
  ]);
  const markers = new Set();
  const pending = new Set();
  let settings = null;
  let timer = null;
  let tooltipHost = null;
  let tooltip = null;
  let activeMarker = null;

  function hideTooltip() {
    if (tooltipHost) tooltipHost.hidden = true;
    activeMarker = null;
  }

  function showTooltip(marker, text) {
    if (!tooltipHost) {
      tooltipHost = document.createElement("span");
      tooltipHost.setAttribute(markerAttribute, "tooltip");
      tooltipHost.style.cssText =
        "all: initial !important; position: fixed !important; z-index: 2147483647 !important; pointer-events: none !important;";
      const shadow = tooltipHost.attachShadow({ mode: "closed" });
      const style = document.createElement("style");
      style.textContent =
        ":host([hidden]) { display: none !important; }" +
        "div { box-sizing: border-box; max-width: min(320px, calc(100vw - 16px)); padding: 10px 12px; border: 1px solid #c1d0c4; border-radius: 8px; background: #172f2b; color: #fff; box-shadow: 0 4px 16px #0003; font: 13px/1.5 system-ui, sans-serif; white-space: pre-line; overflow-wrap: anywhere; }";
      tooltip = document.createElement("div");
      tooltip.setAttribute("role", "tooltip");
      shadow.append(style, tooltip);
    }
    if (!tooltipHost.isConnected) document.documentElement.append(tooltipHost);
    tooltip.textContent = text;
    tooltipHost.hidden = false;
    activeMarker = marker;
    tooltipHost.style.setProperty("left", "0px", "important");
    tooltipHost.style.setProperty("top", "0px", "important");
    const anchor = marker.getBoundingClientRect();
    const box = tooltipHost.getBoundingClientRect();
    const left = Math.max(8, Math.min(anchor.left, innerWidth - box.width - 8));
    const top =
      anchor.bottom + box.height + 8 <= innerHeight
        ? anchor.bottom + 6
        : Math.max(8, anchor.top - box.height - 6);
    tooltipHost.style.setProperty("left", `${left}px`, "important");
    tooltipHost.style.setProperty("top", `${top}px`, "important");
  }

  function makeMarker(price) {
    let text;
    try {
      text = core.tooltipText(price.amount, settings, navigator.language);
    } catch (error) {
      console.warn("howmuchisit: price conversion skipped.", error.message);
      return null;
    }
    const marker = document.createElement("span");
    marker.setAttribute(markerAttribute, "price");
    marker.textContent = "*";
    marker.tabIndex = 0;
    marker.setAttribute("role", "note");
    marker.setAttribute("aria-label", text);
    marker.style.cssText =
      "all: unset !important; display: inline !important; color: inherit !important; font: inherit !important; vertical-align: baseline !important; cursor: help !important; padding: 0 0.08em !important;";
    marker.addEventListener("mouseenter", () => showTooltip(marker, text));
    marker.addEventListener("mouseleave", hideTooltip);
    marker.addEventListener("focus", () => {
      marker.style.setProperty(
        "outline",
        "2px solid currentColor",
        "important",
      );
      showTooltip(marker, text);
    });
    marker.addEventListener("blur", () => {
      marker.style.setProperty("outline", "none", "important");
      hideTooltip();
    });
    marker.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      showTooltip(marker, text);
    });
    marker.addEventListener("keydown", (event) => {
      if (event.key === "Escape") hideTooltip();
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        event.stopPropagation();
        showTooltip(marker, text);
      }
    });
    markers.add(marker);
    return marker;
  }

  function isExcluded(element) {
    return (
      excludedTags.has(element.tagName) ||
      element.hasAttribute(markerAttribute) ||
      element.isContentEditable ||
      element.hidden ||
      element.getAttribute("role") === "textbox"
    );
  }

  function isBlock(element) {
    return ![
      "inline",
      "contents",
      "inline-block",
      "inline-flex",
      "inline-grid",
    ].includes(getComputedStyle(element).display);
  }

  function scan(root) {
    for (
      let ancestor = root.parentElement;
      ancestor;
      ancestor = ancestor.parentElement
    ) {
      const style = getComputedStyle(ancestor);
      if (
        isExcluded(ancestor) ||
        style.display === "none" ||
        style.visibility === "hidden"
      ) {
        return;
      }
    }
    const runs = [];
    let run = [];
    function flush() {
      if (run.length) runs.push(run);
      run = [];
    }
    function visit(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (node.data) run.push(node);
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      if (isExcluded(node)) {
        flush();
        return;
      }
      const style = getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden") {
        flush();
        return;
      }
      const boundary = node.tagName === "BR" || isBlock(node);
      if (boundary) flush();
      for (const child of node.childNodes) visit(child);
      if (boundary) flush();
    }
    visit(root);
    flush();

    for (const nodes of runs) {
      const text = nodes.map((node) => node.data).join("");
      const prices = core.findPrices(
        text,
        settings.currency,
        navigator.language,
      );
      for (const price of prices.reverse()) {
        let offset = 0;
        for (const node of nodes) {
          const end = offset + node.length;
          if (price.end > offset && price.end <= end) {
            const marker = makeMarker(price);
            if (marker) {
              const remainder = node.splitText(price.end - offset);
              remainder.before(marker);
            }
            break;
          }
          offset = end;
        }
      }
    }
  }

  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (
        record.type === "childList" &&
        [...record.addedNodes, ...record.removedNodes].every(
          (node) =>
            node.nodeType === Node.ELEMENT_NODE &&
            node.hasAttribute(markerAttribute),
        )
      ) {
        continue;
      }
      const target =
        record.target.nodeType === Node.ELEMENT_NODE
          ? record.target
          : record.target.parentElement;
      if (!target || target.closest(`[${markerAttribute}]`)) continue;
      let root = target;
      while (root.parentElement && !isBlock(root)) root = root.parentElement;
      queue(root);
    }
  });

  function observe() {
    observer.observe(document.documentElement, {
      childList: true,
      characterData: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["hidden", "class", "style", "contenteditable", "role"],
    });
  }

  function update() {
    timer = null;
    observer.disconnect();
    hideTooltip();
    const roots = [...pending].filter(
      (root, index, all) =>
        root.isConnected &&
        !all.some(
          (other, otherIndex) => otherIndex !== index && other.contains(root),
        ),
    );
    pending.clear();
    try {
      for (const marker of markers) {
        if (
          !marker.isConnected ||
          roots.some((root) => root.contains(marker))
        ) {
          marker.remove();
          markers.delete(marker);
        }
      }
      if (settings?.enabled) {
        for (const root of roots) {
          if (
            !root.closest(
              '[contenteditable]:not([contenteditable="false"]), [role="textbox"]',
            )
          ) {
            scan(root);
          }
        }
      }
    } catch (error) {
      console.error("howmuchisit: could not annotate prices.", error);
    } finally {
      observe();
    }
  }

  function queue(root) {
    pending.add(root);
    if (timer === null) timer = setTimeout(update, 100);
  }

  function applySettings(value) {
    try {
      settings = value ? core.validateSettings(value) : null;
    } catch (error) {
      settings = null;
      console.error("howmuchisit: invalid saved settings.", error);
    }
    queue(document.body ?? document.documentElement);
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hideTooltip();
  });
  window.addEventListener("scroll", hideTooltip, true);
  window.addEventListener("resize", hideTooltip);
  document.addEventListener("visibilitychange", hideTooltip);
  document.addEventListener("focusin", (event) => {
    if (activeMarker && event.target !== activeMarker) hideTooltip();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settings)
      applySettings(changes.settings.newValue);
  });
  observe();
  chrome.storage.local
    .get("settings")
    .then(({ settings: value }) => applySettings(value))
    .catch((error) => {
      console.error("howmuchisit: could not load settings.", error);
    });
})();
