"use strict";

// The window's language. English is always the default; only the user's choice, stored in
// localStorage, changes it (the system language is never looked at). Texts come from the main
// process (src/i18n/*.js) over IPC; when that fails, the window uses the English texts of
// src/i18n/en.js, loaded as a script before this one. Static texts carry `data-i18n` (text), `data-i18n-aria-label`
// and `data-i18n-title` attributes. The page stays hidden (`i18n-pending` on <html>) until the
// texts are in, so no English text is painted before a Polish start.
(() => {
  const STORAGE_KEY = "printer-doctor:lang";
  const LANGUAGES = ["en", "pl"];
  const DEFAULT_LANGUAGE = "en";
  const ENGLISH = window.PrinterDoctorEnglish ?? {};
  const state = { lang: DEFAULT_LANGUAGE, dict: ENGLISH };

  const normalize = (lang) => (LANGUAGES.includes(lang) ? lang : DEFAULT_LANGUAGE);

  function storedLanguage() {
    try {
      return normalize(localStorage.getItem(STORAGE_KEY));
    } catch {
      return DEFAULT_LANGUAGE;
    }
  }

  function lookup(key, count) {
    if (typeof count === "number" && `${key}.other` in state.dict) {
      const form = new Intl.PluralRules(state.lang).select(count);
      return state.dict[`${key}.${form}`] ?? state.dict[`${key}.other`];
    }
    return state.dict[key] ?? key;
  }

  /** The text of `key` with `{name}` parameters filled in; `params.count` picks the plural form. */
  function t(key, params = {}) {
    return lookup(key, params.count).replace(/\{(\w+)\}/g, (match, name) =>
      Object.hasOwn(params, name) ? String(params[name]) : match,
    );
  }

  function applyStatic() {
    for (const node of document.querySelectorAll("[data-i18n]")) {
      node.textContent = t(node.dataset.i18n);
    }
    for (const node of document.querySelectorAll("[data-i18n-aria-label]")) {
      node.setAttribute("aria-label", t(node.dataset.i18nAriaLabel));
    }
    for (const node of document.querySelectorAll("[data-i18n-title]")) {
      node.title = t(node.dataset.i18nTitle);
    }
    for (const node of document.querySelectorAll(".language-option")) {
      node.setAttribute("aria-pressed", String(node.dataset.lang === state.lang));
    }
    document.documentElement.lang = state.lang;
  }

  /**
   * Loads the texts of `lang`, tells the main process (menu, dialogs) and announces `i18n:change`.
   * If the texts cannot be loaded, the window goes on in built-in English instead of failing.
   */
  async function load(lang) {
    try {
      const [dict] = await Promise.all([window.app.dictionary(lang), window.app.setLanguage(lang)]);
      state.lang = lang;
      state.dict = dict;
    } catch (error) {
      console.warn(`Could not load the "${lang}" texts, using English:`, error);
      state.lang = DEFAULT_LANGUAGE;
      state.dict = ENGLISH;
      window.app.setLanguage(DEFAULT_LANGUAGE).catch(() => {});
    }
    applyStatic();
    document.dispatchEvent(new CustomEvent("i18n:change", { detail: { lang } }));
  }

  /** The stored language, applied before anything else is shown. */
  async function init() {
    try {
      await load(storedLanguage());
    } finally {
      document.documentElement.classList.remove("i18n-pending");
    }
  }

  /** Switches to `lang` (anything unknown is English) and remembers the choice. */
  async function setLanguage(lang) {
    const next = normalize(lang);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Without storage the choice lasts until the app quits.
    }
    await load(next);
  }

  window.I18n = {
    t,
    init,
    setLanguage,
    get lang() {
      return state.lang;
    },
  };
})();
