import assert from "node:assert/strict";
import { test } from "bun:test";
import { NextRequest } from "next/server";
import { GET, POST } from "../app/api/friends/route";

const url = "https://wordbuzz.example/api/friends";

test("guests cannot open a friends list or send a request", async () => {
  const get = await GET(new NextRequest(url));
  const post = await POST(new NextRequest(url, {
    method: "POST", headers: { origin: "https://wordbuzz.example" },
    body: JSON.stringify({ action: "request", code: "ABCD123456" }),
  }));
  for (const response of [get, post]) {
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { error: "Sign in to use friends." });
  }
});

test("a foreign or missing origin cannot change a friendship using a browser session", async () => {
  for (const origin of ["https://other.example", "null", ""]) {
    const response = await POST(new NextRequest(url, {
      method: "POST",
      headers: { origin, cookie: `__Host-wordbuzz-session=${"a".repeat(43)}` },
      body: JSON.stringify({ action: "remove", code: "ABCD123456" }),
    }));
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
});
