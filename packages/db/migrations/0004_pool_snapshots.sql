CREATE TABLE `pool_snapshots` (
	`hash` text PRIMARY KEY NOT NULL,
	`entries` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `pulls` ADD `pool_snapshot_hash` text REFERENCES pool_snapshots(hash);