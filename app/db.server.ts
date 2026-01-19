/// <reference types="@cloudflare/workers-types" />
import { PrismaClient } from "@prisma/client";
import { PrismaD1 } from "@prisma/adapter-d1";
import { AsyncLocalStorage } from "node:async_hooks";

declare global {
  var prismaGlobal: PrismaClient | undefined;
}

export type PrismaEnvironment =
  | {
      DB?: D1Database;
      prisma?: PrismaClient;
    }
  | undefined;

export const prismaStorage = new AsyncLocalStorage<PrismaClient>();

export function createPrismaClient(env?: PrismaEnvironment): PrismaClient {
  if (env?.DB) {
    const adapter = new PrismaD1(env.DB);
    return new PrismaClient({ adapter });
  }

  if (isCloudflareWorker()) {
    throw new Error(
      "Prisma Client accessed in Cloudflare Worker without D1 binding. " +
        "Ensure prismaStorage.run() is called in entry.worker.ts.",
    );
  }

  return new PrismaClient();
}

function isCloudflareWorker(): boolean {
  return typeof process !== "undefined" && process.env.TARGET === "worker";
}

function getPrismaClient(): PrismaClient {
  if (isCloudflareWorker()) {
    const store = prismaStorage.getStore();
    if (!store) {
      throw new Error(
        "Prisma Client accessed outside of request context. " +
          "Ensure prismaStorage.run() wraps your request handler.",
      );
    }
    return store;
  }

  if (!global.prismaGlobal) {
    global.prismaGlobal = createPrismaClient();
  }
  return global.prismaGlobal;
}

let prisma: PrismaClient;

if (isCloudflareWorker()) {
  prisma = new Proxy<PrismaClient>({} as PrismaClient, {
    get(_target, prop) {
      const client = getPrismaClient();
      const strProp = String(prop);
      const value = (client as unknown as Record<string, unknown>)[strProp];
      if (typeof value === "function") {
        return value.bind(client);
      }
      return value;
    },
  });
} else {
  if (!global.prismaGlobal) {
    global.prismaGlobal = createPrismaClient();
  }
  prisma = global.prismaGlobal;
}

export default prisma;
