"use strict";

// Inline SVG pictograms (lucide, 24 px grid) built through DOM APIs. They are decorative: the text
// next to them carries the meaning, so every icon is hidden from assistive technology.
(() => {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const SHAPES = {
    "circle-alert": [
      ["circle", { cx: "12", cy: "12", r: "10" }],
      ["line", { x1: "12", x2: "12", y1: "8", y2: "12" }],
      ["line", { x1: "12", x2: "12.01", y1: "16", y2: "16" }],
    ],
    info: [
      ["circle", { cx: "12", cy: "12", r: "10" }],
      ["path", { d: "M12 16v-4" }],
      ["path", { d: "M12 8h.01" }],
    ],
    "file-text": [
      ["path", { d: "M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" }],
      ["path", { d: "M14 2v4a2 2 0 0 0 2 2h4" }],
      ["path", { d: "M10 9H8" }],
      ["path", { d: "M16 13H8" }],
      ["path", { d: "M16 17H8" }],
    ],
    image: [
      ["rect", { x: "3", y: "3", width: "18", height: "18", rx: "2", ry: "2" }],
      ["circle", { cx: "9", cy: "9", r: "2" }],
      ["path", { d: "m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" }],
    ],
    "refresh-cw": [
      ["path", { d: "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" }],
      ["path", { d: "M21 3v5h-5" }],
      ["path", { d: "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" }],
      ["path", { d: "M8 16H3v5" }],
    ],
    printer: [
      ["path", { d: "M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" }],
      ["path", { d: "M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6" }],
      ["rect", { x: "6", y: "14", width: "12", height: "8", rx: "1" }],
    ],
    scan: [
      ["path", { d: "M3 7V5a2 2 0 0 1 2-2h2" }],
      ["path", { d: "M17 3h2a2 2 0 0 1 2 2v2" }],
      ["path", { d: "M21 17v2a2 2 0 0 1-2 2h-2" }],
      ["path", { d: "M7 21H5a2 2 0 0 1-2-2v-2" }],
      ["path", { d: "M7 12h10" }],
    ],
  };
  const KIND_ICONS = { printer: "printer", scanner: "scan" };

  /** A 16 px icon named `name`, with `className` on the `<svg>`. */
  function create(name, className) {
    const svg = document.createElementNS(SVG_NS, "svg");
    const attributes = {
      class: className,
      width: "16",
      height: "16",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
    };
    for (const [attribute, value] of Object.entries(attributes)) {
      svg.setAttribute(attribute, value);
    }
    for (const [tag, shape] of SHAPES[name]) {
      const node = document.createElementNS(SVG_NS, tag);
      for (const [attribute, value] of Object.entries(shape)) {
        node.setAttribute(attribute, value);
      }
      svg.append(node);
    }
    return svg;
  }

  /** The pictogram of a device kind (`printer` or `scanner`), classes `device-icon device-icon-<kind>`. */
  function createDeviceIcon(kind) {
    return create(KIND_ICONS[kind], `device-icon device-icon-${kind}`);
  }

  window.Icons = { create, createDeviceIcon };
})();
