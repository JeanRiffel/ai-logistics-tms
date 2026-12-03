CREATE SCHEMA "tracking";
--> statement-breakpoint
CREATE TABLE "tracking"."tracking_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"shipment_id" uuid,
	"carrier_id" uuid NOT NULL,
	"tracking_code" text NOT NULL,
	"carrier_status" text NOT NULL,
	"normalized_status" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"location" text,
	"source" text NOT NULL,
	"raw_reference" text
);
--> statement-breakpoint
CREATE UNIQUE INDEX "tracking_events_carrier_report_unique" ON "tracking"."tracking_events" USING btree ("carrier_id","tracking_code","carrier_status","occurred_at");--> statement-breakpoint
CREATE INDEX "tracking_events_shipment_timeline_idx" ON "tracking"."tracking_events" USING btree ("shipment_id","occurred_at","recorded_at","id");