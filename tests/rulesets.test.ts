import assert from "node:assert/strict";
import { test } from "bun:test";
import { addBot } from "../app/api/game/bots.ts";
import { apply, createBattle, createRoom, finishRound, GameStore } from "../app/api/game/engine.ts";
import type { Room } from "../app/api/game/store.ts";
import type { BotLevel, Rules } from "../app/game.ts";

const board = Array.from("STAR" + "ELIN" + "ODES" + "ATRE");
const paths = {
  STAIR: [0, 1, 2, 6, 3], TREES: [13, 14, 10, 15, 11], TOLED: [13, 8, 5, 4, 9],
  TALE: [1, 2, 5, 4], REED: [14, 15, 10, 9], SEEN: [11, 15, 10, 7],
};
type Word = keyof typeof paths;
const levels: BotLevel[] = ["bumble", "hornet", "queen"];

function seated(room: Room, name: string) {
  const player = room.players.find(entry => entry.name === name);
  assert(player, name);
  return player;
}

function act(room: Room, name: string, action: string, now: number, fields: Record<string, unknown> = {}) {
  const { token, userId } = seated(room, name);
  const request = { action, token, round: room.number, settingsRevision: room.settingsRevision, ...fields };
  const { reply, changed } = apply(room, request, now, userId);
  assert("game" in reply && reply.game.game !== "book");
  return { game: reply.game, changed };
}

function spell(room: Room, name: string, word: Word, now: number) {
  return act(room, name, "submit", now, { path: paths[word] }).game;
}

function lobby(guests: string[], bots: BotLevel[] = []) {
  const { room } = createRoom("TEST", false, "Ava", 0);
  for (const level of bots) addBot(room, level);
  for (const name of guests) apply(room, { action: "join", name }, 0);
  return room;
}

function begin(room: Room, rules: Rules, moves: { at: number; bot: string; word: Word }[] = []) {
  room.rules = rules;
  act(room, "Ava", "start", 0);
  assert(room.round?.phase === "playing");
  room.round.board = board;
  room.round.moves = moves.map(({ at, bot, word }) => ({ at, botId: seated(room, bot).id, word, path: paths[word] }));
  return room;
}

test("a claimed word scores only for the player who found it first", () => {
  const room = begin(lobby(["Ben"]), "claim");
  assert.deepEqual(spell(room, "Ava", "STAIR", 4_000).taken, []);
  assert.throws(() => spell(room, "Ben", "STAIR", 4_001), { status: 409, message: "Someone already claimed that word." });
  assert.throws(() => spell(room, "Ava", "STAIR", 4_001), /You already found/);
  const game = spell(room, "Ben", "TALE", 4_002);
  assert.deepEqual([game.found, game.taken], [["TALE"], ["STAIR"]]);
  assert.deepEqual(game.players.map(player => player.score), [800, 400]);
});

test("players in a race score the same word without learning what the others found", () => {
  const room = begin(lobby(["Ben"]), "race");
  spell(room, "Ava", "STAIR", 4_000);
  const game = spell(room, "Ben", "STAIR", 4_001);
  assert.deepEqual(game.players.map(player => player.score), [800, 800]);
  assert.deepEqual([game.taken, game.stings], [[], []]);
});

test("a five-letter word sticks its tiles for a rival until the honey expires", () => {
  const room = begin(lobby(["Ben"]), "sting");
  assert.deepEqual(spell(room, "Ava", "TALE", 4_000).stings, []);
  const { stings } = spell(room, "Ava", "STAIR", 5_000);
  const honey = { by: seated(room, "Ava").id, target: seated(room, "Ben").id, tiles: paths.STAIR, until: 10_000 };
  assert.deepEqual(stings, [honey]);
  assert.throws(() => spell(room, "Ben", "TALE", 9_999), { status: 409, message: "Those tiles are stuck in honey." });
  const free = spell(room, "Ben", "REED", 9_999);
  assert.deepEqual([free.found, free.stings], [["REED"], [honey]]);
  const thawed = spell(room, "Ben", "TALE", 10_000);
  assert.deepEqual([thawed.found, thawed.stings], [["REED", "TALE"], []]);
});

test("honey lands on the best rival who is not already stuck", () => {
  const room = begin(lobby(["Ben", "Cam"]), "sting");
  const [ava, ben, cam] = room.players.map(player => player.id);
  spell(room, "Cam", "REED", 4_000);
  spell(room, "Ava", "STAIR", 5_000);
  spell(room, "Ava", "TREES", 5_001);
  const stuck = spell(room, "Ava", "TOLED", 5_002);
  assert.deepEqual(stuck.stings.map(({ by, target }) => [by, target]), [[ava, cam], [ava, ben]]);
  assert.equal(stuck.players[0].score, 2_400);
  const tied = begin(lobby(["Ben", "Cam"]), "sting");
  assert.equal(spell(tied, "Cam", "STAIR", 4_000).stings[0].target, seated(tied, "Ava").id);
});

test("the host picks the ruleset between rounds, which clears ready checks", () => {
  const room = lobby(["Ben"]);
  const settings = { size: 4, duration: 90 };
  act(room, "Ben", "ready", 1, { ready: true });
  for (const rules of ["chess", "toString", 1, null]) {
    assert.throws(() => act(room, "Ava", "settings", 1, { ...settings, rules }), { status: 400 });
  }
  const kept = act(room, "Ava", "settings", 1, settings).game;
  assert.deepEqual([kept.rules, kept.settingsRevision, kept.roster[1].ready], ["race", 0, true]);
  const changed = act(room, "Ava", "settings", 1, { ...settings, rules: "claim" }).game;
  assert.deepEqual([changed.rules, changed.settingsRevision, changed.roster[1].ready], ["claim", 1, false]);
  assert.equal(act(room, "Ava", "settings", 1, settings).game.rules, "claim");
});

test("only the host adds and removes bots, between multiplayer rounds and within eight seats", () => {
  const room = lobby(["Ben"]);
  act(room, "Ben", "ready", 1, { ready: true });
  assert.throws(() => act(room, "Ben", "addBot", 1, { level: "queen" }), { status: 403 });
  assert.throws(() => act(room, "Ava", "addBot", 1, { level: "wasp" }), { status: 400 });
  for (const level of ["queen", "queen", "bumble", "queen"]) act(room, "Ava", "addBot", 1, { level });
  const { game } = act(room, "Ava", "removeBot", 1, { playerId: seated(room, "Queen Bee").id });
  assert.deepEqual(game.roster.map(({ name, bot, ready }) => [name, bot, ready]), [
    ["Ava", undefined, false], ["Ben", undefined, true],
    ["Queen Bee 2", "queen", true], ["Bumble", "bumble", true], ["Queen Bee 3", "queen", true],
  ]);
  assert.equal(game.settingsRevision, 0);
  assert.throws(() => act(room, "Ava", "removeBot", 1, { playerId: seated(room, "Ben").id }), { status: 400 });
  for (let seat = 5; seat < 12; seat++) act(room, "Ava", "addBot", 1, { level: "hornet" });
  assert.throws(() => act(room, "Ava", "addBot", 1, { level: "hornet" }), { status: 409 });
  act(room, "Ava", "start", 1);
  assert.throws(() => act(room, "Ava", "removeBot", 2, { playerId: seated(room, "Hornet").id }), { status: 409 });
  const { room: solo } = createRoom("SOLO", true, "Ava", 0);
  assert.throws(() => act(solo, "Ava", "addBot", 4_000, { level: "queen" }), { status: 409 });
});

test("bots score while nobody submits, only inside the round, and the view never reveals their plans", () => {
  for (const level of levels) {
    const { room } = createBattle("QZXJ", "Ava", 0, level);
    assert(room.round?.phase === "playing");
    const planned = room.round.moves.map(move => move.word);
    assert.equal(new Set(planned).size, planned.length);
    const absent = structuredClone(room);
    let previous = act(room, "Ava", "poll", 4_000).game;
    assert.equal(previous.players[1].score, 0);
    for (let now = 5_000; now < 94_000; now += 1_000) {
      const { game, changed } = act(room, "Ava", "poll", now);
      if (game.players[1].score > previous.players[1].score) assert(changed);
      const text = JSON.stringify(game);
      assert(!planned.some(word => text.includes(`"${word}"`)));
      previous = game;
    }
    assert(previous.players[1].score > 0);
    const results = act(room, "Ava", "poll", 94_000).game;
    assert.equal(results.phase, "results");
    assert.deepEqual([results.players[1].score, results.players[1].wordCount], [previous.players[1].score, planned.length]);
    assert.equal(act(absent, "Ava", "poll", 200_000).game.players[1].score, results.players[1].score);
  }
});

test("a bot loses words that are already claimed or stuck in honey", () => {
  const claimed = begin(lobby([], ["hornet"]), "claim", [{ at: 6_000, bot: "Hornet", word: "STAIR" }, { at: 7_000, bot: "Hornet", word: "REED" }]);
  spell(claimed, "Ava", "STAIR", 5_000);
  assert.deepEqual(act(claimed, "Ava", "poll", 8_000).game.taken, ["REED"]);
  const stuck = begin(lobby([], ["hornet"]), "sting", [{ at: 9_000, bot: "Hornet", word: "TALE" }, { at: 10_000, bot: "Hornet", word: "SEEN" }]);
  spell(stuck, "Ava", "STAIR", 5_000);
  assert.equal(act(stuck, "Ava", "poll", 11_000).game.players[1].score, 400);
  assert.deepEqual(seated(stuck, "Hornet").found, ["SEEN"]);
});

test("a bot's move takes effect at its own time however late the room hears about it", () => {
  const room = begin(lobby([], ["queen"]), "sting", [{ at: 6_000, bot: "Queen Bee", word: "STAIR" }]);
  assert.throws(() => spell(structuredClone(room), "Ava", "TALE", 10_999), /honey/);
  assert.deepEqual(spell(room, "Ava", "TALE", 11_000).found, ["TALE"]);
});

test("a room ends when its last person leaves or goes quiet, whatever bots remain", async () => {
  const store = new GameStore();
  const battle = { action: "battle", name: "Ava", level: "queen" };
  const left = await store.dispatch(battle, 0);
  assert("game" in left && left.session);
  await store.dispatch({ ...left.session, action: "leave" }, 5_000);
  await assert.rejects(store.dispatch({ action: "join", name: "Ben", code: left.session.code }, 5_001), { status: 404 });
  const room = lobby([], ["queen"]);
  apply(room, { action: "join", name: "Ben" }, 45_000);
  assert.deepEqual(room.players.map(player => player.name), ["Ben"]);
  assert.equal(room.hostId, room.players[0].id);
});

test("the host role skips bots when the host leaves, goes quiet or hands it over", () => {
  const left = lobby(["Ben"], ["bumble"]);
  assert.throws(() => act(left, "Ava", "transfer", 1, { playerId: seated(left, "Bumble").id }), { status: 400 });
  const quiet = structuredClone(left);
  apply(left, { action: "leave", token: seated(left, "Ava").token }, 1);
  assert.equal(left.hostId, seated(left, "Ben").id);
  act(quiet, "Ben", "poll", 30_000);
  const { game } = act(quiet, "Ben", "poll", 45_001);
  assert.equal(game.hostId, seated(quiet, "Ben").id);
  assert.deepEqual(game.roster.map(player => player.name), ["Bumble", "Ben"]);
});

test("a public room lists its bots as players, stays quiet between polls and leaves with its people", async () => {
  const store = new GameStore();
  const created = await store.dispatch({ action: "create", name: "Ava", isPublic: true }, 60_000);
  assert("game" in created && created.session);
  const added = await store.dispatch({ ...created.session, action: "addBot", level: "bumble", round: 0 }, 60_001);
  assert("game" in added);
  const polled = await store.dispatch({ ...created.session, action: "poll" }, 60_002);
  assert("game" in polled);
  assert.equal(polled.game.revision, added.game.revision);
  const [entry] = await store.list(105_000);
  assert.deepEqual([entry.players, entry.rules], [2, "race"]);
  assert.deepEqual(await store.list(105_001), []);
});

test("beating only bots earns a room trophy but no profile win", () => {
  const { room } = createBattle("TEST", "Ava", 0, "bumble", "race", "account");
  assert(room.round?.phase === "playing");
  room.players[0].score = 100_000;
  const crowded = structuredClone(room);
  assert.deepEqual(finishRound(room, room.round), [{ userId: "account", stats: { rounds: 1, wins: 0 } }]);
  assert.deepEqual(room.players.map(player => player.wins), [1, 0]);
  assert(crowded.round?.phase === "playing");
  crowded.players.push({ ...structuredClone(crowded.players[0]), id: "ben", userId: undefined, score: 0 });
  assert.deepEqual(finishRound(crowded, crowded.round), [{ userId: "account", stats: { rounds: 1, wins: 1 } }]);
});

test("a battle opens a private room against one bot with the round already counting down", async () => {
  const store = new GameStore();
  const battle = { action: "battle", name: "Ava", level: "hornet", rules: "claim", isPublic: true };
  for (const invalid of [{ level: "wasp" }, { level: undefined }, { rules: "chess" }, { name: " " }]) {
    await assert.rejects(store.dispatch({ ...battle, ...invalid }, 0), { status: 400 });
  }
  const reply = await store.dispatch(battle, 0);
  assert("game" in reply && reply.session);
  const { game, session } = reply;
  assert.deepEqual([game.mode, game.phase, game.rules, game.isPublic, game.endsAt], ["multi", "countdown", "claim", false, 94_000]);
  assert.deepEqual(game.players.map(({ name, bot }) => [name, bot]), [["Ava", undefined], ["Hornet", "hornet"]]);
  assert.equal(game.hostId, game.youId);
  const later = await store.dispatch({ ...session, action: "poll" }, 40_000);
  assert("game" in later);
  assert(later.game.players[1].score > 0);
  assert.deepEqual(await store.list(40_001), []);
});
