# OWASP ZAP baseline: before and after

| Target | Alert (plugin) | Risk | Before (instances) | After (instances) |
|---|---|---|---|---|
| web | Content Security Policy (CSP) Header Not Set (10038) | Medium | 4 | fixed |
| web | Non-Storable Content (10049) | Informational | 4 | 4 |
| web | Storable and Cacheable Content (10049) | Informational | 5 | 5 |
| web | CSP: script-src unsafe-inline (10055) | Medium | – | 3 |
| web | CSP: style-src unsafe-inline (10055) | Medium | – | 5 |
| web | Modern Web Application (10109) | Informational | 2 | 2 |
| web | Cross-Origin-Embedder-Policy Header Missing or Invalid (90004) | Low | 4 | fixed |
| web | Cross-Origin-Opener-Policy Header Missing or Invalid (90004) | Low | 4 | fixed |
| web | Cross-Origin-Resource-Policy Header Missing or Invalid (90004) | Low | 5 | fixed |
| api | Non-Storable Content (10049) | Informational | 2 | 4 |
| api | Storable and Cacheable Content (10049) | Informational | 3 | fixed |

| Plugin | Action |
|---|---|
| 10038 | Fixed: Content-Security-Policy set in next.config.ts (default-src self; connect-src self + API; frame-ancestors none). |
| 10049 | Informational. API: Cache-Control no-store is now sent on every response (it was missing on 404s); web: static chunks are meant to be cacheable, pages are dynamic. |
| 10055 | Accepted (new, raised only because a CSP now exists): Next.js hydration uses inline scripts and the UI sets inline style attributes (progress widths); nonce-based CSP needs dynamic rendering of every page. Mitigated: no user HTML is rendered (React escapes output), object-src none, base-uri/form-action self. |
| 10109 | Informational: ZAP notes that the site is a single-page app (expected). |
| 90004 | Fixed: Cross-Origin-Opener-Policy same-origin, Cross-Origin-Embedder-Policy require-corp, Cross-Origin-Resource-Policy same-origin. |

- Both runs: 0 FAIL, no High-risk alerts. Before: web 4 WARN types, API 1. After: web 3 WARN types (1 accepted, 2 informational), API 1 informational.
- Scanner: zaproxy/zap-stable, zap-baseline.py (spider + passive rules), targets http://host.docker.internal:3000 and :4000 of the Docker Compose stack.
