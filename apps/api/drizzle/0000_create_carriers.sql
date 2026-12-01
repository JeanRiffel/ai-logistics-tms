CREATE SCHEMA "carriers";
--> statement-breakpoint
CREATE TABLE "carriers"."carriers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"legal_name" text NOT NULL,
	"trade_name" text,
	"cnpj" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "carriers_cnpj_unique" UNIQUE("cnpj")
);
