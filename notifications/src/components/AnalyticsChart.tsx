import { useMemo } from 'react';
import { Text, View, useColorScheme } from 'react-native';
import { matchFont } from 'react-native-skia';
import { Bar, CartesianChart } from 'victory-native';

import type { ChartPoint } from '@/types';

interface AnalyticsChartProps {
  data: ChartPoint[];
  yKey?: 'completionPercent' | 'completed' | 'missed';
  title: string;
}

export function AnalyticsChart({ data, yKey = 'completionPercent', title }: AnalyticsChartProps) {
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
    completionPercent: point.completionPercent,
    completed: point.completed,
    missed: point.missed,
  }));

  if (chartData.length === 0) {
    return (
      <View className="h-56 items-center justify-center rounded-3xl border border-line bg-card dark:border-line-dark dark:bg-card-dark">
        <Text className="text-sm text-ink-muted">No chart data yet</Text>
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
          yKeys={[yKey]}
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
            },
          ]}>
          {({ points, chartBounds }) => (
            <Bar
              points={points[yKey]}
              chartBounds={chartBounds}
              color="#3D5AFE"
              roundedCorners={{ topLeft: 6, topRight: 6 }}
            />
          )}
        </CartesianChart>
      </View>
    </View>
  );
}
