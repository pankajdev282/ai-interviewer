"""Add users table and user_id ownership columns to sessions, saved_resumes, and saved_jds.

Revision ID: 0004_add_users_and_ownership
Revises: 0003_add_saved_library
Create Date: 2026-12-29
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0004_add_users_and_ownership"
down_revision: Union[str, None] = "0003_add_saved_library"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("full_name", sa.String(length=160), nullable=False),
        sa.Column("password_hash", sa.String(length=255), nullable=True),
        sa.Column("auth_provider", sa.String(length=32), nullable=False, server_default="local"),
        sa.Column("google_sub", sa.String(length=255), nullable=True),
        sa.Column("avatar_url", sa.String(length=512), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_users_email", "users", ["email"], unique=True)
    op.create_index("ix_users_google_sub", "users", ["google_sub"], unique=True)

    op.add_column("sessions", sa.Column("user_id", sa.String(length=64), nullable=True))
    op.create_index("ix_sessions_user_id", "sessions", ["user_id"])
    op.create_foreign_key(
        "fk_sessions_user_id", "sessions", "users", ["user_id"], ["id"], ondelete="SET NULL"
    )

    op.add_column("saved_resumes", sa.Column("user_id", sa.String(length=64), nullable=True))
    op.create_index("ix_saved_resumes_user_id", "saved_resumes", ["user_id"])
    op.create_foreign_key(
        "fk_saved_resumes_user_id", "saved_resumes", "users", ["user_id"], ["id"], ondelete="CASCADE"
    )

    op.add_column("saved_jds", sa.Column("user_id", sa.String(length=64), nullable=True))
    op.create_index("ix_saved_jds_user_id", "saved_jds", ["user_id"])
    op.create_foreign_key(
        "fk_saved_jds_user_id", "saved_jds", "users", ["user_id"], ["id"], ondelete="CASCADE"
    )


def downgrade() -> None:
    op.drop_constraint("fk_saved_jds_user_id", "saved_jds", type_="foreignkey")
    op.drop_index("ix_saved_jds_user_id", table_name="saved_jds")
    op.drop_column("saved_jds", "user_id")

    op.drop_constraint("fk_saved_resumes_user_id", "saved_resumes", type_="foreignkey")
    op.drop_index("ix_saved_resumes_user_id", table_name="saved_resumes")
    op.drop_column("saved_resumes", "user_id")

    op.drop_constraint("fk_sessions_user_id", "sessions", type_="foreignkey")
    op.drop_index("ix_sessions_user_id", table_name="sessions")
    op.drop_column("sessions", "user_id")

    op.drop_index("ix_users_google_sub", table_name="users")
    op.drop_index("ix_users_email", table_name="users")
    op.drop_table("users")
