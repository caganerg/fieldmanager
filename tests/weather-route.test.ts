import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, expect, test } from "bun:test";
import { NextRequest } from "next/server";

import { GET } from "@/app/api/weather/route";
import { authenticate, createSession } from "@/lib/server/auth-store";
import { SESSION_COOKIE } from "@/lib/server/session";

/**
 * `/api/weather` spends a quota the whole installation shares, so it is behind
 * the session like everything else. OpenWeather is stood in for here: what is
 * pinned is who gets as far as asking it.
 */

let directory: string;
let upstream: string[];
const environment = { ...process.env };
const realFetch = globalThis.fetch;

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), "fieldmanager-weather-"));
  process.env.FIELDMANAGER_DATA_DIR = directory;
  delete process.env.FIELDMANAGER_ADMIN_PASSWORD;
  process.env.OPENWEATHER_API_KEY = "0123456789abcdef0123456789abcdef";

  upstream = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    upstream.push(url);
    return Response.json(
      url.includes("/forecast")
        ? { list: [{ dt_txt: "2026-11-12 12:00:00", main: { temp: 9 } }] }
        : { main: { temp: 11 }, weather: [{ icon: "01d" }] }
    );
  }) as unknown as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  process.env = { ...environment };
  rmSync(directory, { recursive: true, force: true });
});

async function signIn(): Promise<string> {
  const account = await authenticate("admin", "admin");
  if (!account) throw new Error("the seeded administrator could not sign in");
  const { token } = await createSession(account.id);
  return `${SESSION_COOKIE}=${token}`;
}

function get(cookie: string, address: string): Promise<Response> {
  return GET(
    new NextRequest("http://localhost/api/weather?lat=38.72&lon=35.48", {
      // Each test counts against an address of its own, as each client would.
      headers: { "x-forwarded-for": address, ...(cookie ? { cookie } : {}) },
    })
  );
}

test("a guest is turned away before OpenWeather is asked anything", async () => {
  const response = await get("", "10.0.0.1");
  expect(response.status).toBe(401);
  expect(typeof (await response.json()).error).toBe("string");
  expect(upstream).toEqual([]);
});

test("a signed-in account gets the weather, and no shared cache may keep it", async () => {
  const response = await get(await signIn(), "10.0.0.2");
  expect(response.status).toBe(200);

  const body = await response.json();
  expect(body.current.main.temp).toBe(11);
  expect(body.forecast).toHaveLength(1);
  expect(upstream).toHaveLength(2);

  // `public` would let a proxy in front of the app hand the answer to a guest.
  expect(response.headers.get("cache-control")).toBe("no-store");
});

test("a guest cannot use up the limit of the address it shares", async () => {
  // More than the window allows. Counted, these would lock out whoever is
  // signed in behind the same address.
  for (let attempt = 0; attempt < 30; attempt += 1) {
    expect((await get("", "10.0.0.3")).status).toBe(401);
  }
  expect((await get(await signIn(), "10.0.0.3")).status).toBe(200);
});
