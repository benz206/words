import assert from "node:assert/strict";
import { test } from "bun:test";
import { generateKeyPair, SignJWT } from "jose";
import { NextRequest } from "next/server";
import { DELETE, GET, POST } from "../app/api/auth/route";
import { googleIdentity } from "../lib/auth";

test("Google sign-in binds the account to its issuer, client, nonce, and token lifetime", async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: "https://accounts.google.com",
    aud: "wordbuzz-test",
    sub: "123456789012345678901",
    nonce: "current-nonce",
    iat: now,
    exp: now + 3600,
    name: " 123 ",
  };
  async function verify(changes: Partial<typeof claims>, key = publicKey) {
    const token = await new SignJWT({ ...claims, ...changes }).setProtectedHeader({ alg: "RS256" }).sign(privateKey);
    return googleIdentity(token, claims.aud, claims.nonce, async () => key);
  }
  assert.deepEqual(await verify({}), { sub: claims.sub, name: "123" });
  for (const change of [
    { iss: "https://issuer.example" }, { aud: "other-client" }, { nonce: "other-nonce" },
    { iat: now + 120 }, { exp: now - 1 }, { sub: "" }, { iat: undefined }, { exp: undefined },
  ]) {
    assert.equal(await verify(change), null, JSON.stringify(change));
  }
  const other = await generateKeyPair("RS256");
  assert.equal(await verify({}, other.publicKey), null);
});

test("changing the sign-in session requires a matching browser origin", async () => {
  const url = "https://wordbuzz.example/api/auth";
  for (const method of ["POST", "DELETE"]) {
    const handler = method === "POST" ? POST : DELETE;
    for (const origin of ["https://other.example", "null", ""]) {
      const request = new NextRequest(url, { method, headers: { origin } });
      assert.equal((await handler(request)).status, 403);
    }
  }
  const proxied = new NextRequest("https://localhost:3000/api/auth", {
    method: "DELETE", headers: { host: "wordbuzz.example", origin: "https://wordbuzz.example" },
  });
  assert.equal((await DELETE(proxied)).status, 200);
});

test("checking the home page session as a guest does not start sign-in", async () => {
  const response = await GET(new NextRequest("https://wordbuzz.example/api/auth?session=1"));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { profile: null });
  assert.equal(response.headers.get("set-cookie"), null);
});
