import type { Activity } from '../../api/types';
import { describeActivity } from '../ActivityItem';
import { Avatar, timeAgo } from '../ui';
import { Card, CardLink, Loading } from './shared';

/** Latest org events. The page refreshes this list on every `activity:new` socket event. */
export function RecentActivity({ items, loading, slug }: { items: Activity[]; loading: boolean; slug: string }) {
  return (
    <Card
      title={
        <>
          Recent activity
          <span className="rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-semibold text-green-700" title="Updates automatically">Live</span>
        </>
      }
      action={<CardLink to={`/o/${slug}/activity`}>See all</CardLink>}
    >
      {loading ? (
        <Loading />
      ) : items.length ? (
        <ul className="flex flex-col gap-3.5">
          {items.slice(0, 3).map((a) => (
            <li key={a.id} className="flex gap-2.5">
              <Avatar user={a.actor ?? { name: 'Deleted user' }} size="sm" />
              <p className="min-w-0 text-[13px] leading-snug text-slate-700">
                <b className="font-semibold text-slate-900">{a.actor?.name ?? 'Someone'}</b> {describeActivity(a)}
                <span className="block text-xs text-slate-500">{timeAgo(a.createdAt)}</span>
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-8 text-center text-sm text-slate-500">No activity yet.</p>
      )}
    </Card>
  );
}
