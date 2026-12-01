import { useEffect, useRef, useState, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Camera,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Lock,
  LogOut,
  Sun,
  Moon,
} from 'lucide-react';
import { recipientApi, RECIPIENT_TOKEN_KEY } from '../services/api';
import { createRoleSocket } from '../services/socket';
import type { ChatSession } from '../types';
import { useFaceDetection } from '../hooks/useFaceDetection';
import { saveReferenceSignature } from '../utils/faceIdentity';
import { useTheme } from '../hooks/useTheme';
import { ChatWindow } from '../components/ChatWindow';
import { ThankYouScreen } from '../components/ThankYouScreen';

type Stage = 'loading' | 'error' | 'verify' | 'ready' | 'chat' | 'ended';

export function RecipientInvitePage() {
  const { token } = useParams<{ token: string }>();
  const { dark, toggleTheme } = useTheme();

  const [stage, setStage] = useState<Stage>('loading');
  const [session, setSession] = useState<ChatSession | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [endReason, setEndReason] = useState<string | undefined>();

  // Camera & verification state
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const faceState = useFaceDetection(videoRef, cameraActive && stage === 'verify');

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    if (!token) {
      setErrorMessage('Missing invitation token.');
      setStage('error');
      return;
    }

    recipientApi
      .get(`/api/session/${token}`)
      .then((res) => {
        const data = res.data;
        setSession(data);
        if (data.isCurrentRecipient) {
          if (data.sessionStatus === 'active') {
            setStage('chat');
          } else if (data.sessionStatus === 'verified') {
            setStage('ready');
          } else {
            setStage('verify');
          }
        } else {
          setStage('verify');
        }
      })
      .catch((err) => {
        const msg =
          err?.response?.data?.error ||
          'This invitation link is invalid, expired, or has already been used.';
        setErrorMessage(msg);
        setStage('error');
      });
  }, [token]);

  const requestCamera = async () => {
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      // Attach after state updates
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 50);
    } catch {
      setCameraError(
        'Camera permission was denied or no camera device was found. Please allow camera access to verify.'
      );
    }
  };

  useEffect(() => {
    if (cameraActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [cameraActive]);

  const handleCaptureAndVerify = async () => {
    if (!videoRef.current || !token || !consentAccepted) return;
    if (faceState.modelReady && faceState.faceCount !== 1) return;

    setSubmitting(true);
    setCameraError(null);

    try {
      const video = videoRef.current;
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas not supported');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.9)
      );
      if (!blob) throw new Error('Failed to capture image');

      const formData = new FormData();
      formData.append('token', token);
      formData.append('consentAccepted', 'true');
      formData.append('livenessChecked', String(faceState.livenessPassed));
      formData.append(
        'faceCountDetected',
        String(faceState.modelReady ? faceState.faceCount : 1)
      );
      formData.append('image', blob, 'verification.jpg');

      const res = await recipientApi.post('/api/session/verify', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      if (res.data.recipientToken) {
        sessionStorage.setItem(RECIPIENT_TOKEN_KEY, res.data.recipientToken);
      }

      const sig = faceState.getLatestSignature();
      if (sig && session?.sessionId) {
        saveReferenceSignature(session.sessionId, sig);
      }

      stopCamera();
      setSession((prev) =>
        prev
          ? {
              ...prev,
              verificationStatus: 'verified',
              sessionStatus: 'verified',
            }
          : prev
      );
      setStage('ready');
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Verification failed. Please try again.';
      setCameraError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevokeAndLeave = () => {
    stopCamera();
    setEndReason('verification_cancelled_by_recipient');
    setStage('ended');
  };

  // While waiting in 'ready' stage, listen on Socket.IO for Owner's Start Chat or End Chat
  useEffect(() => {
    if (stage !== 'ready' || !session?.sessionId) return;

    const socket = createRoleSocket('recipient');
    socket.on('connect', () => {
      socket.emit('join-session', { sessionId: session.sessionId });
    });

    socket.on('start-chat', (data: { sessionId: string }) => {
      if (data.sessionId === session.sessionId) {
        setSession((prev) =>
          prev ? { ...prev, sessionStatus: 'active' } : prev
        );
        socket.disconnect();
        setStage('chat');
      }
    });

    socket.on('session-ended', (data: { sessionId: string; reason?: string }) => {
      if (data.sessionId === session.sessionId) {
        setEndReason(data.reason);
        socket.disconnect();
        setStage('ended');
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [stage, session?.sessionId]);

  if (stage === 'loading') {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#f0f2f5] dark:bg-[#111b21]">
        <div className="text-center">
          <Loader2 className="mx-auto h-9 w-9 animate-spin text-emerald-600" />
          <p className="mt-3 text-sm font-medium text-slate-600 dark:text-slate-300">
            Validating private invitation...
          </p>
        </div>
      </div>
    );
  }

  if (stage === 'error') {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#f0f2f5] p-6 dark:bg-[#111b21]">
        <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-8 text-center shadow-xl dark:border-red-900/40 dark:bg-[#202c33]">
          <AlertTriangle className="mx-auto mb-4 h-12 w-12 text-red-500" />
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Invitation Unavailable
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            {errorMessage}
          </p>
        </div>
      </div>
    );
  }

  if (stage === 'ended') {
    return (
      <div className="h-screen w-screen">
        <ThankYouScreen reason={endReason} />
      </div>
    );
  }

  if (stage === 'chat' && session) {
    return (
      <div className="h-screen w-screen">
        <ChatWindow
          session={session}
          role="recipient"
          onSessionEnded={(reason) => {
            setEndReason(reason);
            setStage('ended');
          }}
        />
      </div>
    );
  }

  if (stage === 'ready') {
    return (
      <div className="flex min-h-screen w-screen items-center justify-center bg-gradient-to-br from-emerald-50 via-white to-teal-50 p-6 dark:from-[#0b141a] dark:via-[#111b21] dark:to-[#0b141a]">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md rounded-2xl border border-emerald-200/70 bg-white p-8 text-center shadow-xl dark:border-emerald-900/40 dark:bg-[#202c33]"
        >
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-400">
            <CheckCircle2 className="h-9 w-9" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Verification Complete
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            Your face verification photo has been sent to the session owner. The private
            chat will open automatically as soon as the owner approves and clicks{' '}
            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
              Start Chat
            </span>
            .
          </p>
          <div className="mt-6 flex items-center justify-center gap-2.5 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
            <Loader2 className="h-4 w-4 animate-spin" />
            Waiting for Owner to start the chat...
          </div>
          <button
            onClick={handleRevokeAndLeave}
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-red-600"
          >
            <LogOut className="h-3.5 w-3.5" />
            Leave Session
          </button>
        </motion.div>
      </div>
    );
  }

  // Stage: 'verify'
  const canCapture =
    cameraActive &&
    consentAccepted &&
    !submitting &&
    (!faceState.modelReady || (faceState.faceCount === 1 && faceState.livenessPassed));

  return (
    <div className="min-h-screen w-screen bg-[#f0f2f5] px-4 py-8 text-slate-900 dark:bg-[#0b141a] dark:text-slate-100">
      <div className="mx-auto max-w-xl">
        {/* Top bar */}
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold">PrivChat Verification</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {session?.title || 'Private Invitation'}
              </p>
            </div>
          </div>
          <button
            onClick={toggleTheme}
            className="rounded-full p-2 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg dark:border-slate-800 dark:bg-[#202c33]">
          {/* Camera Preview Area */}
          <div className="relative flex aspect-video w-full items-center justify-center bg-slate-950">
            {cameraActive ? (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  muted
                  playsInline
                  className="h-full w-full -scale-x-100 object-cover"
                />
                {/* Visible Camera-Active Indicator */}
                <div className="absolute top-3 left-3 flex items-center gap-1.5 rounded-full bg-black/75 px-3 py-1 text-xs font-semibold text-white">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
                  CAMERA ON
                </div>

                {/* Face Positioning Guide Overlay */}
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div
                    className={`h-48 w-36 rounded-full border-2 border-dashed transition-colors ${
                      faceState.faceCount === 1
                        ? 'border-emerald-400'
                        : faceState.faceCount > 1
                        ? 'border-red-500'
                        : 'border-white/60'
                    }`}
                  />
                </div>

                {/* Face Detection Status Pill */}
                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/75 px-3.5 py-1 text-xs font-medium text-white backdrop-blur-xs">
                  {!faceState.modelReady && !faceState.modelError
                    ? 'Loading local face detector...'
                    : faceState.modelError
                    ? 'Local detector unavailable — manual capture ready'
                    : faceState.faceCount === 0
                    ? 'No face detected — center your face in the oval'
                    : faceState.faceCount > 1
                    ? `Multiple faces detected (${faceState.faceCount}) — only you may be in frame`
                    : faceState.livenessPassed
                    ? 'Face verified & ready to capture'
                    : `Hold steady (${faceState.livenessProgress}%)`}
                </div>
              </>
            ) : (
              <div className="p-6 text-center text-white">
                <Camera className="mx-auto mb-3 h-10 w-10 text-emerald-400" />
                <p className="text-sm font-semibold">Camera Permission Required</p>
                <p className="mt-1 max-w-xs text-xs text-slate-400">
                  We never activate your camera without your permission. Click below to
                  enable your preview.
                </p>
                <button
                  onClick={requestCamera}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <Camera className="h-4 w-4" />
                  Allow Camera Access
                </button>
              </div>
            )}
          </div>

          {/* Instructions & Privacy Consent */}
          <div className="space-y-4 p-6">
            {cameraError && (
              <div className="rounded-xl bg-red-50 p-3 text-xs text-red-700 dark:bg-red-900/20 dark:text-red-300">
                {cameraError}
              </div>
            )}

            <div className="rounded-xl bg-slate-50 p-4 text-xs text-slate-600 dark:bg-[#111b21] dark:text-slate-300">
              <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                <Lock className="h-3.5 w-3.5 text-emerald-600" />
                Privacy &amp; Data Retention Notice
              </div>
              <ul className="space-y-1">
                <li>
                  • Only a single verification snapshot is captured when you click
                  &ldquo;Capture &amp; Continue&rdquo;.
                </li>
                <li>
                  • The snapshot is stored securely for the session owner and automatically
                  deleted after 7 days.
                </li>
                <li>
                  • Face detection runs locally in your browser; incidental bystanders are
                  never captured or stored.
                </li>
                <li>
                  • During the chat, local browser-only face presence &amp; identity
                  continuity checks remain active with a visible CAMERA ON indicator, and
                  your live camera preview is streamed to the session owner (never recorded
                  or stored). If another face or a different person appears, the chat closes
                  automatically.
                </li>
              </ul>
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={consentAccepted}
                onChange={(e) => setConsentAccepted(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>
                I explicitly consent to capturing and securely storing my verification
                photo, and to streaming my live camera feed to the owner with continuous
                identity monitoring during this chat.
              </span>
            </label>

            <div className="flex flex-col gap-2.5 pt-2 sm:flex-row">
              <button
                type="button"
                onClick={handleCaptureAndVerify}
                disabled={!canCapture}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
                {submitting ? 'Verifying...' : 'Capture and Continue'}
              </button>

              <button
                type="button"
                onClick={handleRevokeAndLeave}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <LogOut className="h-4 w-4" />
                Revoke &amp; Leave
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
