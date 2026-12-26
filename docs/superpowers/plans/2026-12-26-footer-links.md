# Footer links with very large text (issue #234)

**What changes:** the footer links wrap at every width. With text at 200% on a 1280 px screen they ran off the right side.

## Cases and tests

| Case | Test |
|---|---|
| Links at 768, 1024 and 1280 px, with normal and very large text | `e2e/home-workspace.spec.ts` |

## Docs checked

- [`flex-wrap`](https://developer.mozilla.org/en-US/docs/Web/CSS/flex-wrap)

## Checks

`make check`, a fresh review, then `@codex review`.
