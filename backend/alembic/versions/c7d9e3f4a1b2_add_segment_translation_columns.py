"""add_segment_translation_columns

Revision ID: c7d9e3f4a1b2
Revises: b4c8d2e1f9a0
Create Date: 2026-12-07 15:52:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c7d9e3f4a1b2"
down_revision: str | Sequence[str] | None = "b4c8d2e1f9a0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("transcript_segments", sa.Column("translated_text_en", sa.Text(), nullable=True))
    op.add_column("transcript_segments", sa.Column("translation_status", sa.String(length=24), nullable=True))
    op.add_column("transcript_segments", sa.Column("translation_model", sa.String(length=48), nullable=True))
    op.add_column("transcript_segments", sa.Column("translation_error", sa.String(length=255), nullable=True))
    op.add_column(
        "transcript_segments",
        sa.Column("translation_updated_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("transcript_segments", "translation_updated_at")
    op.drop_column("transcript_segments", "translation_error")
    op.drop_column("transcript_segments", "translation_model")
    op.drop_column("transcript_segments", "translation_status")
    op.drop_column("transcript_segments", "translated_text_en")
