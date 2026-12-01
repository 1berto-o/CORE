-- CreateEnum
CREATE TYPE "CarrierOwnership" AS ENUM ('OWN', 'THIRD_PARTY');

-- CreateEnum
CREATE TYPE "VehicleStatus" AS ENUM ('AVAILABLE', 'IN_USE', 'MAINTENANCE', 'UNAVAILABLE', 'RETIRED');

-- CreateEnum
CREATE TYPE "DriverStatus" AS ENUM ('AVAILABLE', 'ON_TRIP', 'UNAVAILABLE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "FreightTableStatus" AS ENUM ('DRAFT', 'ACTIVE', 'OBSOLETE');

-- CreateEnum
CREATE TYPE "FreightQuoteStatus" AS ENUM ('DRAFT', 'COMPARISON', 'SELECTED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LoadStatus" AS ENUM ('DRAFT', 'PLANNED', 'RELEASED', 'IN_TRANSIT', 'PARTIALLY_DELIVERED', 'DELIVERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TripStatus" AS ENUM ('DRAFT', 'PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LogisticsEventType" AS ENUM ('LOAD_CREATED', 'LOAD_PLANNED', 'LOAD_RELEASED', 'COLLECTION', 'DEPARTED', 'ARRIVED_HUB', 'DELIVERY_IN_PROGRESS', 'DELIVERED', 'PARTIAL_DELIVERY', 'DELIVERY_FAILED', 'DELAY', 'DAMAGE', 'LOSS', 'RETURN', 'CANCELLED', 'CUSTOM');

-- CreateEnum
CREATE TYPE "OccurrenceStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PodStatus" AS ENUM ('DRAFT', 'CONFIRMED', 'PARTIAL', 'REFUSED');

-- CreateEnum
CREATE TYPE "ReverseLogisticsStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'COLLECTING', 'RECEIVED', 'INSPECTING', 'CLOSED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ReverseDisposition" AS ENUM ('REINTEGRATE', 'QUARANTINE', 'SCRAP', 'PENDING');

-- CreateTable
CREATE TABLE "carriers" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "partner_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "ownership" "CarrierOwnership" NOT NULL DEFAULT 'THIRD_PARTY',
    "contact_name" VARCHAR(120),
    "contact_phone" VARCHAR(40),
    "contact_email" VARCHAR(255),
    "lead_time_days" INTEGER NOT NULL DEFAULT 0,
    "rating" DECIMAL(5,2),
    "notes" TEXT,
    "status" "EntityStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "carriers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "carrier_services" (
    "id" UUID NOT NULL,
    "carrier_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "status" "EntityStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "carrier_services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "carrier_regions" (
    "id" UUID NOT NULL,
    "carrier_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "state_codes" TEXT[],
    "postal_from" VARCHAR(16),
    "postal_to" VARCHAR(16),
    "notes" TEXT,

    CONSTRAINT "carrier_regions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicles" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "plate" VARCHAR(20) NOT NULL,
    "category" VARCHAR(60) NOT NULL,
    "brand" VARCHAR(80),
    "model" VARCHAR(80),
    "year" INTEGER,
    "max_weight_kg" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "max_volume_m3" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "status" "VehicleStatus" NOT NULL DEFAULT 'AVAILABLE',
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_unavailabilities" (
    "id" UUID NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "reason" VARCHAR(120) NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vehicle_unavailabilities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drivers" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "document" VARCHAR(32),
    "license_number" VARCHAR(40),
    "license_category" VARCHAR(10),
    "license_expires_at" DATE,
    "phone" VARCHAR(40),
    "status" "DriverStatus" NOT NULL DEFAULT 'AVAILABLE',
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "drivers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "driver_unavailabilities" (
    "id" UUID NOT NULL,
    "driver_id" UUID NOT NULL,
    "reason" VARCHAR(120) NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "driver_unavailabilities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "freight_tables" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "carrier_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "service_code" VARCHAR(40),
    "currency" VARCHAR(3) NOT NULL DEFAULT 'BRL',
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "status" "FreightTableStatus" NOT NULL DEFAULT 'DRAFT',
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "freight_tables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "freight_table_lines" (
    "id" UUID NOT NULL,
    "freight_table_id" UUID NOT NULL,
    "origin_region" VARCHAR(80) NOT NULL,
    "dest_region" VARCHAR(80) NOT NULL,
    "weight_from_kg" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "weight_to_kg" DECIMAL(18,4) NOT NULL,
    "volume_from_m3" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "volume_to_m3" DECIMAL(18,4) NOT NULL DEFAULT 999999,
    "fixed_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "per_kg_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "per_m3_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "ad_valorem_pct" DECIMAL(9,4) NOT NULL DEFAULT 0,
    "min_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "lead_time_days" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "freight_table_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "freight_quotes" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "carrier_id" UUID,
    "origin_region" VARCHAR(80) NOT NULL,
    "dest_region" VARCHAR(80) NOT NULL,
    "weight_kg" DECIMAL(18,4) NOT NULL,
    "volume_m3" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "goods_value" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "status" "FreightQuoteStatus" NOT NULL DEFAULT 'DRAFT',
    "selected_option_id" UUID,
    "notes" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "freight_quotes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "freight_quote_options" (
    "id" UUID NOT NULL,
    "freight_quote_id" UUID NOT NULL,
    "carrier_id" UUID NOT NULL,
    "carrier_name" VARCHAR(255) NOT NULL,
    "freight_table_id" UUID,
    "service_code" VARCHAR(40),
    "amount" DECIMAL(18,4) NOT NULL,
    "lead_time_days" INTEGER NOT NULL DEFAULT 0,
    "breakdown" JSONB NOT NULL DEFAULT '{}',
    "rank" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "freight_quote_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "logistics_routes" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "origin_label" VARCHAR(255) NOT NULL,
    "dest_label" VARCHAR(255) NOT NULL,
    "estimated_km" DECIMAL(18,4),
    "notes" TEXT,
    "status" "EntityStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "logistics_routes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "logistics_route_stops" (
    "id" UUID NOT NULL,
    "route_id" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "label" VARCHAR(255) NOT NULL,
    "city" VARCHAR(120),
    "state" VARCHAR(2),
    "notes" TEXT,

    CONSTRAINT "logistics_route_stops_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "logistics_loads" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "number" VARCHAR(40) NOT NULL,
    "status" "LoadStatus" NOT NULL DEFAULT 'DRAFT',
    "carrier_id" UUID,
    "vehicle_id" UUID,
    "driver_id" UUID,
    "origin_label" VARCHAR(255),
    "dest_label" VARCHAR(255),
    "planned_weight_kg" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "planned_volume_m3" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "freight_quoted" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "freight_contracted" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "freight_actual" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "freight_surcharge" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "planned_depart_at" TIMESTAMPTZ(3),
    "actual_depart_at" TIMESTAMPTZ(3),
    "planned_arrive_at" TIMESTAMPTZ(3),
    "actual_arrive_at" TIMESTAMPTZ(3),
    "released_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "notes" TEXT,
    "idempotency_key" VARCHAR(180),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "logistics_loads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "load_shipments" (
    "id" UUID NOT NULL,
    "load_id" UUID NOT NULL,
    "shipment_id" UUID NOT NULL,
    "sequence" INTEGER NOT NULL DEFAULT 0,
    "weight_kg" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "volume_m3" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "load_shipments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "load_stops" (
    "id" UUID NOT NULL,
    "load_id" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "label" VARCHAR(255) NOT NULL,
    "city" VARCHAR(120),
    "state" VARCHAR(2),
    "notes" TEXT,

    CONSTRAINT "load_stops_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "logistics_trips" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "status" "TripStatus" NOT NULL DEFAULT 'DRAFT',
    "load_id" UUID,
    "route_id" UUID,
    "carrier_id" UUID,
    "vehicle_id" UUID,
    "driver_id" UUID,
    "planned_depart_at" TIMESTAMPTZ(3),
    "actual_depart_at" TIMESTAMPTZ(3),
    "planned_arrive_at" TIMESTAMPTZ(3),
    "actual_arrive_at" TIMESTAMPTZ(3),
    "distance_km" DECIMAL(18,4),
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "logistics_trips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "logistics_events" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "load_id" UUID,
    "trip_id" UUID,
    "shipment_id" UUID,
    "event_type" "LogisticsEventType" NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "location_label" VARCHAR(255),
    "description" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "recorded_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "logistics_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "logistics_occurrences" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "load_id" UUID,
    "number" VARCHAR(40) NOT NULL,
    "status" "OccurrenceStatus" NOT NULL DEFAULT 'OPEN',
    "category" VARCHAR(80) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "responsible_id" UUID,
    "resolution" TEXT,
    "resolved_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "logistics_occurrences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "proofs_of_delivery" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "load_id" UUID,
    "shipment_id" UUID NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "status" "PodStatus" NOT NULL DEFAULT 'DRAFT',
    "receiver_name" VARCHAR(255),
    "receiver_doc" VARCHAR(40),
    "delivered_at" TIMESTAMPTZ(3),
    "notes" TEXT,
    "refusal_reason" TEXT,
    "evidence_file_id" UUID,
    "confirmed_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "proofs_of_delivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "proof_of_delivery_items" (
    "id" UUID NOT NULL,
    "proof_of_delivery_id" UUID NOT NULL,
    "catalog_item_id" UUID NOT NULL,
    "item_code" VARCHAR(64) NOT NULL,
    "item_name" VARCHAR(255) NOT NULL,
    "qty_shipped" DECIMAL(18,4) NOT NULL,
    "qty_delivered" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "qty_refused" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "refuse_reason" VARCHAR(255),

    CONSTRAINT "proof_of_delivery_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reverse_logistics_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "number" VARCHAR(40) NOT NULL,
    "status" "ReverseLogisticsStatus" NOT NULL DEFAULT 'DRAFT',
    "shipment_id" UUID,
    "sales_order_id" UUID,
    "warehouse_id" UUID,
    "reason" VARCHAR(255) NOT NULL,
    "notes" TEXT,
    "approved_at" TIMESTAMPTZ(3),
    "approved_by_id" UUID,
    "received_at" TIMESTAMPTZ(3),
    "closed_at" TIMESTAMPTZ(3),
    "idempotency_key" VARCHAR(180),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reverse_logistics_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reverse_logistics_items" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "catalog_item_id" UUID NOT NULL,
    "item_code" VARCHAR(64) NOT NULL,
    "item_name" VARCHAR(255) NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "qty_received" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "disposition" "ReverseDisposition" NOT NULL DEFAULT 'PENDING',
    "inspection_notes" TEXT,

    CONSTRAINT "reverse_logistics_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "carriers_organization_id_status_idx" ON "carriers"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "carriers_organization_id_company_id_code_key" ON "carriers"("organization_id", "company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "carrier_services_carrier_id_code_key" ON "carrier_services"("carrier_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "carrier_regions_carrier_id_code_key" ON "carrier_regions"("carrier_id", "code");

-- CreateIndex
CREATE INDEX "vehicles_organization_id_status_idx" ON "vehicles"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "vehicles_organization_id_company_id_plate_key" ON "vehicles"("organization_id", "company_id", "plate");

-- CreateIndex
CREATE UNIQUE INDEX "vehicles_organization_id_company_id_code_key" ON "vehicles"("organization_id", "company_id", "code");

-- CreateIndex
CREATE INDEX "vehicle_unavailabilities_vehicle_id_starts_at_ends_at_idx" ON "vehicle_unavailabilities"("vehicle_id", "starts_at", "ends_at");

-- CreateIndex
CREATE INDEX "drivers_organization_id_status_idx" ON "drivers"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "drivers_organization_id_company_id_code_key" ON "drivers"("organization_id", "company_id", "code");

-- CreateIndex
CREATE INDEX "driver_unavailabilities_driver_id_starts_at_ends_at_idx" ON "driver_unavailabilities"("driver_id", "starts_at", "ends_at");

-- CreateIndex
CREATE INDEX "freight_tables_carrier_id_status_idx" ON "freight_tables"("carrier_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "freight_tables_organization_id_company_id_code_key" ON "freight_tables"("organization_id", "company_id", "code");

-- CreateIndex
CREATE INDEX "freight_table_lines_freight_table_id_origin_region_dest_reg_idx" ON "freight_table_lines"("freight_table_id", "origin_region", "dest_region");

-- CreateIndex
CREATE UNIQUE INDEX "freight_quotes_organization_id_company_id_number_key" ON "freight_quotes"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX "freight_quote_options_freight_quote_id_idx" ON "freight_quote_options"("freight_quote_id");

-- CreateIndex
CREATE UNIQUE INDEX "logistics_routes_organization_id_company_id_code_key" ON "logistics_routes"("organization_id", "company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "logistics_route_stops_route_id_sequence_key" ON "logistics_route_stops"("route_id", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "logistics_loads_idempotency_key_key" ON "logistics_loads"("idempotency_key");

-- CreateIndex
CREATE INDEX "logistics_loads_organization_id_status_idx" ON "logistics_loads"("organization_id", "status");

-- CreateIndex
CREATE INDEX "logistics_loads_carrier_id_idx" ON "logistics_loads"("carrier_id");

-- CreateIndex
CREATE UNIQUE INDEX "logistics_loads_organization_id_company_id_number_key" ON "logistics_loads"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX "load_shipments_load_id_idx" ON "load_shipments"("load_id");

-- CreateIndex
CREATE UNIQUE INDEX "load_shipments_shipment_id_key" ON "load_shipments"("shipment_id");

-- CreateIndex
CREATE UNIQUE INDEX "load_shipments_load_id_shipment_id_key" ON "load_shipments"("load_id", "shipment_id");

-- CreateIndex
CREATE UNIQUE INDEX "load_stops_load_id_sequence_key" ON "load_stops"("load_id", "sequence");

-- CreateIndex
CREATE INDEX "logistics_trips_organization_id_status_idx" ON "logistics_trips"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "logistics_trips_organization_id_company_id_number_key" ON "logistics_trips"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX "logistics_events_organization_id_occurred_at_idx" ON "logistics_events"("organization_id", "occurred_at");

-- CreateIndex
CREATE INDEX "logistics_events_load_id_occurred_at_idx" ON "logistics_events"("load_id", "occurred_at");

-- CreateIndex
CREATE INDEX "logistics_occurrences_organization_id_status_idx" ON "logistics_occurrences"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "logistics_occurrences_organization_id_company_id_number_key" ON "logistics_occurrences"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX "proofs_of_delivery_shipment_id_idx" ON "proofs_of_delivery"("shipment_id");

-- CreateIndex
CREATE UNIQUE INDEX "proofs_of_delivery_organization_id_company_id_number_key" ON "proofs_of_delivery"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX "proof_of_delivery_items_proof_of_delivery_id_idx" ON "proof_of_delivery_items"("proof_of_delivery_id");

-- CreateIndex
CREATE UNIQUE INDEX "reverse_logistics_requests_idempotency_key_key" ON "reverse_logistics_requests"("idempotency_key");

-- CreateIndex
CREATE INDEX "reverse_logistics_requests_organization_id_status_idx" ON "reverse_logistics_requests"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "reverse_logistics_requests_organization_id_company_id_numbe_key" ON "reverse_logistics_requests"("organization_id", "company_id", "number");

-- CreateIndex
CREATE INDEX "reverse_logistics_items_request_id_idx" ON "reverse_logistics_items"("request_id");

-- AddForeignKey
ALTER TABLE "carriers" ADD CONSTRAINT "carriers_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "carriers" ADD CONSTRAINT "carriers_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "business_partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "carrier_services" ADD CONSTRAINT "carrier_services_carrier_id_fkey" FOREIGN KEY ("carrier_id") REFERENCES "carriers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "carrier_regions" ADD CONSTRAINT "carrier_regions_carrier_id_fkey" FOREIGN KEY ("carrier_id") REFERENCES "carriers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_unavailabilities" ADD CONSTRAINT "vehicle_unavailabilities_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drivers" ADD CONSTRAINT "drivers_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "driver_unavailabilities" ADD CONSTRAINT "driver_unavailabilities_driver_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "drivers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "freight_tables" ADD CONSTRAINT "freight_tables_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "freight_tables" ADD CONSTRAINT "freight_tables_carrier_id_fkey" FOREIGN KEY ("carrier_id") REFERENCES "carriers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "freight_table_lines" ADD CONSTRAINT "freight_table_lines_freight_table_id_fkey" FOREIGN KEY ("freight_table_id") REFERENCES "freight_tables"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "freight_quotes" ADD CONSTRAINT "freight_quotes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "freight_quotes" ADD CONSTRAINT "freight_quotes_carrier_id_fkey" FOREIGN KEY ("carrier_id") REFERENCES "carriers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "freight_quote_options" ADD CONSTRAINT "freight_quote_options_freight_quote_id_fkey" FOREIGN KEY ("freight_quote_id") REFERENCES "freight_quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "logistics_routes" ADD CONSTRAINT "logistics_routes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "logistics_route_stops" ADD CONSTRAINT "logistics_route_stops_route_id_fkey" FOREIGN KEY ("route_id") REFERENCES "logistics_routes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "logistics_loads" ADD CONSTRAINT "logistics_loads_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "logistics_loads" ADD CONSTRAINT "logistics_loads_carrier_id_fkey" FOREIGN KEY ("carrier_id") REFERENCES "carriers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "logistics_loads" ADD CONSTRAINT "logistics_loads_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "logistics_loads" ADD CONSTRAINT "logistics_loads_driver_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "drivers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "load_shipments" ADD CONSTRAINT "load_shipments_load_id_fkey" FOREIGN KEY ("load_id") REFERENCES "logistics_loads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "load_shipments" ADD CONSTRAINT "load_shipments_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "shipments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "load_stops" ADD CONSTRAINT "load_stops_load_id_fkey" FOREIGN KEY ("load_id") REFERENCES "logistics_loads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "logistics_trips" ADD CONSTRAINT "logistics_trips_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "logistics_trips" ADD CONSTRAINT "logistics_trips_load_id_fkey" FOREIGN KEY ("load_id") REFERENCES "logistics_loads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "logistics_trips" ADD CONSTRAINT "logistics_trips_route_id_fkey" FOREIGN KEY ("route_id") REFERENCES "logistics_routes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "logistics_trips" ADD CONSTRAINT "logistics_trips_carrier_id_fkey" FOREIGN KEY ("carrier_id") REFERENCES "carriers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "logistics_trips" ADD CONSTRAINT "logistics_trips_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "logistics_trips" ADD CONSTRAINT "logistics_trips_driver_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "drivers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "logistics_events" ADD CONSTRAINT "logistics_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "logistics_events" ADD CONSTRAINT "logistics_events_load_id_fkey" FOREIGN KEY ("load_id") REFERENCES "logistics_loads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "logistics_events" ADD CONSTRAINT "logistics_events_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "logistics_trips"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "logistics_occurrences" ADD CONSTRAINT "logistics_occurrences_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "logistics_occurrences" ADD CONSTRAINT "logistics_occurrences_load_id_fkey" FOREIGN KEY ("load_id") REFERENCES "logistics_loads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proofs_of_delivery" ADD CONSTRAINT "proofs_of_delivery_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proofs_of_delivery" ADD CONSTRAINT "proofs_of_delivery_load_id_fkey" FOREIGN KEY ("load_id") REFERENCES "logistics_loads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proofs_of_delivery" ADD CONSTRAINT "proofs_of_delivery_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "shipments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proof_of_delivery_items" ADD CONSTRAINT "proof_of_delivery_items_proof_of_delivery_id_fkey" FOREIGN KEY ("proof_of_delivery_id") REFERENCES "proofs_of_delivery"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reverse_logistics_requests" ADD CONSTRAINT "reverse_logistics_requests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reverse_logistics_items" ADD CONSTRAINT "reverse_logistics_items_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "reverse_logistics_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

