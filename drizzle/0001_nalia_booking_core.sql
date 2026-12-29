CREATE TABLE IF NOT EXISTS `salons` (
  `id` int AUTO_INCREMENT NOT NULL,
  `ownerUserId` int NOT NULL,
  `name` varchar(160) NOT NULL,
  `publicCode` varchar(32) NOT NULL,
  `description` text,
  `city` varchar(100) NOT NULL,
  `address` varchar(255),
  `phone` varchar(32),
  `status` enum('pending','approved','rejected','suspended') NOT NULL DEFAULT 'pending',
  `plan` enum('free','monthly','annual') NOT NULL DEFAULT 'free',
  `createdAt` timestamp NOT NULL DEFAULT (now()),
  `updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `salons_id` PRIMARY KEY(`id`),
  CONSTRAINT `salons_publicCode_unique` UNIQUE(`publicCode`),
  CONSTRAINT `salons_owner_fk` FOREIGN KEY (`ownerUserId`) REFERENCES `users`(`id`)
);
CREATE TABLE IF NOT EXISTS `salon_members` (
  `id` int AUTO_INCREMENT NOT NULL,
  `salonId` int NOT NULL,
  `userId` int NOT NULL,
  `role` enum('principal','Planning','Accueil','Clientèle','Catalogue') NOT NULL DEFAULT 'principal',
  `active` int NOT NULL DEFAULT 1,
  `createdAt` timestamp NOT NULL DEFAULT (now()),
  CONSTRAINT `salon_members_id` PRIMARY KEY(`id`),
  CONSTRAINT `salon_members_salon_user_unique` UNIQUE(`salonId`,`userId`),
  CONSTRAINT `salon_members_salon_fk` FOREIGN KEY (`salonId`) REFERENCES `salons`(`id`),
  CONSTRAINT `salon_members_user_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`)
);
CREATE TABLE IF NOT EXISTS `services` (
  `id` int AUTO_INCREMENT NOT NULL,
  `salonId` int NOT NULL,
  `name` varchar(160) NOT NULL,
  `description` text,
  `category` enum('coiffure','maquillage') NOT NULL,
  `durationMinutes` int NOT NULL,
  `priceXof` int NOT NULL,
  `active` int NOT NULL DEFAULT 1,
  `createdAt` timestamp NOT NULL DEFAULT (now()),
  `updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `services_id` PRIMARY KEY(`id`),
  CONSTRAINT `services_salon_fk` FOREIGN KEY (`salonId`) REFERENCES `salons`(`id`)
);
CREATE TABLE IF NOT EXISTS `clients` (
  `id` int AUTO_INCREMENT NOT NULL,
  `salonId` int NOT NULL,
  `name` varchar(160) NOT NULL,
  `phone` varchar(32) NOT NULL,
  `email` varchar(320),
  `phoneNormalized` varchar(32) NOT NULL,
  `createdAt` timestamp NOT NULL DEFAULT (now()),
  `updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `clients_id` PRIMARY KEY(`id`),
  CONSTRAINT `clients_salon_phone_unique` UNIQUE(`salonId`,`phoneNormalized`),
  CONSTRAINT `clients_salon_fk` FOREIGN KEY (`salonId`) REFERENCES `salons`(`id`)
);
CREATE TABLE IF NOT EXISTS `bookings` (
  `id` int AUTO_INCREMENT NOT NULL,
  `reference` varchar(24) NOT NULL,
  `ticketTokenHash` varchar(128) NOT NULL,
  `salonId` int NOT NULL,
  `clientId` int NOT NULL,
  `serviceId` int NOT NULL,
  `startsAt` timestamp NOT NULL,
  `endsAt` timestamp NOT NULL,
  `priceXof` int NOT NULL,
  `status` enum('confirmed','checked_in','cancelled') NOT NULL DEFAULT 'confirmed',
  `checkedInAt` timestamp NULL,
  `createdAt` timestamp NOT NULL DEFAULT (now()),
  `updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `bookings_id` PRIMARY KEY(`id`),
  CONSTRAINT `bookings_reference_unique` UNIQUE(`reference`),
  CONSTRAINT `bookings_ticket_hash_unique` UNIQUE(`ticketTokenHash`),
  CONSTRAINT `bookings_salon_start_unique` UNIQUE(`salonId`,`startsAt`),
  CONSTRAINT `bookings_salon_fk` FOREIGN KEY (`salonId`) REFERENCES `salons`(`id`),
  CONSTRAINT `bookings_client_fk` FOREIGN KEY (`clientId`) REFERENCES `clients`(`id`),
  CONSTRAINT `bookings_service_fk` FOREIGN KEY (`serviceId`) REFERENCES `services`(`id`)
);
CREATE TABLE IF NOT EXISTS `push_subscriptions` (
  `id` int AUTO_INCREMENT NOT NULL,
  `endpoint` varchar(2048) NOT NULL,
  `p256dh` varchar(255) NOT NULL,
  `auth` varchar(255) NOT NULL,
  `salonId` int NULL,
  `clientPhoneNormalized` varchar(32) NULL,
  `userId` int NULL,
  `createdAt` timestamp NOT NULL DEFAULT (now()),
  `lastUsedAt` timestamp NULL,
  CONSTRAINT `push_subscriptions_id` PRIMARY KEY(`id`),
  CONSTRAINT `push_subscriptions_endpoint_unique` UNIQUE(`endpoint`),
  CONSTRAINT `push_subscriptions_salon_fk` FOREIGN KEY (`salonId`) REFERENCES `salons`(`id`),
  CONSTRAINT `push_subscriptions_user_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`)
);
CREATE TABLE IF NOT EXISTS `notification_events` (
  `id` int AUTO_INCREMENT NOT NULL,
  `bookingId` int NULL,
  `kind` enum('booking_created','booking_cancelled','booking_checked_in') NOT NULL,
  `recipient` varchar(320) NOT NULL,
  `status` enum('pending','sent','failed') NOT NULL DEFAULT 'pending',
  `errorCode` varchar(64) NULL,
  `createdAt` timestamp NOT NULL DEFAULT (now()),
  `sentAt` timestamp NULL,
  CONSTRAINT `notification_events_id` PRIMARY KEY(`id`),
  CONSTRAINT `notification_events_booking_fk` FOREIGN KEY (`bookingId`) REFERENCES `bookings`(`id`)
);
