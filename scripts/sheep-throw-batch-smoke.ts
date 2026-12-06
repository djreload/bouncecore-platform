import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { createChatSheepThrow, createChatSheepThrowBatch } from "@/lib/chat/sheep-throw-service";
import { defaultSheepThrowSettings } from "@/lib/chat/sheep-throw-settings";

// Run only against an empty disposable database after applying the project migrations.
const database = new URL(process.env.DATABASE_URL ?? "http://invalid");
if (!/^\/bouncecore_throw_smoke_[a-z0-9_]+$/.test(database.pathname) || process.env.THROW_SMOKE_CONFIRM !== "ISOLATED_DATABASE_ONLY") {
  throw new Error("Throw smoke tests require a disposable bouncecore_throw_smoke_* database and THROW_SMOKE_CONFIRM=ISOLATED_DATABASE_ONLY.");
}
process.env.REDIS_URL = "";

async function settings(cooldownSeconds: number) {
  await prisma.appSetting.upsert({
    where: { key: "chat.sheep_throw" },
    create: { key: "chat.sheep_throw", value: { ...defaultSheepThrowSettings, cooldownSeconds } },
    update: { value: { ...defaultSheepThrowSettings, cooldownSeconds } }
  });
}

async function snapshot(userId: string) {
  return {
    balance: (await prisma.starWallet.findUniqueOrThrow({ where: { userId } })).balance,
    throws: await prisma.chatSheepThrow.count(),
    messages: await prisma.chatMessage.count()
  };
}

try {
  assert.equal(await prisma.user.count(), 0, "The disposable database must be empty.");
  const supporter = await prisma.role.create({ data: { name: "supporter" } });
  for (const [id, isSupporter] of [["sender", true], ["concurrent", true], ["cooldown", true], ["one", false], ["two", false], ["three", false]] as const) {
    await prisma.user.create({ data: { id, email: `${id}@example.invalid`, displayName: id, status: "active", emailVerifiedAt: new Date(), ...(isSupporter ? { roles: { create: { roleId: supporter.id } } } : {}) } });
    await prisma.authSession.create({ data: { userId: id, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
    if (isSupporter) await prisma.starWallet.create({ data: { userId: id, balance: id === "concurrent" ? 10 : 100 } });
  }
  const room = await prisma.chatRoom.create({ data: { slug: "live", name: "Isolated throw test", type: "live" } });
  const channel = await prisma.streamChannel.create({ data: { slug: "test", title: "Isolated test stream" } });
  await prisma.streamSession.create({ data: { channelId: channel.id, startedAt: new Date(Date.now() - 60_000) } });
  await settings(300);

  const group = await createChatSheepThrowBatch(room.id, "sender", ["one", "two", "one", "three"], "sheep");
  assert.equal(group.throws.length, 3);
  assert.equal(group.costStars, 20);
  assert.equal(group.balance, 80);
  assert.equal(group.freeThrowApplied, true);
  assert.deepEqual(group.throws.map((item) => item.sheepThrow.targetUserId), ["one", "two", "three"]);
  const baseline = await snapshot("sender");
  await assert.rejects(createChatSheepThrowBatch(room.id, "sender", ["one", "two"], "sheep"), /cooldown/);
  assert.deepEqual(await snapshot("sender"), baseline);
  console.log("PASS: unique recipients, one free credit, exact debit, targeted deliveries, cooldown");

  await settings(0);
  await prisma.authSession.updateMany({ where: { userId: "two" }, data: { revokedAt: new Date() } });
  await assert.rejects(createChatSheepThrowBatch(room.id, "sender", ["one", "two"], "sheep"), /online and active/);
  assert.deepEqual(await snapshot("sender"), baseline);
  await prisma.authSession.updateMany({ where: { userId: "two" }, data: { revokedAt: null } });
  await prisma.starWallet.update({ where: { userId: "sender" }, data: { balance: 5 } });
  const lowBalance = await snapshot("sender");
  await assert.rejects(createChatSheepThrowBatch(room.id, "sender", ["one", "two"], "sheep"), /20 stars/);
  assert.deepEqual(await snapshot("sender"), lowBalance);
  await assert.rejects(createChatSheepThrowBatch(room.id, "one", ["two"], "sheep"), /Only supporters/);
  await assert.rejects(createChatSheepThrowBatch(room.id, "sender", ["one"], "disabled-sprite"), /available throwable/);
  console.log("PASS: offline recipient, insufficient funds, permission, and unavailable sprite leave group uncharged");

  const concurrent = await Promise.allSettled([
    createChatSheepThrowBatch(room.id, "concurrent", ["one", "three"], "sheep"),
    createChatSheepThrowBatch(room.id, "concurrent", ["one", "three"], "sheep")
  ]);
  assert.equal(concurrent.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal((await snapshot("concurrent")).balance, 0);
  assert.equal(await prisma.chatSheepThrow.count({ where: { throwerId: "concurrent" } }), 2);
  await settings(300);
  const cooldown = await Promise.allSettled([
    createChatSheepThrowBatch(room.id, "cooldown", ["one", "three"], "sheep"),
    createChatSheepThrowBatch(room.id, "cooldown", ["one", "three"], "sheep")
  ]);
  assert.equal(cooldown.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal((await snapshot("cooldown")).balance, 90);
  console.log("PASS: concurrent requests cannot reuse free entitlement, overspend, or bypass cooldown");

  await settings(0);
  await prisma.starWallet.update({ where: { userId: "sender" }, data: { balance: 100 } });
  const beforeFailure = await snapshot("sender");
  // Inject a late delivery failure to prove earlier inserts and the wallet debit roll back together.
  await prisma.$executeRawUnsafe(`CREATE FUNCTION throw_smoke_reject() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."targetUserId" = 'two' THEN RAISE EXCEPTION 'intentional smoke failure'; END IF; RETURN NEW; END; $$`);
  await prisma.$executeRawUnsafe(`CREATE TRIGGER throw_smoke_reject BEFORE INSERT ON "ChatSheepThrow" FOR EACH ROW EXECUTE FUNCTION throw_smoke_reject()`);
  await assert.rejects(createChatSheepThrowBatch(room.id, "sender", ["one", "two"], "sheep"));
  assert.deepEqual(await snapshot("sender"), beforeFailure);
  await prisma.$executeRawUnsafe(`DROP TRIGGER throw_smoke_reject ON "ChatSheepThrow"`);
  await prisma.$executeRawUnsafe(`DROP FUNCTION throw_smoke_reject()`);
  const targetMessage = await prisma.chatMessage.create({ data: { roomId: room.id, userId: "one", body: "Test target" } });
  const single = await createChatSheepThrow(room.id, "sender", targetMessage.id, "sheep");
  assert.equal(single.targetUserId, "one");
  assert.equal((await snapshot("sender")).balance, 90);
  console.log("PASS: late delivery failure rolls back all charges and messages; existing single-message throws still work");
} finally {
  await prisma.$disconnect();
}
