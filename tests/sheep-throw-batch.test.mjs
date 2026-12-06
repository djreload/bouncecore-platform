import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { maxSheepThrowRecipients, normalizeSheepThrowRecipients, sheepThrowGroupCost } from "../src/lib/chat/sheep-throw-batch-core.ts";

test("group throws charge once per unique recipient and apply only one free throw", () => {
  const recipients = normalizeSheepThrowRecipients(["one", "two", "one", " three "], "sender");
  assert.deepEqual(recipients, ["one", "two", "three"]);
  assert.equal(sheepThrowGroupCost(recipients.length, 10, false), 30);
  assert.equal(sheepThrowGroupCost(recipients.length, 10, true), 20);
  assert.equal(sheepThrowGroupCost(1, 10, true), 0);
  assert.equal(sheepThrowGroupCost(0, 10, true), 0);
  assert.equal(sheepThrowGroupCost(50, 0, false), 0);
});

test("group throws reject self targets, malformed recipients, and oversized groups", () => {
  for (const value of [null, "one", [], [""], [42], ["sender"], ["x".repeat(101)], Array.from({ length: maxSheepThrowRecipients + 1 }, (_, i) => `person-${i}`)]) {
    assert.throws(() => normalizeSheepThrowRecipients(value, "sender"));
  }
  assert.equal(normalizeSheepThrowRecipients(Array.from({ length: 50 }, (_, i) => `person-${i}`), "sender").length, 50);
  assert.throws(() => sheepThrowGroupCost(-1, 10, false));
  assert.throws(() => sheepThrowGroupCost(51, 10, false));
  assert.throws(() => sheepThrowGroupCost(1, -10, false));
});

test("single and group throws share a locked atomic wallet and delivery transaction", () => {
  const service = readFileSync(new URL("../src/lib/chat/sheep-throw-service.ts", import.meta.url), "utf8");
  assert.match(service, /SELECT id FROM "User" WHERE id = \$\{throwerId\} FOR UPDATE/);
  const lock = service.indexOf('SELECT id FROM "User"');
  const cooldown = service.indexOf("const latestThrow = await tx.chatSheepThrow.findFirst");
  const targets = service.indexOf("const targets = await Promise.all");
  const debit = service.indexOf("tx.starWallet.updateMany");
  const delivery = service.indexOf("tx.chatSheepThrow.create");
  assert.ok(lock < cooldown && cooldown < targets && targets < debit && debit < delivery);
  assert.match(service, /const result = await createSheepThrowGroup\(roomId, throwerId, \[\{ targetMessageId, targetUserId \}\], spriteId\)/);
  assert.match(service, /return createSheepThrowGroup\(roomId, throwerId, recipientIds/);
});

test("mobile throwing stays supporter-only with private uncached options and verified same-origin submissions", () => {
  const route = readFileSync(new URL("../src/app/api/chat/sheep-throws/compose/route.ts", import.meta.url), "utf8");
  const menu = readFileSync(new URL("../src/components/navigation/public-mobile-menu.tsx", import.meta.url), "utf8");
  const shell = readFileSync(new URL("../src/components/layout/public-shell.tsx", import.meta.url), "utf8");
  assert.match(route, /hasRole\(user, "supporter"\)/);
  assert.match(route, /private, no-store/);
  assert.match(route, /origin !== appOrigin\(request\)/);
  assert.match(route, /createChatSheepThrowBatch/);
  assert.match(shell, /currentUserCanThrow=\{hasRole\(user, "supporter"\)\}/);
  assert.match(menu, /canThrow=\{currentUserCanThrow\}/);
});
