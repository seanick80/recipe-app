from datetime import datetime, timedelta, timezone
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from auth import get_current_user
from database import get_db
from models.grocery import (
    GroceryItem,
    GroceryList,
    PurchaseEvent,
    ShoppingTemplate,
    TemplateItem,
)
from models.user import AllowedUser
from rate_limit import limiter
from schemas.grocery import (
    GroceryItemCreate,
    GroceryItemPatch,
    GroceryItemResponse,
    GroceryListCreate,
    GroceryListResponse,
    PurchaseEventBatch,
    PurchaseEventResponse,
    PurchaseListResponse,
    PurchaseUploadResponse,
    ShoppingTemplateCreate,
    ShoppingTemplateResponse,
    SyncListItem,
    TemplateItemCreate,
)

# Purchase history kept for scoring auto-staples; older events are dropped.
PURCHASE_RETENTION = timedelta(days=183)

router = APIRouter(prefix="/api/v1/grocery", tags=["grocery"])


def _now() -> datetime:
    return datetime.now(timezone.utc)


# --- Ownership scoping ---
# Every grocery row belongs to the signed-in user (via the parent list/template
# for items). Another user's id reads as "not found" — never 403 — so ids
# don't leak across accounts. Mirrors recipes' `_active_recipes(db, user)`.


def _owned_lists(db: Session, user: AllowedUser):
    return db.query(GroceryList).filter(GroceryList.user_id == user.id)


def _owned_templates(db: Session, user: AllowedUser):
    return db.query(ShoppingTemplate).filter(ShoppingTemplate.user_id == user.id)


def _get_owned_list(db: Session, user: AllowedUser, list_id: UUID) -> GroceryList:
    grocery_list = _owned_lists(db, user).filter(GroceryList.id == list_id).first()
    if not grocery_list:
        raise HTTPException(status_code=404, detail="List not found")
    return grocery_list


def _get_owned_item(db: Session, user: AllowedUser, item_id: UUID) -> GroceryItem:
    item = (
        db.query(GroceryItem)
        .join(GroceryList, GroceryItem.grocery_list_id == GroceryList.id)
        .filter(GroceryItem.id == item_id, GroceryList.user_id == user.id)
        .first()
    )
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    return item


def _get_owned_template(
    db: Session,
    user: AllowedUser,
    template_id: UUID,
) -> ShoppingTemplate:
    template = (
        _owned_templates(db, user).filter(ShoppingTemplate.id == template_id).first()
    )
    if not template:
        raise HTTPException(status_code=404, detail="Template not found")
    return template


def _template_item(item: TemplateItemCreate) -> TemplateItem:
    return TemplateItem(
        name=item.name,
        quantity=item.quantity,
        unit=item.unit,
        category=item.category,
        sort_order=item.sort_order,
        origin=item.origin,
    )


def _apply_auto_settings(
    template: ShoppingTemplate,
    data: ShoppingTemplateCreate,
) -> None:
    """Set the auto-staples fields the client sent; omitted fields stay as-is."""
    if data.auto_update is not None:
        template.auto_update = data.auto_update
    if data.dismissed_keys is not None:
        template.dismissed_keys = sorted(set(data.dismissed_keys))


# --- Grocery Lists ---


@router.get("/lists")
@limiter.limit("120/minute")
def list_grocery_lists(
    request: Request,
    fields: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    user: AllowedUser = Depends(get_current_user),
) -> list:
    """List the user's grocery lists. Use ?fields=id,updated_at for sync."""
    if fields:
        requested = {f.strip() for f in fields.split(",")}
        if requested == {"id", "updated_at"}:
            rows = (
                _owned_lists(db, user)
                .with_entities(GroceryList.id, GroceryList.updated_at)
                .order_by(GroceryList.updated_at.desc())
                .all()
            )
            return [
                SyncListItem(id=row.id, updated_at=row.updated_at).model_dump(
                    mode="json",
                )
                for row in rows
            ]
    lists = _owned_lists(db, user).order_by(GroceryList.created_at.desc()).all()
    return [
        GroceryListResponse.model_validate(gl).model_dump(mode="json")
        for gl in lists
    ]


@router.get("/lists/{list_id}", response_model=GroceryListResponse)
@limiter.limit("120/minute")
def get_grocery_list(
    request: Request,
    list_id: UUID,
    db: Session = Depends(get_db),
    user: AllowedUser = Depends(get_current_user),
) -> GroceryList:
    return _get_owned_list(db, user, list_id)


@router.post("/lists", response_model=GroceryListResponse, status_code=201)
@limiter.limit("30/minute")
def create_grocery_list(
    request: Request,
    data: GroceryListCreate,
    db: Session = Depends(get_db),
    user: AllowedUser = Depends(get_current_user),
) -> GroceryList:
    grocery_list = GroceryList(name=data.name, user_id=user.id)
    db.add(grocery_list)
    db.commit()
    db.refresh(grocery_list)
    return grocery_list


@router.delete("/lists/{list_id}", status_code=204, response_model=None)
@limiter.limit("30/minute")
def delete_grocery_list(
    request: Request,
    list_id: UUID,
    db: Session = Depends(get_db),
    user: AllowedUser = Depends(get_current_user),
) -> None:
    db.delete(_get_owned_list(db, user, list_id))
    db.commit()


@router.patch(
    "/lists/{list_id}/archive",
    response_model=GroceryListResponse,
)
@limiter.limit("30/minute")
def archive_grocery_list(
    request: Request,
    list_id: UUID,
    db: Session = Depends(get_db),
    user: AllowedUser = Depends(get_current_user),
) -> GroceryList:
    grocery_list = _get_owned_list(db, user, list_id)
    grocery_list.archived_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(grocery_list)
    return grocery_list


@router.patch(
    "/lists/{list_id}/restore",
    response_model=GroceryListResponse,
)
@limiter.limit("30/minute")
def restore_grocery_list(
    request: Request,
    list_id: UUID,
    db: Session = Depends(get_db),
    user: AllowedUser = Depends(get_current_user),
) -> GroceryList:
    grocery_list = _get_owned_list(db, user, list_id)
    grocery_list.archived_at = None
    db.commit()
    db.refresh(grocery_list)
    return grocery_list


# --- Grocery Items ---


@router.post(
    "/lists/{list_id}/items",
    response_model=GroceryItemResponse,
    status_code=201,
)
@limiter.limit("30/minute")
def add_item(
    request: Request,
    list_id: UUID,
    data: GroceryItemCreate,
    db: Session = Depends(get_db),
    user: AllowedUser = Depends(get_current_user),
) -> GroceryItem:
    grocery_list = _get_owned_list(db, user, list_id)
    item = GroceryItem(
        name=data.name,
        quantity=data.quantity,
        unit=data.unit,
        category=data.category,
        source_recipe_name=data.source_recipe_name,
        source_recipe_id=data.source_recipe_id,
        grocery_list_id=list_id,
    )
    db.add(item)
    # Bump parent list so a list-level watermark reflects item edits.
    grocery_list.updated_at = _now()
    db.commit()
    db.refresh(item)
    return item


@router.patch(
    "/items/{item_id}/toggle",
    response_model=GroceryItemResponse,
)
@limiter.limit("30/minute")
def toggle_item(
    request: Request,
    item_id: UUID,
    db: Session = Depends(get_db),
    user: AllowedUser = Depends(get_current_user),
) -> GroceryItem:
    item = _get_owned_item(db, user, item_id)
    item.is_checked = not item.is_checked
    item.grocery_list.updated_at = _now()
    db.commit()
    db.refresh(item)
    return item


@router.patch("/items/{item_id}", response_model=GroceryItemResponse)
@limiter.limit("30/minute")
def update_item(
    request: Request,
    item_id: UUID,
    updates: GroceryItemPatch,
    db: Session = Depends(get_db),
    user: AllowedUser = Depends(get_current_user),
) -> GroceryItem:
    """Update item fields (name, quantity, unit, category, is_checked)."""
    item = _get_owned_item(db, user, item_id)

    patch_data = updates.model_dump(exclude_unset=True)
    for key, value in patch_data.items():
        setattr(item, key, value)

    item.grocery_list.updated_at = _now()
    db.commit()
    db.refresh(item)
    return item


@router.delete("/items/{item_id}", status_code=204, response_model=None)
@limiter.limit("30/minute")
def delete_item(
    request: Request,
    item_id: UUID,
    db: Session = Depends(get_db),
    user: AllowedUser = Depends(get_current_user),
) -> None:
    item = _get_owned_item(db, user, item_id)
    item.grocery_list.updated_at = _now()
    db.delete(item)
    db.commit()


# --- Shopping Templates ---


@router.get("/templates")
@limiter.limit("120/minute")
def list_templates(
    request: Request,
    fields: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    user: AllowedUser = Depends(get_current_user),
) -> list:
    """List the user's templates. Use ?fields=id,updated_at for sync."""
    if fields:
        requested = {f.strip() for f in fields.split(",")}
        if requested == {"id", "updated_at"}:
            rows = (
                _owned_templates(db, user)
                .with_entities(ShoppingTemplate.id, ShoppingTemplate.updated_at)
                .order_by(ShoppingTemplate.updated_at.desc())
                .all()
            )
            return [
                SyncListItem(id=row.id, updated_at=row.updated_at).model_dump(
                    mode="json",
                )
                for row in rows
            ]
    templates = _owned_templates(db, user).order_by(ShoppingTemplate.sort_order).all()
    return [
        ShoppingTemplateResponse.model_validate(t).model_dump(mode="json")
        for t in templates
    ]


@router.get(
    "/templates/{template_id}",
    response_model=ShoppingTemplateResponse,
)
@limiter.limit("120/minute")
def get_template(
    request: Request,
    template_id: UUID,
    db: Session = Depends(get_db),
    user: AllowedUser = Depends(get_current_user),
) -> ShoppingTemplate:
    return _get_owned_template(db, user, template_id)


@router.post(
    "/templates",
    response_model=ShoppingTemplateResponse,
    status_code=201,
)
@limiter.limit("30/minute")
def create_template(
    request: Request,
    data: ShoppingTemplateCreate,
    db: Session = Depends(get_db),
    user: AllowedUser = Depends(get_current_user),
) -> ShoppingTemplate:
    template = ShoppingTemplate(
        name=data.name,
        sort_order=data.sort_order,
        user_id=user.id,
        auto_update=True,
        dismissed_keys=[],
    )
    _apply_auto_settings(template, data)
    template.items.extend(_template_item(item) for item in data.items)
    db.add(template)
    db.commit()
    db.refresh(template)
    return template


@router.put(
    "/templates/{template_id}",
    response_model=ShoppingTemplateResponse,
)
@limiter.limit("30/minute")
def update_template(
    request: Request,
    template_id: UUID,
    data: ShoppingTemplateCreate,
    db: Session = Depends(get_db),
    user: AllowedUser = Depends(get_current_user),
) -> ShoppingTemplate:
    template = _get_owned_template(db, user, template_id)

    template.name = data.name
    template.sort_order = data.sort_order
    _apply_auto_settings(template, data)
    template.updated_at = _now()

    db.query(TemplateItem).filter(
        TemplateItem.template_id == template_id,
    ).delete()
    template.items.extend(_template_item(item) for item in data.items)
    db.commit()
    db.refresh(template)
    return template


@router.delete("/templates/{template_id}", status_code=204, response_model=None)
@limiter.limit("30/minute")
def delete_template(
    request: Request,
    template_id: UUID,
    db: Session = Depends(get_db),
    user: AllowedUser = Depends(get_current_user),
) -> None:
    db.delete(_get_owned_template(db, user, template_id))
    db.commit()


# --- Purchase history (auto-staples) ---
# Append-only per user. Devices generate event ids, so re-uploading a batch
# after a dropped response is harmless.


def _owned_purchases(db: Session, user: AllowedUser):
    return db.query(PurchaseEvent).filter(PurchaseEvent.user_id == user.id)


@router.post("/purchases", response_model=PurchaseUploadResponse)
@limiter.limit("30/minute")
def upload_purchases(
    request: Request,
    data: PurchaseEventBatch,
    db: Session = Depends(get_db),
    user: AllowedUser = Depends(get_current_user),
) -> PurchaseUploadResponse:
    """Store new purchase events; ids already stored are skipped."""
    now = _now()
    cutoff = now - PURCHASE_RETENTION
    _owned_purchases(db, user).filter(
        PurchaseEvent.purchased_at < cutoff,
    ).delete(synchronize_session=False)

    ids = [e.id for e in data.events]
    seen = {
        row.id
        for row in db.query(PurchaseEvent.id).filter(PurchaseEvent.id.in_(ids))
    }
    latest_allowed = now + timedelta(days=1)  # tolerate device clock skew
    accepted = 0
    for event in data.events:
        in_window = cutoff <= event.purchased_at <= latest_allowed
        if event.id in seen or not in_window:
            continue
        seen.add(event.id)
        db.add(
            PurchaseEvent(
                id=event.id,
                user_id=user.id,
                name_key=event.name_key,
                display_name=event.display_name,
                purchased_at=event.purchased_at,
                created_at=now,
            ),
        )
        accepted += 1
    db.commit()
    return PurchaseUploadResponse(accepted=accepted)


@router.get("/purchases", response_model=PurchaseListResponse)
@limiter.limit("120/minute")
def list_purchases(
    request: Request,
    since: Optional[datetime] = Query(None),
    db: Session = Depends(get_db),
    user: AllowedUser = Depends(get_current_user),
) -> PurchaseListResponse:
    """Return the user's purchase events, oldest first.

    With `since`, only events the server received after that time.
    """
    query = _owned_purchases(db, user).filter(
        PurchaseEvent.purchased_at >= _now() - PURCHASE_RETENTION,
    )
    if since is not None:
        if since.tzinfo is None:
            since = since.replace(tzinfo=timezone.utc)
        query = query.filter(PurchaseEvent.created_at > since)
    rows = query.order_by(PurchaseEvent.created_at, PurchaseEvent.id).all()
    return PurchaseListResponse(
        events=[PurchaseEventResponse.model_validate(r) for r in rows],
        watermark=max((r.created_at for r in rows), default=since),
    )


@router.delete("/purchases", status_code=204, response_model=None)
@limiter.limit("10/minute")
def clear_purchases(
    request: Request,
    db: Session = Depends(get_db),
    user: AllowedUser = Depends(get_current_user),
) -> None:
    """Delete all of the user's purchase history."""
    _owned_purchases(db, user).delete(synchronize_session=False)
    db.commit()
