from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    Text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from database import Base


class GroceryList(Base):
    __tablename__ = "grocery_lists"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(
        UUID(as_uuid=True),
        ForeignKey("allowed_users.id"),
        nullable=True,
        index=True,
    )
    name = Column(Text, nullable=False)
    created_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
    )
    updated_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )
    archived_at = Column(DateTime(timezone=True), nullable=True)

    items = relationship(
        "GroceryItem",
        back_populates="grocery_list",
        cascade="all, delete-orphan",
    )


class GroceryItem(Base):
    __tablename__ = "grocery_items"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(Text, nullable=False)
    quantity = Column(Float, default=1.0)
    unit = Column(Text, default="")
    category = Column(Text, default="Other")
    is_checked = Column(Boolean, default=False)
    source_recipe_name = Column(Text, default="")
    source_recipe_id = Column(Text, default="")
    updated_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )
    grocery_list_id = Column(
        UUID(as_uuid=True),
        ForeignKey("grocery_lists.id"),
        nullable=False,
    )

    grocery_list = relationship("GroceryList", back_populates="items")


class ShoppingTemplate(Base):
    __tablename__ = "shopping_templates"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(
        UUID(as_uuid=True),
        ForeignKey("allowed_users.id"),
        nullable=True,
        index=True,
    )
    name = Column(Text, nullable=False)
    sort_order = Column(Integer, default=0)
    # Auto-staples: True = Live (history section recomputes), False = Manual.
    auto_update = Column(Boolean, nullable=False, default=True)
    # Normalized names the user dismissed from the history section.
    dismissed_keys = Column(JSON, nullable=False, default=list)
    created_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
    )
    updated_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    items = relationship(
        "TemplateItem",
        back_populates="template",
        cascade="all, delete-orphan",
        order_by="TemplateItem.sort_order",
    )


class TemplateItem(Base):
    __tablename__ = "template_items"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(Text, nullable=False)
    quantity = Column(Float, default=0)
    unit = Column(Text, default="")
    category = Column(Text, default="Other")
    sort_order = Column(Integer, default=0)
    # "manual" (user-entered, never auto-removed) or "auto" (from history).
    origin = Column(Text, nullable=False, default="manual")
    updated_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )
    template_id = Column(
        UUID(as_uuid=True),
        ForeignKey("shopping_templates.id"),
        nullable=False,
    )

    template = relationship("ShoppingTemplate", back_populates="items")


class PurchaseEvent(Base):
    """One item bought (checked, then cleared with "Remove Checked").

    Append-only; the id is generated on the device so uploads are idempotent.
    `created_at` is when the server received it (the download watermark).
    """

    __tablename__ = "purchase_events"
    __table_args__ = (
        Index("idx_purchase_events_user_created", "user_id", "created_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True)
    user_id = Column(
        UUID(as_uuid=True),
        ForeignKey("allowed_users.id"),
        nullable=False,
    )
    name_key = Column(Text, nullable=False)
    display_name = Column(Text, nullable=False)
    purchased_at = Column(DateTime(timezone=True), nullable=False)
    created_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
    )
