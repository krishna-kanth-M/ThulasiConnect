export interface ThulasiLogoProps {
  surface?: 'light' | 'dark';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const LOGO_SIZES = {
  sm: 'h-8',
  md: 'h-10',
  lg: 'h-12',
} as const;

/** Official Thulasi Pharmacy logo — preserves original proportions, colours, and clear space. */
export function ThulasiLogo({ surface = 'light', size = 'md', className = '' }: ThulasiLogoProps) {
  const wrapperClass =
    surface === 'dark'
      ? 'inline-flex items-center rounded-md bg-white px-2 py-1'
      : 'inline-flex items-center';

  return (
    <span className={`${wrapperClass} ${className}`.trim()}>
      <img
        src="/brand/thulasi-logo.png"
        alt="Thulasi Pharmacies India (Pvt) Ltd."
        className={`${LOGO_SIZES[size]} w-auto object-contain object-center select-none`}
        draggable={false}
      />
    </span>
  );
}

export interface ThulasiCharacterProps {
  variant?: 'full' | 'welcome' | 'avatar' | 'icon';
  className?: string;
  alt?: string;
}

/**
 * Official THULASI AI character illustration.
 * Preserves the original transparent PNG proportions without distortion or excessive cropping.
 */
export function ThulasiCharacter({
  variant = 'avatar',
  className = '',
  alt = 'THULASI AI Assistant',
}: ThulasiCharacterProps) {
  if (variant === 'icon') {
    return (
      <span
        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#A78BFA]/50 bg-[#F0EAFF] p-0.5 shadow-xs ${className}`.trim()}
      >
        <img
          src="/brand/thulasi-ai-character.png"
          alt={alt}
          className="h-full w-full object-contain object-top"
          draggable={false}
        />
      </span>
    );
  }

  if (variant === 'avatar') {
    return (
      <span
        className={`inline-flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#A78BFA]/40 bg-gradient-to-br from-[#F0EAFF] to-[#E8F2FF] p-1 shadow-xs ${className}`.trim()}
      >
        <img
          src="/brand/thulasi-ai-character.png"
          alt={alt}
          className="h-full w-full object-contain object-top"
          draggable={false}
        />
      </span>
    );
  }

  if (variant === 'welcome') {
    return (
      <div
        className={`inline-flex items-end justify-center overflow-hidden rounded-2xl border border-[#E5EAE7] bg-gradient-to-b from-[#F0EAFF]/70 via-[#F4F7F5] to-[#E6F4EF] px-4 pt-3 ${className}`.trim()}
      >
        <img
          src="/brand/thulasi-ai-character.png"
          alt={alt}
          className="h-44 w-auto object-contain"
          draggable={false}
        />
      </div>
    );
  }

  return (
    <div className={`inline-flex items-center justify-center ${className}`.trim()}>
      <img
        src="/brand/thulasi-ai-character.png"
        alt={alt}
        className="max-h-80 w-auto object-contain"
        draggable={false}
      />
    </div>
  );
}

export interface ThulasiAiBotProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const BOT_SIZES = {
  sm: 'h-7 w-7',
  md: 'h-9 w-9',
  lg: 'h-12 w-12',
} as const;

/** Newly generated 3D THULASI AI assistant mascot. */
export function ThulasiAiBot({ size = 'sm', className = '' }: ThulasiAiBotProps) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-[#A78BFA]/50 shadow-[0_0_12px_rgba(115,87,232,0.22)] ${BOT_SIZES[size]} ${className}`.trim()}
    >
      <img
        src="/brand/thulasi-ai-bot.jpg"
        alt="THULASI AI Bot"
        className="h-full w-full object-cover"
        draggable={false}
      />
    </span>
  );
}
