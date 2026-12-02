const { describeReason } = require("../src/diagnosis/reasons");

describe("describeReason", () => {
  it("treats toner-empty-report as an error", () => {
    const reason = describeReason("toner-empty-report");
    expect(reason.severity).toBe("error");
    expect(reason.base).toBe("toner-empty");
  });

  it("keeps the vendor prefix and strips the suffix", () => {
    const reason = describeReason("com.brother.marker-supply-empty-warning");
    expect(reason.severity).toBe("error");
    expect(reason.base).toBe("com.brother.marker-supply-empty");
  });

  it("treats toner-low-report as a warning", () => {
    expect(describeReason("toner-low-report").severity).toBe("warning");
  });

  it("treats none as info", () => {
    expect(describeReason("none").severity).toBe("info");
  });

  it("falls back for unknown keywords", () => {
    const reason = describeReason("foo-bar");
    expect(reason.severity).toBe("warning");
    expect(reason.title).toBe("Unknown reason: foo-bar");
  });

  it.each(["toner-empty-report", "marker-supply-empty-error", "com.brother.marker-supply-empty-warning"])(
    "walks through replacing the toner for %s",
    (keyword) => {
      const { steps } = describeReason(keyword);
      expect(steps).toHaveLength(7);
      expect(steps[0]).toBe("Buy a new cartridge of the model printed on the old one.");
      expect(steps[5]).toBe("Print a test page so the printer reports its new status.");
    },
  );

  it("has no steps for reasons without a walkthrough", () => {
    expect(describeReason("media-jam").steps).toBeNull();
  });

  it("points at the lights for a Brother warning, many models have no display", () => {
    expect(describeReason("com.brother.generic-warning").recommendation).toBe("Check the lights on the printer.");
  });
});
