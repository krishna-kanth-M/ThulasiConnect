"""add_calls_audio_input_type

Revision ID: b4c8d2e1f9a0
Revises: 9f4a2b8c1d7e
Create Date: 2026-12-07 14:35:00.000000
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "b4c8d2e1f9a0"
down_revision: str | Sequence[str] | None = "9f4a2b8c1d7e"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("calls", sa.Column("audio_input_type", sa.String(length=32), nullable=True))


def downgrade() -> None:
    op.drop_column("calls", "audio_input_type")
