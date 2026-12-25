import { afterEach, beforeEach, expect, test } from "bun:test";
import { NextRequest } from "next/server";

import { createGate, createRateLimiter, readJsonBody } from "@/lib/server/rate-limit";
import { clientAddress, isCrossSite, isSecureRequest } from "@/lib/server/request";

/** What the routes decide before they look at what was asked for. */

const environment = { ...process.env };
beforeEach(() => {
  delete process.env.FIELDMANAGER_TRUST_PROXY;
});
afterEach(() => {
  process.env = { ...environment };
});

const request = (headers: Record<string, string>, url = "http://farm.lan:3000/api/data") =>
  new NextRequest(url, { method: "POST", headers });

test("a forwarded address counts only behind a declared proxy, and then the one it added", () => {
  const forwarded = request({ "x-forwarded-for": "1.2.3.4, 10.0.0.7", "x-real-ip": "1.2.3.4" });
  expect(clientAddress(forwarded)).toBeNull();
  process.env.FIELDMANAGER_TRUST_PROXY = "1";
  expect(clientAddress(forwarded)).toBe("10.0.0.7");
  expect(clientAddress(request({}))).toBeNull();
});

test("a page of another origin is told apart, another port of this machine included", () => {
  const host = "farm.lan:3000";
  const cases: [Record<string, string>, boolean][] = [
    [{ host, origin: "http://farm.lan:3000" }, false],
    [{ host, origin: "http://FARM.lan:3000" }, false],
    [{ host, origin: "http://farm.lan:8080" }, true],
    [{ host, origin: "http://evil.example" }, true],
    [{ host, origin: "null" }, true],
    [{ host: "farm.example:443", origin: "https://farm.example" }, false],
    // Neither header: not a browser.
    [{ host }, false],
    // What the browser says itself goes before the host, which a proxy may have changed.
    [{ host: "127.0.0.1:3000", origin: "https://farm.example", "sec-fetch-site": "same-origin" }, false],
    [{ host, origin: "http://farm.lan:3000", "sec-fetch-site": "same-site" }, true],
    [{ host, "sec-fetch-site": "cross-site" }, true],
  ];
  for (const [headers, expected] of cases) {
    expect([headers, isCrossSite(request(headers))]).toEqual([headers, expected]);
  }
});

test("the forwarded host is believed only behind a declared proxy", () => {
  const headers = { host: "127.0.0.1:3000", "x-forwarded-host": "farm.lan", origin: "http://farm.lan" };
  expect(isCrossSite(request(headers))).toBe(true);
  process.env.FIELDMANAGER_TRUST_PROXY = "1";
  expect(isCrossSite(request(headers))).toBe(false);
  // Served over https, the plain http page of the same name is another origin.
  expect(isCrossSite(request({ ...headers, "x-forwarded-proto": "https" }))).toBe(true);
});

test("the cookie is Secure on https, and a forged header cannot take that away", () => {
  const https = "https://farm.example/api/auth/login";
  expect(isSecureRequest(request({}))).toBe(false);
  expect(isSecureRequest(request({}, https))).toBe(true);
  expect(isSecureRequest(request({ "x-forwarded-proto": "http" }, https))).toBe(true);
  // An https proxy nobody declared: the browser's own Origin says it.
  expect(isSecureRequest(request({ origin: "https://farm.example" }))).toBe(true);
  process.env.FIELDMANAGER_TRUST_PROXY = "1";
  expect(isSecureRequest(request({ "x-forwarded-proto": "https" }))).toBe(true);
  // What Next writes for a proxy that says nothing about the scheme.
  expect(
    isSecureRequest(request({ "x-forwarded-proto": "http", origin: "https://farm.example" }))
  ).toBe(true);
});

test("a flood of new keys neither grows without end nor resets the one being counted", () => {
  const limiter = createRateLimiter({ windowMs: 60_000, max: 3, maxKeys: 100 });
  for (let attempt = 0; attempt < 3; attempt += 1) expect(limiter.isLimited("admin")).toBe(false);
  for (let n = 0; n < 1000; n += 1) limiter.isLimited(`made-up-${n}`);
  expect(limiter.isLimited("admin")).toBe(true);
  // An early one was dropped, so it starts again.
  expect(limiter.isLimited("made-up-0")).toBe(false);
});

test("the gate runs a few, lets a few wait and turns the rest away", async () => {
  const gate = createGate({ running: 1, waiting: 1 });
  let release = () => {};
  const first = gate.run(() => new Promise<string>((resolve) => (release = () => resolve("first"))));
  const second = gate.run(async () => "second");
  expect(await gate.run(async () => "third")).toEqual({ ran: false });
  release();
  expect(await first).toEqual({ ran: true, value: "first" });
  expect(await second).toEqual({ ran: true, value: "second" });
});

test("a failure gives its place back, and nothing runs for somebody who has gone", async () => {
  const gate = createGate({ running: 1, waiting: 1 });
  await expect(gate.run(() => Promise.reject(new Error("bozuk")))).rejects.toThrow("bozuk");
  let ran = false;
  const gone = await gate.run(async () => (ran = true), AbortSignal.abort());
  expect(gone).toEqual({ ran: false });
  expect(ran).toBe(false);
  expect(await gate.run(async () => 1)).toEqual({ ran: true, value: 1 });
});

test("whoever leaves the queue makes room in it at once", async () => {
  const gate = createGate({ running: 1, waiting: 1 });
  let release = () => {};
  const first = gate.run(() => new Promise<void>((resolve) => (release = resolve)));
  const controller = new AbortController();
  const left = gate.run(async () => "left", controller.signal);
  controller.abort();
  expect(await left).toEqual({ ran: false });
  const waiting = gate.run(async () => "waiting");
  release();
  await first;
  expect(await waiting).toEqual({ ran: true, value: "waiting" });
  // And the place was given back once, not twice.
  let running = 0;
  const both = [1, 2].map(() =>
    gate.run(async () => {
      running += 1;
      await Bun.sleep(5);
      return running--;
    })
  );
  expect((await Promise.all(both)).map((each) => each.ran && each.value)).toEqual([1, 1]);
});

test("a call taken back does not count", () => {
  const limiter = createRateLimiter({ windowMs: 60_000, max: 1 });
  expect(limiter.isLimited("admin")).toBe(false);
  limiter.refund("admin");
  expect(limiter.isLimited("admin")).toBe(false);
  expect(limiter.isLimited("admin")).toBe(true);
});

function post(body: BodyInit, type = "application/json"): NextRequest {
  return new NextRequest("http://farm.lan/api/data", {
    method: "POST",
    headers: { "content-type": type },
    body,
  });
}

async function answer(from: NextRequest, maxBytes: number) {
  const result = await readJsonBody(from, maxBytes);
  if ("body" in result) return result.body;
  expect(result.response.headers.get("cache-control")).toBe("no-store");
  return result.response.status;
}

test("only JSON is read, whatever parameters its type carries", async () => {
  expect(await answer(post("{}", "text/plain"), 100)).toBe(415);
  expect(await answer(post("{}", "application/json-patch"), 100)).toBe(415);
  expect(await answer(post("{}", "Application/JSON; charset=utf-8"), 100)).toEqual({});
});

test("a body that declares no length is not read past the limit", async () => {
  let sent = 0;
  let cancelled = false;
  const endless = new ReadableStream<Uint8Array>({
    pull(controller) {
      sent += 1;
      controller.enqueue(new Uint8Array(1024));
    },
    cancel() {
      cancelled = true;
    },
  });
  expect(await answer(post(endless), 4096)).toBe(413);
  expect(cancelled).toBe(true);
  expect(sent).toBeLessThan(10);
});

test("the limit is in bytes, not in characters", async () => {
  const text = JSON.stringify("ğ".repeat(60));
  expect(await answer(post(text), 100)).toBe(413);
  expect(await answer(post(text), 200)).toBe("ğ".repeat(60));
});
