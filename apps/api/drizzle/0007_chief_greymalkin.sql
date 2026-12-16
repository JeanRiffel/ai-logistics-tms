CREATE TABLE "carriers"."tracking_secrets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"carrier_id" uuid NOT NULL,
	"sealed" text NOT NULL,
	"key_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "carriers"."tracking_secrets" ADD CONSTRAINT "tracking_secrets_carrier_id_carriers_id_fk" FOREIGN KEY ("carrier_id") REFERENCES "carriers"."carriers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tracking_secrets_carrier_idx" ON "carriers"."tracking_secrets" USING btree ("carrier_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tracking_secrets_one_current" ON "carriers"."tracking_secrets" USING btree ("carrier_id") WHERE "carriers"."tracking_secrets"."expires_at" is null;