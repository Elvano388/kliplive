interface GoldenPBadgeProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP: Record<NonNullable<GoldenPBadgeProps['size']>, string> = {
  xs: 'w-5 h-5 text-[11px]',
  sm: 'w-6 h-6 text-[13px]',
  md: 'w-7 h-7 text-[15px]',
  lg: 'w-12 h-12 text-2xl',
};

export function GoldenPBadge({ size = 'md', className = '' }: GoldenPBadgeProps) {
  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex items-center justify-center rounded-full shrink-0 select-none bg-gradient-to-br from-[#FFF1A8] via-[#F5B700] to-[#B45309] ring-1 ring-[#FDE68A]/80 shadow-[0_2px_8px_rgba(245,158,11,0.45)] ${SIZE_MAP[size]} ${className}`}
    >
      <span className="absolute inset-[2px] rounded-full border border-[#78350F]/25 pointer-events-none" />
      <span className="font-display font-black leading-none text-[#6B2D05] drop-shadow-[0_1px_0_rgba(255,248,200,0.6)]">
        P
      </span>
    </span>
  );
}
