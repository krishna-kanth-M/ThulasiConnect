export const DESIGN_TOKENS = {
  colors: {
    primary: {
      emerald: '#087F5B',
      healthcareGreen: '#16A36A',
      mint: '#20C997',
      deepGreen: '#173B35',
    },
    ai: {
      purple: '#7357E8',
      lavender: '#A78BFA',
      lightPurple: '#F0EAFF',
    },
    supporting: {
      blue: '#3985F7',
      skyBlue: '#E8F2FF',
      amber: '#F4B740',
      orange: '#F59E0B',
      coral: '#F0789B',
    },
    neutral: {
      background: '#F4F7F5',
      surface: '#FFFFFF',
      primaryText: '#182B25',
      secondaryText: '#64748B',
      border: '#E5EAE7',
      darkSurface: '#173B35',
    },
    semantic: {
      success: '#16A36A',
      pending: '#F4B740',
      inProgress: '#3985F7',
      aiGenerated: '#7357E8',
      critical: '#DC2626',
      completed: '#087F5B',
    },
  },
  typography: {
    pageTitle: 'text-2xl font-bold tracking-tight text-[#182B25]',
    sectionHeading: 'text-base font-semibold text-[#182B25]',
    cardTitle: 'text-sm font-semibold text-[#182B25]',
    body: 'text-sm text-[#182B25]',
    label: 'text-xs font-semibold uppercase tracking-wide text-[#64748B]',
    tableText: 'text-sm text-[#182B25]',
    helperText: 'text-xs text-[#64748B]',
    kpiValue: 'text-2xl font-bold tabular-nums tracking-tight text-[#182B25]',
    buttonText: 'text-sm font-medium',
  },
  icon: {
    defaultSize: 16,
    strokeWidth: 1.75,
  },
} as const;
