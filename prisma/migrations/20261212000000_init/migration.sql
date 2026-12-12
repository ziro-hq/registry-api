-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "skill_status" AS ENUM ('pending', 'verified', 'flagged');

-- CreateTable
CREATE TABLE "creators" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "github_handle" TEXT,
    "stellar_address" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "creators_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "skills" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "creator_id" UUID NOT NULL,
    "skill_md_url" TEXT NOT NULL,
    "endpoint_url" TEXT NOT NULL,
    "http_method" TEXT NOT NULL DEFAULT 'POST',
    "price_usdc" DECIMAL(12,7) NOT NULL,
    "network" TEXT NOT NULL DEFAULT 'stellar:testnet',
    "status" "skill_status" NOT NULL DEFAULT 'pending',
    "scan_result" JSONB,
    "verified_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "skills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "calls" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "skill_id" UUID NOT NULL,
    "payer_address" TEXT,
    "amount_usdc" DECIMAL(12,7) NOT NULL,
    "tx_hash" TEXT,
    "status_code" INTEGER NOT NULL,
    "latency_ms" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "calls_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "creators_github_handle_key" ON "creators"("github_handle");

-- CreateIndex
CREATE UNIQUE INDEX "skills_slug_key" ON "skills"("slug");

-- CreateIndex
CREATE INDEX "skills_creator_id_idx" ON "skills"("creator_id");

-- CreateIndex
CREATE UNIQUE INDEX "calls_tx_hash_key" ON "calls"("tx_hash");

-- CreateIndex
CREATE INDEX "calls_skill_id_created_at_idx" ON "calls"("skill_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "skills" ADD CONSTRAINT "skills_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "creators"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calls" ADD CONSTRAINT "calls_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "skills"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Hand-written: constraints Prisma can't express, and the paid-call count view.
ALTER TABLE "creators" ADD CONSTRAINT "creators_stellar_address_check" CHECK ("stellar_address" ~ '^G[A-Z2-7]{55}$');
ALTER TABLE "skills" ADD CONSTRAINT "skills_slug_check" CHECK ("slug" ~ '^[a-z0-9][a-z0-9-]{1,62}$');
ALTER TABLE "skills" ADD CONSTRAINT "skills_price_check" CHECK ("price_usdc" > 0);
ALTER TABLE "skills" ADD CONSTRAINT "skills_http_method_check" CHECK ("http_method" IN ('GET', 'POST'));

CREATE VIEW "skill_call_counts" AS
  SELECT s.id AS skill_id, s.slug, count(c.tx_hash) AS paid_calls
  FROM "skills" s
  LEFT JOIN "calls" c ON c.skill_id = s.id AND c.tx_hash IS NOT NULL
  GROUP BY s.id, s.slug;
