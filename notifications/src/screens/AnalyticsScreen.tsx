import { Text, View } from 'react-native';

import { ProductivityOverview } from '@/components/ProductivityOverview';
import { ScreenTimeSummaryCard } from '@/components/ScreenTimeSummaryCard';
import { Screen } from '@/components/ui/Screen';
import { useProductivityPeriod } from '@/hooks/useProductivityPeriod';
import { Header, Section } from '@/components/ui/Controls';

export function AnalyticsScreen() {
  const { period, overview, changePeriod, shift } = useProductivityPeriod('week');

  return (
    <Screen>
      <Header eyebrow="Build your momentum" title="Your progress" subtitle="See what's working, celebrate your wins, and plan a better tomorrow." />
      {overview.total === 0 ? <Text className="text-sm leading-6 text-ink-muted">Complete your first task to start building your progress story. Switch periods to explore other dates.</Text> : null}
      <View className="mt-5">
        <ProductivityOverview
          period={period}
          overview={overview}
          onChangePeriod={changePeriod}
          onShift={shift}
        />
      </View>
      <Section title="Find your balance">
        <ScreenTimeSummaryCard />
      </Section>
    </Screen>
  );
}
