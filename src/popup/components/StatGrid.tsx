import { CheckCircle2, Flame, Gauge, Layers3, Leaf } from 'lucide-react';
import type { Stats } from '../../types';
import { StatCard } from '../../shared/components/StatCard';

export function StatGrid({ stats }: { stats: Stats }) {
  return (
    <div className="grid grid-cols-2 gap-2.5" aria-label="Synced problem statistics">
      <StatCard compact label="Total synced" value={stats.totalProblems} icon={Layers3} tone="primary" />
      <StatCard compact label="Easy" value={stats.easy} icon={Leaf} tone="success" />
      <StatCard compact label="Medium" value={stats.medium} icon={Gauge} tone="warning" />
      <StatCard compact label="Hard" value={stats.hard} icon={Flame} tone="danger" />
    </div>
  );
}

// Re-exported for tests that want to assert the total icon without importing lucide directly.
export { CheckCircle2 };
