import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  // Optional so `prisma generate` (postinstall) works in builds without DB access; migrate/seed need it.
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
