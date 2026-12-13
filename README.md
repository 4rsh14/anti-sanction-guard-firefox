# AntiSanction Guard v3 — Firefox fork

A **Manifest V3 Firefox** port of [**AntiSanction Guard v3**](https://github.com/Nerdy-Prince/anti-sanction-guard)
by **[@Nerdy-Prince](https://github.com/Nerdy-Prince)** (MIT licensed).

Same engine, same UI, same guarantees as upstream: a **SOCKS5 / SOCKS4 / HTTP / HTTPS**
proxy across the whole browser with a **fail-closed kill-switch**, automatic
exit-country / city / coordinate detection, **timezone / language / geolocation aligned
to the measured exit IP**, WebRTC/DNS/Canvas/WebGL/AudioContext leak defenses,
per-install fingerprint noise, an exit-node quality check (RDAP), and
**Iranian domains always DIRECT**.

This fork changes only what Firefox requires. The full Chromium README is preserved
as [`README.upstream-chromium.md`](README.upstream-chromium.md); the upstream
design contract is in [`DESIGN.md`](DESIGN.md).

> **Version 3.3.0** · MIT · no telemetry, no remote calls beyond the public
> probe/geo endpoints upstream lists (`ipapi.co`, `ipwho.is`, `ipinfo.io`,
> `ifconfig.me`, `api.ipify.org`, `cloudflare.com/cdn-cgi/trace`) and the public
> RDAP registries used by the exit-quality check.

## Install (Firefox)

Requires **Firefox 128+** (MAIN-world content scripts + `storage.session`).

### Temporary install (development)

1. Open `about:debugging` → **This Firefox** → **Load Temporary Add-on…**
2. Select `manifest.json` in this folder (or in `dist-firefox/` if you built it).
3. Pin the toolbar icon. Temporary installs vanish on browser restart — expected.

### With web-ext

```bash
npm install -g web-ext   # or: npx web-ext ...
web-ext lint             # validate (0 errors expected)
web-ext run              # temp-load with auto-reload
web-ext build            # signed-ready zip in web-ext-artifacts/
```

`web-ext` is configured in `package.json` (`webExt.ignoreFiles`) so test
harnesses and scratch files are never packaged. For distribution, sign the
zip with Mozilla (`web-ext sign` / AMO) — release Firefox only runs signed
add-ons. The `gecko.id` in `manifest.json`
(`anti-sanction-guard-firefox@4rsh14.github.io`) is permanent once submitted;
change it before your first AMO submission if you fork under another name.

### Configure the tunnel

Same as upstream: open the popup or **Options**, set scheme/host/port
(e.g. `socks5`, `127.0.0.1`, `10808` for v2rayN), then **Test proxy**.
Protection levels 1–10, kill-switch, bypass list, and per-site softening behave
identically to the Chromium build.

## What differs from the Chromium version

| Area | Chromium (upstream) | Firefox (this fork) |
|---|---|---|
| Background | `service_worker` | Event page (`background.scripts`); both keys ship so one tree serves both browsers |
| Proxy routing | `proxy.settings` PAC script, `mandatory: true` fail-closed | `proxy.onRequest` per-request routing with the same DIRECT/proxy decision; `[proxy, null]` no-failover + DNR kill-switch as the fail-closed backstop (Firefox has no mandatory PAC) |
| Idle proxy | `{mode:"system"}` | Route cleared → `onRequest` abstains (system proxy untouched; never forced DIRECT) |
| Proxy auth | `webRequestAuthProvider` + `asyncBlocking` callback | `webRequestBlocking` + returned Promise (FF128 `asyncBlocking` also works); SOCKS credentials ride `ProxyInfo` |
| WebRTC policy | `privacy.network.webRTCIPHandlingPolicy` with `scope` | Same API, no `scope` (BrowserSetting); value set unchanged |
| Geolocation switch | `privacy.network.geolocationEnabled` | Not in Firefox — page-side geolocation spoof in `spoof.js` is the mechanism |
| System VPN detect | `system.network.getNetworkInterfaces` (ChromeOS-only; already dead on desktop) | No `system.*` API — exit-IP probe is the detector (upstream's existing `exit-ip` path) |
| DNR kill-switch | Priorities 100000/100001, types incl. `webtransport`/`webbundle` | Priorities 900/1000/100, types pruned to Firefox's enum (unknown values reject the whole rule); empty static ruleset for the FF≤132 restart workaround |
| Header rules | `accept-language` + `user-agent` + `sec-ch-ua-*` | `accept-language` + `user-agent` only (Firefox sends no Client Hints to contradict) |
| Spoof profiles | ANGLE/D3D11 GPU strings, `navigator.userAgentData` alignment | Firefox-native strings (`Mozilla` vendor, per-OS renderers); UA never rewritten; `navigator.platform` spoofs only within the host family; `deviceMemory` never invented (property does not exist in Firefox) |
| Alarm floor | 30 s (Chrome ≥120) | 60 s (Firefox clamps periodic alarms to ≥1 min) |
| Instant failures | `net::ERR_PROXY_*` | Adds `NS_ERROR_PROXY_*` equivalents; `proxy.onProxyError` → `proxy.onError` semantics via the same seal path |
| Content scripts | MAIN-world `spoof.js` + isolated loader | Identical (FF128+ MAIN world); `match_origin_as_fallback` dropped (Firefox does not support it) |
| `runtime.id` in DNR | Chrome extension id | Gecko id from `browser_specific_settings` (manifest-set) |

Everything else — settings schema, protection dial (1–10), probe loop, RDAP
exit-quality check, popup/options UI, theme — is upstream code, kept
byte-compatible where the API allows it. The full upstream test suite runs
against this tree (`npm test`); a Firefox-specific routing/profile suite
(`test/firefox-routing-test.js`) and a live-Firefox harness
(`test/firefox-live-check.py`, needs geckodriver + selenium) cover the port.

## Honest limitations (inherited + Firefox-specific)

- A header/PAC-level tunnel cannot change your server-visible TCP/IP by
  spoofing alone — the proxy does that; the spoof only keeps the *page-visible*
  identity consistent with the exit. Credentials for SOCKS need a local
  unauthenticated bridge (same as upstream; Chrome/Firefox both lack SOCKS auth
  in the PAC string — Firefox accepts them on `ProxyInfo`, Chromium answers the
  407 challenge).
- QA items to verify on your target Firefox build (see `TESTING.md`):
  `[proxy, null]` failover timing, `Sec-CH-UA-*` wire behaviour (moot on
  Firefox), event-page wake reliability for `proxy.onRequest` under load.
- **Syncing upstream:** diff against
  [`README.upstream-chromium.md`](README.upstream-chromium.md) / the upstream
  repo. Firefox-specific code is isolated behind `IS_FIREFOX` branches and the
  `fx*` helpers in `background.js`, Firefox profiles in `spoof.js`, and
  `manifest.json` — upstream updates should merge cleanly outside those seams.

## License & attribution

MIT — see [`LICENSE`](LICENSE). Original work © Nerdy Prince
([github.com/Nerdy-Prince/anti-sanction-guard](https://github.com/Nerdy-Prince/anti-sanction-guard)).
This fork is not affiliated with or endorsed by the upstream author; all
trademarked names/branding in the UI remain the upstream author's.
Please star the [upstream project](https://github.com/Nerdy-Prince/anti-sanction-guard)
if this fork is useful to you.
