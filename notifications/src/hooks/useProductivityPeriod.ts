import { useMemo, useState } from 'react';

import { usePlanner } from '@/contexts/PlannerContext';
import type { PeriodFilter } from '@/types';
import { buildProductivityOverview } from '@/utils/analytics';
import { addMonthKeys, addWeeks, addYears, toDateKey } from '@/utils/date';

export function useProductivityPeriod(initialPeriod: PeriodFilter = 'week') {
  const { tasks, settings } = usePlanner();
  const [period, setPeriod] = useState<PeriodFilter>(initialPeriod);
  const [anchor, setAnchor] = useState(toDateKey(new Date()));

  const overview = useMemo(
    () => buildProductivityOverview(period, anchor, settings.weekStartsOn, tasks),
    [period, anchor, settings.weekStartsOn, tasks],
  );

  const changePeriod = (next: PeriodFilter) => {
    setPeriod(next);
    setAnchor(toDateKey(new Date()));
  };

  const shift = (direction: -1 | 1) => {
    setAnchor((current) => {
      if (period === 'week') return addWeeks(current, direction);
      if (period === 'month') return addMonthKeys(current, direction);
      return addYears(current, direction);
    });
  };

  const goToCurrent = () => setAnchor(toDateKey(new Date()));

  return {
    period,
    overview,
    changePeriod,
    shift,
    goToCurrent,
  };
}
