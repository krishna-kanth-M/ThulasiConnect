import type { MedicineCatalogItemOut, MedicineRequestItem } from '../../types/api';

export const PACK_UNIT_OPTIONS = [
  'Strip',
  'Tablet',
  'Capsule',
  'Sachet',
  'Bottle',
  'Tube',
  'Vial',
  'Pack',
] as const;

const UNIT_CANONICAL_MAP: Record<string, string> = {
  strip: 'Strip',
  strips: 'Strip',
  tablet: 'Tablet',
  tablets: 'Tablet',
  tab: 'Tablet',
  tabs: 'Tablet',
  capsule: 'Capsule',
  capsules: 'Capsule',
  cap: 'Capsule',
  caps: 'Capsule',
  sachet: 'Sachet',
  sachets: 'Sachet',
  packet: 'Sachet',
  packets: 'Sachet',
  bottle: 'Bottle',
  bottles: 'Bottle',
  tube: 'Tube',
  tubes: 'Tube',
  vial: 'Vial',
  vials: 'Vial',
  pack: 'Pack',
  packs: 'Pack',
  box: 'Pack',
  boxes: 'Pack',
};

export function canonicalizeUnitUi(raw?: string | null): string {
  if (!raw) return '';
  const cleaned = raw.trim().toLowerCase();
  if (UNIT_CANONICAL_MAP[cleaned]) return UNIT_CANONICAL_MAP[cleaned];
  const matched = PACK_UNIT_OPTIONS.find((u) => u.toLowerCase() === cleaned);
  return matched || raw.trim();
}

export function isUnitCompatibleUi(requestedUnit?: string | null, packUnit?: string | null): boolean {
  const req = canonicalizeUnitUi(requestedUnit);
  const pack = canonicalizeUnitUi(packUnit);
  if (!req || !pack) return false;
  if (req === pack) return true;
  if (pack === 'Sachet' && req === 'Pack') return true;
  return false;
}

/** Parse a decimal money string (e.g. "15.50") cleanly into integer paise without float math. */
export function parseDecimalToScaledInt(raw?: string | null, scale = 100): number | null {
  if (raw == null) return null;
  const s = raw.trim();
  if (!/^\d+(?:\.\d+)?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  const digits = Math.round(Math.log10(scale));
  const padded = (frac + '0'.repeat(digits + 1)).slice(0, digits);
  return Number(whole) * scale + Number(padded || '0');
}

export function formatPaise(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(paise));
  const whole = Math.floor(abs / 100);
  const rem = String(abs % 100).padStart(2, '0');
  return `${sign}${whole}.${rem}`;
}

export interface ComputedItemPricing {
  lineTotalPaise: number | null;
  lineTotalFormatted: string | null;
  priceStatus:
    | 'resolved'
    | 'price_unavailable'
    | 'quantity_confirmation_required'
    | 'unit_confirmation_required'
    | 'catalogue_match_not_found'
    | 'confirmation_required';
}

export function computeItemPricingUi(item: MedicineRequestItem): ComputedItemPricing {
  if (item.candidate_matches && item.candidate_matches.length > 1 && !item.catalog_item_id) {
    return { lineTotalPaise: null, lineTotalFormatted: null, priceStatus: 'confirmation_required' };
  }
  if (!item.catalog_item_id) {
    return { lineTotalPaise: null, lineTotalFormatted: null, priceStatus: 'catalogue_match_not_found' };
  }
  const unitPricePaise = parseDecimalToScaledInt(item.unit_price, 100);
  if (unitPricePaise === null) {
    return { lineTotalPaise: null, lineTotalFormatted: null, priceStatus: 'price_unavailable' };
  }
  const qtyHundredths = parseDecimalToScaledInt(item.quantity_value, 100);
  if (qtyHundredths === null || qtyHundredths <= 0) {
    return { lineTotalPaise: null, lineTotalFormatted: null, priceStatus: 'quantity_confirmation_required' };
  }
  if (!isUnitCompatibleUi(item.quantity_unit, item.pack_unit)) {
    return { lineTotalPaise: null, lineTotalFormatted: null, priceStatus: 'unit_confirmation_required' };
  }
  const rawNumerator = qtyHundredths * unitPricePaise;
  // Exact half-up division by 100 using integer math
  const lineTotalPaise = Math.floor((rawNumerator + 50) / 100);
  return {
    lineTotalPaise,
    lineTotalFormatted: formatPaise(lineTotalPaise),
    priceStatus: 'resolved',
  };
}

export function applyCatalogEntryToItem(
  existing: MedicineRequestItem,
  cat: MedicineCatalogItemOut,
): MedicineRequestItem {
  const next: MedicineRequestItem = {
    ...existing,
    catalog_item_id: cat.id,
    medicine_name: cat.brand_name ? `${cat.brand_name} (${cat.generic_name})` : cat.generic_name,
    strength: cat.strength || '',
    dosage_form: cat.dosage_form || '',
    pack_size: cat.pack_size,
    pack_unit: cat.pack_unit,
    unit_price: cat.price_per_pack,
    quoted_price: cat.price_per_pack ? `₹${cat.price_per_pack} / ${cat.pack_unit}` : null,
    price_inquiry: Boolean(cat.price_per_pack),
    requires_prescription: cat.requires_prescription,
    is_test_seed: cat.is_test_seed,
    catalog_match_status: 'matched',
    availability_status:
      cat.stock_status === 'available' ||
      cat.stock_status === 'out_of_stock' ||
      cat.stock_status === 'order_required' ||
      cat.stock_status === 'partial'
        ? cat.stock_status
        : existing.availability_status,
    quantity_unit: existing.quantity_unit || cat.pack_unit,
    candidate_matches: [cat],
  };
  const priced = computeItemPricingUi(next);
  return {
    ...next,
    line_total: priced.lineTotalFormatted,
    price_status: priced.priceStatus,
  };
}

export function recalculateOrderTotalsUi(items: MedicineRequestItem[]): {
  grandTotalPaise: number;
  grandTotalFormatted: string;
  resolvedCount: number;
  unresolvedCount: number;
  unconfirmedCount: number;
} {
  let grandTotalPaise = 0;
  let resolvedCount = 0;
  let unresolvedCount = 0;
  let unconfirmedCount = 0;

  for (const item of items) {
    if (!item.medicine_name.trim()) continue;
    if (item.verification_status !== 'employee_confirmed') {
      unconfirmedCount += 1;
    }
    const priced = computeItemPricingUi(item);
    if (priced.lineTotalPaise !== null) {
      grandTotalPaise += priced.lineTotalPaise;
      resolvedCount += 1;
    } else {
      unresolvedCount += 1;
    }
  }

  return {
    grandTotalPaise,
    grandTotalFormatted: formatPaise(grandTotalPaise),
    resolvedCount,
    unresolvedCount,
    unconfirmedCount,
  };
}

const FILLER_SEGMENTS = new Set([
  'a',
  'an',
  'the',
  'um',
  'uh',
  'hmm',
  'ok',
  'okay',
  'yes',
  'no',
  'hi',
  'hello',
  'hey',
  'thanks',
  'thank you',
  'please',
]);

export function createEmptyMedicineItem(): MedicineRequestItem {
  return {
    catalog_item_id: null,
    medicine_name: '',
    strength: '',
    dosage_form: '',
    quantity: '',
    quantity_value: '',
    quantity_unit: '',
    availability_status: 'unknown',
    price_inquiry: false,
    quoted_price: '',
    unit_price: null,
    line_total: null,
    verification_status: 'missing_info',
    is_manually_edited: false,
    notes: '',
  };
}

export function isMeaningfulSegmentText(text: string): boolean {
  const cleaned = text.trim();
  if (!cleaned) return false;
  const alnum = cleaned.replace(/[\s.,;:!?'"()[\]{}\-_]+/g, '');
  if (alnum.length < 3) return false;
  const normalized = cleaned.replace(/[.,;:!?'"()[\]{}]/g, '').trim().toLowerCase();
  if (FILLER_SEGMENTS.has(normalized)) return false;
  return true;
}

function normalizeStrengthUi(s?: string | null): string {
  return (s || '').replace(/\s+/g, '').toLowerCase();
}

function sameMedicineIdentity(a: MedicineRequestItem, b: MedicineRequestItem): boolean {
  if (a.catalog_item_id && b.catalog_item_id) {
    return a.catalog_item_id === b.catalog_item_id;
  }
  const nameA = a.medicine_name.trim().toLowerCase();
  const nameB = b.medicine_name.trim().toLowerCase();
  if (!nameA || nameA !== nameB) return false;
  const strA = normalizeStrengthUi(a.strength);
  const strB = normalizeStrengthUi(b.strength);
  if (strA && strB && strA !== strB) return false;
  return true;
}

/** Merge extracted AI medicine items non-destructively into Panel 3 without wiping pharmacist edits/confirmations. */
export function mergeExtractedMedicines(
  prevItems: MedicineRequestItem[],
  extractedItems: MedicineRequestItem[],
): MedicineRequestItem[] {
  const nonEmptyPrev = prevItems.filter((item) => item.medicine_name.trim() !== '' || Boolean(item.catalog_item_id));
  if (extractedItems.length === 0) {
    return nonEmptyPrev.length > 0 ? nonEmptyPrev : [createEmptyMedicineItem()];
  }

  const next = nonEmptyPrev.map((item) => ({ ...item }));
  for (const incoming of extractedItems) {
    const matchIdx = next.findIndex((existing) => sameMedicineIdentity(existing, incoming));
    if (matchIdx !== -1) {
      const existing = next[matchIdx];
      // Preserve pharmacist-edited and employee-confirmed cards verbatim
      if (existing.verification_status === 'employee_confirmed' || existing.is_manually_edited) {
        continue;
      }
      // Update unconfirmed AI card in place (e.g. customer corrected 2 -> 3 strips)
      const merged: MedicineRequestItem = {
        ...incoming,
        verification_status: incoming.verification_status === 'missing_info' ? 'missing_info' : 'ai_suggested',
        is_manually_edited: false,
      };
      const priced = computeItemPricingUi(merged);
      next[matchIdx] = { ...merged, line_total: priced.lineTotalFormatted, price_status: priced.priceStatus };
    } else {
      const fresh: MedicineRequestItem = {
        ...incoming,
        verification_status: incoming.verification_status === 'missing_info' ? 'missing_info' : 'ai_suggested',
        is_manually_edited: false,
      };
      const priced = computeItemPricingUi(fresh);
      next.push({ ...fresh, line_total: priced.lineTotalFormatted, price_status: priced.priceStatus });
    }
  }

  return next.length > 0 ? next : [createEmptyMedicineItem()];
}

