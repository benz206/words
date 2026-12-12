import { Redis } from "@upstash/redis"

const url = process.env.UPSTASH_REDIS_REST_URL
const token = process.env.UPSTASH_REDIS_REST_TOKEN

if (Boolean(url) !== Boolean(token)) {
  throw new Error("Set both UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.")
}

export const redis = url && token ? Redis.fromEnv({ retry: false, cache: "no-store" }) : undefined
