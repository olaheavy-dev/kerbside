import { describe, expect, it } from "vitest";
import type { MotDefect, MotTestRecord, VehicleAuditResponse } from "./auditClient";
import { beforeNextMot, pricePoints } from "./buyingPoints";

const TODAY = "2026-12-25";
const item = (text: string, severity: string, extra = {}): MotDefect => ({
  text,
  severity,
  zone: "general",
  ...extra,
});
const mot = (
  completedDate: string,
  defects: MotDefect[],
  result = "PASSED",
  expiryDate: string | null = null,
): MotTestRecord => ({
  testNumber: `${completedDate}-${result}`,
  completedDate,
  result,
  odometerMiles: 1,
  defects,
  expiryDate,
  odometerUnit: "mi",
  odometerAvailable: true,
  completedAtUtc: null,
});
const car = (
  motHistory: MotTestRecord[],
  vehicle: Partial<VehicleAuditResponse["vehicle"]> = {},
  motHistoryRead = true,
) =>
  ({
    vehicle: { motStatus: "Valid", taxStatus: "Taxed", motExpiryDate: null, ...vehicle },
    motHistory,
    motHistoryRead,
  }) as unknown as VehicleAuditResponse;

const OLD = mot("2025-03-12", [item("Tyre worn (5.2.3 (e))", "ADVISORY")]);
const LATEST = mot(
  "2026-03-14",
  [
    item("Oil leak", "MINOR"),
    item("Tyre worn.", "ADVISORY"),
    item("Brake pipe corroded", "MAJOR"),
    item("Lamp aim", "PRS"),
    item("Undertray fitted", "ADVISORY", { note: "PartNotSeen" }),
  ],
  "FAILED",
);

describe("pricePoints", () => {
  it("names each open fault with its grade and test dates, most serious first", () => {
    expect(pricePoints(car([OLD, LATEST])).map(({ text, recorded }) => [text, recorded])).toEqual([
      ["Brake pipe corroded", "Major. Recorded at the MOT on 14 March 2026."],
      ["Oil leak", "Minor. Recorded at the MOT on 14 March 2026."],
      ["Tyre worn.", "Advisory. Recorded at the MOT on 14 March 2026, and on 12 March 2025."],
    ]);
  });

  it("puts dangerous before major, and lists several earlier dates in plain words", () => {
    const again = ["2023-03-01", "2024-03-01", "2025-03-01"].map((day) =>
      mot(day, [item("Tyre worn", "ADVISORY")]),
    );
    const latest = mot("2026-03-14", [
      item("Tyre worn", "ADVISORY"),
      item("Brake pipe corroded", "MAJOR"),
      item("Brake pipe leaking", "DANGEROUS"),
    ]);
    const points = pricePoints(car([...again, latest]));
    expect(points.map(({ text }) => text)).toEqual([
      "Brake pipe leaking",
      "Brake pipe corroded",
      "Tyre worn",
    ]);
    expect(points[2]?.recorded).toBe(
      "Advisory. Recorded at the MOT on 14 March 2026, and on 1 March 2025, 1 March 2024 and 1 March 2023.",
    );
  });

  it.each([
    ["no tests", []],
    ["a clean latest test", [OLD, mot("2026-03-14", [])]],
    ["only faults fixed during the test", [mot("2026-03-14", [item("Lamp aim", "PRS")])]],
  ])("has none for %s", (_, history) => {
    expect(pricePoints(car(history))).toEqual([]);
  });
});

describe("beforeNextMot", () => {
  it("lists minor faults and advisories, and any fault that came back", () => {
    expect(beforeNextMot(car([OLD, LATEST]), TODAY).faults.map(({ text }) => text)).toEqual([
      "Oil leak",
      "Tyre worn.",
    ]);
    const cameBack = mot("2025-03-12", [item("Brake pipe corroded", "ADVISORY")]);
    expect(beforeNextMot(car([cameBack, LATEST]), TODAY).faults.map(({ text }) => text)).toEqual([
      "Oil leak",
      "Tyre worn.",
      "Brake pipe corroded",
    ]);
  });

  const pass = (expiry: string) => mot("2026-03-14", [], "PASSED", expiry);
  it.each([
    [
      "the later date when DVLA and DVSA differ",
      car([pass("2027-03-13")], { motExpiryDate: "2027-03-20" }),
      "The next MOT is due by 20 March 2027.",
    ],
    [
      "DVSA's date when DVLA has no status",
      car([pass("2027-03-13")], { motStatus: "No details held by DVLA" }),
      "The next MOT is due by 13 March 2027.",
    ],
    ["an MOT that ran out", car([pass("2026-12-24")]), "The MOT ran out on 24 December 2026."],
    [
      "an MOT that DVLA calls not valid",
      car([], { motStatus: "Not valid" }),
      "The MOT is not valid.",
    ],
    [
      "a pass that DVLA does not know about",
      car([pass("2027-03-13")], { motStatus: "Not valid" }),
      "DVSA has a pass that lasts until 13 March 2027, but DVLA says the MOT is not valid.",
    ],
    [
      "a fail, when DVLA has a date from a test that we may not have read",
      car([mot("2026-12-20", [], "FAILED")], { motExpiryDate: "2027-01-10" }),
      "The latest MOT we could read was a fail. DVLA says that an MOT is valid until 10 January 2027.",
    ],
    [
      "DVLA's date has passed and the latest result is not known",
      car([mot("2026-12-20", [], "UNKNOWN", "2027-12-19")], { motExpiryDate: "2026-12-22" }),
      "The records do not say when the next MOT is due.",
    ],
    [
      "a car with no MOT date",
      car([], { motStatus: "No details held by DVLA" }),
      "The records do not say when the next MOT is due.",
    ],
  ])("says when it is due: %s", (_, audit, due) => {
    expect(beforeNextMot(audit, TODAY).due).toBe(due);
  });

  it("knows when the date is for a first MOT", () => {
    const month = { monthOfFirstRegistration: "2025-06", typeApproval: "M1" };
    expect(beforeNextMot(car([], month), TODAY).isFirst).toBe(true);
    expect(beforeNextMot(car([], { ...month, motStatus: "Not valid" }), TODAY)).toMatchObject({
      isFirst: false,
      due: "The MOT is not valid.",
    });
  });

  describe("a car that is too new for an MOT", () => {
    const NOT_KNOWN = "The records do not say when the next MOT is due.";
    const newCar = {
      motStatus: "No details held by DVLA",
      monthOfFirstRegistration: "2025-06",
      typeApproval: "M1",
    };
    const due = (vehicle = {}, tests: MotTestRecord[] = [], isRead = true) =>
      beforeNextMot(car(tests, { ...newCar, ...vehicle }, isRead), TODAY).due;

    it("works out the month of the first MOT, and says so", () => {
      expect(due()).toBe(
        "The first MOT is due in June 2028 in England, Scotland and Wales. We worked this out from the month the car was first registered. A taxi needs one sooner, and Northern Ireland has a different rule.",
      );
      expect(due({ monthOfFirstRegistration: "2023-12" })).toContain("due in December 2026 in");
    });

    it.each([
      ["the month has passed", { monthOfFirstRegistration: "2023-11" }],
      ["there is no month", { monthOfFirstRegistration: null }],
      ["the month is not a real one", { monthOfFirstRegistration: "2025-13" }],
      ["it is a van", { typeApproval: "N1" }],
      ["the type is not known", { typeApproval: null }],
    ])("gives no date when %s", (_, vehicle) => {
      expect(due(vehicle)).toBe(NOT_KNOWN);
    });

    it("gives no date when a test is on record, or the history could not be read", () => {
      expect(due({}, [mot("2026-06-01", [], "UNKNOWN")])).toBe(NOT_KNOWN);
      expect(due({}, [], false)).toBe(NOT_KNOWN);
    });
  });

  it("counts the open faults that are not on this list", () => {
    expect(beforeNextMot(car([OLD, LATEST]), TODAY).others).toBe(1);
    expect(beforeNextMot(car([OLD]), TODAY).others).toBe(0);
  });

  it("says when a newer test could not be read", () => {
    const audit = car([pass("2027-03-13")], { motExpiryDate: "2027-11-01" });
    expect(beforeNextMot(audit, TODAY).hasNewerTest).toBe(true);
    expect(beforeNextMot(car([pass("2027-03-13")]), TODAY).hasNewerTest).toBe(false);
  });
});
