import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.js";

if (!process.env.DATABASE_URL) throw new Error("Missing env var DATABASE_URL");

export const prisma = new PrismaClient({
  // Neon suspends idle computes and drops their connections: don't keep idle sockets around for long.
  adapter: new PrismaPg({
    connectionString: process.env.DATABASE_URL,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
    keepAlive: true,
  }),
});
