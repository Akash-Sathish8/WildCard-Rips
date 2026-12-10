ALTER TABLE `users` ADD `whop_account_id` text;--> statement-breakpoint
ALTER TABLE `users` ADD `kyc_reference` text;--> statement-breakpoint
CREATE UNIQUE INDEX `users_whop_account_id_unique` ON `users` (`whop_account_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_kyc_reference_unique` ON `users` (`kyc_reference`);