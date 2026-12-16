"""Add CDCI reference catalogue tables and prescription verification fields.

Revision ID: e1f2a3b4c5d6
Revises: d8e4a1c2b3f5
Create Date: 2026-12-13 19:35:00.000000
"""

from alembic import op
import sqlalchemy as sa

revision = "e1f2a3b4c5d6"
down_revision = "d8e4a1c2b3f5"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "cdci_drug_forms",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("dose_form", sa.Text(), nullable=False),
    )
    op.create_table(
        "cdci_routes",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("route_name", sa.Text(), nullable=False),
    )
    op.create_table(
        "cdci_substances",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("substance_name", sa.Text(), nullable=False),
        sa.Column("cas_number", sa.String(120), nullable=True),
        sa.Column("unii", sa.String(64), nullable=True),
        sa.Column("last_updated_on", sa.String(32), nullable=True),
    )
    op.create_index("ix_cdci_substances_substance_name", "cdci_substances", ["substance_name"])

    op.create_table(
        "cdci_suppliers",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("supplier_name", sa.Text(), nullable=False),
        sa.Column("country", sa.String(120), nullable=True),
    )
    op.create_index("ix_cdci_suppliers_supplier_name", "cdci_suppliers", ["supplier_name"])

    op.create_table(
        "cdci_products",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("product_name", sa.Text(), nullable=False),
    )
    op.create_index("ix_cdci_products_product_name", "cdci_products", ["product_name"])

    op.create_table(
        "cdci_generics",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("generic_name", sa.Text(), nullable=False),
        sa.Column("substance_ids", sa.Text(), nullable=True),
        sa.Column("route_ids", sa.Text(), nullable=True),
        sa.Column("dose_form_id", sa.String(64), sa.ForeignKey("cdci_drug_forms.id"), nullable=True),
        sa.Column("cdci_classification", sa.Text(), nullable=True),
        sa.Column("cdci_source_regulatory", sa.Text(), nullable=True),
        sa.Column("rx_requirement", sa.String(32), nullable=False, server_default="unverified"),
        sa.Column("regulatory_schedule", sa.String(64), nullable=True),
        sa.Column("classification_source", sa.String(120), nullable=True),
        sa.Column("verification_status", sa.String(32), nullable=False, server_default="unverified"),
        sa.Column("verified_by_user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_updated_on", sa.String(32), nullable=True),
    )
    op.create_index("ix_cdci_generics_generic_name", "cdci_generics", ["generic_name"])
    op.create_index("ix_cdci_generics_rx_requirement", "cdci_generics", ["rx_requirement"])

    op.create_table(
        "cdci_brands",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("brand_name", sa.Text(), nullable=False),
        sa.Column("product_id", sa.String(64), sa.ForeignKey("cdci_products.id"), nullable=True),
        sa.Column("supplier_id", sa.String(64), sa.ForeignKey("cdci_suppliers.id"), nullable=True),
        sa.Column("generic_id", sa.String(64), sa.ForeignKey("cdci_generics.id"), nullable=True),
        sa.Column("license_number", sa.String(120), nullable=True),
        sa.Column("license_status", sa.String(64), nullable=True),
        sa.Column("excipient", sa.Text(), nullable=True),
        sa.Column("last_updated_on", sa.String(32), nullable=True),
    )
    op.create_index("ix_cdci_brands_brand_name", "cdci_brands", ["brand_name"])
    op.create_index("ix_cdci_brands_product_id", "cdci_brands", ["product_id"])
    op.create_index("ix_cdci_brands_generic_id", "cdci_brands", ["generic_id"])

    op.create_table(
        "cdci_import_batches",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("source_filename", sa.String(255), nullable=False),
        sa.Column("status", sa.String(32), nullable=False, server_default="completed"),
        sa.Column("counts_json", sa.Text(), nullable=False),
        sa.Column("audit_notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )

    op.add_column("medicine_request_items", sa.Column("brand_name", sa.String(200), nullable=True))
    op.add_column("medicine_request_items", sa.Column("cdci_brand_id", sa.String(64), nullable=True))
    op.add_column("medicine_request_items", sa.Column("cdci_generic_id", sa.String(64), nullable=True))
    op.add_column("medicine_request_items", sa.Column("rx_requirement", sa.String(32), nullable=True))

    op.add_column(
        "medicine_requests",
        sa.Column("rx_verified", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.add_column(
        "medicine_requests",
        sa.Column("rx_verified_by_user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
    )
    op.add_column("medicine_requests", sa.Column("rx_verified_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("medicine_requests", sa.Column("rx_reference", sa.String(255), nullable=True))


def downgrade() -> None:
    op.drop_column("medicine_requests", "rx_reference")
    op.drop_column("medicine_requests", "rx_verified_at")
    op.drop_column("medicine_requests", "rx_verified_by_user_id")
    op.drop_column("medicine_requests", "rx_verified")

    op.drop_column("medicine_request_items", "rx_requirement")
    op.drop_column("medicine_request_items", "cdci_generic_id")
    op.drop_column("medicine_request_items", "cdci_brand_id")
    op.drop_column("medicine_request_items", "brand_name")

    op.drop_table("cdci_import_batches")
    op.drop_table("cdci_brands")
    op.drop_table("cdci_generics")
    op.drop_table("cdci_products")
    op.drop_table("cdci_suppliers")
    op.drop_table("cdci_substances")
    op.drop_table("cdci_routes")
    op.drop_table("cdci_drug_forms")
