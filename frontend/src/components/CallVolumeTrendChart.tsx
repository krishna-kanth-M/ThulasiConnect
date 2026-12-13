import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export interface CallTrendPoint {
  date: string;
  telephone_calls: number;
  missed_calls: number;
  microphone_tests?: number;
}

export default function CallVolumeTrendChart({ data }: { data: CallTrendPoint[] }) {
  return (
    <div className="h-60 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
          <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#172B4D' }} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#172B4D' }} />
          <Tooltip />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="telephone_calls" name="Telephone Calls" fill="#3B82F6" radius={[4, 4, 0, 0]} />
          <Bar dataKey="missed_calls" name="Missed Calls" fill="#DC2626" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
