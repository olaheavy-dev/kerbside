# Small fixes (issues #234, #231, #221, #203)

**Goal:** four small gaps that reviews found, fixed together.

## What changes

- **Footer (#234):** the links wrap at every width. With text at 200% on a 1280 px screen they ran off the right side.
- **"Try again" on the error page (#231):** when the page works again, the focus goes to its heading. While the page still loads, its main part has the focus. If the page or the person has already moved the focus, it stays there.
- **Time limit in the chat answer (#221):** it now says "usually 6 years, or 5 years in Scotland". The rights page already said so.
- **First MOT (#203):** a car with no MOT yet shows the month when its first one is due, and says that we worked it out.

#213 needed no change: the chat home page (#225) removed those buttons.

## The first MOT rule

- Great Britain: "the third anniversary of its registration" ([GOV.UK](https://www.gov.uk/getting-an-mot/when-to-get-an-mot)).
- Northern Ireland: cars "four years old and over", as a general rule ([nidirect](https://www.nidirect.gov.uk/articles/how-mot-scheme-works)). No record says where a car is kept, so the sentence names the places that it is true for.
- DVLA gives the month of registration and not the day, so we show a month.
- Only for DVLA's type "M1", a car, because some vehicles have other rules. A taxi needs its first test after one year ([GOV.UK](https://www.gov.uk/getting-an-mot/mot-test-fees)), and no record says that a car is a taxi, so the sentence says that a taxi needs one sooner.
- A car that was used before it was registered counts from an earlier date, and no record that we read shows this. DVSA can send the date itself, which would be better: see #241.

## Cases and tests

| Case | Test |
|---|---|
| Footer links at 768, 1024 and 1280 px, with normal and very large text | `e2e/home-workspace.spec.ts` |
| Focus after "Try again", also with an earlier page hidden, on a page that still loads, when it breaks again, and when the page or the person moves the focus | `error-message.test.tsx` |
| Six years, or five in Scotland | `JevVerifiersTests.cs` |
| First MOT: due later, due this month, month passed, no month, not a real month, a van, no type, a test on record, history not read | `buyingPoints.test.ts` |
| From the browser to the API | NK25 ZTI in `journeys/sample-cars.spec.ts` |

## Docs checked

- [`error.js`](https://nextjs.org/docs/app/api-reference/file-conventions/error), Next.js 16
- [Prescription and Limitation (Scotland) Act 1973, section 6](https://www.legislation.gov.uk/ukpga/1973/52/section/6), checked for the rights page (#146)
- The two MOT pages above

## Checks

`make check`, pictures of each changed page looked at in light and dark, a fresh review, then `@codex review`.
