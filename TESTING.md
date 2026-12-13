# Testing — AntiSanction Guard (Firefox fork)

## Automated

```bash
npm test
# background (201) + privacy audit (28) + spoof harness (95) + spoof load
# + PAC grammar/proof + Firefox routing/profile (30)
```

- `test/background-test.js` — upstream core: PAC routing, kill-switch,
  probes, settings backfill, protection dial. Must stay green unchanged;
  it is the regression net for the dual-compatible `background.js`.
- `test/firefox-routing-test.js` — fork-only: drives `background.js` with a
  `browser` shim (`IS_FIREFOX`) and asserts the `proxy.onRequest` decision
  table (Iranian/compat/bypass/private DIRECT, everything else
  `[proxy, null]`), Firefox DNR limits, scope-less `privacy` calls, and
  Firefox-native profile strings (no `Google Inc.`/D3D11 leakage,
  `deviceMemory` null).
- `test/firefox-live-check.py` — real Firefox (system install) via
  geckodriver: temporary-installs `dist-firefox/`, confirms the background
  event page runs (storage write creates the profile dir), and probes a live
  page identity. Needs `geckodriver` + `selenium`
  (`pip install --user --break-system-packages selenium` on PEP-668 systems).
  WebDriver cannot navigate to `moz-extension://` top-level pages in this
  context, so popup/options visual verification is manual (below).

## Manual (headed Firefox, fresh profile)

1. `about:debugging` → Load Temporary Add-on → `manifest.json`. No errors in
   the background console (`Inspect` the add-on).
2. Popup opens, ring animates, checklist renders; Options opens, level dial
   and proxy fields populate from the background (`GET_CONFIG`).
3. Configure a local proxy (e.g. v2rayN `127.0.0.1:10808`), Test proxy →
   exit IP shown. DevTools Network on `https://httpbin.org/headers`:
   `Accept-Language` matches the exit locale; Iranian hosts (e.g.
   `https://www.digikala.com`) load DIRECT even with the tunnel down.
4. Kill the proxy → after `failTolerance` probes the kill-switch blocks
   foreign hosts (`NS_ERROR_*`/blocked) while `.ir` hosts still load.
   Restore → traffic resumes without a page reload requirement beyond the
   blocked navigation itself.
5. Fresh-profile install: confirm host access is granted (FF127+ shows
   `host_permissions` at install for new installs; updates that add hosts
   are not auto-granted — re-grant from the toolbar icon if interception
   seems inert).
6. Fingerprint spot-check (`browserleaks.com` / `abrahamjuliot.github.io/creepjs`):
   timezone/language match the exit; UA remains the genuine Firefox UA;
   `navigator.userAgentData` absent (correct for Firefox);
   `navigator.deviceMemory` absent; `hardwareConcurrency` a number.

## Lint warnings — disposition (web-ext, 0 errors expected)

| Code | Why it is expected |
|---|---|
| `BACKGROUND_SERVICE_WORKER_IGNORED` | `service_worker` ships for the Chromium build; Firefox ignores it and uses `scripts`. |
| `KEY_FIREFOX_*_UNSUPPORTED_BY_MIN_VERSION` | `browser_specific_settings` keys newer than the 128.0 floor (e.g. data-collection consent landed later); harmless on 128, required for current AMO. |
| `UNSUPPORTED_API system.network` | Feature-checked dead branch (`chrome.system?.…`); detector falls back to the exit-IP probe. |
| `DEPRECATED_API proxy.onProxyError` | Registration is feature-checked (`chrome.proxy.onProxyError` absent → skipped on Firefox; `proxy.onError` carries the seal path). |

## Build / ship

```bash
# clean runtime-only tree (no test/, scratch/, build scripts)
rm -rf dist-firefox && mkdir -p dist-firefox/icons
cp manifest.json background.js popup.html popup.css popup.js \
   options.html options.css options.js theme.css theme.js signature.css \
   spoof.js inject-loader.js webrtc_replacement.js rules.json LICENSE \
   dist-firefox/
cp icons/icon16.png icons/icon48.png icons/icon128.png dist-firefox/icons/

npx web-ext lint -s dist-firefox
npx web-ext build -s dist-firefox --overwrite-dest   # unsigned zip
npx web-ext sign -s dist-firefox ...                 # Mozilla-signed .xpi
```
