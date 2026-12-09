"""add_performance_indexes

Revision ID: 9f4a2b8c1d7e
Revises: cc32ff675d54
Create Date: 2026-12-03 15:15:00.000000
"""

from collections.abc import Sequence

from alembic import op

revision: str = "9f4a2b8c1d7e"
down_revision: str | Sequence[str] | None = "cc32ff675d54"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index(
        op.f("ix_medicine_requests_created_by_user_id"),
        "medicine_requests",
        ["created_by_user_id"],
        unique=False,
        if_not_exists=True,
    )
    op.create_index(
        "ix_med_requests_branch_created",
        "medicine_requests",
        ["branch_id", "created_at"],
        unique=False,
        if_not_exists=True,
    )
    op.create_index(
        "ix_followups_branch_status_due",
        "follow_ups",
        ["branch_id", "status", "due_at"],
        unique=False,
        if_not_exists=True,
    )


def downgrade() -> None:
    op.drop_index("ix_followups_branch_status_due", table_name="follow_ups", if_exists=True)
    op.drop_index("ix_med_requests_branch_created", table_name="medicine_requests", if_exists=True)
    op.drop_index(
        op.f("ix_medicine_requests_created_by_user_id"),
        table_name="medicine_requests",
        if_exists=True,
    )
