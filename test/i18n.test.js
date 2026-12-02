// Titles carry local times; pin the zone the fixtures were recorded in.
process.env.TZ = "Europe/Warsaw";

const en = require("../src/i18n/en");
const pl = require("../src/i18n/pl");
const { translate, dictionary, normalizeLanguage } = require("../src/i18n");
const { diagnose } = require("../src/diagnosis/diagnose");
const { describeReason } = require("../src/diagnosis/reasons");
const { pickVerdict } = require("../src/diagnosis/verdict");
const { load } = require("./helpers/load-snapshot");

const NOW = new Date("2026-11-24T00:00:00+01:00");
const LATER = new Date("2026-12-05T00:00:00+01:00");

// En and em dashes, written as code points so the file itself has none, and three dots instead of "…".
const DASHES_OR_DOTS = new RegExp(`[${String.fromCodePoint(0x2013, 0x2014)}]|\\.\\.\\.`);

describe("dictionaries", () => {
  it("every English key has a Polish text and the other way round", () => {
    expect(Object.keys(pl).sort()).toEqual(Object.keys(en).sort());
  });

  it("have no empty texts, no em or en dashes and no three dots", () => {
    for (const dict of [en, pl]) {
      for (const [key, text] of Object.entries(dict)) {
        expect(typeof text, key).toBe("string");
        expect(text.length, key).toBeGreaterThan(0);
        expect(text, key).not.toMatch(DASHES_OR_DOTS);
      }
    }
  });
});

describe("translate", () => {
  it("fills in the parameters", () => {
    expect(translate("en", "home.checked", { date: "2026-12-02 10:00" })).toBe("Checked 2026-12-02 10:00");
    expect(translate("pl", "home.checked", { date: "2026-12-02 10:00" })).toBe("Sprawdzono 2026-12-02 10:00");
  });

  it("uses English for an unknown language, then the key itself", () => {
    expect(translate("de", "home.refresh")).toBe("Refresh");
    expect(translate("pl", "no.such.key")).toBe("no.such.key");
  });

  it("picks the Polish plural form for the count", () => {
    expect(translate("pl", "check.jobs.held.title", { count: 1 })).toBe("1 zadanie jest wstrzymane");
    expect(translate("pl", "check.jobs.held.title", { count: 3 })).toBe("3 zadania są wstrzymane");
    expect(translate("pl", "check.jobs.held.title", { count: 5 })).toBe("5 zadań jest wstrzymanych");
    expect(translate("en", "check.jobs.held.title", { count: 1 })).toBe("1 job is held");
    expect(translate("en", "check.jobs.held.title", { count: 2 })).toBe("2 jobs are held");
  });

  it("normalizes anything but en and pl to English", () => {
    expect(normalizeLanguage("pl")).toBe("pl");
    expect(normalizeLanguage("en")).toBe("en");
    expect(normalizeLanguage("pl_PL")).toBe("en");
    expect(normalizeLanguage(undefined)).toBe("en");
  });

  it("gives the renderer a full dictionary with English filling the gaps", () => {
    expect(dictionary("pl")["home.refresh"]).toBe("Odśwież");
    expect(Object.keys(dictionary("pl")).sort()).toEqual(Object.keys(en).sort());
    expect(dictionary("xx")).toEqual(en);
  });
});

describe("Polish wording", () => {
  it.each([
    ["check.usb.missing.recommendation", "Sprawdź kabel i to, czy drukarka jest włączona"],
    ["check.queue.rejecting.recommendation", "Włącz z powrotem przyjmowanie zadań przez kolejkę"],
    ["check.log.title", "W logu CUPS są nowe błędy"],
    ["check.log.ok", "Brak nowych błędów w logu CUPS"],
    ["check.jobs.ok", "Brak wstrzymanych i utkniętych zadań"],
    ["testPage.notPrinter", "Ostatnia diagnoza nie znalazła drukarki o tej kolejce."],
    ["menu.redo", "Powtórz"],
    ["usb.notSeen", "Nie wykryto przez USB"],
  ])("%s reads %s", (key, text) => {
    expect(translate("pl", key)).toBe(text);
  });

  it("words the checks summary with Polish plural forms", () => {
    const summary = (problems, passed) =>
      `${translate("pl", "view.checks.label")} ${translate("pl", "view.checks.problems", { count: problems })}, ${translate("pl", "view.checks.passed", { count: passed })}`;
    expect(summary(0, 5)).toBe("Sprawdzenia: 0 problemów, 5 zaliczone");
    expect(summary(1, 5)).toBe("Sprawdzenia: 1 problem, 5 zaliczone");
    expect(summary(3, 1)).toBe("Sprawdzenia: 3 problemy, 1 zaliczone");
    expect(summary(5, 2)).toBe("Sprawdzenia: 5 problemów, 2 zaliczone");
  });

  it("uses one word for stuck jobs", () => {
    const texts = Object.values(pl).join("\n");
    expect(texts).not.toMatch(/zablokowan|zawieszon|świeże|świeżych/);
  });
});

describe("diagnosis in Polish", () => {
  it("says the toner is empty in Polish, with 7 Polish steps", () => {
    const { verdict } = diagnose(load("toner-empty"), NOW, "pl");
    expect(verdict.text).toBe("Toner jest pusty");
    expect(verdict.recommendation).toBe("Wymień kasetę z tonerem.");
    expect(verdict.steps).toHaveLength(7);
    expect(verdict.steps[5]).toBe("Wydrukuj stronę testową, żeby drukarka zgłosiła nowy stan.");
  });

  it("describes reasons in Polish, unknown ones too", () => {
    expect(describeReason("com.brother.generic-warning", "pl").recommendation).toBe("Sprawdź kontrolki na drukarce.");
    expect(describeReason("foo-bar", "pl").title).toBe("Nieznany powód: foo-bar");
  });

  it("says a stopped queue and a ready printer in Polish", () => {
    const stopped = diagnose(load("queue-stopped"), NOW, "pl");
    expect(stopped.devices[0].findings.map((finding) => finding.title)).toContain("Kolejka jest zatrzymana");
    expect(pickVerdict([], "pl").text).toBe("Gotowa do druku");
    expect(diagnose(load("no-printers"), NOW, "pl").verdict.text).toBe("Nie skonfigurowano żadnej drukarki");
  });

  it("dates a stale printer status in Polish", () => {
    const printer = diagnose(load("toner-empty"), LATER, "pl").devices.find((device) => device.kind === "printer");
    const stale = printer.findings.find((finding) => finding.check === "stale-status");
    expect(stale.title).toBe("Ostatni stan drukarki z 2026-11-23 22:10");
  });

  it.each(["toner-empty", "queue-stopped", "held-job", "unplugged"])(
    "keeps raw printer codes and commands untouched in %s",
    (scenario) => {
      const raw = (result) =>
        result.devices.flatMap((device) =>
          (device.findings ?? []).map((finding) => ({ code: finding.code, command: finding.command })),
        );
      const english = raw(diagnose(load(scenario), LATER, "en"));
      const polish = raw(diagnose(load(scenario), LATER, "pl"));
      expect(polish).toEqual(english);
      expect(english.some((item) => item.code || item.command)).toBe(true);
    },
  );
});
