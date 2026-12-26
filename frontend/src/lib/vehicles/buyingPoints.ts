import type { VehicleAuditResponse } from "@/lib/vehicles/auditClient";
import { hasUnreadNewerMot } from "@/lib/vehicles/buyerAnswer";
import {
  currentPass,
  motProblem,
  motValidUntil,
  saysNotValid,
  todayInUk,
  wasMotHistoryRead,
} from "@/lib/vehicles/checks";
import { formatDate, formatMonth } from "@/lib/vehicles/dates";
import { isFixedDuringTest, latestFaults, type Fault } from "@/lib/vehicles/faults";
import { motResultTone, severityTone } from "@/lib/vehicles/severity";

const openFaults = (audit: VehicleAuditResponse) =>
  latestFaults(audit.motHistory).filter((fault) => !isFixedDuringTest(fault));

const LIST = new Intl.ListFormat("en-GB", { type: "conjunction" });

const GRADES = ["DANGEROUS", "MAJOR", "FAIL", "MINOR", "ADVISORY"];
/** A grade that the record does not give goes last. */
function rank({ severity }: Fault): number {
  const at = GRADES.indexOf(severity.toUpperCase());
  return at === -1 ? GRADES.length : at;
}

export interface PricePoint {
  id: string;
  text: string;
  isSerious: boolean;
  /** Its grade, and the date of each test that recorded it. */
  recorded: string;
}

/** What is fair to raise about the price: only faults on the latest MOT, each with its dates. */
export function pricePoints(audit: VehicleAuditResponse): PricePoint[] {
  return openFaults(audit)
    .sort((a, b) => rank(a) - rank(b))
    .map(({ id, text, label, severity, completedDate, seenBefore }) => ({
      id,
      text,
      isSerious: severityTone(severity) === "danger",
      recorded: `${label}. Recorded at the MOT on ${formatDate(completedDate)}${
        seenBefore.length > 0 ? `, and on ${LIST.format(seenBefore.map(formatDate))}` : ""
      }.`,
    }));
}

/**
 * GOV.UK gives "the third anniversary of its registration" for Great Britain:
 * https://www.gov.uk/getting-an-mot/when-to-get-an-mot
 * Only for a car with no test on record, because other vehicles have other rules. Northern Ireland has
 * its own rule, and no record says where a car is kept. DVLA gives the month and not the day.
 */
function firstMotDue(audit: VehicleAuditResponse, today: string): string | null {
  const { typeApproval, monthOfFirstRegistration, motExpiryDate } = audit.vehicle;
  const isUntested = wasMotHistoryRead(audit) && audit.motHistory.length === 0 && !motExpiryDate;
  const registered = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(monthOfFirstRegistration ?? "");
  if (!isUntested || !registered || typeApproval?.trim().toUpperCase() !== "M1") return null;

  const due = `${Number(registered[1]) + 3}-${registered[2]}`;
  if (due < today.slice(0, 7)) return null;
  return `The first MOT is due in ${formatMonth(due)} in England, Scotland and Wales. We worked this out from the month the car was first registered. A taxi needs one sooner, and Northern Ireland has a different rule.`;
}

function nextMotDue(audit: VehicleAuditResponse, today: string): string {
  const problem = motProblem(audit, today);
  // No "it needs a new one": some cars, such as historic ones, need no MOT.
  if (problem) return problem;

  const pass = currentPass(audit, today);
  if (pass?.expiryDate && saysNotValid(audit.vehicle.motStatus)) {
    return `DVSA has a pass that lasts until ${formatDate(pass.expiryDate)}, but DVLA says the MOT is not valid.`;
  }
  const until = motValidUntil(audit, today);
  if (!until) return "The records do not say when the next MOT is due.";
  const latest = audit.motHistory.at(-1);
  return latest && motResultTone(latest.result) === "fail"
    ? `The latest MOT we could read was a fail. DVLA says that an MOT is valid until ${formatDate(until)}.`
    : `The next MOT is due by ${formatDate(until)}.`;
}

export interface NextMot {
  due: string;
  /** The car is too new for an MOT, and we worked out when its first one is due. */
  isFirst: boolean;
  /** Minor faults and advisories on the latest test, and any fault that an earlier test also had. */
  faults: Fault[];
  /** How many open faults on the latest test are not in this list. */
  others: number;
  /** DVLA knows about a test that we could not read, so the list may be out of date. */
  hasNewerTest: boolean;
}

export function beforeNextMot(audit: VehicleAuditResponse, today = todayInUk()): NextMot {
  const open = openFaults(audit);
  const faults = open.filter(
    ({ severity, seenBefore }) =>
      ["MINOR", "ADVISORY"].includes(severity.toUpperCase()) || seenBefore.length > 0,
  );
  const problem = motProblem(audit, today);
  const first = problem || motValidUntil(audit, today) ? null : firstMotDue(audit, today);
  return {
    due: first ?? nextMotDue(audit, today),
    isFirst: first !== null,
    faults,
    others: open.length - faults.length,
    hasNewerTest: hasUnreadNewerMot(audit),
  };
}
