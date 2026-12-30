import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, expect, test } from "bun:test";
import { NextRequest } from "next/server";

import { GET, PUT } from "@/app/api/data/route";
import { GET as GET_FIELDS } from "@/app/api/fields/route";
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

test("a save that is taken answers with the revision, and one that is not with the document", async () => {
  const cookie = await signIn();
  const taken = await put(cookie, { revision: 0, data: farm });
  expect(await taken.json()).toEqual({ revision: 1 });

  const refused = await put(cookie, { revision: 0, data: emptyData() });
  expect(refused.status).toBe(409);
  const document = await refused.json();
  expect(document.revision).toBe(1);
  expect(document.fields).toHaveLength(1);
});

function get(cookie: string, query = ""): Promise<Response> {
  return GET(
    new NextRequest(`http://localhost/api/data${query}`, { headers: cookie ? { cookie } : {} })
  );
}

test("asking whether anything changed costs no document when nothing has", async () => {
  const cookie = await signIn();
  expect((await put(cookie, { revision: 0, data: farm })).status).toBe(200);

  const current = await get(cookie, "?since=1");
  expect(current.status).toBe(204);
  expect(await current.text()).toBe("");

  // Any other revision, behind or ahead, gets the document: a database put back
  // from a backup has a lower one.
  for (const query of ["?since=0", "?since=2"]) {
    const moved = await get(cookie, query);
    expect(moved.status).toBe(200);
    expect((await moved.json()).revision).toBe(1);
  }

  // Not a revision, so not a question about one.
  for (const query of ["?since=", "?since=abc", "?since=1.5", "?since=-1"]) {
    expect((await get(cookie, query)).status).toBe(200);
  }
});

test("a guest learns nothing from the question", async () => {
  const cookie = await signIn();
  expect((await put(cookie, { revision: 0, data: farm })).status).toBe(200);

  for (const query of ["?since=0", "?since=1"]) {
    const response = await get("", query);
    expect(response.status).toBe(401);
  }
});

test("the field names are for a session, and are the names alone", async () => {
  const cookie = await signIn();
  await put(cookie, { revision: 0, data: farm });
  const ask = (headers: Record<string, string>) =>
    GET_FIELDS(new NextRequest("http://localhost/api/fields", { headers }));

  expect((await ask({})).status).toBe(401);
  const response = await ask({ cookie });
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual({
    fields: [{ id: "fld-1", name: "145 Ada 2 Parsel" }],
  });
});
