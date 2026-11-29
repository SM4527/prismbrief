import { describe, expect, it } from "vitest";
import { escapeMd, etTime, pct, pp, ppShown, usd } from "../src/render/format.ts";

describe("pct", () => {
  it("rounds half up to one decimal", () => {
    expect(pct("1.45")).toBe("1.5%");
    expect(pct("1.449")).toBe("1.4%");
    expect(pct("11.3047")).toBe("11.3%");
  });

  it("treats 1.4 and 1.40 alike and pads whole numbers", () => {
    expect(pct("1.40")).toBe(pct("1.4"));
    expect(pct("10")).toBe("10.0%");
  });
});

describe("pp", () => {
  it("signs the change", () => {
    expect(pp("0.31")).toBe("+0.3 pp");
    expect(pp("-0.31")).toBe("−0.3 pp");
  });

  it("has no sign when the change rounds to zero", () => {
    expect(pp("-0.04")).toBe("0.0 pp");
    expect(pp("0")).toBe("0.0 pp");
  });
});

describe("ppShown", () => {
  it("is the difference of the rounded values, so the line adds up", () => {
    expect(pct("7.96")).toBe("8.0%");
    expect(pct("8.84")).toBe("8.8%");
    expect(ppShown("7.96", "8.84")).toBe("+0.8 pp");
    expect(pp("0.88")).toBe("+0.9 pp");
  });

  it("is signed and handles a drop", () => {
    expect(ppShown("8.84", "7.96")).toBe("−0.8 pp");
    expect(ppShown("5.01", "5.04")).toBe("0.0 pp");
  });
});

describe("usd", () => {
  it("groups thousands without float maths", () => {
    expect(usd("180000")).toBe("$180,000");
    expect(usd("1234567.5")).toBe("$1,234,567.5");
    expect(usd("999")).toBe("$999");
  });
});

describe("etTime", () => {
  it("converts to America/New_York, winter and summer", () => {
    expect(etTime("2026-11-28T01:02:40.000Z")).toBe("2026-11-27 20:02 ET");
    expect(etTime("2026-07-01T16:00:00-04:00")).toBe("2026-07-01 16:00 ET");
  });

  it("returns text that is not a timestamp as is", () => {
    expect(etTime("unknown")).toBe("unknown");
  });
});

describe("escapeMd", () => {
  it("escapes Markdown-significant characters", () => {
    expect(escapeMd("A|B *Holdings* [Co] `x` <b> a_b")).toBe("A\\|B \\*Holdings\\* \\[Co\\] \\`x\\` \\<b\\> a\\_b");
  });
});
