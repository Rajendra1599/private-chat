import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { recipientApi, RECIPIENT_TOKEN_KEY } from '../services/api';
import type { ChatSession } from '../types';
import { ChatWindow } from '../components/ChatWindow';
import { ThankYouScreen } from '../components/ThankYouScreen';

type Stage = 'loading' | 'error' | 'chat' | 'ended';

export function RecipientInvitePage() {
  const { token } = useParams<{ token: string }>();

  const [stage, setStage] = useState<Stage>('loading');
  const [session, setSession] = useState<ChatSession | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [endReason, setEndReason] = useState<string | undefined>();
  const joinedRef = useRef(false);

  useEffect(() => {
    if (!token) {
      setErrorMessage('Missing invitation token.');
      setStage('error');
      return;
    }

    if (joinedRef.current) return;
    joinedRef.current = true;

    let cancelled = false;

    recipientApi
      .post('/api/session/join', { token })
      .then((res) => {
        if (cancelled) return;
        if (res.data.recipientToken) {
          sessionStorage.setItem(RECIPIENT_TOKEN_KEY, res.data.recipientToken);
        }
        setSession(res.data.session);
        setStage('chat');
      })
      .catch((err) => {
        if (cancelled) return;
        const msg =
          err?.response?.data?.error ||
          'This invitation link is invalid, expired, or has already been used.';
        setErrorMessage(msg);
        setStage('error');
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  if (stage === 'loading') {
    return (
      <div className="flex h-dvh w-screen items-center justify-center bg-[#f0f2f5] dark:bg-[#111b21]">
        <div className="text-center">
          <Loader2 className="mx-auto h-9 w-9 animate-spin text-emerald-600" />
          <p className="mt-3 text-sm font-medium text-slate-600 dark:text-slate-300">
            Starting private conversation...
          </p>
        </div>
      </div>
    );
  }

  if (stage === 'error') {
    return (
      <div className="flex h-dvh w-screen items-center justify-center bg-[#f0f2f5] p-6 dark:bg-[#111b21]">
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
      <div className="h-dvh w-screen">
        <ThankYouScreen reason={endReason} />
      </div>
    );
  }

  if (stage === 'chat' && session) {
    return (
      <div className="h-dvh w-screen overflow-hidden">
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

  return null;
}
