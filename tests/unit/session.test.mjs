import { test } from "node:test";
import assert from "node:assert/strict";
import { signPinToken, verifyPinToken } from "../../lib/pin-lock.ts";
import { safeNext } from "../../lib/session-context.ts";

const me = { userId: "u1", businessId: "b1", pinVersion: "1" };

test("an unlock works only for the same user, business, PIN and secret, until it expires", async () => {
  const token = await signPinToken("secret", me, Date.now() + 1000);
  assert.equal(await verifyPinToken("secret", me, token), true);
  for (const other of [{ ...me, userId: "u2" }, { ...me, businessId: "b2" }, { ...me, pinVersion: "2" }]) {
    assert.equal(await verifyPinToken("secret", other, token), false);
  }
  assert.equal(await verifyPinToken("other", me, token), false);
  assert.equal(await verifyPinToken("secret", me, await signPinToken("secret", me, Date.now() - 1)), false);
  const [, sig] = token.split(".");
  for (const bad of [undefined, "", "x", `9${token}`, `${Date.now() + 9e6}.${sig}`]) assert.equal(await verifyPinToken("secret", me, bad), false);
});

test("redirects stay inside the app", () => {
  for (const ok of ["/admin", "/admin/clients/1?tab=a", "/admin?x=1"]) assert.equal(safeNext(ok), ok);
  for (const bad of [null, "", "https://evil.in", "//evil.in", "/administrator", "/admin\\@evil.in", "/admin/\\evil.in", "javascript:alert(1)"]) assert.equal(safeNext(bad), "/admin");
});

test("a missing or short PIN secret counts as not set", async () => {
  const { pinSecret } = await import("../../lib/pin-lock.ts");
  const before = process.env.APP_PIN_SECRET;
  for (const weak of [undefined, "", "1234", " ".repeat(40)]) {
    if (weak === undefined) delete process.env.APP_PIN_SECRET;
    else process.env.APP_PIN_SECRET = weak;
    assert.equal(pinSecret(), null);
  }
  process.env.APP_PIN_SECRET = "x".repeat(32);
  assert.equal(pinSecret(), "x".repeat(32));
  if (before === undefined) delete process.env.APP_PIN_SECRET;
  else process.env.APP_PIN_SECRET = before;
});
