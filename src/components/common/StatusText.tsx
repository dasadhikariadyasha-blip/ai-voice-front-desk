import {
  AlertCircle,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  FlaskConical,
  MinusCircle,
  Navigation,
} from 'lucide-react';

type StatusTone = 'positive' | 'warning' | 'danger' | 'neutral' | 'info';

const TONE_MAP: Record<
  string,
  { tone: StatusTone; Icon: typeof CheckCircle2 }
> = {
  Available: { tone: 'positive', Icon: CheckCircle2 },
  Active: { tone: 'positive', Icon: CheckCircle2 },
  Completed: { tone: 'positive', Icon: CheckCircle2 },
  'Customer Account': { tone: 'positive', Icon: CheckCircle2 },
  'Report Ready': { tone: 'positive', Icon: CheckCircle2 },
  Paid: { tone: 'positive', Icon: CheckCircle2 },
  Trial: { tone: 'info', Icon: Clock },
  'Demo Environment': { tone: 'info', Icon: Clock },
  Assigned: { tone: 'info', Icon: CalendarCheck2 },
  'In OPD': { tone: 'info', Icon: Clock },
  'In Consultation': { tone: 'info', Icon: Clock },
  'Checked In': { tone: 'info', Icon: Clock },
  Processing: { tone: 'info', Icon: Clock },
  'Collecting Sample': { tone: 'info', Icon: FlaskConical },
  Travelling: { tone: 'warning', Icon: Navigation },
  'Sample Collected': { tone: 'warning', Icon: Clock },
  'Pending Setup': { tone: 'warning', Icon: AlertCircle },
  Scheduled: { tone: 'neutral', Icon: Clock },
  Booked: { tone: 'neutral', Icon: Clock },
  Pending: { tone: 'warning', Icon: AlertCircle },
  'On Leave': { tone: 'danger', Icon: MinusCircle },
  Inactive: { tone: 'danger', Icon: MinusCircle },
  'Off Duty': { tone: 'neutral', Icon: MinusCircle },
  Cancelled: { tone: 'danger', Icon: MinusCircle },
  'Connected (Demo Simulation)': { tone: 'positive', Icon: CheckCircle2 },
  'Connected Mode': { tone: 'info', Icon: CheckCircle2 },
  'Standalone Mode': { tone: 'neutral', Icon: Clock },
  Unavailable: { tone: 'danger', Icon: AlertCircle },
  Degraded: { tone: 'warning', Icon: AlertCircle },
  'Not Tested': { tone: 'warning', Icon: Clock },
  Disabled: { tone: 'neutral', Icon: MinusCircle },
  Success: { tone: 'positive', Icon: CheckCircle2 },
  Failed: { tone: 'danger', Icon: AlertCircle },
  Blocked_Unsupported: { tone: 'warning', Icon: MinusCircle },
  Blocked_Unauthorised: { tone: 'warning', Icon: AlertCircle },
  Duplicate_Prevented: { tone: 'info', Icon: CheckCircle2 },
  Handover_Created: { tone: 'warning', Icon: AlertCircle },
  'Pending Staff Action': { tone: 'warning', Icon: AlertCircle },
  Resolved: { tone: 'positive', Icon: CheckCircle2 },
};

const TONE_CLASSES: Record<StatusTone, string> = {
  positive: 'text-emerald-700',
  warning: 'text-amber-700',
  danger: 'text-red-700',
  info: 'text-teal-700',
  neutral: 'text-slate-600',
};

export function StatusText({ status }: { status: string }) {
  const config = TONE_MAP[status] ?? {
    tone: 'neutral' as StatusTone,
    Icon: Clock,
  };
  const { tone, Icon } = config;

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${TONE_CLASSES[tone]}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{status}</span>
    </span>
  );
}
