import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { prismaStorage } from "~/db.server";

describe("Prisma AsyncLocalStorage Isolation", () => {
  it("should isolate clients between concurrent requests", async () => {
    const results: { clientId: string; storageId: string }[] = [];

    const mockPrismaClient = {
      $connect: vi.fn(),
      $disconnect: vi.fn(),
    };

    async function runInIsolation(id: string) {
      return new Promise<void>((resolve) => {
        prismaStorage.run(mockPrismaClient as any, async () => {
          await new Promise((r) => setTimeout(r, 10));
          results.push({
            clientId: id,
            storageId:
              prismaStorage.getStore() === mockPrismaClient
                ? "correct"
                : "wrong",
          });
          resolve();
        });
      });
    }

    await Promise.all([
      runInIsolation("request-1"),
      runInIsolation("request-2"),
      runInIsolation("request-3"),
    ]);

    expect(results).toHaveLength(3);
    expect(results.every((r) => r.storageId === "correct")).toBe(true);
  });

  it("should maintain isolation across nested async operations", async () => {
    const executionOrder: string[] = [];
    const mockPrismaClient = {
      $connect: vi.fn(),
      $disconnect: vi.fn(),
    };

    async function outerScope() {
      return new Promise<void>((resolve) => {
        prismaStorage.run(mockPrismaClient as any, async () => {
          executionOrder.push("outer-start");

          await new Promise((r) => setTimeout(r, 5));

          async function innerScope() {
            executionOrder.push("inner-start");
            await new Promise((r) => setTimeout(r, 5));
            executionOrder.push("inner-end");
          }

          await innerScope();
          executionOrder.push("outer-end");
          resolve();
        });
      });
    }

    await outerScope();

    expect(executionOrder).toEqual([
      "outer-start",
      "inner-start",
      "inner-end",
      "outer-end",
    ]);
  });

  it("should throw when accessing store outside of run", () => {
    expect(() => {
      prismaStorage.getStore();
    }).toThrow("Prisma Client accessed outside of request context");
  });
});
