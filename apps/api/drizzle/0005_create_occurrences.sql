CREATE SCHEMA "occurrences";
--> statement-breakpoint
CREATE TABLE "occurrences"."occurrence_actions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"occurrence_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"actor" text NOT NULL,
	"note" text,
	"from_status" text,
	"to_status" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "occurrences"."occurrences" (
	"id" uuid PRIMARY KEY NOT NULL,
	"shipment_id" uuid NOT NULL,
	"tracking_event_id" uuid,
	"type" text NOT NULL,
	"severity" text NOT NULL,
	"cause" text NOT NULL,
	"description" text NOT NULL,
	"source" text NOT NULL,
	"status" text NOT NULL,
	"assignee" text,
	"resolution" jsonb,
	"close_reason" text,
	"resolved_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "occurrences"."occurrence_actions" ADD CONSTRAINT "occurrence_actions_occurrence_id_occurrences_id_fk" FOREIGN KEY ("occurrence_id") REFERENCES "occurrences"."occurrences"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "occurrence_actions_history_idx" ON "occurrences"."occurrence_actions" USING btree ("occurrence_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "occurrences_one_active_per_cause" ON "occurrences"."occurrences" USING btree ("shipment_id","type","cause") WHERE "occurrences"."occurrences"."status" in ('open', 'in_progress', 'resolved');--> statement-breakpoint
CREATE INDEX "occurrences_status_created_at_idx" ON "occurrences"."occurrences" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "occurrences_shipment_idx" ON "occurrences"."occurrences" USING btree ("shipment_id");