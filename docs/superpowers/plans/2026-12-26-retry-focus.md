# Keyboard focus after "Try again" (issue #231)

**What changes:** when the page works again, the focus goes to its heading. While the page still loads, its main part has the focus. If the page or the person has already moved the focus, it stays there.

One quote page test also failed once under load. It now waits for the focus before it takes the focus away.

## Cases and tests

| Case | Test |
|---|---|
| Ready page, page that still loads, page that breaks again, and a page or person that moves the focus | `error-message.test.tsx`, one of them with Next.js's own error boundary |

## Docs checked

- [`error.js`](https://nextjs.org/docs/app/api-reference/file-conventions/error), Next.js 16

## Checks

`make check`, a fresh review, then `@codex review`.
