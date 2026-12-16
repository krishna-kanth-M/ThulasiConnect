"""NRCeS Common Drug Codes for India (CDCI) reference catalogue models."""

from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class CdciDrugForm(Base):
    __tablename__ = "cdci_drug_forms"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    dose_form: Mapped[str] = mapped_column(Text, nullable=False)


class CdciRoute(Base):
    __tablename__ = "cdci_routes"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    route_name: Mapped[str] = mapped_column(Text, nullable=False)


class CdciSubstance(Base):
    __tablename__ = "cdci_substances"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    substance_name: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    cas_number: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    unii: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    last_updated_on: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)


class CdciSupplier(Base):
    __tablename__ = "cdci_suppliers"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    supplier_name: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    country: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)


class CdciProduct(Base):
    __tablename__ = "cdci_products"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    product_name: Mapped[str] = mapped_column(Text, nullable=False, index=True)


class CdciGeneric(Base):
    __tablename__ = "cdci_generics"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    generic_name: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    substance_ids: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    route_ids: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    dose_form_id: Mapped[Optional[str]] = mapped_column(
        String(64), ForeignKey("cdci_drug_forms.id"), nullable=True
    )
    cdci_classification: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    cdci_source_regulatory: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    rx_requirement: Mapped[str] = mapped_column(
        String(32), nullable=False, default="unverified", index=True
    )
    regulatory_schedule: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    classification_source: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    verification_status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="unverified"
    )
    verified_by_user_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id"), nullable=True
    )
    verified_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    last_updated_on: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)


class CdciBrand(Base):
    __tablename__ = "cdci_brands"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    brand_name: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    product_id: Mapped[Optional[str]] = mapped_column(
        String(64), ForeignKey("cdci_products.id"), nullable=True, index=True
    )
    supplier_id: Mapped[Optional[str]] = mapped_column(
        String(64), ForeignKey("cdci_suppliers.id"), nullable=True
    )
    generic_id: Mapped[Optional[str]] = mapped_column(
        String(64), ForeignKey("cdci_generics.id"), nullable=True, index=True
    )
    license_number: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    license_status: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    excipient: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    last_updated_on: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)


class CdciImportBatch(Base):
    __tablename__ = "cdci_import_batches"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    source_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="completed")
    counts_json: Mapped[str] = mapped_column(Text, nullable=False)
    audit_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
