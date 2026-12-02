"use strict";

// The tab strip in the top bar: Overview first, then one tab per device. Tabs that do not fit go
// behind a "»" button; the active tab is always visible. The strip never scrolls.
(() => {
  const state = { container: null, tabs: [], activeId: null, strip: null, more: null, menu: null, items: new Map() };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) {
      node.textContent = text;
    }
    return node;
  }

  function tabLink(tab, activeId, role) {
    const link = el("a", role === "menuitem" ? "tabs-menu-item" : "tab");
    link.href = tab.href;
    link.setAttribute("role", role);
    link.title = tab.label;
    const dot = el("span", `tab-dot tab-dot-${tab.status}`);
    dot.setAttribute("aria-hidden", "true");
    link.append(dot);
    if (tab.kind) {
      link.append(window.Icons.createDeviceIcon(tab.kind));
    }
    link.append(el("span", "tab-label", tab.label));
    if (role === "tab") {
      link.dataset.id = tab.id;
      link.setAttribute("aria-selected", String(tab.id === activeId));
    }
    return link;
  }

  function closeMenu() {
    if (!state.menu) {
      return;
    }
    state.menu.hidden = true;
    state.more.setAttribute("aria-expanded", "false");
  }

  function toggleMenu() {
    const open = state.menu.hidden;
    state.menu.hidden = !open;
    state.more.setAttribute("aria-expanded", String(open));
  }

  /** Ids shown when `count` tabs fit: the first ones, with the active tab in the last slot. */
  function shownIds(count) {
    const ids = state.tabs.slice(0, count).map((tab) => tab.id);
    if (state.activeId !== null && !ids.includes(state.activeId) && state.tabs.some((t) => t.id === state.activeId)) {
      ids[count - 1] = state.activeId;
    }
    return ids;
  }

  function apply(count) {
    const shown = shownIds(count);
    const hidden = state.tabs.filter((tab) => !shown.includes(tab.id));
    state.strip.replaceChildren(...shown.map((id) => state.items.get(id)));
    for (const tab of hidden) {
      state.strip.append(state.items.get(tab.id));
    }
    for (const tab of state.tabs) {
      state.items.get(tab.id).hidden = !shown.includes(tab.id);
    }
    state.more.hidden = hidden.length === 0;
    state.menu.replaceChildren(...hidden.map((tab) => tabLink(tab, state.activeId, "menuitem")));
    if (hidden.length === 0) {
      closeMenu();
    }
  }

  function fits() {
    return state.strip.scrollWidth <= state.strip.clientWidth;
  }

  /** Shows as many tabs as fit, at their minimum width. */
  function layout() {
    if (!state.container || state.tabs.length === 0) {
      return;
    }
    apply(state.tabs.length);
    let count = state.tabs.length;
    while (count > 1 && !fits()) {
      count -= 1;
      apply(count);
    }
  }

  function render(container, tabs, activeId) {
    if (state.container !== container) {
      state.container = container;
      state.strip = el("div", "tabs-strip");
      state.strip.setAttribute("role", "tablist");
      state.more = el("button", "tabs-more", "»");
      state.more.type = "button";
      state.more.hidden = true;
      state.more.setAttribute("aria-haspopup", "menu");
      state.more.setAttribute("aria-expanded", "false");
      state.more.addEventListener("click", toggleMenu);
      state.menu = el("div", "tabs-menu");
      state.menu.setAttribute("role", "menu");
      state.menu.hidden = true;
      container.replaceChildren(state.strip, state.more, state.menu);
      document.addEventListener("click", (event) => {
        if (!container.contains(event.target) || event.target.closest(".tabs-menu-item")) {
          closeMenu();
        }
      });
      document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          closeMenu();
        }
      });
      window.addEventListener("resize", layout);
    }
    state.more.setAttribute("aria-label", window.I18n.t("tabs.more"));
    state.tabs = tabs;
    state.activeId = activeId;
    state.items = new Map(tabs.map((tab) => [tab.id, tabLink(tab, activeId, "tab")]));
    layout();
  }

  /** Goes to the tab at `index` (0 is Overview); out of range does nothing. */
  function select(index) {
    const tab = state.tabs[index];
    if (tab) {
      location.hash = tab.href;
    }
  }

  /** Goes `delta` tabs away from the active one, wrapping around; from a page without a tab, starts at either end. */
  function step(delta) {
    const count = state.tabs.length;
    if (count === 0) {
      return;
    }
    const current = state.tabs.findIndex((tab) => tab.id === state.activeId);
    const target = current === -1 ? (delta > 0 ? 0 : count - 1) : (current + delta + count) % count;
    select(target);
  }

  window.Tabs = { render, select, step, layout };
})();
