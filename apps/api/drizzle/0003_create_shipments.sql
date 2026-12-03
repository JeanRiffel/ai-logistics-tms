CREATE SCHEMA "shipments";
--> statement-breakpoint
CREATE TABLE "shipments"."shipments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid NOT NULL,
	"quotation_id" uuid NOT NULL,
	"quote_id" uuid NOT NULL,
	"carrier_id" uuid NOT NULL,
	"carrier_name" text NOT NULL,
	"service_code" text NOT NULL,
	"service_name" text NOT NULL,
	"parcel" jsonb NOT NULL,
	"destination" jsonb NOT NULL,
	"agreed_price_cents" integer NOT NULL,
	"promised_by" timestamp with time zone NOT NULL,
	"tracking_code" text,
	"status" text NOT NULL,
	"dispatched_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "shipments_one_active_per_order" ON "shipments"."shipments" USING btree ("order_id") WHERE "shipments"."shipments"."status" not in ('delivered', 'returned', 'lost', 'cancelled');--> statement-breakpoint
CREATE UNIQUE INDEX "shipments_carrier_tracking_code_unique" ON "shipments"."shipments" USING btree ("carrier_id","tracking_code");--> statement-breakpoint
CREATE INDEX "shipments_status_created_at_idx" ON "shipments"."shipments" USING btree ("status","created_at");