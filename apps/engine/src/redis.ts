import Redis from "ioredis";
import { ApiError } from "../../../packages/contracts/src/index";

export const createRedis = (url: string) =>
  new Redis(url, {
    maxRetriesPerRequest: 1,
    connectTimeout: 2_500,
    commandTimeout: 2_500,
    enableOfflineQueue: false,
    lazyConnect: true,
  });
export type Cache = ReturnType<typeof createRedis>;

const loginScript = `
local ttl = 0
for i = 1, #KEYS do
  local n = redis.call('INCR', KEYS[i])
  if n == 1 then redis.call('EXPIRE', KEYS[i], ARGV[1]) end
  if n > tonumber(ARGV[i+1]) then ttl = math.max(ttl, redis.call('TTL', KEYS[i])) end
end
return ttl`;

export async function limitLogin(cache: Cache, ip: string, emailHash: string) {
  const remaining = Number(
    await cache.eval(
      loginScript,
      2,
      "login:{alsaf}:" + ip,
      "login:{alsaf}:" + emailHash,
      900,
      45,
      10,
    ),
  );
  if (remaining > 0) throw new ApiError(429, "LOGIN_RATE_LIMITED", remaining);
}
