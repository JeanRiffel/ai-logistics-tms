CREATE SCHEMA "freight";
--> statement-breakpoint
CREATE TABLE "freight"."quotations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid NOT NULL,
	"status" text NOT NULL,
	"request" jsonb NOT NULL,
	"quotes" jsonb NOT NULL,
	"selected_quote_id" uuid,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "quotations_order_id_idx" ON "freight"."quotations" USING btree ("order_id","created_at");