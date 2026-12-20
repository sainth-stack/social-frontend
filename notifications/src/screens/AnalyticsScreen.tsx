import { Text, View } from 'react-native';

import { ProductivityOverview } from '@/components/ProductivityOverview';
import { ScreenTimeSummaryCard } from '@/components/ScreenTimeSummaryCard';
import { Screen } from '@/components/ui/Screen';
import { useProductivityPeriod } from '@/hooks/useProductivityPeriod';

export function AnalyticsScreen() {
  const { period, overview, changePeriod, shift } = useProductivityPeriod('week');

  return (
    <Screen>
      <Text className="mt-2 text-3xl font-semibold tracking-tight text-ink dark:text-white">Analytics</Text>
      <Text className="mt-1 text-sm text-ink-muted">
        Scores use the same SQLite records and eligible-task formula as the dashboard.
      </Text>
      <View className="mt-5">
        <ProductivityOverview
          period={period}
          overview={overview}
          onChangePeriod={changePeriod}
          onShift={shift}
        />
      </View>
      <View className="mt-5">
        <Text className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-muted">Screen time</Text>
        <ScreenTimeSummaryCard />
      </View>
    </Screen>
  );
}
