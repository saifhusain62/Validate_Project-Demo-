import 'server-only';
import Redis from 'ioredis';
import { env } from './env';

const g = globalThis as unknown as { __validateRedis?: Redis };
export const redis = g.__validateRedis ?? (g.__validateRedis = new Redis(env.redisUrl, { lazyConnect: false, maxRetriesPerRequest: 2 }));
