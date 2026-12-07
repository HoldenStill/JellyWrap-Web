import { useEffect, useState } from "react";
import { Disc3 } from "lucide-react";
import { api } from "../api";

interface Props {
  cacheKey: string | null | undefined;
  alt: string;
  className?: string;
}

export function ArtImage({ cacheKey, alt, className = "w-12 h-12 rounded-lg" }: Props) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    if (!cacheKey) {
      setSrc(null);
      return;
    }
    api
      .getArtUrl(cacheKey)
      .then((url) => {
        if (active) setSrc(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [cacheKey]);

  if (!cacheKey || failed || !src) {
    return (
      <div
        className={`${className} bg-surface-800 border border-zinc-800 flex items-center justify-center shrink-0 text-zinc-500`}
        aria-label={alt}
      >
        <Disc3 className="w-5 h-5" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      onError={() => setFailed(true)}
      className={`${className} object-cover shrink-0 bg-surface-800`}
      loading="lazy"
    />
  );
}
