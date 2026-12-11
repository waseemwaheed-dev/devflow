import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { SERIES_COMPLETED, SERIES_CREATED, type TrendBucket } from './dashboard/shared';

const GRID = '#eef0f3';
const AXIS = { fontSize: 12, fill: '#64748b' };

/** Created vs completed per bucket (day or week): the dashboard's only trend chart. */
export function CompletionChart({ data }: { data: TrendBucket[] }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} margin={{ top: 8, right: 4, left: -24, bottom: 0 }} barGap={3} barCategoryGap="22%">
        <CartesianGrid stroke={GRID} vertical={false} />
        <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} interval="preserveStartEnd" minTickGap={8} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
        <Tooltip
          cursor={{ fill: '#f1f5f9' }}
          contentStyle={{ borderRadius: 8, border: '1px solid #e2e8f0', boxShadow: '0 4px 12px rgb(0 0 0 / 0.06)', fontSize: 12 }}
          labelFormatter={(_, payload) => (payload?.[0]?.payload as TrendBucket | undefined)?.title ?? ''}
        />
        <Bar dataKey="created" name="Created" fill={SERIES_CREATED} radius={[3, 3, 0, 0]} maxBarSize={18} />
        <Bar dataKey="completed" name="Completed" fill={SERIES_COMPLETED} radius={[3, 3, 0, 0]} maxBarSize={18} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export default CompletionChart;
