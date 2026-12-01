import { useEffect, useState } from 'react';
import { ownerApi, recipientApi } from '../services/api';
import type { Role } from '../types';
import { getLocalImage, saveLocalImage, triggerBlobDownload } from '../utils/localImageStore';
import { Download, ImageOff, Loader2 } from 'lucide-react';

interface ProtectedImageProps {
  src: string;
  alt: string;
  role: Role;
  sessionId?: string;
  downloadName?: string;
  showDownload?: boolean;
  className?: string;
  onClick?: () => void;
}

export function ProtectedImage({
  src,
  alt,
  role,
  sessionId,
  downloadName,
  showDownload = false,
  className = '',
  onClick,
}: ProtectedImageProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [blobData, setBlobData] = useState<Blob | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    const api = role === 'owner' ? ownerApi : recipientApi;

    async function load() {
      // 1. Check Owner's local browser storage (IndexedDB) first
      if (role === 'owner') {
        const cached = await getLocalImage(src);
        if (cached && active) {
          createdUrl = URL.createObjectURL(cached);
          setBlobData(cached);
          setObjectUrl(createdUrl);
          return;
        }
      }

      // 2. Otherwise fetch from server and save to Owner's local storage
      try {
        const res = await api.get(src, { responseType: 'blob' });
        if (!active) return;
        const blob = res.data as Blob;
        if (role === 'owner') {
          await saveLocalImage(src, blob, sessionId, downloadName || alt);
        }
        createdUrl = URL.createObjectURL(blob);
        setBlobData(blob);
        setObjectUrl(createdUrl);
      } catch {
        if (active) setError(true);
      }
    }

    load();

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [src, role, sessionId, downloadName, alt]);

  if (error) {
    return (
      <div className="flex h-36 w-52 items-center justify-center rounded-lg bg-slate-200/70 text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400">
        <ImageOff className="mr-1.5 h-4 w-4" />
        Image unavailable
      </div>
    );
  }

  if (!objectUrl) {
    return (
      <div className="flex h-36 w-52 items-center justify-center rounded-lg bg-slate-200/50 dark:bg-slate-800/60">
        <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
      </div>
    );
  }

  return (
    <div className="group relative inline-block">
      <img
        src={objectUrl}
        alt={alt}
        onClick={onClick}
        className={className}
      />
      {showDownload && blobData && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            triggerBlobDownload(blobData, downloadName || 'privchat-image.jpg');
          }}
          title="Save to device"
          className="absolute top-2 right-2 rounded-lg bg-black/65 p-1.5 text-white opacity-0 transition group-hover:opacity-100 hover:bg-black/85"
        >
          <Download className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
