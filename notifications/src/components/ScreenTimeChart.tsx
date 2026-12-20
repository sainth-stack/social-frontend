import { useMemo } from 'react';
import { Text, View, useColorScheme } from 'react-native';
import { matchFont } from 'react-native-skia';
import { Bar, CartesianChart } from 'victory-native';

import type { ScreenTimeTrendPoint } from '@/types';
import { formatDuration } from '@/utils/screenTime';

interface ScreenTimeChartProps {
  data: ScreenTimeTrendPoint[];
  title: string;
}

export function ScreenTimeChart({ data, title }: ScreenTimeChartProps) {
  const scheme = useColorScheme();
  const dark = scheme === 'dark';
  const font = useMemo(
    () =>
      matchFont({
        fontFamily: 'sans-serif',
        fontSize: 11,
        fontWeight: '500',
      }),
    [],
  );

  const chartData = data.map((point, index) => ({
    index,
    label: point.label,
    minutes: Math.round(point.durationMs / 60000),
  }));

  if (chartData.every((point) => point.minutes === 0)) {
    return (
      <View className="h-56 items-center justify-center rounded-3xl border border-line bg-card dark:border-line-dark dark:bg-card-dark">
        <Text className="text-sm text-ink-muted">No screen-time trend yet</Text>
      </View>
    );
  }

  return (
    <View className="rounded-3xl border border-line bg-card p-4 dark:border-line-dark dark:bg-card-dark">
      <Text className="mb-3 text-sm font-medium text-ink-muted">{title}</Text>
      <View style={{ height: 220 }}>
        <CartesianChart
          data={chartData}
          xKey="index"
          yKeys={['minutes']}
          domainPadding={{ left: 20, right: 20, top: 16 }}
          xAxis={{
            font,
            labelColor: dark ? '#B0B4BA' : '#6B6F76',
            lineColor: dark ? '#2A2D34' : '#E7E5E0',
            formatXLabel: (value) => chartData[Number(value)]?.label ?? '',
          }}
          yAxis={[
            {
              font,
              labelColor: dark ? '#B0B4BA' : '#6B6F76',
              lineColor: dark ? '#2A2D34' : '#E7E5E0',
              formatYLabel: (value) => `${Math.round(Number(value))}m`,
            },
          ]}>
          {({ points, chartBounds }) => (
            <Bar
              points={points.minutes}
              chartBounds={chartBounds}
              color="#3D5AFE"
              roundedCorners={{ topLeft: 6, topRight: 6 }}
            />
          )}
        </CartesianChart>
      </View>
      <Text className="mt-2 text-xs text-ink-muted">
        Peak {formatDuration(Math.max(...data.map((point) => point.durationMs), 0))}
      </Text>
    </View>
  );
}
