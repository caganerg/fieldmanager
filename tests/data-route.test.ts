import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, expect, test } from "bun:test";
import { NextRequest } from "next/server";

import { GET, PUT } from "@/app/api/data/route";
import { emptyData } from "@/lib/field-data";
import { authenticate, createSession } from "@/lib/server/auth-store";
import { SESSION_COOKIE } from "@/lib/server/session";

/**
 * `/api/data` as a request meets it, against real databases. `store.test.ts`
 * pins what the store refuses; this pins what the route answers when it does.
 */

let directory: string;
const environment = { ...process.env };

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), "fieldmanager-route-"));
  process.env.FIELDMANAGER_DATA_DIR = directory;
  delete process.env.FIELDMANAGER_ADMIN_PASSWORD;
});

afterEach(() => {
  process.env = { ...environment };
  rmSync(directory, { recursive: true, force: true });
});

async function signIn(): Promise<string> {
  const account = await authenticate("admin", "admin");
  if (!account) throw new Error("the seeded administrator could not sign in");
  const { token } = await createSession(account.id);
  return `${SESSION_COOKIE}=${token}`;
}

function put(cookie: string, body: unknown): Promise<Response> {
  return PUT(
    new NextRequest("http://localhost/api/data", {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  );
}

const farm = {
  ...emptyData(),
  fields: [
    {
      id: "fld-1",
      name: "145 Ada 2 Parsel",
      coordinates: [
        [38.72, 35.48],
        [38.721, 35.48],
        [38.721, 35.482],
      ],
    },
  ],
  groups: [{ id: "grp-1", name: "Kuzey" }],
};

test("a PUT that leaves data out is answered 400 and erases nothing", async () => {
  const cookie = await signIn();
  expect((await put(cookie, { revision: 0, data: farm })).status).toBe(200);

  const withoutFields: Record<string, unknown> = { ...farm };
  delete withoutFields.fields;
  const bodies = [
    { revision: 1 },
    { revision: 1, data: null },
    { revision: 1, data: [] },
    { revision: 1, data: {} },
    { revision: 1, data: withoutFields },
  ];
  for (const body of bodies) {
    const response = await put(cookie, body);
    expect(response.status).toBe(400);
    expect(typeof (await response.json()).error).toBe("string");
  }

  const response = await GET(
    new NextRequest("http://localhost/api/data", { headers: { cookie } })
  );
  const stored = await response.json();
  expect(stored.revision).toBe(1);
  expect(stored.fields.map((field: { id: string }) => field.id)).toEqual(["fld-1"]);
  expect(stored.groups).toEqual([{ id: "grp-1", name: "Kuzey" }]);
});
