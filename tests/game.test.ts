import assert from "node:assert/strict";
import { spyOn, test } from "bun:test";
import { crossedTiles } from "../app/board";
import { createRoom, finishRound, GameStore, listing, solveBoard } from "../app/api/game/engine.ts";
import { Rooms, type Room, type Round } from "../app/api/game/store.ts";
import { isBalanced, rollBoard } from "../app/api/game/letters.ts";
import { boardSizes, previewScore, rankListings, scoreWord, wordProblem, type Session } from "../app/game.ts";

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
  assert.deepEqual(crossedTiles(start, { x: 2.5, y: 2.5 }, 3), [0, 4, 8]);
  assert.deepEqual(crossedTiles({ x: 4.5, y: 4.5 }, start, 5), [24, 18, 12, 6, 0]);
});

test("a fast swipe follows its sampled turns and backtracks in order", () => {
  const start = { x: 0.5, y: 0.5 };
  const bend = { x: 2.5, y: 0.5 };
  const end = { x: 2.5, y: 2.5 };
  assert.deepEqual(crossedTiles(start, end, 4, [bend, end]), [0, 1, 2, 6, 10]);
  assert.deepEqual(crossedTiles(start, start, 4, [bend]), [0, 1, 2, 1, 0]);
});

test("rapid submissions preview once and reconcile independently with server scores", async () => {
  const store = new GameStore();
  const host = await enter(store, "create", "Ava");
  const { game } = await enter(store, "join", "Leo", host.session.code);
  const first = previewScore(game, ["CAT", "CATS"]);
  assert.deepEqual(first.players.map(p => [p.score, p.wordCount]), [[0, 0], [500, 2]]);
  assert.deepEqual(game.found, []);
  const confirmed = previewScore(game, ["CAT"]);
  const next = previewScore(confirmed, ["CAT", "CATS"]);
  assert.deepEqual(next.found, ["CAT", "CATS"]);
  assert.equal(next.players[1].score, 500);
  assert.equal(previewScore(confirmed, []).players[1].score, 100);
});

test("lifting without moving cannot pick up a letter from the tile margin", () => {
  const margin = { x: 0.045, y: 0.5 };
  assert.deepEqual(crossedTiles(margin, margin), []);
});

test("short international words and original entries both appear in solutions", () => {
  const words = solveBoard(Array.from("BORXCATSXESTXXXX")).map(solution => solution.word);
  for (const word of ["BOR", "EST", "CATS"]) assert(words.includes(word), word);
});

test("a five-by-five board supports the full INTOLERATIONS swipe and its singular", () => {
  const solutions = solveBoard(Array.from("FLVDU" + "EDIWR" + "ATNOH" + "ROLSS" + "AETNI"));
  const plural = solutions.find(solution => solution.word === "INTOLERATIONS");
  assert(plural);
  assert.equal(scoreWord(plural.word), 4200);
  assert(solutions.some(solution => solution.word === "INTOLERATION"));
});

test("solutions follow diagonals without wrapping a row or reusing tiles", () => {
  const solutions = solveBoard(Array.from("CXXX" + "XAXX" + "XXTX" + "XXXS"));
  assert.deepEqual(solutions.find(({ word }) => word === "CATS")?.path, [0, 5, 10, 15]);
  assert(!solutions.some(({ word }) => word === "TAT"));
  const edges = solveBoard(Array.from("XXXCATXXXXXXXXXX"));
  assert(!edges.some(({ word }) => word === "CAT"));
});

test("small boards allow diagonals and a 25-letter word can use every tile on a large board", () => {
  const small = solveBoard(Array.from("CXXXXAXXT"));
  assert(!small.some(solution => solution.word === "CAT"));
  assert.deepEqual(solveBoard(Array.from("CXXXAXXXT")).find(solution => solution.word === "CAT")?.path, [0, 4, 8]);
  const large = Array.from("IMMUN" + "CELEO" + "TROPH" + "ITERO" + "CALLY");
  assert(solveBoard(large).some(solution => solution.word === "IMMUNOELECTROPHORETICALLY"));
});

test("existing rooms open at the original size and duration with no guests ready", async () => {
  const create = Rooms.prototype.create;
  using legacy = spyOn(Rooms.prototype, "create");
  legacy.mockImplementation(function (this: Rooms, room, listed, now) {
    for (const field of ["rules", "size", "duration", "settingsRevision", "isPublic"]) Reflect.deleteProperty(room, field);
    for (const player of room.players) Reflect.deleteProperty(player, "ready");
    return create.call(this, room, listed, now);
  });
  const store = new GameStore();
  const host = await enter(store, "create", "Ava");
  const guest = await enter(store, "join", "Ben", host.session.code);
  assert.deepEqual([guest.game.size, guest.game.duration, guest.game.settingsRevision, guest.game.isPublic], [4, 90, 0, false]);
  assert.equal(guest.game.rules, "race");
  assert.deepEqual(guest.game.roster.map(player => player.ready), [false, false]);
  const round = await play(store, host.session, "start", 0, 0);
  assert.equal(round.board.length, 16);
  assert.equal(round.endsAt, 94_000);
});

test("a round saved before rulesets and bots existed plays on to its results", async () => {
  const get = Rooms.prototype.get;
  using legacy = spyOn(Rooms.prototype, "get");
  legacy.mockImplementation(async function (this: Rooms, code, now) {
    const room = await get.call(this, code, now);
    if (room) Reflect.deleteProperty(room, "rules");
    if (room?.round) for (const field of ["moves", "stings"]) Reflect.deleteProperty(room.round, field);
    return room;
  });
  const store = new GameStore();
  const { session, game } = await enter(store, "solo", "Ava");
  const { word, path } = solveBoard(game.board)[0];
  const scored = await play(store, session, "submit", 3_000, game.round, path);
  assert.deepEqual([scored.found, scored.taken, scored.stings, scored.rules], [[word], [], [], "race"]);
  assert.equal((await play(store, session, "poll", 93_000)).phase, "results");
});

test("only the host changes settings and only guests set their own readiness", async () => {
  const store = new GameStore();
  const host = await enter(store, "create", "Ava");
  const guest = await enter(store, "join", "Ben", host.session.code);
  assert.deepEqual([host.game.size, host.game.duration], [4, 90]);
  const settings = { action: "settings", size: 3, duration: 60, round: 0, settingsRevision: host.game.settingsRevision };
  const ready = { action: "ready", ready: true, round: 0, settingsRevision: host.game.settingsRevision };
  await assert.rejects(() => store.dispatch({ ...guest.session, ...settings }, 1), { status: 403 });
  await assert.rejects(() => store.dispatch({ ...host.session, ...ready }, 1), { status: 403 });
  await assert.rejects(() => store.dispatch({ ...guest.session, ...ready, ready: "yes" }, 1), { status: 400 });
  for (const invalid of [{ size: 2 }, { size: 6 }, { size: "3" }, { duration: 75 }, { duration: "60" }]) {
    await assert.rejects(() => store.dispatch({ ...host.session, ...settings, ...invalid }, 1), { status: 400 });
  }
  await store.dispatch({ ...guest.session, ...ready }, 2);
  const unchanged = await store.dispatch({ ...host.session, ...settings, size: 4, duration: 90 }, 3);
  assert("game" in unchanged);
  assert.deepEqual(unchanged.game.roster.map(player => player.ready), [false, true]);
  const changed = await store.dispatch({ ...host.session, ...settings }, 4);
  assert("game" in changed);
  assert.deepEqual(changed.game.roster.map(player => player.ready), [false, false]);
  await assert.rejects(() => store.dispatch({ ...guest.session, ...ready }, 5), { status: 409 });
  await assert.rejects(() => store.dispatch({ ...host.session, ...settings }, 5), { status: 409 });
  const current = { ...guest.session, ...ready, settingsRevision: changed.game.settingsRevision };
  await store.dispatch(current, 6);
  const unready = await store.dispatch({ ...current, ready: false }, 7);
  assert("game" in unready);
  assert.deepEqual(unready.game.roster.map(player => player.ready), [false, false]);
  const started = await play(store, host.session, "start", 8, 0);
  assert.equal(started.phase, "countdown");
  await assert.rejects(() => store.dispatch({ ...current, round: started.round }, 9), { status: 409 });
  await assert.rejects(() => store.dispatch({ ...host.session, ...settings, round: started.round }, 9), { status: 409 });
});

test("settings govern countdown, board rules, results, and the next rematch", async () => {
  const store = new GameStore();
  const host = await enter(store, "create", "Ava");
  const guest = await enter(store, "join", "Ben", host.session.code);
  let game = host.game;
  for (const [size, duration] of [[3, 60], [5, 180], [4, 120]]) {
    const now = game.serverNow + 1;
    const settings = await store.dispatch({
      ...host.session, action: "settings", size, duration, round: game.round, settingsRevision: game.settingsRevision,
    }, now);
    assert("game" in settings);
    assert.deepEqual(settings.game.board, game.board);
    assert.deepEqual(settings.game.solutions, game.solutions);
    const ready = await store.dispatch({
      ...guest.session, action: "ready", ready: true, round: game.round, settingsRevision: settings.game.settingsRevision, hasResults: true,
    }, now);
    assert("game" in ready);
    assert.deepEqual(ready.game.solutions, []);
    const round = await play(store, host.session, game.round ? "rematch" : "start", now, game.round);
    assert.deepEqual([round.size, round.duration, round.board.length], [size, duration, size ** 2]);
    assert.deepEqual(round.roster.map(player => player.ready), [false, false]);
    const deadline = now + 4_000 + duration * 1000;
    assert.equal(round.endsAt, deadline);
    const solutions = solveBoard(round.board);
    const { path } = solutions[0];
    const submit = (offset: number, path: number[]) => play(store, host.session, "submit", now + offset, round.round, path);
    await assert.rejects(() => submit(3_999, path), /not started/);
    await assert.rejects(() => submit(4_000, [size - 1, size, size + 1]), /neighboring/);
    await assert.rejects(() => submit(4_000, [0, 1, size ** 2]), /on the board/);
    assert.equal((await submit(4_000, path)).phase, "playing");
    for (let tick = now + 30_000; tick < deadline; tick += 30_000) {
      await play(store, host.session, "poll", tick);
      await play(store, guest.session, "poll", tick);
    }
    game = await play(store, host.session, "poll", deadline);
    assert.equal(game.phase, "results");
    assert.deepEqual(game.solutions, solutions);
  }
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
  assert.equal(results.players[0].wins, 0);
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
  const [results, guestResults] = await Promise.all([
    play(store, host.session, "poll", 94_021),
    play(store, guest.session, "poll", 94_021),
  ]);
  assert.equal(results.phase, "results");
  assert.deepEqual(results.players.map(player => player.wins), [1, 1]);
  assert.deepEqual(guestResults.players, results.players);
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
  assert.deepEqual(next.players.map(player => player.wins), [1, 1]);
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
  assert.deepEqual(joined.game.players, [{ ...scored.players[0], wins: 1 }, scored.players[1]]);
  assert.deepEqual(joined.game.roster.map(player => player.wins), [1, 0, 0]);
  assert.deepEqual(joined.game.roster.map(player => player.name), ["Ava", "Ben", "Cam"]);
});

test("wins accumulate across rematches and a scoreless round awards no wins", async () => {
  const store = new GameStore();
  const host = await enter(store, "create", "Ava");
  const guest = await enter(store, "join", "Ben", host.session.code);
  let game = host.game;
  for (const expectedWins of [1, 2, 2]) {
    const start = game.serverNow;
    const action = game.phase === "lobby" ? "start" : "rematch";
    const round = await play(store, host.session, action, start, game.round);
    if (round.round <= 2) {
      await play(store, host.session, "submit", start + 4_000, round.round, solveBoard(round.board)[0].path);
    }
    for (const elapsed of [30_000, 60_000]) {
      await play(store, host.session, "poll", start + elapsed);
      await play(store, guest.session, "poll", start + elapsed);
    }
    game = await play(store, host.session, "poll", start + 94_000);
    await play(store, guest.session, "poll", start + 94_000);
    assert.deepEqual(game.players.map(player => player.wins), [expectedWins, 0]);
  }
});

test("rooms enforce capacity, transfer host on leave, and expire after inactivity", async () => {
  const store = new GameStore();
  const host = await enter(store, "create", "Ava");
  const guest = await enter(store, "join", "Ben", host.session.code);
  for (let i = 0; i < 10; i++) await enter(store, "join", String(i), host.session.code);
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
  assert.deepEqual(account.game.roster, [{ id: host.game.youId, name: "Guest Bee", wins: 0, ready: false }, { id: account.game.youId, name, wins: 0, ready: false }]);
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
  const joined = await store.dispatch({ action: "join", name: "Ava", code: host.session.code }, 94_003);
  assert("game" in joined && joined.session);
  assert.deepEqual(joined.game.players, results.players);
  assert.deepEqual(joined.game.roster, [{ id: guest.game.youId, name: "Ben", wins: 0, ready: false }, { id: joined.game.youId, name: "Ava", wins: 0, ready: false }]);
  const transfer = { ...guest.session, action: "transfer", round: round.round };
  await assert.rejects(() => store.dispatch({ ...transfer, playerId: host.game.youId }, 94_004), /another player/);
  await store.dispatch({ ...transfer, playerId: joined.game.youId }, 94_004);
  await assert.rejects(() => play(store, guest.session, "rematch", 94_005, round.round), /Only the host/);
  const next = await play(store, joined.session, "rematch", 94_005, round.round);
  assert.equal(next.code, host.session.code);
  assert.equal(next.round, round.round + 1);
  assert.deepEqual(next.players.map(player => player.name), ["Ben", "Ava"]);
  assert.deepEqual((await play(store, guest.session, "poll", 94_006)).board, next.board);
});

test("delayed results exclude seats expired at the deadline but retain players who timed out later", async () => {
  const store = new GameStore();
  const host = await enter(store, "create", "Ava");
  const guest = await enter(store, "join", "Ben", host.session.code);
  const expired = await enter(store, "join", "Cam", host.session.code);
  const game = await play(store, host.session, "start", 0, 0);
  const { path } = solveBoard(game.board)[0];
  await play(store, expired.session, "submit", 40_000, game.round, path);
  await play(store, host.session, "poll", 41_000);
  await play(store, guest.session, "poll", 42_000);
  await play(store, guest.session, "submit", 60_000, game.round, path);
  await play(store, host.session, "poll", 80_000);
  const results = await play(store, host.session, "poll", 110_000);
  assert.deepEqual(results.players.map(player => [player.name, player.wins]), [["Ava", 0], ["Ben", 1]]);
  assert.deepEqual(results.roster.map(player => player.name), ["Ava"]);
});

test("the last player can continue a multiplayer room after the round", async () => {
  const store = new GameStore();
  const host = await enter(store, "create", "Ava");
  const guest = await enter(store, "join", "Ben", host.session.code);
  const round = await play(store, host.session, "start", 0, 0);
  await store.dispatch({ ...host.session, action: "leave" }, 1);
  await play(store, guest.session, "submit", 4_000, round.round, solveBoard(round.board)[0].path);
  const results = await play(store, guest.session, "poll", 94_000);
  assert.equal(results.hostId, guest.game.youId);
  assert.equal(results.players[0].wins, 0);
  const next = await play(store, guest.session, "rematch", 94_001, round.round);
  assert.equal(next.phase, "countdown");
  assert.equal(next.activeCount, 1);
  assert.equal(next.round, round.round + 1);
});

test("a new host can join when all twelve previous players have timed out", async () => {
  const store = new GameStore();
  const { session } = await enter(store, "create", "Ava");
  for (let i = 0; i < 11; i++) await enter(store, "join", String(i), session.code);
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

test("a finished round credits each account once across its seats and excludes guests", () => {
  const round: Extract<Round, { phase: "playing" }> = { phase: "playing", board: [], endsAt: 94_000, moves: [], stings: [] };
  const seats = [
    { userId: "first", score: 100 }, { userId: "first", score: 100 }, { userId: "first", score: 0 },
    { userId: "second", score: 0 }, { userId: "third", score: 100 }, { score: 100 },
  ];
  const room: Room = {
    code: "ABCD", version: "1", revision: 1, mode: "multi", hostId: "0", number: 1, round,
    rules: "race", size: 4, duration: 90, settingsRevision: 0, isPublic: false,
    players: seats.map((seat, index) => ({
      ...seat, id: String(index), token: String(index), name: String(index), lastSeen: 90_000,
      wins: 0, ready: false, found: [], wordCount: 0,
    })),
  };
  assert.deepEqual(finishRound(room, round), [
    { userId: "first", stats: { rounds: 1, wins: 1 } },
    { userId: "second", stats: { rounds: 1, wins: 0 } },
    { userId: "third", stats: { rounds: 1, wins: 1 } },
  ]);
  room.mode = "solo";
  room.players = room.players.slice(0, 1);
  room.round = round;
  assert.deepEqual(finishRound(room, round), [{ userId: "first", stats: { rounds: 1, wins: 0 } }]);
});

async function createPublic(store: GameStore) {
  const reply = await store.dispatch({ action: "create", name: "Ava", isPublic: true }, 0);
  assert("game" in reply && reply.session);
  return { session: reply.session, game: reply.game };
}

test("strangers see a public room's settings and round clock but no player names", async () => {
  const store = new GameStore();
  await enter(store, "create", "Private");
  await store.dispatch({ action: "solo", name: "Solo", isPublic: true }, 0);
  const host = await createPublic(store);
  const guest = await enter(store, "join", "Ben", host.session.code);
  const waiting = { code: host.session.code, players: 2, rules: "race", size: 4, duration: 90, endsAt: null };
  assert.deepEqual(await store.list(1), [waiting]);
  await play(store, host.session, "start", 2, 0);
  assert.deepEqual(await store.list(3), [{ ...waiting, endsAt: 94_002 }]);
  for (const now of [30_000, 60_000]) {
    await play(store, host.session, "poll", now);
    await play(store, guest.session, "poll", now);
  }
  await play(store, host.session, "poll", 94_002);
  assert.deepEqual(await store.list(94_003), [waiting]);
});

test("a public room leaves the list while full, when everyone leaves, and once its seats expire", async () => {
  const store = new GameStore();
  const host = await createPublic(store);
  const guests = [];
  for (let i = 0; i < 11; i++) guests.push(await enter(store, "join", String(i), host.session.code));
  assert.deepEqual(await store.list(1), []);
  await store.dispatch({ ...guests[0].session, action: "leave" }, 2);
  assert.equal((await store.list(3))[0].players, 11);
  for (const { session } of [host, ...guests.slice(1)]) await store.dispatch({ ...session, action: "leave" }, 4);
  assert.deepEqual(await store.list(5), []);
  await createPublic(store);
  assert.equal((await store.list(44_999)).length, 1);
  assert.deepEqual(await store.list(45_000), []);
});

test("only the host changes visibility, and doing so keeps ready checks and settings", async () => {
  const store = new GameStore();
  const host = await enter(store, "create", "Ava");
  const guest = await enter(store, "join", "Ben", host.session.code);
  const settings = { action: "settings", size: 4, duration: 90, round: 0, settingsRevision: 0 };
  await store.dispatch({ ...guest.session, action: "ready", ready: true, round: 0, settingsRevision: 0 }, 1);
  await assert.rejects(() => store.dispatch({ ...guest.session, ...settings, isPublic: true }, 2), { status: 403 });
  for (const isPublic of ["true", 1, null]) {
    await assert.rejects(() => store.dispatch({ ...host.session, ...settings, isPublic }, 2), { status: 400 });
    await assert.rejects(() => store.dispatch({ action: "create", name: "Ava", isPublic }, 2), { status: 400 });
  }
  assert.deepEqual(await store.list(2), []);
  const shown = await store.dispatch({ ...host.session, ...settings, isPublic: true }, 3);
  assert("game" in shown);
  assert.equal(shown.game.isPublic, true);
  assert.equal(shown.game.settingsRevision, 0);
  assert.deepEqual(shown.game.roster.map(player => player.ready), [false, true]);
  const resized = await store.dispatch({ ...host.session, ...settings, size: 5 }, 4);
  assert("game" in resized);
  assert.equal(resized.game.isPublic, true);
  assert.equal((await store.list(5))[0].size, 5);
  await store.dispatch({ ...host.session, ...settings, size: 5, settingsRevision: 1, isPublic: false }, 6);
  assert.deepEqual(await store.list(7), []);
});

test("waiting rooms come before the soonest finishing rounds and the list stops at 50", () => {
  const { room } = createRoom("AAAA", false, "Ava", 0, undefined, true);
  const waiting = listing(room);
  assert(waiting);
  const late = { ...waiting, code: "LATE", endsAt: 9_000 };
  const soon = { ...waiting, code: "SOON", endsAt: 5_000 };
  assert.deepEqual(rankListings([late, soon, waiting]).map(entry => entry.code), ["AAAA", "SOON", "LATE"]);
  const crowd = Array.from({ length: 50 }, () => waiting);
  assert(rankListings([soon, ...crowd]).every(entry => entry.endsAt === null));
  assert.equal(rankListings([soon, ...crowd]).length, 50);
});

test("rolled boards have enough vowels and no letter filling a whole row", () => {
  for (const size of boardSizes) {
    for (let roll = 0; roll < 2_000; roll++) {
      const board = rollBoard(size);
      assert.equal(board.length, size ** 2);
      assert(board.filter(letter => "AEIOU".includes(letter)).length >= Math.floor(size ** 2 / 4));
      assert(board.every(letter => board.filter(other => other === letter).length < size));
    }
  }
});

test("a board is unbalanced with too few vowels or too many of one letter", () => {
  assert(isBalanced(Array.from("STARELINODESATRE"), 4));
  assert(!isBalanced(Array.from("STRNLDSTRNLDSTAE"), 4));
  assert(!isBalanced(Array.from("SSSSELINODEAATRE"), 4));
  for (const size of boardSizes) assert(isBalanced(Array.from("STARELINODESATRE".repeat(2).slice(0, size ** 2)), size));
});
