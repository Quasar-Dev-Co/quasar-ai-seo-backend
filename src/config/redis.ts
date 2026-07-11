import { createRequire } from "node:module";

import { env } from "./env.js";

const require = createRequire(import.meta.url);
const Redis = require("ioredis") as typeof import("ioredis").default;

export const redisConnection = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: null,
});
