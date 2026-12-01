import { motion } from 'framer-motion';
import { ShieldCheck, ArrowLeft } from 'lucide-react';

interface ThankYouScreenProps {
  reason?: string;
  onReturnHome?: () => void;
  showReturnButton?: boolean;
}

export function ThankYouScreen({
  reason,
  onReturnHome,
  showReturnButton = false,
}: ThankYouScreenProps) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.45, ease: 'easeOut' }}
      className="flex min-h-full w-full items-center justify-center bg-gradient-to-br from-emerald-50 via-white to-teal-50 p-6 dark:from-[#0b141a] dark:via-[#111b21] dark:to-[#0b141a]"
    >
      <div className="w-full max-w-md rounded-2xl border border-emerald-200/70 bg-white p-8 text-center shadow-xl dark:border-emerald-900/40 dark:bg-[#202c33]">
        <motion.div
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ delay: 0.15, type: 'spring', stiffness: 220 }}
          className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-400"
        >
          <ShieldCheck className="h-8 w-8" />
        </motion.div>

        <h1 className="mb-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Thank You!
        </h1>
        <p className="mb-1 text-base font-medium text-slate-700 dark:text-slate-200">
          This private conversation has ended.
        </p>
        <p className="mb-6 text-sm text-slate-500 dark:text-slate-400">
          Your session is now closed.
        </p>

        {reason && (
          <div className="mb-6 rounded-xl bg-slate-100 px-4 py-2.5 text-xs text-slate-600 dark:bg-[#111b21] dark:text-slate-400">
            Closure reason: <span className="font-medium">{reason.replace(/_/g, ' ')}</span>
          </div>
        )}

        <p className="text-xs text-slate-400 dark:text-slate-500">
          All active camera streams and real-time connections have been terminated.
        </p>

        {showReturnButton && onReturnHome && (
          <button
            onClick={onReturnHome}
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Dashboard
          </button>
        )}
      </div>
    </motion.div>
  );
}
