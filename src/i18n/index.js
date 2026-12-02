const en = require("./en");
const pl = require("./pl");

const DICTIONARIES = { en, pl };
const DEFAULT_LANGUAGE = "en";

/** `en` or `pl`; anything else, the system language included, is English. */
function normalizeLanguage(lang) {
  return Object.hasOwn(DICTIONARIES, lang) ? lang : DEFAULT_LANGUAGE;
}

/** The whole dictionary of a language, English filling any gap. */
function dictionary(lang) {
  return { ...en, ...DICTIONARIES[normalizeLanguage(lang)] };
}

function lookup(lang, key, count) {
  const dict = DICTIONARIES[normalizeLanguage(lang)];
  if (typeof count === "number" && Object.hasOwn(en, `${key}.other`)) {
    const form = `${key}.${new Intl.PluralRules(normalizeLanguage(lang)).select(count)}`;
    return dict[form] ?? dict[`${key}.other`] ?? en[form] ?? en[`${key}.other`];
  }
  return dict[key] ?? en[key] ?? key;
}

/**
 * The text of `key` in `lang` with `{name}` parameters filled in. Falls back to English, then to the
 * key itself. A numeric `params.count` picks the plural form (`key.one`, `key.few`, ...).
 */
function translate(lang, key, params = {}) {
  const text = lookup(lang, key, params.count);
  return text.replace(/\{(\w+)\}/g, (match, name) => (Object.hasOwn(params, name) ? String(params[name]) : match));
}

/** `translate` bound to one language. */
function translator(lang) {
  return (key, params) => translate(lang, key, params);
}

module.exports = { DEFAULT_LANGUAGE, dictionary, normalizeLanguage, translate, translator };
