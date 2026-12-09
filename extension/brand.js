(() => {
  "use strict";

  function createIcon(document) {
    const namespace = "http://www.w3.org/2000/svg";
    const icon = document.createElementNS(namespace, "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("aria-hidden", "true");
    icon.setAttribute("focusable", "false");
    icon.style.cssText =
      "display: block; width: 100%; height: 100%; pointer-events: none;";
    const coin = document.createElementNS(namespace, "circle");
    for (const [name, value] of Object.entries({
      cx: "12",
      cy: "12",
      r: "9.5",
      fill: "#1d5b49",
      stroke: "#d7a773",
      "stroke-width": "1.8",
    })) {
      coin.setAttribute(name, value);
    }
    const hands = document.createElementNS(namespace, "path");
    for (const [name, value] of Object.entries({
      d: "M12 6.5V12l3.5 2.25",
      fill: "none",
      stroke: "#fff",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    })) {
      hands.setAttribute(name, value);
    }
    icon.append(coin, hands);
    return icon;
  }

  globalThis.HowMuchIsItBrand = Object.freeze({ createIcon });
})();
