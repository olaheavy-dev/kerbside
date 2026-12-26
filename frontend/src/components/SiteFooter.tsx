import Link from "next/link";

const LINK_CLASS =
  "text-text-primary inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline";

/** The end of every page: where the records come from, and who we are not. */
export function SiteFooter() {
  return (
    <footer className="border-border-primary bg-bg-secondary border-t">
      <div className="mx-auto flex max-w-[1320px] flex-col gap-3 px-4 py-6 text-sm sm:px-8 md:flex-row md:items-center md:justify-between md:gap-x-10 lg:flex-wrap">
        <p className="text-text-secondary max-w-[60ch] leading-relaxed">
          Kerbscope is independent. It is not part of DVLA, DVSA or GOV.UK. Their records are used
          under the Open Government Licence.
        </p>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-6">
          <Link href="/" className={LINK_CLASS}>
            Check a car
          </Link>
          <Link href="/quote" className={LINK_CLASS}>
            Garage quote
          </Link>
          <Link href="/rights" className={LINK_CLASS}>
            Your rights
          </Link>
          <a
            href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"
            target="_blank"
            rel="noopener noreferrer"
            className={LINK_CLASS}
          >
            Open Government Licence v3.0
          </a>
        </nav>
      </div>
    </footer>
  );
}
