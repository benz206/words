import { redis } from "../../../lib/redis";
import { GameStore } from "./engine";

export const games = new GameStore(redis);
