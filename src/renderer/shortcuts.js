"use strict";

// Keyboard shortcuts of the window: tab switching and the `?` cheat sheet. Settings (⌘,) is an
// accelerator of the application menu (src/features/menu.feature.js). The cheat sheet is built from
// SHORTCUTS, the single place where shortcuts live (labels are i18n keys), so it lists every shortcut.
(() => {
  const SHORTCUTS = [
    { label: "shortcuts.settings", keys: ["⌘", ","] },
    { label: "shortcuts.selectTab", keys: ["⌘", "1-9"] },
    { label: "shortcuts.nextTab", keys: ["⌃", "⇥"] },
    { label: "shortcuts.previousTab", keys: ["⌃", "⇧", "⇥"] },
    { label: "shortcuts.cheatSheet", keys: ["?"] },
    { label: "shortcuts.close", keys: ["Esc"] },
  ];

  const dialog = document.querySelector("dialog.shortcuts");
  let opener = null;

  function buildList() {
    const items = SHORTCUTS.map(({ label, keys }) => {
      const item = document.createElement("li");
      item.className = "shortcut";
      const name = document.createElement("span");
      name.textContent = window.I18n.t(label);
      item.append(name, ...keys.map((key) => Object.assign(document.createElement("kbd"), { textContent: key })));
      return item;
    });
    dialog.querySelector(".shortcuts-list").replaceChildren(...items);
  }

  const isTextField = (element) =>
    element instanceof HTMLElement && (element.isContentEditable || element.matches("input, textarea, select"));

  /** The tab shortcut for a key event: a number to select, or a step, or null. */
  function tabAction(event) {
    if (event.key === "Tab" && event.ctrlKey && !event.metaKey && !event.altKey) {
      return { step: event.shiftKey ? -1 : 1 };
    }
    if (event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && /^[1-9]$/.test(event.key)) {
      return { select: Number(event.key) - 1 };
    }
    return null;
  }

  document.addEventListener("keydown", (event) => {
    if (dialog.open) {
      // Modal: nothing happens behind the cheat sheet (Esc is handled by the dialog itself).
      if (tabAction(event)) {
        event.preventDefault();
      }
      return;
    }
    const action = tabAction(event);
    if (action) {
      event.preventDefault();
      if (action.step) {
        window.Tabs.step(action.step);
      } else {
        window.Tabs.select(action.select);
      }
      return;
    }
    if (
      event.key === "?" &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !isTextField(document.activeElement)
    ) {
      event.preventDefault();
      opener = document.activeElement;
      dialog.showModal();
    }
  });

  // The menu's ⌘, changes the route from the main process; the cheat sheet must not stay open over it.
  window.addEventListener("hashchange", () => {
    if (dialog.open) {
      dialog.close();
    }
  });

  dialog.addEventListener("close", () => {
    // Focus goes back explicitly, so it never depends on the browser's choice.
    if (opener instanceof HTMLElement && opener.isConnected) {
      opener.focus();
    }
    opener = null;
  });

  buildList();
  document.addEventListener("i18n:change", buildList);
})();
