import { lazy, Suspense } from 'react';
import { format, parseISO } from 'date-fns';
import type { Analytics } from '../../api/types';
import { Card, Loading, SERIES_COMPLETED, SERIES_CREATED, type TrendBucket } from './shared';

// Recharts is heavy; load the chart only when it is shown.
const CompletionChart = lazy(() => import('../CompletionChart'));

/** Daily buckets for a week, weekly buckets (newest week ends today) for longer periods. */
export function toBuckets(trend: Analytics['trend']): TrendBucket[] {
  if (trend.length <= 7) {
    return trend.map((d) => ({ label: format(parseISO(d.date), 'EEE'), title: format(parseISO(d.date), 'EEE, MMM d'), created: d.created, completed: d.completed }));
  }
  const out: TrendBucket[] = [];
  for (let end = trend.length; end > 0; end -= 7) {
    const slice = trend.slice(Math.max(0, end - 7), end);
    const first = parseISO(slice[0].date);
    out.unshift({
      label: format(first, 'MMM d'),
      title: `${format(first, 'MMM d')} – ${format(parseISO(slice.at(-1)!.date), 'MMM d')}`,
      created: slice.reduce((n, d) => n + d.created, 0),
      completed: slice.reduce((n, d) => n + d.completed, 0),
    });
  }
  // A period that isn't a whole number of weeks leaves a short first bucket: fold it into the next week.
  const leftover = trend.length % 7;
  if (leftover && out.length > 1) {
    const [stub, next] = out;
    out.splice(0, 2, {
      label: stub.label,
      title: `${stub.title.split(' – ')[0]} – ${next.title.split(' – ')[1]}`,
      created: stub.created + next.created,
      completed: stub.completed + next.completed,
    });
  }
  return out;
}

export function TrendCard({ trend, days, loading }: { trend: Analytics['trend'] | undefined; days: number; loading: boolean }) {
  const data = trend ?? [];
  const created = data.reduce((n, d) => n + d.created, 0);
  const completed = data.reduce((n, d) => n + d.completed, 0);
  return (
    <Card
      id="trend"
      className="lg:col-span-2"
      title="Created vs completed"
      subtitle={trend ? `${created} created · ${completed} completed in the last ${days} days${days > 7 ? ' (by week)' : ''}` : undefined}
      action={
        <div className="flex gap-3.5 text-xs text-slate-600" aria-hidden>
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px]" style={{ background: SERIES_CREATED }} /> Created</span>
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px]" style={{ background: SERIES_COMPLETED }} /> Completed</span>
        </div>
      }
    >
      <div className="h-[220px]">
        {loading ? (
          <Loading />
        ) : (
          <Suspense fallback={<Loading />}>
            <CompletionChart data={toBuckets(data)} />
          </Suspense>
        )}
      </div>
    </Card>
  );
}
