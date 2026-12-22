import { motion } from 'framer-motion';
import { Activity, BarChart3, BookOpen, Cpu, PlayCircle, Sparkles } from 'lucide-react';

export type AppTab = 'live' | 'compare' | 'analysis' | 'design';

interface TopNavProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onStartDemo: () => void;
  demoActive: boolean;
}

const TABS: Array<{ id: AppTab; label: string; icon: typeof Activity }> = [
  { id: 'live', label: 'Live Simulation', icon: Activity },
  { id: 'compare', label: 'Compare', icon: BarChart3 },
  { id: 'analysis', label: 'Analysis', icon: Sparkles },
  { id: 'design', label: 'Design', icon: BookOpen },
];

export function TopNav({ activeTab, onSelectTab, onStartDemo, demoActive }: TopNavProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-[#BFEFD4] bg-[#F4FDF8]/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[#BFEFD4] bg-[#7AE6A7] shadow-sm">
            <Cpu className="h-5 w-5 text-[#0F2A1D]" />
          </div>
          <div>
            <h1 className="font-heading text-base font-bold tracking-tight text-[#0F2A1D]">
              CampusFlow
            </h1>
            <p className="text-[11px] leading-none text-[#476356]">
              Department Network Simulator
            </p>
          </div>
        </div>

        <nav
          aria-label="Primary navigation"
          className="flex flex-wrap items-center gap-1 rounded-full border border-[#BFEFD4] bg-white/65 p-1 shadow-sm"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className={`relative flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors sm:text-sm ${
                  active ? 'text-[#0F2A1D] font-semibold' : 'text-[#476356] hover:text-[#0F2A1D]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="active-nav-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-full bg-[#7AE6A7] shadow-sm"
                  />
                )}
                <Icon
                  className={`relative z-10 h-3.5 w-3.5 ${
                    active ? 'text-[#0F2A1D]' : 'text-[#137A48]'
                  }`}
                />
                <span className="relative z-10 whitespace-nowrap">{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={onStartDemo}
          className={`flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-semibold transition-all sm:text-sm ${
            demoActive
              ? 'bg-[#7AE6A7] border-[#137A48]/40 text-[#0F2A1D]'
              : 'bg-white/75 border-[#BFEFD4] text-[#0F2A1D] hover:bg-[#7AE6A7]/40'
          }`}
        >
          <PlayCircle className="h-4 w-4 text-[#137A48]" />
          <span>{demoActive ? 'Stop Demo' : 'Guided Demo'}</span>
        </button>
      </div>
    </header>
  );
}
