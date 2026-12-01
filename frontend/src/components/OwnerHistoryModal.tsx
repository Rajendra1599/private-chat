import { useEffect, useState } from 'react';
import { X, MessageSquare, Camera, Activity, Loader2, ShieldCheck } from 'lucide-react';
import { ownerApi } from '../services/api';
import type { ChatMessage, ChatSession, FaceVerification, SessionEvent } from '../types';
import { ProtectedImage } from './ProtectedImage';

interface OwnerHistoryModalProps {
  sessionId: string;
  onClose: () => void;
}

export function OwnerHistoryModal({ sessionId, onClose }: OwnerHistoryModalProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'messages' | 'verification' | 'events'>('messages');
  const [detail, setDetail] = useState<{
    session: ChatSession;
    messages: ChatMessage[];
    verifications: FaceVerification[];
    events: SessionEvent[];
  } | null>(null);

  useEffect(() => {
    setLoading(true);
    ownerApi
      .get(`/api/owner/session/${sessionId}`)
      .then((res) => {
        setDetail(res.data);
        setError(null);
      })
      .catch((err) => {
        setError(
          err?.response?.data?.error || 'Failed to load authorized session history.'
        );
      })
      .finally(() => setLoading(false));
  }, [sessionId]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-[#202c33]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-700">
          <div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Authorized Session Archive
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Session ID: <span className="font-mono">{sessionId}</span>
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-slate-200 bg-slate-50 px-6 dark:border-slate-700 dark:bg-[#182229]">
          <button
            onClick={() => setTab('messages')}
            className={`flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-semibold transition ${
              tab === 'messages'
                ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400'
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            Stored Messages ({detail?.messages.length ?? 0})
          </button>
          <button
            onClick={() => setTab('verification')}
            className={`flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-semibold transition ${
              tab === 'verification'
                ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400'
            }`}
          >
            <Camera className="h-4 w-4" />
            Verification Images ({detail?.verifications.length ?? 0})
          </button>
          <button
            onClick={() => setTab('events')}
            className={`flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-semibold transition ${
              tab === 'events'
                ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400'
            }`}
          >
            <Activity className="h-4 w-4" />
            Audit Log ({detail?.events.length ?? 0})
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {loading ? (
            <div className="flex h-48 items-center justify-center">
              <Loader2 className="h-7 w-7 animate-spin text-emerald-600" />
            </div>
          ) : error ? (
            <div className="rounded-xl bg-red-50 p-4 text-sm text-red-700 dark:bg-red-900/20 dark:text-red-300">
              {error}
            </div>
          ) : tab === 'messages' ? (
            detail?.messages.length === 0 ? (
              <p className="py-12 text-center text-sm text-slate-500">
                No messages were exchanged in this session.
              </p>
            ) : (
              <div className="space-y-3">
                {detail?.messages.map((m) => (
                  <div
                    key={m._id}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-700 dark:bg-[#111b21]"
                  >
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span
                        className={`font-semibold uppercase ${
                          m.senderRole === 'owner'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-sky-600 dark:text-sky-400'
                        }`}
                      >
                        {m.senderRole}
                      </span>
                      <span className="text-slate-400">
                        {new Date(m.createdAt).toLocaleString()} • {m.deliveryStatus}
                      </span>
                    </div>
                    {m.messageType === 'image' && m.imageReference && (
                      <div className="my-2">
                        <ProtectedImage
                          src={m.imageReference}
                          alt={m.imageMeta?.originalName || 'Archived image'}
                          role="owner"
                          sessionId={sessionId}
                          downloadName={m.imageMeta?.originalName}
                          showDownload
                          className="max-h-56 rounded-lg object-contain"
                        />
                      </div>
                    )}
                    {m.text && (
                      <p className="text-sm text-slate-800 dark:text-slate-200">
                        {m.text}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )
          ) : tab === 'verification' ? (
            detail?.verifications.length === 0 ? (
              <p className="py-12 text-center text-sm text-slate-500">
                No face verification has been completed for this session yet.
              </p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {detail?.verifications.map((v) => (
                  <div
                    key={v._id}
                    className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-[#111b21]"
                  >
                    <ProtectedImage
                      src={v.secureImageReference}
                      alt="Recipient verification"
                      role="owner"
                      sessionId={sessionId}
                      downloadName={`verification-${sessionId}.jpg`}
                      showDownload
                      className="mb-3 h-52 w-full rounded-lg object-cover"
                    />
                    <div className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
                      <div className="flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400">
                        <ShieldCheck className="h-4 w-4" />
                        Status: {v.verificationStatus}
                      </div>
                      <p>Consent Given: {new Date(v.consentTimestamp).toLocaleString()}</p>
                      <p>Liveness Checked: {v.livenessChecked ? 'Yes' : 'No'}</p>
                      <p>Faces Detected: {v.faceCountDetected}</p>
                      <p className="text-slate-400">
                        Retention Expiry: {new Date(v.retentionExpiry).toLocaleDateString()}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : (
            <div className="space-y-2">
              {detail?.events.map((ev) => (
                <div
                  key={ev._id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2 text-xs dark:border-slate-700"
                >
                  <div>
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                      {ev.eventType}
                    </span>
                    <span className="ml-2 text-slate-500">by {ev.actorRole}</span>
                  </div>
                  <span className="text-slate-400">
                    {new Date(ev.timestamp).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
