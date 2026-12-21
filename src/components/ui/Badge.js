import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileEdit,
  Loader2,
  UploadCloud,
  XCircle,
} from 'lucide-react';

const STATUS_STYLES = {
  Draft: {
    classes: 'bg-zinc-100 text-zinc-700 border-zinc-200',
    Icon: FileEdit,
  },
  Ready: {
    classes: 'bg-sky-50 text-sky-700 border-sky-200',
    Icon: CheckCircle2,
  },
  Uploading: {
    classes: 'bg-amber-50 text-amber-800 border-amber-200',
    Icon: UploadCloud,
  },
  Processing: {
    classes: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    Icon: Loader2,
  },
  Published: {
    classes: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    Icon: CheckCircle2,
  },
  Failed: {
    classes: 'bg-rose-50 text-rose-700 border-rose-200',
    Icon: AlertCircle,
  },
  Cancelled: {
    classes: 'bg-zinc-100 text-zinc-500 border-zinc-200',
    Icon: XCircle,
  },
  Connected: {
    classes: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    Icon: CheckCircle2,
  },
  Scheduled: {
    classes: 'bg-amber-50 text-amber-800 border-amber-200',
    Icon: Clock,
  },
  Neutral: {
    classes: 'bg-zinc-100 text-zinc-600 border-zinc-200',
    Icon: Clock,
  },
};

export function Badge({ children, tone = 'Neutral', className = '' }) {
  const style = STATUS_STYLES[tone] || STATUS_STYLES.Neutral;
  const Icon = style.Icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${style.classes} ${className}`}
    >
      <Icon
        className={`h-3.5 w-3.5 ${tone === 'Processing' ? 'animate-spin' : ''}`}
        aria-hidden="true"
      />
      <span>{children}</span>
    </span>
  );
}

export function StatusIndicator({ label, active = false, detail }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <span
        className={`h-2 w-2 rounded-full ${
          active ? 'bg-emerald-500' : 'bg-zinc-300'
        }`}
        aria-hidden="true"
      />
      <span className="font-medium text-zinc-800">{label}</span>
      {detail ? <span className="text-zinc-500">• {detail}</span> : null}
    </div>
  );
}
