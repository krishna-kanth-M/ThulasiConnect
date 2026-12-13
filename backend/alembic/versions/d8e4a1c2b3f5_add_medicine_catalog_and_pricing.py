"""add_medicine_catalog_and_pricing

Revision ID: d8e4a1c2b3f5
Revises: c7d9e3f4a1b2
Create Date: 2026-12-11 11:20:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "d8e4a1c2b3f5"
down_revision: str | Sequence[str] | None = "c7d9e3f4a1b2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "medicine_catalog",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("generic_name", sa.String(length=180), nullable=False),
        sa.Column("brand_name", sa.String(length=180), nullable=True),
        sa.Column("strength", sa.String(length=80), nullable=True),
        sa.Column("dosage_form", sa.String(length=80), nullable=False),
        sa.Column("pack_size", sa.Integer(), nullable=True),
        sa.Column("pack_unit", sa.String(length=32), nullable=False),
        sa.Column("price_per_pack", sa.Numeric(precision=10, scale=2), nullable=True),
        sa.Column("stock_status", sa.String(length=32), nullable=False, server_default="unknown"),
        sa.Column("requires_prescription", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("is_test_seed", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("normalized_key", sa.String(length=320), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("normalized_key"),
    )
    op.create_index("ix_medicine_catalog_generic_name", "medicine_catalog", ["generic_name"], unique=False)
    op.create_index("ix_medicine_catalog_brand_name", "medicine_catalog", ["brand_name"], unique=False)
    op.create_index("ix_medicine_catalog_is_active", "medicine_catalog", ["is_active"], unique=False)
    op.create_index("ix_medicine_catalog_normalized_key", "medicine_catalog", ["normalized_key"], unique=True)
    op.create_index("ix_med_catalog_generic_active", "medicine_catalog", ["generic_name", "is_active"], unique=False)
    op.create_index("ix_med_catalog_brand_active", "medicine_catalog", ["brand_name", "is_active"], unique=False)

    op.add_column(
        "medicine_requests",
        sa.Column("order_total", sa.Numeric(precision=12, scale=2), nullable=True),
    )

    op.add_column(
        "medicine_request_items",
        sa.Column("catalog_item_id", sa.Integer(), nullable=True),
    )
    op.add_column(
        "medicine_request_items",
        sa.Column("quantity_value", sa.Numeric(precision=10, scale=2), nullable=True),
    )
    op.add_column(
        "medicine_request_items",
        sa.Column("quantity_unit", sa.String(length=32), nullable=True),
    )
    op.add_column(
        "medicine_request_items",
        sa.Column("unit_price", sa.Numeric(precision=10, scale=2), nullable=True),
    )
    op.add_column(
        "medicine_request_items",
        sa.Column("line_total", sa.Numeric(precision=10, scale=2), nullable=True),
    )
    op.create_index(
        "ix_medicine_request_items_catalog_item_id",
        "medicine_request_items",
        ["catalog_item_id"],
        unique=False,
    )
    op.create_foreign_key(
        "fk_medicine_request_items_catalog_item_id",
        "medicine_request_items",
        "medicine_catalog",
        ["catalog_item_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint(
        "fk_medicine_request_items_catalog_item_id",
        "medicine_request_items",
        type_="foreignkey",
    )
    op.drop_index("ix_medicine_request_items_catalog_item_id", table_name="medicine_request_items")
    op.drop_column("medicine_request_items", "line_total")
    op.drop_column("medicine_request_items", "unit_price")
    op.drop_column("medicine_request_items", "quantity_unit")
    op.drop_column("medicine_request_items", "quantity_value")
    op.drop_column("medicine_request_items", "catalog_item_id")

    op.drop_column("medicine_requests", "order_total")

    op.drop_index("ix_med_catalog_brand_active", table_name="medicine_catalog")
    op.drop_index("ix_med_catalog_generic_active", table_name="medicine_catalog")
    op.drop_index("ix_medicine_catalog_normalized_key", table_name="medicine_catalog")
    op.drop_index("ix_medicine_catalog_is_active", table_name="medicine_catalog")
    op.drop_index("ix_medicine_catalog_brand_name", table_name="medicine_catalog")
    op.drop_index("ix_medicine_catalog_generic_name", table_name="medicine_catalog")
    op.drop_table("medicine_catalog")
