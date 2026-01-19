import "@shopify/shopify-api/adapters/web-api";
import {
  ApiVersion,
  AppDistribution,
  shopifyApp,
  type ShopifyApp,
} from "@shopify/shopify-app-react-router/server";
import { WorkerSessionStorage } from "./worker-session-storage";
import prisma from "./db.server";

export const apiVersion = ApiVersion.October25;

let appInstance: ShopifyApp<any> | undefined;
let currentApiKey: string | undefined;

export interface ShopifyEnv {
  SHOPIFY_API_KEY: string;
  SHOPIFY_API_SECRET: string;
  SHOPIFY_APP_URL?: string;
  SCOPES?: string;
  SHOP_CUSTOM_DOMAIN?: string;
}

export function initShopify(env: ShopifyEnv) {
  if (appInstance && currentApiKey === env.SHOPIFY_API_KEY) {
    return;
  }
  currentApiKey = env.SHOPIFY_API_KEY;
  appInstance = shopifyApp({
    apiKey: env.SHOPIFY_API_KEY,
    apiSecretKey: env.SHOPIFY_API_SECRET,
    apiVersion: apiVersion,
    scopes: env.SCOPES?.split(","),
    appUrl: env.SHOPIFY_APP_URL || "https://your-app.workers.dev",
    authPathPrefix: "/auth",
    sessionStorage: new WorkerSessionStorage(prisma),
    distribution: AppDistribution.AppStore,
    future: {
      expiringOfflineAccessTokens: true,
    },
    ...(env.SHOP_CUSTOM_DOMAIN
      ? { customShopDomains: [env.SHOP_CUSTOM_DOMAIN] }
      : {}),
  });
}

function getApp(): ShopifyApp<any> {
  if (!appInstance) {
    throw new Error(
      "ShopifyApp not initialized! Ensure initShopify(env) is called in entry.worker.ts before handling requests.",
    );
  }
  return appInstance;
}
export const login = (arg0?: unknown) => (getApp() as any).login(arg0);
export const registerWebhooks = (arg0?: unknown) =>
  getApp().registerWebhooks(arg0 as any);
export const addDocumentResponseHeaders = (arg0?: unknown, arg1?: unknown) =>
  (getApp() as any).addDocumentResponseHeaders(arg0, arg1);

export const authenticate = new Proxy({} as ShopifyApp<any>["authenticate"], {
  get: (_target, prop) => (getApp().authenticate as any)[prop],
});

export const unauthenticated = new Proxy(
  {} as ShopifyApp<any>["unauthenticated"],
  {
    get: (_target, prop) => (getApp().unauthenticated as any)[prop],
  },
);

export const sessionStorage = new Proxy(
  {} as ShopifyApp<any>["sessionStorage"],
  {
    get: (_target, prop) => (getApp().sessionStorage as any)[prop],
  },
);

export default new Proxy({} as ShopifyApp<any>, {
  get: (_target, prop) => (getApp() as any)[prop],
});
