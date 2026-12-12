import assert from "node:assert/strict";
import { test } from "bun:test";
import { crossedTiles } from "../app/board";
import { GameStore, solveBoard } from "../app/api/game/engine.ts";
import { scoreWord, wordProblem, type Session } from "../app/game.ts";

async function enter(store: GameStore, action: "solo" | "create" | "join", name: string, code?: string) {
  const reply = await store.dispatch({ action, name, code }, 0);
  assert("game" in reply && reply.session);
  return { session: reply.session, game: reply.game };
}

async function play(store: GameStore, session: Session, action: string, now: number, round?: number, path?: number[]) {
  const reply = await store.dispatch({ ...session, action, round, path }, now);
  assert("game" in reply);
  return reply.game;
}

test("word scores reward each extra letter from six onward", () => {
  const words = ["AT", "CAT", "STAR", "PLANT", "PLANET", "PLANETS", "STARFISH", "STARLIGHT", "STARGAZING"]
  assert.deepEqual(words.map(scoreWord), [0, 100, 400, 800, 1400, 1800, 2200, 2600, 3000])
  assert.equal(scoreWord("INCOMPREHENSIBLE"), 5400)
})

test("local rejection handles short and repeated words while the dictionary loads", () => {
  assert.equal(wordProblem("AT", []), "Too short");
  assert.equal(wordProblem("DOG", ["DOG"]), "Already found");
  assert.equal(wordProblem("XYZ", []), undefined);
  const words = new Set(["DOG"]);
  assert.equal(wordProblem("XYZ", [], words), "Not a word");
  assert.equal(wordProblem("DOG", [], words), undefined);
});

test("fast swipes include intermediate letters and skip corners on diagonals", () => {
  const start = { x: 0.5, y: 0.5 };
  assert.deepEqual(crossedTiles(start, { x: 3.5, y: 0.5 }), [0, 1, 2, 3]);
  assert.deepEqual(crossedTiles(start, { x: 3.5, y: 3.5 }), [0, 5, 10, 15]);
  assert.deepEqual(crossedTiles({ x: 3.5, y: 3.5 }, start), [15, 10, 5, 0]);
});

test("short international words and original entries both appear in solutions", () => {
  const words = solveBoard(Array.from("BORXCATSXESTXXXX")).map(solution => solution.word);
  for (const word of ["BOR", "EST", "CATS"]) assert(words.includes(word), word);
});

test("solutions follow diagonals without wrapping a row or reusing tiles", () => {
  const solutions = solveBoard(Array.from("CXXX" + "XAXX" + "XXTX" + "XXXS"));
  assert.deepEqual(solutions.find(({ word }) => word === "CATS")?.path, [0, 5, 10, 15]);
  assert(!solutions.some(({ word }) => word === "TAT"));
  const edges = solveBoard(Array.from("XXXCATXXXXXXXXXX"));
  assert(!edges.some(({ word }) => word === "CAT"));
});

test("solo scores a word once, reveals solutions on finish, and clears the next board", async () => {
  const store = new GameStore();
  const { session, game } = await enter(store, "solo", "Ava");
  assert.equal(game.phase, "countdown");
  assert.equal(game.endsAt, 93_000);
  assert.deepEqual(game.solutions, []);
  const options = solveBoard(game.board);
  assert(options.length >= 65);
  const { word, path } = options[0];
  await assert.rejects(() => play(store, session, "submit", 2_999, game.round, path), /not started/);
  await assert.rejects(() => play(store, session, "end", 2_999, game.round), /active solo round/);
  const submit = (path: number[]) => play(store, session, "submit", 3_000, game.round, path);
  await assert.rejects(() => submit([0, 1, 0]), /once/);
  await assert.rejects(() => submit([0, 2, 3]), /neighboring/);
  await assert.rejects(() => submit([1, 2]), /three/);
  const after = await submit(path);
  assert.equal(after.phase, "playing");
  assert.deepEqual(after.found, [word]);
  assert.equal(after.players[0].score, scoreWord(word));
  await assert.rejects(() => submit(path), /already found/);
  const results = await play(store, session, "end", 3_010, game.round);
  assert.equal(results.phase, "results");
  assert.deepEqual(results.solutions, options);
  const next = await play(store, session, "rematch", 3_011, game.round);
  assert.equal(next.phase, "countdown");
  assert.equal(next.endsAt, 96_011);
  assert.equal(next.round, game.round + 1);
  assert.deepEqual(next.found, []);
  assert.deepEqual(next.solutions, []);
  assert.equal(next.players[0].score, 0);
  await assert.rejects(() => play(store, session, "submit", 6_011, game.round, path), /round has changed/);
});

test("players share a clock, can find the same word, and cannot submit at the deadline", async () => {
  const store = new GameStore();
  const host = await enter(store, "create", "Ava");
  assert.equal(host.game.phase, "lobby");
  await assert.rejects(() => play(store, host.session, "start", 0, 0), /second player/);
  const guest = await enter(store, "join", "Ben", host.session.code.toLowerCase());
  await assert.rejects(() => play(store, guest.session, "start", 1, 0), /host/);
  const round = await play(store, host.session, "start", 20, 0);
  const board = await play(store, guest.session, "poll", 21);
  assert.equal(round.phase, "countdown");
  assert.equal(board.phase, "countdown");
  assert.deepEqual(round.board, board.board);
  assert.equal(board.endsAt, 94_020);
  assert.equal(board.endsAt, round.endsAt);
  const { word, path } = solveBoard(board.board)[0];
  await assert.rejects(() => play(store, host.session, "submit", 4_019, round.round, path), /not started/);
  const started = await play(store, host.session, "submit", 4_020, round.round, path);
  assert.equal(started.phase, "playing");
  assert.deepEqual(started.board, board.board);
  assert.deepEqual((await play(store, guest.session, "poll", 4_021)).found, []);
  for (const tick of [30_000, 60_000]) {
    await play(store, host.session, "poll", tick);
    await play(store, guest.session, "poll", tick);
  }
  const found = await play(store, guest.session, "submit", 94_019, round.round, path);
  assert.deepEqual(found.players.map((player) => player.score), [scoreWord(word), scoreWord(word)]);
  await assert.rejects(() => play(store, guest.session, "submit", 94_020, round.round, path), /round is over/);
  const results = await play(store, host.session, "poll", 94_021);
  assert.equal(results.phase, "results");
  assert(results.solutions.some((solution) => solution.word === word));
  const poll = { ...host.session, action: "poll", hasResults: true };
  const unchanged = await store.dispatch({ ...poll, round: round.round }, 94_021);
  assert("game" in unchanged);
  assert.deepEqual(unchanged.game.solutions, []);
  const stale = await store.dispatch({ ...poll, round: round.round - 1 }, 94_021);
  assert("game" in stale);
  assert.deepEqual(stale.game.solutions, results.solutions);
  await assert.rejects(() => play(store, guest.session, "rematch", 94_022, round.round), /host/);
  const next = await play(store, host.session, "rematch", 94_023, round.round);
  assert.equal(next.phase, "countdown");
  assert.equal(next.endsAt, 188_023);
  assert.equal((await play(store, guest.session, "poll", 98_022)).phase, "countdown");
  assert.equal((await play(store, guest.session, "poll", 98_023)).phase, "playing");
});

test("a waiting player can join at the round deadline without changing its standings", async () => {
  const store = new GameStore();
  const host = await enter(store, "create", "Ava");
  const guest = await enter(store, "join", "Ben", host.session.code);
  const round = await play(store, host.session, "start", 0, 0);
  const join = { action: "join", name: "Cam", code: host.session.code };
  await assert.rejects(() => store.dispatch(join, 1), { status: 409, retryAfterMs: 93_999 });
  const { path } = solveBoard(round.board)[0];
  const scored = await play(store, host.session, "submit", 4_000, round.round, path);
  for (const now of [30_000, 60_000]) {
    await play(store, host.session, "poll", now);
    await play(store, guest.session, "poll", now);
  }
  await assert.rejects(() => store.dispatch(join, 93_999), { status: 409, retryAfterMs: 1 });
  const joined = await store.dispatch(join, 94_000);
  assert("game" in joined && joined.session);
  assert.equal(joined.game.phase, "results");
  assert.deepEqual(joined.game.players, scored.players);
  assert.deepEqual(joined.game.roster.map(player => player.name), ["Ava", "Ben", "Cam"]);
});

test("rooms enforce capacity, transfer host on leave, and expire after inactivity", async () => {
  const store = new GameStore();
  const host = await enter(store, "create", "Ava");
  const guest = await enter(store, "join", "Ben", host.session.code);
  for (let i = 0; i < 6; i++) await enter(store, "join", String(i), host.session.code);
  await assert.rejects(() => enter(store, "join", "Extra", host.session.code), /full/);
  await assert.rejects(() => play(store, { ...host.session, token: host.game.youId }, "poll", 1), /session has ended/);
  await store.dispatch({ ...host.session, action: "leave" }, 2);
  await assert.rejects(() => play(store, host.session, "poll", 3), /session has ended/);
  assert.equal((await play(store, guest.session, "poll", 4)).hostId, guest.game.youId);
  await assert.rejects(() => play(store, guest.session, "poll", 2 * 60 * 60_000 + 4), /Room not found/);
});

test("a connected guest becomes host when the original host stops polling", async () => {
  const store = new GameStore();
  const host = await enter(store, "create", "Ava");
  const guest = await enter(store, "join", "Ben", host.session.code);
  assert.equal((await play(store, guest.session, "poll", 44_999)).hostId, host.game.youId);
  const lobby = await play(store, guest.session, "poll", 45_000);
  assert.equal(lobby.hostId, guest.game.youId);
  assert.deepEqual(lobby.players.map((player) => player.id), [guest.game.youId]);
  await assert.rejects(() => play(store, host.session, "poll", 45_001), /session has ended/);
});

test("only the host can transfer leadership to another active player between multiplayer rounds", async () => {
  const store = new GameStore();
  const host = await enter(store, "create", "Ava");
  const guest = await enter(store, "join", "Ben", host.session.code);
  const transfer = { action: "transfer", playerId: guest.game.youId, round: 0 };
  await assert.rejects(() => store.dispatch({ ...guest.session, ...transfer }, 1), /Only the host/);
  await assert.rejects(() => store.dispatch({ ...host.session, ...transfer, playerId: host.game.youId }, 1), /another player/);
  await assert.rejects(() => store.dispatch({ ...host.session, ...transfer, playerId: "unknown" }, 1), /another player/);
  const lobby = await store.dispatch({ ...host.session, ...transfer }, 2);
  assert("game" in lobby);
  assert.equal(lobby.game.hostId, guest.game.youId);
  await assert.rejects(() => play(store, host.session, "start", 3, 0), /Only the host/);
  const round = await play(store, guest.session, "start", 4, 0);
  const giveBack = { ...guest.session, action: "transfer", playerId: host.game.youId };
  await assert.rejects(() => store.dispatch({ ...giveBack, round: 0 }, 5), /round has changed/);
  await assert.rejects(() => store.dispatch({ ...giveBack, round: round.round }, 5), /between multiplayer rounds/);
  await assert.rejects(() => store.dispatch({ ...giveBack, round: round.round }, 4_004), /between multiplayer rounds/);
  const solo = await enter(store, "solo", "Cam");
  await play(store, solo.session, "end", 3_006, solo.game.round);
  await assert.rejects(() => store.dispatch({ ...solo.session, ...transfer, round: solo.game.round }, 3_007), /between multiplayer rounds/);
});

test("guest and account players choose room names with the same validation", async () => {
  const store = new GameStore();
  const host = await enter(store, "create", "  Guest Bee  ");
  const join = { action: "join", code: host.session.code };
  const name = "B".repeat(24);
  const account = await store.dispatch({ ...join, name: ` ${name} ` }, 1, "account-id");
  assert("game" in account);
  assert.deepEqual(account.game.roster, [{ id: host.game.youId, name: "Guest Bee" }, { id: account.game.youId, name }]);
  for (const invalid of ["   ", "B".repeat(25), "A\u0000B", "Cam\n"]) {
    await assert.rejects(() => store.dispatch({ ...join, name: invalid }, 2), /name/);
    await assert.rejects(() => store.dispatch({ ...join, name: invalid }, 2, "another-account"), /name/);
  }
});

test("final standings stay fixed while players leave and join for the rematch", async () => {
  const store = new GameStore();
  const host = await enter(store, "create", "Ava");
  const guest = await enter(store, "join", "Ben", host.session.code);
  const round = await play(store, host.session, "start", 0, 0);
  const { path } = solveBoard(round.board)[0];
  await play(store, host.session, "submit", 4_000, round.round, path);
  for (const now of [30_000, 60_000]) {
    await play(store, host.session, "poll", now);
    await play(store, guest.session, "poll", now);
  }
  const results = await play(store, host.session, "poll", 94_000);
  await store.dispatch({ ...host.session, action: "leave" }, 94_001);
  const remaining = await play(store, guest.session, "poll", 94_002);
  assert.deepEqual(remaining.players, results.players);
  assert.equal(remaining.activeCount, 1);
  const joined = await store.dispatch({ action: "join", name: "Cam", code: host.session.code }, 94_003);
  assert("game" in joined && joined.session);
  assert.deepEqual(joined.game.players, results.players);
  assert.deepEqual(joined.game.roster, [{ id: guest.game.youId, name: "Ben" }, { id: joined.game.youId, name: "Cam" }]);
  const transfer = { ...guest.session, action: "transfer", round: round.round };
  await assert.rejects(() => store.dispatch({ ...transfer, playerId: host.game.youId }, 94_004), /another player/);
  await store.dispatch({ ...transfer, playerId: joined.game.youId }, 94_004);
  await assert.rejects(() => play(store, guest.session, "rematch", 94_005, round.round), /Only the host/);
  const next = await play(store, joined.session, "rematch", 94_005, round.round);
  assert.equal(next.code, host.session.code);
  assert.equal(next.round, round.round + 1);
  assert.deepEqual(next.players.map(player => player.name), ["Ben", "Cam"]);
  assert.deepEqual((await play(store, guest.session, "poll", 94_006)).board, next.board);
});

test("the last player can continue a multiplayer room after the round", async () => {
  const store = new GameStore();
  const host = await enter(store, "create", "Ava");
  const guest = await enter(store, "join", "Ben", host.session.code);
  const round = await play(store, host.session, "start", 0, 0);
  await store.dispatch({ ...host.session, action: "leave" }, 1);
  const results = await play(store, guest.session, "poll", 94_000);
  assert.equal(results.hostId, guest.game.youId);
  const next = await play(store, guest.session, "rematch", 94_001, round.round);
  assert.equal(next.phase, "countdown");
  assert.equal(next.activeCount, 1);
  assert.equal(next.round, round.round + 1);
});

test("a new host can join when all eight previous players have timed out", async () => {
  const store = new GameStore();
  const { session } = await enter(store, "create", "Ava");
  for (let i = 0; i < 7; i++) await enter(store, "join", String(i), session.code);
  const joined = await store.dispatch({ action: "join", name: "Ben", code: session.code }, 45_000);
  assert("game" in joined);
  assert.equal(joined.game.hostId, joined.game.youId);
  assert.equal(joined.game.players.length, 1);
});

test("overlapping submissions retain distinct words and score a duplicate once", async () => {
  const store = new GameStore();
  const { game, session } = await enter(store, "solo", "Ava");
  const [one, two] = solveBoard(game.board);
  const submit = (path: number[]) => play(store, session, "submit", 3_005, game.round, path);
  const [first, second, duplicate] = await Promise.allSettled([
    submit(one.path), submit(two.path), submit(one.path),
  ]);
  assert.equal(second.status, "fulfilled");
  const matching = [first, duplicate];
  assert.equal(matching.filter(reply => reply.status === "fulfilled").length, 1);
  const rejected = matching.find(reply => reply.status === "rejected");
  assert(rejected && rejected.reason instanceof Error);
  assert.match(rejected.reason.message, /already found/);
  const latest = await play(store, session, "poll", 3_006);
  assert.deepEqual(latest.found.toSorted(), [one.word, two.word].toSorted());
  assert.equal(latest.players[0].wordCount, 2);
  assert.equal(latest.players[0].score, scoreWord(one.word) + scoreWord(two.word));
  assert.equal(latest.revision, game.revision + 2);
});

test("a signed-in seat credits words only for the Google account that joined", async () => {
  const store = new GameStore();
  const owner = "123456789012345678901";
  const joined = await store.dispatch({ action: "solo", name: "Ava" }, 0, owner);
  assert("game" in joined && joined.session);
  const { word, path } = solveBoard(joined.game.board)[0];
  const request = { ...joined.session, action: "submit", path, round: joined.game.round, userId: owner };
  await assert.rejects(() => store.dispatch(request, 1), /session has ended/);
  await assert.rejects(() => store.dispatch(request, 2, "someone-else"), /session has ended/);
  const submitted = await store.dispatch(request, 3_000, owner);
  assert("game" in submitted);
  assert.deepEqual(submitted.game.found, [word]);
  assert.equal(submitted.game.players[0].wordCount, 1);
  assert.equal(submitted.game.players[0].score, scoreWord(word));
});
