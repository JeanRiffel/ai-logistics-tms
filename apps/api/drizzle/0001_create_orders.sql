CREATE SCHEMA "orders";
--> statement-breakpoint
CREATE TABLE "orders"."orders" (
	"id" uuid PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"external_reference" text NOT NULL,
	"status" text NOT NULL,
	"recipient" jsonb NOT NULL,
	"delivery_address" jsonb NOT NULL,
	"items" jsonb NOT NULL,
	"declared_value_cents" integer NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "orders_source_external_reference_unique" UNIQUE("source","external_reference")
);
--> statement-breakpoint
CREATE INDEX "orders_status_received_at_idx" ON "orders"."orders" USING btree ("status","received_at");