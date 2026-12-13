# NEXORA — audit and glide maintenance

Baseline: `6494e8da180a710f79c60ed704891c4e92473bdc`. Scope: source inspection, targeted repairs, lightweight cleanup. Preserve existing UI, playback, visual identity, no built-in sign-in and dependencies.

## Findings addressed
- High: sidecar ASS/SSA conversion bypassed the bounded FFmpeg gate; simultaneous requests for the same output could duplicate work. Route conversion through the existing bounded semaphore and single-flight map (SRT reads are also bounded).
- High: preview cache miss/rebuild was not coalesced until after deletion; concurrent stale cache misses could remove a newly generated output. Coalesce validation and generation and retain old output until atomic replacement.
- Medium: Express's default case-insensitive/non-strict routing was not matched by the generated-media limiter classification. Align case and optional trailing slash.
- Medium: library fetch timeout ended when headers arrived, allowing a stalled response body to leave library busy indefinitely. Consume JSON under the same abort signal.
- Medium: delegated navigation could match the root HTML element because it also carries data-page. Limit to explicit buttons and anchors.
- Medium: rail animation interruption could leave its motion classes active; clear classes on cancellation and preserve manual input.
- Medium: disconnected media requests could open a file after async path verification. Check response state before opening.
- Build/test hygiene: two historical comparison tests referenced omitted archive directories and caused clean-checkout failures at module load. Keep current assertions active and isolate historical assertions into explicitly skipped tests when archive baselines are absent. Do not fabricate those baselines.

## Glide and code cleanup
Dependency-free native document wheel interpolation (175 ms time constant, elapsed-time exponential easing). No transformed document, continuous idle animation, forced smooth touch or blanket GPU hints. Cancel on keyboard, pointer/touch, focus, modal/fullscreen, visibility, resize, external scroll and reduced motion. Preserve small precision-wheel deltas and nested/horizontal controls. Remove unreferenced folderParts helper and two unused state fields; do not delete historical reports, CSS selectors, or live features without runtime coverage.

## Evidence and limitations
V8 JavaScript parse checks passed for edited JS and test files; numerical convergence was checked at 30/60/90/120/144 Hz and route regex variants checked. Added dedicated Node regression tests. No actual Node/Express/browser execution, dependency audit, FFmpeg test, or physical high-refresh measurements in this session: local network could not resolve GitHub, and the repository was accessed through its connector. Previous packaged reports/manifests are historical and are not regenerated or presented as current. The repository lacks original archive baseline directories. No production deployment performed.

## Remaining important risks
Unauthenticated server binds all interfaces by default; public exposure gives reachable visitors access to catalogue/media. This is the existing explicit access model, not a safe default for private media on the public internet. Restrict reachability at the host or authenticated edge when needed. Generated caches have no disk quota/eviction policy; arbitrary preview lengths can multiply cache variants. Direct assets exposure and long public generated cache lifetime need a privacy/retention decision. Live concurrent streams, proxy IP trust, malformed media handling, cache growth, actual dependency vulnerabilities, Android fullscreen, real-library startup and multi-user load remain unverified. No claim of a clean bill of security or certified performance.

Rollback: revert this maintenance commit only. Verify with npm ci, npm run check, npm audit, live HTTP/FFmpeg and full-page cross-browser tests on a clean copy with synthetic media before relying on the changes.
