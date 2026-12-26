import { ChevronDownIcon } from "@/components/Icons";
import { NEWER_TEST_SENTENCE } from "@/components/PricePoints";
import type { VehicleAuditResponse } from "@/lib/vehicles/auditClient";
import { beforeNextMot } from "@/lib/vehicles/buyingPoints";
import { wasMotHistoryRead } from "@/lib/vehicles/checks";

// What an MOT does not cover: GOV.UK, "Getting an MOT: the MOT test".
const MOT_TEST_URL = "https://www.gov.uk/getting-an-mot/the-mot-test";
const FIRST_MOT_URL = "https://www.gov.uk/getting-an-mot/when-to-get-an-mot";

/** When the next MOT is due, with a short list from this car's own record behind it. */
export function NextMot({ audit }: { audit: VehicleAuditResponse }) {
  const { due, isFirst, faults, others, hasNewerTest } = beforeNextMot(audit);

  return (
    <details className="group border-border-primary bg-bg-secondary rounded-lg border">
      <summary className="hover:bg-surface-hover grid min-h-11 cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 rounded-lg p-5 [&::-webkit-details-marker]:hidden">
        <h2 className="text-text-primary text-xl font-bold">Before the next MOT</h2>
        <ChevronDownIcon className="text-text-secondary mt-1 h-5 w-5 shrink-0 group-open:rotate-180" />
        <span className="text-text-secondary text-base leading-relaxed">
          {due}
          {faults.length > 0
            ? ` ${faults.length} ${faults.length === 1 ? "thing" : "things"} to have looked at.`
            : ""}
          {hasNewerTest ? ` ${NEWER_TEST_SENTENCE}` : ""}
        </span>
      </summary>
      <div className="flex flex-col gap-3 px-5 pb-5">
        {faults.length > 0 ? (
          <ul className="text-text-primary flex list-disc flex-col gap-2 pl-5 text-base leading-relaxed">
            {faults.map(({ id, text, seenBefore }) => (
              <li key={id}>
                {text}
                {seenBefore.length > 0 ? (
                  <span className="text-text-secondary block text-sm">
                    An earlier MOT recorded this too.
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-text-primary text-base">
            {!wasMotHistoryRead(audit)
              ? "We could not check the MOT history, so we have no list."
              : audit.motHistory.length === 0
                ? "We found no MOT tests for this car in DVSA's records."
                : "The latest MOT we could read has no minor faults, advisories or faults that came back."}
          </p>
        )}
        {others > 0 ? (
          <p className="text-text-primary text-base leading-relaxed">
            That MOT also recorded {others} other {others === 1 ? "fault" : "faults"}, listed with
            the car above. Get {others === 1 ? "it" : "them"} fixed first.
          </p>
        ) : null}
        <p className="text-text-secondary text-sm leading-relaxed">
          This list comes from the MOT record. It is not a full inspection, and an MOT does not
          check the condition of the engine, clutch or gearbox.
        </p>
        {isFirst ? (
          <a
            href={FIRST_MOT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-text-link inline-flex min-h-11 items-center self-start text-sm underline underline-offset-2"
          >
            When a car needs its first MOT, on GOV.UK
          </a>
        ) : null}
        <a
          href={MOT_TEST_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="text-text-link inline-flex min-h-11 items-center self-start text-sm underline underline-offset-2"
        >
          What an MOT checks, on GOV.UK
        </a>
      </div>
    </details>
  );
}
