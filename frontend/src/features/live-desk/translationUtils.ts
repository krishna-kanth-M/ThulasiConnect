import type { TranscriptSegment, TranslationStatus } from '../../types/api';

export type SupportedLanguageCode =
  | 'auto'
  | 'ta-IN'
  | 'te-IN'
  | 'kn-IN'
  | 'ml-IN'
  | 'hi-IN'
  | 'en-IN';

export const SUPPORTED_LANGUAGE_OPTIONS: Array<{ value: SupportedLanguageCode; label: string }> = [
  { value: 'auto', label: 'Auto-detect (All 6 Languages + Code-Mixed)' },
  { value: 'ta-IN', label: 'Tamil (ta-IN)' },
  { value: 'te-IN', label: 'Telugu (te-IN)' },
  { value: 'kn-IN', label: 'Kannada (kn-IN)' },
  { value: 'ml-IN', label: 'Malayalam (ml-IN)' },
  { value: 'hi-IN', label: 'Hindi (hi-IN)' },
  { value: 'en-IN', label: 'English (en-IN)' },
];

const LANGUAGE_LABELS: Record<string, string> = {
  auto: 'Auto-detect',
  'ta-in': 'Tamil',
  ta: 'Tamil',
  'te-in': 'Telugu',
  te: 'Telugu',
  'kn-in': 'Kannada',
  kn: 'Kannada',
  'ml-in': 'Malayalam',
  ml: 'Malayalam',
  'hi-in': 'Hindi',
  hi: 'Hindi',
  'en-in': 'English',
  en: 'English',
  'ta-en': 'Tamil-English',
};

const INDIC_SCRIPT_RE = /[\u0900-\u0D7F]/;

export function formatLanguageLabel(code: string | null | undefined): string {
  if (!code) return 'Auto';
  const norm = code.trim().toLowerCase();
  return LANGUAGE_LABELS[norm] || code;
}

export function needsEnglishTranslationUi(
  text: string,
  language: string | null | undefined,
): boolean {
  const cleaned = text.trim();
  if (!cleaned) return false;
  if (INDIC_SCRIPT_RE.test(cleaned)) return true;
  if (!language) return false;
  const norm = language.trim().toLowerCase();
  if (norm === 'auto' || norm === 'unknown') return false;
  return norm !== 'en' && norm !== 'en-in';
}

export function getTranslationStatusMeta(status?: TranslationStatus | null): {
  label: string;
  tone: 'neutral' | 'blue' | 'amber' | 'green' | 'red';
} {
  switch (status) {
    case 'pending':
      return { label: 'Pending', tone: 'amber' };
    case 'processing':
      return { label: 'Processing', tone: 'blue' };
    case 'completed':
      return { label: 'Completed', tone: 'green' };
    case 'failed':
      return { label: 'Failed', tone: 'red' };
    case 'outdated':
      return { label: 'Outdated', tone: 'amber' };
    default:
      return { label: 'Pending', tone: 'neutral' };
  }
}

export function buildExtractionTranscript(segments: TranscriptSegment[]): string {
  return segments
    .map((seg) => {
      const orig = seg.text.trim();
      const en = (seg.translated_text_en || '').trim();
      if (en && en.toLowerCase() !== orig.toLowerCase() && seg.translation_status !== 'outdated') {
        return `${orig}\n${en}`;
      }
      return orig;
    })
    .filter(Boolean)
    .join('\n')
    .trim();
}
