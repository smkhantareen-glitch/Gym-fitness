import React, { useEffect, useState } from 'react';
import { resolveMemberPhotoUrl } from '@/lib/supabase';

interface SecureImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  fallback?: React.ReactNode;
  eager?: boolean;
}

/**
 * Renders images stored in the private `member-photos` Supabase bucket via cached
 * signed URLs while transparently supporting offline compressed WebP `data:` URLs.
 */
export const SecureImage: React.FC<SecureImageProps> = ({
  src,
  alt,
  className = 'h-full w-full object-cover',
  fallback = null,
  eager = false,
}) => {
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() => {
    if (!src) return null;
    if (src.startsWith('data:') || src.startsWith('blob:')) return src;
    return null;
  });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);

    if (!src) {
      setResolvedUrl(null);
      return;
    }

    if (src.startsWith('data:') || src.startsWith('blob:')) {
      setResolvedUrl(src);
      return;
    }

    void resolveMemberPhotoUrl(src).then((url) => {
      if (active) setResolvedUrl(url);
    });

    return () => {
      active = false;
    };
  }, [src]);

  if (!resolvedUrl || failed) {
    return <>{fallback}</>;
  }

  return (
    <img
      src={resolvedUrl}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
