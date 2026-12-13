import React, { useEffect, useState } from 'react';
import { useAppConfig } from '@/contexts/AppConfigContext';

export const SilTvLogo: React.FC<{ size?: number; showName?: boolean }> = ({
  size = 32,
  showName = true,
}) => {
  const { branding, logoSrc } = useAppConfig();
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [logoSrc]);

  return (
    <div className="flex items-center gap-2.5 shrink-0 min-w-0">
      {logoSrc && !imgFailed ? (
        <img
          src={logoSrc}
          alt={branding.appName || 'SilTV'}
          style={{ width: size, height: size }}
          className="rounded-lg object-contain shrink-0"
          referrerPolicy="strict-origin-when-cross-origin"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <svg
          width={size}
          height={size}
          viewBox="0 0 36 36"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect
            width="36"
            height="36"
            rx="9"
            style={{ fill: 'var(--accent)' }}
          />
          <path d="M14 10.5L26 18L14 25.5V10.5Z" fill="#090C12" />
        </svg>
      )}
      {showName && (
        <span className="text-lg font-semibold tracking-tight whitespace-nowrap truncate text-[var(--text-primary)]">
          {branding.appName || 'SilTV'}
        </span>
      )}
    </div>
  );
};
