"""Medicine and Customer Request schemas."""

from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_serializer

RequestStatus = Literal[
    "new",
    "in_progress",
    "waiting_for_info",
    "waiting_for_stock",
    "follow_up_required",
    "resolved",
    "closed",
    "cancelled",
]
PriorityLevel = Literal["low", "normal", "high", "urgent"]
AvailabilityStatus = Literal["unknown", "available", "out_of_stock", "order_required", "partial"]
VerificationStatus = Literal["employee_confirmed", "ai_suggested", "missing_info"]


class MedicineRequestItemIn(BaseModel):
    catalog_item_id: int | None = None
    medicine_name: str = Field(min_length=1, max_length=180)
    strength: str | None = Field(default=None, max_length=80)
    dosage_form: str | None = Field(default=None, max_length=80)
    quantity: str | None = Field(default=None, max_length=64)
    quantity_value: Decimal | None = Field(default=None, ge=0)
    quantity_unit: str | None = Field(default=None, max_length=32)
    availability_status: AvailabilityStatus = "unknown"
    price_inquiry: bool = False
    quoted_price: str | None = Field(default=None, max_length=64)
    unit_price: Decimal | None = Field(default=None, ge=0)
    line_total: Decimal | None = Field(default=None, ge=0)
    verification_status: VerificationStatus = "employee_confirmed"
    notes: str | None = None


class MedicineRequestItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    catalog_item_id: int | None = None
    medicine_name: str
    strength: str | None = None
    dosage_form: str | None = None
    quantity: str | None = None
    quantity_value: Decimal | None = None
    quantity_unit: str | None = None
    availability_status: str
    price_inquiry: bool
    quoted_price: str | None = None
    unit_price: Decimal | None = None
    line_total: Decimal | None = None
    verification_status: str
    notes: str | None = None

    @field_serializer("quantity_value", "unit_price", "line_total")
    def _ser_decimal(self, v: Decimal | None) -> str | None:
        return f"{v:.2f}" if v is not None else None


class RequestStatusHistoryOut(BaseModel):
    id: int
    from_status: str | None = None
    to_status: str
    changed_by_user_id: int | None = None
    changed_by_name: str | None = None
    note: str | None = None
    changed_at: datetime


class MedicineRequestCreateIn(BaseModel):
    branch_id: int | None = None
    call_id: int | None = None
    customer_id: int | None = None
    customer_name: str = Field(min_length=2, max_length=140)
    customer_phone: str = Field(min_length=6, max_length=32)
    assigned_employee_id: int | None = None
    priority: PriorityLevel = "normal"
    inquiry_type: str = Field(default="availability_and_price", max_length=48)
    employee_notes: str | None = None
    required_followup_at: datetime | None = None
    create_followup: bool = False
    followup_title: str | None = Field(default=None, max_length=180)
    items: list[MedicineRequestItemIn] = Field(min_length=1)


class MedicineRequestUpdateIn(BaseModel):
    status: RequestStatus | None = None
    priority: PriorityLevel | None = None
    assigned_employee_id: int | None = None
    employee_notes: str | None = None
    resolution_details: str | None = None
    cancellation_reason: str | None = None
    required_followup_at: datetime | None = None
    status_note: str | None = None
    items: list[MedicineRequestItemIn] | None = None


class MedicineRequestOut(BaseModel):
    id: int
    request_reference: str
    branch_id: int
    branch_name: str | None = None
    call_id: int | None = None
    call_reference: str | None = None
    customer_id: int | None = None
    customer_name: str
    customer_phone: str
    assigned_employee_id: int | None = None
    assigned_employee_name: str | None = None
    status: str
    priority: str
    inquiry_type: str
    employee_notes: str | None = None
    resolution_details: str | None = None
    cancellation_reason: str | None = None
    required_followup_at: datetime | None = None
    order_total: Decimal | None = None
    resolved_at: datetime | None = None
    closed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime
    items: list[MedicineRequestItemOut] = []
    status_history: list[RequestStatusHistoryOut] = []

    @field_serializer("order_total")
    def _ser_order_total(self, v: Decimal | None) -> str | None:
        return f"{v:.2f}" if v is not None else None


class MedicineCatalogItemCreateIn(BaseModel):
    generic_name: str = Field(min_length=1, max_length=180)
    brand_name: str | None = Field(default=None, max_length=180)
    strength: str | None = Field(default=None, max_length=80)
    dosage_form: str = Field(min_length=1, max_length=80)
    pack_size: int | None = Field(default=None, ge=1)
    pack_unit: str = Field(min_length=1, max_length=32)
    price_per_pack: Decimal | None = Field(default=None, ge=0)
    stock_status: AvailabilityStatus = "available"
    requires_prescription: bool = False
    is_active: bool = True
    notes: str | None = None


class MedicineCatalogItemUpdateIn(BaseModel):
    generic_name: str | None = Field(default=None, min_length=1, max_length=180)
    brand_name: str | None = Field(default=None, max_length=180)
    strength: str | None = Field(default=None, max_length=80)
    dosage_form: str | None = Field(default=None, min_length=1, max_length=80)
    pack_size: int | None = Field(default=None, ge=1)
    pack_unit: str | None = Field(default=None, min_length=1, max_length=32)
    price_per_pack: Decimal | None = Field(default=None, ge=0)
    clear_price: bool = False
    stock_status: AvailabilityStatus | None = None
    requires_prescription: bool | None = None
    is_active: bool | None = None
    notes: str | None = None


class MedicineCatalogItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    generic_name: str
    brand_name: str | None = None
    strength: str | None = None
    dosage_form: str
    pack_size: int | None = None
    pack_unit: str
    price_per_pack: Decimal | None = None
    stock_status: str
    requires_prescription: bool
    is_active: bool
    is_test_seed: bool
    notes: str | None = None
    created_at: datetime
    updated_at: datetime

    @field_serializer("price_per_pack")
    def _ser_price(self, v: Decimal | None) -> str | None:
        return f"{v:.2f}" if v is not None else None


class PriceCalculationLineIn(BaseModel):
    catalog_item_id: int | None = None
    quantity_value: Decimal | None = Field(default=None, ge=0)
    quantity_unit: str | None = Field(default=None, max_length=32)


class PriceCalculationRequestIn(BaseModel):
    lines: list[PriceCalculationLineIn]


class PriceCalculationLineOut(BaseModel):
    catalog_item_id: int | None = None
    catalog_match_status: str
    unit_price: str | None = None
    pack_unit: str | None = None
    quantity_value: str | None = None
    quantity_unit: str | None = None
    line_total: str | None = None
    price_status: str
    requires_confirmation: bool
    reason: str | None = None


class PriceCalculationResponseOut(BaseModel):
    lines: list[PriceCalculationLineOut]
    grand_total: str
    resolved_count: int
    unresolved_count: int
