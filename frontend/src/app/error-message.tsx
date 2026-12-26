"use client";

import { useEffect, useRef } from "react";

import { MAIN_ACTION_CLASS, OTHER_ACTION_CLASS, Recovery } from "@/components/Recovery";

// Next.js keeps earlier pages in the document, hidden.
const findVisible = (selector: string) =>
  [...document.querySelectorAll<HTMLElement>(selector)].find(
    (each) => !each.closest('[style*="display: none"]'),
  );

const LONGEST_WAIT_MS = 15_000;

/**
 * The button goes away when the page works again, and the browser then forgets where the person was.
 * A keyboard or a screen reader goes on from the new page's heading. A page that is still loading has
 * no heading yet, so its main part gets the focus until the heading arrives. This stops as soon as the
 * person, or the page itself, moves the focus.
 */
function focusNewPage() {
  let placed: Element | null = null;
  const observer = new MutationObserver(place);
  const timer = setTimeout(stop, LONGEST_WAIT_MS);

  function stop() {
    observer.disconnect();
    clearTimeout(timer);
  }
  function place() {
    const active = document.activeElement ?? document.body;
    if (active !== document.body && active !== placed) return stop();
    const heading = findVisible("main h1");
    const target = heading ?? findVisible("main");
    if (target && target !== active) {
      target.tabIndex = -1;
      // Only the first move scrolls: by the second one, the person may be reading further down.
      target.focus({ preventScroll: placed !== null });
      placed = target;
    }
    if (heading) stop();
  }

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["style"],
  });
  place();
}

/**
 * What error.tsx and global-error.tsx show. Never the error's message: from a Server Component it
 * is a generic one anyway, and from a Client Component it may hold anything. The digest is the id
 * the server logged the real error under, so a user can quote it.
 */
export function ErrorMessage({ error, retry }: { error: unknown; retry: () => void }) {
  const digest =
    error instanceof Error && "digest" in error && typeof error.digest === "string"
      ? error.digest
      : undefined;
  const isRetried = useRef(false);
  useEffect(
    () => () => {
      // One frame later, the new page is there and has put the focus where it wants it.
      if (isRetried.current) requestAnimationFrame(focusNewPage);
    },
    [],
  );
  return (
    <main className="mx-auto flex w-full max-w-[1320px] flex-1 flex-col justify-center px-4 sm:px-8">
      <Recovery
        title="Something went wrong"
        isAlert
        actions={
          <>
            <button
              type="button"
              onClick={() => {
                isRetried.current = true;
                retry();
              }}
              className={MAIN_ACTION_CLASS}
            >
              Try again
            </button>
            {/* A plain link loads the whole page again, which also clears what went wrong. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/" className={OTHER_ACTION_CLASS}>
              Go to the home page
            </a>
          </>
        }
      >
        <p>
          We could not show this page just now. Try again
          {digest ? ", and quote the reference below if you ask us for help" : ""}.
        </p>
        {digest ? (
          <p className="bg-bg-tertiary rounded-md px-3 py-1 text-sm">
            Reference: <code className="font-mono">{digest}</code>
          </p>
        ) : null}
      </Recovery>
    </main>
  );
}
