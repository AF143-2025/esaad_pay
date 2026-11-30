import { describe, expect, it } from "vitest";
import {
  calculateFee,
  convertMinor,
  decimalRateToScaled,
  formatMoney,
  minorToDecimalString,
  parseAmountToMinor,
  roundHalfUpDiv,
  roundHalfUpToUnit,
  smallestUsableUnit,
  type FeeRule,
} from "@/lib/money";

describe("parseAmountToMinor", () => {
  it("parses whole dinars into IQD minor units (exponent 3)", () => {
    expect(parseAmountToMinor("25000", "IQD")).toBe(25_000_000n);
    expect(parseAmountToMinor("25,000", "IQD")).toBe(25_000_000n);
    expect(parseAmountToMinor(" 1 500 ", "IQD")).toBe(1_500_000n);
  });

  it("parses Arabic-Indic digits", () => {
    expect(parseAmountToMinor("٢٥٠٠٠", "IQD")).toBe(25_000_000n);
    expect(parseAmountToMinor("١٢٫٥٠", "USD")).toBe(1250n);
  });

  it("parses USD with up to two decimals", () => {
    expect(parseAmountToMinor("1250.5", "USD")).toBe(125_050n);
    expect(parseAmountToMinor("0.01", "USD")).toBe(1n);
    expect(parseAmountToMinor("42", "USD")).toBe(4200n);
  });

  it.each([
    ["-5", "USD"],
    ["1.234", "USD"],
    ["10.5", "IQD"],
    ["1e5", "USD"],
    ["abc", "IQD"],
    ["", "USD"],
    ["12345678901234", "USD"],
    ["0x10", "USD"],
  ] as const)("rejects %s (%s)", (input, currency) => {
    expect(() => parseAmountToMinor(input, currency)).toThrow();
  });
});

describe("minorToDecimalString / formatMoney", () => {
  it("formats without floating point", () => {
    expect(minorToDecimalString(25_000_000n, "IQD")).toBe("25000");
    expect(minorToDecimalString(125_050n, "USD")).toBe("1250.50");
    expect(minorToDecimalString(-5n, "USD")).toBe("-0.05");
    expect(minorToDecimalString(1_500n, "IQD", 3)).toBe("1.500");
  });

  it("rounds IQD fils half-up to whole dinars for display", () => {
    expect(minorToDecimalString(1_499n, "IQD")).toBe("1");
    expect(minorToDecimalString(1_500n, "IQD")).toBe("2");
  });

  it("uses Western digits and the right symbol per locale", () => {
    expect(formatMoney(25_000_000n, "IQD", "en")).toBe("25,000 IQD");
    expect(formatMoney(25_000_000n, "IQD", "ar")).toBe("25,000 د.ع");
    expect(formatMoney(125_050n, "USD", "ar")).toBe("$1,250.50");
    expect(formatMoney(-125_050n, "USD")).toBe("-$1,250.50");
    expect(formatMoney(100n, "USD", "en", { signDisplay: "always" })).toBe("+$1.00");
  });

  it("handles amounts beyond Number.MAX_SAFE_INTEGER exactly", () => {
    const huge = 9_007_199_254_740_993n; // 2^53 + 1
    expect(minorToDecimalString(huge, "USD")).toBe("90071992547409.93");
  });
});

describe("rounding helpers", () => {
  it("rounds half up, symmetric for negatives", () => {
    expect(roundHalfUpDiv(5n, 2n)).toBe(3n);
    expect(roundHalfUpDiv(4n, 3n)).toBe(1n);
    expect(roundHalfUpDiv(-5n, 2n)).toBe(-3n);
    expect(roundHalfUpToUnit(1_500n, 1_000n)).toBe(2_000n);
    expect(roundHalfUpToUnit(1_499n, 1_000n)).toBe(1_000n);
  });

  it("knows the smallest usable unit", () => {
    expect(smallestUsableUnit("IQD")).toBe(1_000n);
    expect(smallestUsableUnit("USD")).toBe(1n);
  });
});

describe("calculateFee", () => {
  const rule = (r: Partial<FeeRule>): FeeRule => ({ fixedMinor: 0n, bps: 0, minMinor: 0n, maxMinor: null, ...r });

  it("adds fixed and percentage parts", () => {
    // $100.00 at 0.5% + $1.00 = $1.50
    expect(calculateFee(10_000n, rule({ fixedMinor: 100n, bps: 50 }), "USD")).toBe(150n);
  });

  it("clamps to min and max", () => {
    expect(calculateFee(100n, rule({ bps: 50, minMinor: 100n }), "USD")).toBe(100n);
    expect(calculateFee(100_000_000n, rule({ bps: 50, maxMinor: 2_000n }), "USD")).toBe(2_000n);
  });

  it("rounds IQD fees to whole dinars", () => {
    // 333,333 IQD at 0.5% = 1,666.665 IQD -> 1,667 IQD
    expect(calculateFee(333_333_000n, rule({ bps: 50 }), "IQD")).toBe(1_667_000n);
  });

  it("returns zero for non-positive amounts and rejects invalid bps", () => {
    expect(calculateFee(0n, rule({ fixedMinor: 100n }), "USD")).toBe(0n);
    expect(() => calculateFee(100n, rule({ bps: 10_001 }), "USD")).toThrow();
    expect(() => calculateFee(100n, rule({ bps: 1.5 }), "USD")).toThrow();
  });
});

describe("exchange rates", () => {
  it("scales decimal rates to 8 decimals without floats", () => {
    expect(decimalRateToScaled("1310.5")).toBe(131_050_000_000n);
    expect(() => decimalRateToScaled("0")).toThrow();
    expect(() => decimalRateToScaled("-1")).toThrow();
    expect(() => decimalRateToScaled("1.123456789")).toThrow();
  });

  it("converts minor units with an explicit rate only", () => {
    const rate = decimalRateToScaled("1310"); // IQD per USD (example value for the test only)
    expect(convertMinor(10_000n, "USD", "IQD", rate)).toBe(131_000_000n); // $100 -> 131,000 IQD
    expect(convertMinor(5n, "USD", "USD", rate)).toBe(5n);
  });
});
