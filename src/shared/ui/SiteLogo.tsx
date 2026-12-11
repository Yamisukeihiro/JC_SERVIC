import React, { useState } from 'react';
import { BUSINESS } from '../../config/business';

interface SiteLogoProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
  store?: boolean;
}

export const SiteLogo: React.FC<SiteLogoProps> = ({
  className = '',
  size = 'md',
  showText = true,
  store = false,
}) => {
  const [imageError, setImageError] = useState(false);
  const heights = { sm: 'h-8', md: 'h-10 sm:h-11', lg: 'h-14' };

  return (
    <div className={`flex items-center gap-2.5 min-w-0 ${className}`}>
      {BUSINESS.logoPath && !imageError ? (
        <img
          src={BUSINESS.logoPath}
          onError={() => setImageError(true)}
          alt={showText ? '' : BUSINESS.name}
          width={160}
          height={160}
          className={`${heights[size]} w-auto shrink-0 aspect-square object-contain rounded-lg`}
        />
      ) : (
        <span
          aria-hidden={showText ? true : undefined}
          aria-label={showText ? undefined : BUSINESS.name}
          className={`inline-flex shrink-0 items-center justify-center aspect-square rounded-lg bg-[var(--jc-forest-deep)] text-[var(--jc-amber)] font-extrabold tracking-tighter border border-[var(--jc-amber)]/40 ${heights[size]}`}
        >
          JC
        </span>
      )}
      {showText && (
        <span className="font-extrabold text-sm sm:text-lg tracking-tight whitespace-nowrap">
          {store ? 'JC Store' : BUSINESS.name}
          <span className="text-[var(--jc-amber)]">.</span>
        </span>
      )}
    </div>
  );
};
