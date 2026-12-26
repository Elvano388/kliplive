import { useEffect, useState } from 'react';

interface AvatarProps {
  name: string;
  color: string;
  src?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  isLive?: boolean;
}

export function Avatar({ name, color, src, size = 'md', isLive = false }: AvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'K';

  const sizeClass =
    size === 'xs'
      ? 'w-5 h-5 text-[9px]'
      : size === 'sm'
        ? 'w-7 h-7 text-[11px]'
        : size === 'lg'
          ? 'w-12 h-12 text-base'
          : size === 'xl'
            ? 'w-24 h-24 text-3xl'
            : size === '2xl'
              ? 'w-28 h-28 text-4xl'
              : 'w-9 h-9 text-xs';

  const showImage = Boolean(src && !imgFailed);

  return (
    <div
      className={`relative shrink-0 rounded-full overflow-hidden flex items-center justify-center font-display font-bold text-white select-none ${sizeClass} ${
        isLive ? 'ring-2 ring-[#FF3358] ring-offset-2 ring-offset-[#111319]' : 'ring-1 ring-white/15'
      }`}
      style={{ backgroundColor: color }}
      aria-hidden={showImage ? undefined : true}
    >
      {showImage ? (
        <img
          src={src!}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        initials
      )}
    </div>
  );
}
