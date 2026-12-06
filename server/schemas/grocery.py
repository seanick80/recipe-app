from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, Field


class GroceryItemCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=500)
    quantity: float = Field(1.0, ge=0, le=100000)
    unit: str = Field("", max_length=50)
    category: str = Field("Other", max_length=100)
    source_recipe_name: str = Field("", max_length=500)
    source_recipe_id: str = Field("", max_length=100)


class GroceryItemPatch(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=500)
    quantity: float | None = Field(None, ge=0, le=100000)
    unit: str | None = Field(None, max_length=50)
    category: str | None = Field(None, max_length=100)
    is_checked: bool | None = None


class GroceryItemResponse(BaseModel):
    id: UUID
    name: str
    quantity: float
    unit: str
    category: str
    is_checked: bool
    source_recipe_name: str
    source_recipe_id: str
    updated_at: datetime

    model_config = {"from_attributes": True}


class SyncListItem(BaseModel):
    """Lightweight response for sync — only id and updated_at."""

    id: UUID
    updated_at: datetime

    model_config = {"from_attributes": True}


class GroceryListCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=500)


class GroceryListResponse(BaseModel):
    id: UUID
    name: str
    items: list[GroceryItemResponse]
    created_at: datetime
    updated_at: datetime
    archived_at: datetime | None

    model_config = {"from_attributes": True}


ItemOrigin = Literal["manual", "auto"]
NameKey = Annotated[str, Field(min_length=1, max_length=200)]


class TemplateItemCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=500)
    quantity: float = Field(0, ge=0, le=100000)
    unit: str = Field("", max_length=50)
    category: str = Field("Other", max_length=100)
    sort_order: int = 0
    origin: ItemOrigin = "manual"


class TemplateItemResponse(BaseModel):
    id: UUID
    name: str
    quantity: float
    unit: str
    category: str
    sort_order: int
    origin: str
    updated_at: datetime

    model_config = {"from_attributes": True}


class ShoppingTemplateCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=500)
    sort_order: int = 0
    items: list[TemplateItemCreate] = []
    # None = leave unchanged, so app builds that predate auto-staples
    # don't reset these on every PUT.
    auto_update: bool | None = None
    dismissed_keys: list[NameKey] | None = Field(None, max_length=1000)


class ShoppingTemplateResponse(BaseModel):
    id: UUID
    name: str
    sort_order: int
    auto_update: bool
    dismissed_keys: list[str]
    items: list[TemplateItemResponse]
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class PurchaseEventCreate(BaseModel):
    id: UUID
    name_key: NameKey
    display_name: str = Field(..., min_length=1, max_length=500)
    purchased_at: AwareDatetime


class PurchaseEventBatch(BaseModel):
    events: list[PurchaseEventCreate] = Field(..., max_length=500)


class PurchaseEventResponse(BaseModel):
    id: UUID
    name_key: str
    display_name: str
    purchased_at: datetime
    created_at: datetime

    model_config = {"from_attributes": True}


class PurchaseUploadResponse(BaseModel):
    accepted: int


class PurchaseListResponse(BaseModel):
    events: list[PurchaseEventResponse]
    # Pass back as ?since= to fetch only newer events; None when empty.
    watermark: datetime | None
