/// <reference types="@cloudflare/workers-types" />
import { createRequestHandler } from "react-router";
import { prismaStorage, createPrismaClient } from "./db.server";
import { initShopify } from "./shopify.server.worker";

interface Env {
  DB: D1Database;
  SHOPIFY_API_KEY: string;
  SHOPIFY_API_SECRET: string;
  SHOPIFY_APP_URL?: string;
  SCOPES?: string;
  SHOP_CUSTOM_DOMAIN?: string;
  SESSION_SECRET?: string;
  NODE_ENV?: string;
}

const handleRequest = createRequestHandler(
  () =>
    import("virtual:react-router/server-build").then((m: any) => m.build || m),
  "production",
);

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    try {
      initShopify({
        SHOPIFY_API_KEY: env.SHOPIFY_API_KEY,
        SHOPIFY_API_SECRET: env.SHOPIFY_API_SECRET,
        SHOPIFY_APP_URL: env.SHOPIFY_APP_URL,
        SCOPES: env.SCOPES,
        SHOP_CUSTOM_DOMAIN: env.SHOP_CUSTOM_DOMAIN,
      });

      const prisma = createPrismaClient({ DB: env.DB });

      return prismaStorage.run(prisma, () => handleRequest(request));
    } catch (error) {
      console.error("Worker error:", error);
      return new Response("Internal Server Error", { status: 500 });
    }
  },
} satisfies ExportedHandler<Env>;
