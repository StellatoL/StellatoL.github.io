# Browser and migration checks

Run from the repository root with Node 22 and the locked pnpm dependencies installed:

```sh
pnpm content:check
pnpm test
pnpm check
pnpm build
pnpm test:site
pnpm test:browser
```

`test:site` parses the built HTML with parse5, resolves local links and fragments,
checks metadata, and compares the original post anchors and PDF SHA-256 hashes in
`docs/migration/site-baseline.json`. It also inspects compressed Pagefind fragments
for URLs marked private or withdrawn. The baseline is historical evidence; do not
regenerate it from the upgraded website to silence a regression.

`test:browser` uses an installed Chrome/Chromium and Node's native WebSocket to
drive the Chrome DevTools Protocol. Set `CHROME_PATH` if the executable is outside
the common Windows/Linux locations. It does not install Playwright, download a
browser, or modify the dependency lock. The runner starts a loopback HTTP server,
uses a fresh profile under `.tmp/`, and closes that browser afterward. Chrome's
`--no-sandbox` flag is only for this trusted local generated site in CI/sandboxed
development; the runner is not a general web-browsing tool.

The browser suite covers responsive layouts, keyboard navigation, theme persistence,
real Chinese/English Pagefind queries, failure/empty/clear search states, history,
historical post URLs and heading fragments, pagination aliases, and the static page
experience with JavaScript disabled. Both Tab and Shift+Tab must remain inside the
open search dialog. Search failure is injected
through CDP for Pagefind requests only. Screenshots and the JSON report are written
to `.tmp/audit/`; CI uploads this folder even when a check fails.

The performance section records three cold home-page loads at 375×812, 4× CPU
slowdown, 150 ms network latency, 1.6 Mbps down and 750 Kbps up. It enforces median
LCP ≤ 2500 ms, median observed CLS ≤ 0.1, and initial JavaScript ≤ 100 KiB gzip.
The byte count includes initial inline scripts and downloaded JavaScript, and
excludes Pagefind assets loaded only after search interaction. CLS is observed for
three seconds after each load. These are lab observations, not field Core Web
Vitals or a Lighthouse performance score. The report explicitly marks Lighthouse
as unmeasured; use an installed Lighthouse CLI separately when a Lighthouse score
is required.

Pull requests execute `.github/workflows/check.yml` without deployment. The deploy
workflow runs the same checks and publishes their exact built artifact only on
`main` or `master`. Neither workflow reads a private source vault.
