// firefox-routing-test.js - Firefox fork routing decisions + profile alignment.
// Loads background.js into a vm with a `browser` shim (setting `browser`
// BEFORE the file runs makes IS_FIREFOX true, exactly as in real Firefox) and
// verifies the proxy.onRequest decision table mirrors buildPacScript:
//   Iranian hosts (list + .ir TLD) -> DIRECT
//   compat hosts (opt-in)          -> DIRECT
//   user bypass list               -> DIRECT
//   loopback/plain/private-IP      -> DIRECT
//   everything else                -> [proxyInfo, null] (no failover)
//   no route installed             -> null (abstain = system proxy)
// Also verifies Firefox profile alignment never emits a Chromium-only string.
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const SRC = path.join(__dirname, "..", "background.js");

let failures = 0;
let checks = 0;
function ok(cond, label) {
  checks++;
  if (cond) console.log("  ok  " + label);
  else { failures++; console.log("  FAIL " + label); }
}

function makeBrowser() {
  const store = {};
  const sessionStore = {};
  const dynamicRules = [];
  let webrtcPolicy = null;

  const browser = {
    runtime: {
      id: "anti-sanction-guard-firefox@4rsh14.github.io",
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      onMessage: { addListener() {} },
      sendMessage: () => Promise.resolve({ ok: true })
    },
    storage: {
      session: {
        async get(k) {
          const out = {};
          if (typeof k === "string" && k in sessionStore) out[k] = JSON.parse(JSON.stringify(sessionStore[k]));
          return out;
        },
        async set(obj) { for (const [k, v] of Object.entries(obj)) sessionStore[k] = JSON.parse(JSON.stringify(v)); },
        async remove(keys) { for (const k of (Array.isArray(keys) ? keys : [keys])) delete sessionStore[k]; }
      },
      local: {
        async get(k) {
          const out = {};
          if (typeof k === "string" && k in store) out[k] = JSON.parse(JSON.stringify(store[k]));
          else if (Array.isArray(k)) for (const x of k) if (x in store) out[x] = JSON.parse(JSON.stringify(store[x]));
          else if (k == null) for (const x of Object.keys(store)) out[x] = JSON.parse(JSON.stringify(store[x]));
          return out;
        },
        async set(obj) { for (const [k, v] of Object.entries(obj)) store[k] = JSON.parse(JSON.stringify(v)); }
      },
      onChanged: { addListener() {} }
    },
    // Firefox proxy.settings shape (BrowserSetting); onRequest decisions come
    // from the fork's own router, not from settings.
    proxy: {
      settings: {
        async set() {},
        async get() { return { value: { proxyType: "system" }, levelOfControl: "controllable_by_this_extension" }; },
        async clear() {}
      },
      onRequest: { addListener() {} },
      onError: { addListener() {} }
    },
    declarativeNetRequest: {
      async updateDynamicRules({ removeRuleIds = [], addRules = [] }) {
        for (const id of removeRuleIds) {
          const i = dynamicRules.findIndex((r) => r.id === id);
          if (i >= 0) dynamicRules.splice(i, 1);
        }
        for (const rule of addRules) {
          const i = dynamicRules.findIndex((x) => x.id === rule.id);
          if (i >= 0) dynamicRules.splice(i, 1);
          dynamicRules.push(JSON.parse(JSON.stringify(rule)));
        }
      },
      async getDynamicRules() { return dynamicRules.map((r) => JSON.parse(JSON.stringify(r))); }
    },
    privacy: {
      network: {
        // Firefox BrowserSetting: no scope. Must be called without scope.
        webRTCIPHandlingPolicy: {
          async set(detail) {
            if (detail && detail.scope !== undefined) throw new Error("Firefox BrowserSetting has no scope");
            webrtcPolicy = detail && detail.value;
          },
          async clear(detail) {
            if (detail && detail.scope !== undefined) throw new Error("Firefox BrowserSetting has no scope");
            webrtcPolicy = null;
          },
          async get() { return { value: webrtcPolicy || "default", levelOfControl: "controllable_by_this_extension" }; }
        }
        // NOTE: no geolocationEnabled in Firefox - fork must never call it.
      }
    },
    alarms: { create() {}, async clear() { return true; }, onAlarm: { addListener() {} } },
    notifications: { async create() { return "id"; } },
    webRequest: { onErrorOccurred: { addListener() {} }, onAuthRequired: { addListener() {} } },
    webNavigation: {
      onCommitted: { addListener() {} },
      onCreatedNavigationTarget: { addListener() {} },
      async getAllFrames({ tabId }) { return [{ tabId, frameId: 0, url: "https://example.com/" }]; }
    },
    tabs: {
      async query() { return [{ id: 1, url: "https://example.com/" }]; },
      onRemoved: { addListener() {} }
    },
    scripting: { async executeScript() { return [{ frameId: 0, result: null }]; } }
  };
  return { browser, store, dynamicRules, getPolicy: () => webrtcPolicy };
}

async function main() {
  const env = makeBrowser();
  const ctx = {
    console, URL,
    fetch: async () => { throw new Error("offline in routing test"); },
    setTimeout, clearTimeout, setInterval, clearInterval,
    AbortController: class { constructor() { this.signal = { aborted: false }; } abort() { this.signal.aborted = true; } },
    browser: env.browser,
    self: {}
  };
  ctx.globalThis = ctx;
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(SRC, "utf8"), ctx, { filename: "background.js" });
  const hooks = ctx.__hooks();

  console.log("environment detection");
  ok(hooks.isFirefox() === true, "browser shim => IS_FIREFOX true");

  console.log("DNR Firefox limits");
  const types = hooks.DNR_RESOURCE_TYPES;
  ok(!types.includes("webtransport") && !types.includes("webbundle") && !types.includes("csp_report"),
    "Firefox resource types exclude webtransport/webbundle/csp_report");
  ok(types.includes("main_frame") && types.includes("websocket"),
    "Firefox resource types still cover main_frame + websocket");

  console.log("proxy routing (no route installed => abstain)");
  ok(hooks.fxRouteDecision("https://example.com/") === null, "no route: abstains to system proxy");
  ok(hooks.fxRouteDecision("https://digikala.com/") && hooks.fxRouteDecision("https://digikala.com/").type === "direct",
    "Iranian host DIRECT even with no route");
  ok(hooks.fxRouteDecision("https://sub.varzesh3.com/x").type === "direct", "Iranian subdomain DIRECT");
  ok(hooks.fxRouteDecision("https://example.ir/").type === "direct", ".ir TLD DIRECT");
  ok(hooks.fxShouldGoDirect("localhost") === true, "plain hostname DIRECT (intranet)");
  ok(hooks.fxShouldGoDirect("192.168.1.20") === true, "private IPv4 DIRECT");
  ok(hooks.fxShouldGoDirect("8.8.8.8") === false, "public IPv4 tunneled");
  ok(hooks.fxShouldGoDirect("::1") === true, "IPv6 loopback DIRECT");
  ok(hooks.fxShouldGoDirect("2001:4860:4860::8888") === false, "public IPv6 tunneled");

  console.log("proxy routing (route installed)");
  hooks.installFirefoxProxy({
    proxy: { scheme: "socks5", host: "127.0.0.1", port: 10808, username: "u", password: "p" },
    bypass: ["mybank.example.com", "*.internal.example.org"],
    compat: []
  });
  const rEx = hooks.fxRouteDecision("https://example.com/");
  ok(Array.isArray(rEx) && rEx.length === 2 && rEx[1] === null, "foreign host => [proxy, null] no failover");
  ok(rEx[0].type === "socks" && rEx[0].host === "127.0.0.1" && rEx[0].port === 10808, "socks5 => type socks + host:port");
  ok(rEx[0].proxyDNS === true, "socks carries proxyDNS true (remote resolve)");
  ok(rEx[0].username === "u" && rEx[0].password === "p", "socks credentials ride ProxyInfo");
  ok(hooks.fxRouteDecision("https://digikala.com/").type === "direct", "Iranian DIRECT with route");
  ok(hooks.fxRouteDecision("https://www.mybank.example.com/").type === "direct", "bypass subdomain DIRECT");
  ok(hooks.fxRouteDecision("https://api.internal.example.org/").type === "direct", "*.bypass wildcard DIRECT");
  ok(hooks.fxRouteDecision("https://google.com/")[0].type === "socks", "compat off: google tunneled (no DIRECT hole)");

  hooks.installFirefoxProxy({
    proxy: { scheme: "http", host: "10.0.0.5", port: 8080 },
    bypass: [], compat: ["google.com"]
  });
  ok(hooks.fxRouteDecision("https://www.google.com/").type === "direct", "compat on: google DIRECT (opt-in)");
  const rHttp = hooks.fxRouteDecision("https://example.com/");
  ok(rHttp[0].type === "http" && rHttp[0].proxyDNS === undefined, "http proxy: type http, no proxyDNS");

  console.log("proxy info mapping");
  const info4 = hooks.fxProxyInfoFor({ scheme: "socks4", host: "127.0.0.1", port: 1080 });
  ok(info4.type === "socks4" && info4.proxyDNS === true, "socks4 => type socks4 + proxyDNS");
  ok(hooks.fxProxyInfoFor({ scheme: "https", host: "h", port: 443, username: "u" }).username === undefined,
    "https info carries no inline credentials (auth via onAuthRequired)");

  console.log("clear route => abstain");
  await hooks.clearChromeProxySetting();
  ok(hooks.getFxRoute() === null, "clear => route null");
  ok(hooks.fxRouteDecision("https://example.com/") === null, "cleared: abstains to system");

  console.log("Firefox profile alignment (no Chromium-only strings)");
  const prof = hooks.effectiveProfile(
    { spoof: { autoProfile: true, webglSpoof: true, platformSpoof: true, osAlign: true }, webrtc: {}, advanced: {} },
    { countryCode: "DE", timezone: "Europe/Berlin", lat: 52.52, lng: 13.405, ip: "203.0.113.9" }
  );
  ok(prof.webglVendor === "Mozilla", "Firefox WebGL vendor is Mozilla (got " + prof.webglVendor + ")");
  ok(!/Google Inc/.test(prof.webglRenderer || ""), "Firefox renderer has no Google Inc. (ANGLE vendor)");
  ok(!/D3D11/.test(prof.webglRenderer || "") || /Windows/.test(String(prof.platform || "")),
    "D3D11 string only ever pairs with a Windows platform");
  ok(prof.deviceMemory === null, "Firefox profile deviceMemory stays null (property never invented)");

  console.log();
  console.log(checks - failures + "/" + checks + " checks passed");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error("FATAL", e); process.exit(2); });
