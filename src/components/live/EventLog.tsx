import { Terminal } from 'lucide-react';
import { useState } from 'react';
import type { LogEntry } from '../../engine/types';
import { GlassCard } from '../layout/GlassCard';

interface EventLogProps {
  logs: LogEntry[];
}

type Filter = 'all' | 'routing' | 'failure' | 'ecn';

const BADGE_STYLE: Record<LogEntry['category'], string> = {
  routing: 'bg-violet-500/20 text-violet-300',
  failure: 'bg-red-500/20 text-red-300',
  drop: 'bg-red-500/20 text-red-300',
  ecn: 'bg-amber-500/20 text-amber-300',
  qos: 'bg-cyan-500/20 text-cyan-300',
  info: 'bg-slate-500/20 text-slate-300',
};

export function EventLog({ logs }: EventLogProps) {
  const [filter, setFilter] = useState<Filter>('all');

  const filtered = logs
    .filter((l) => (filter === 'all' ? true : l.category === filter))
    .slice()
    .reverse();

  return (
    <GlassCard className="flex flex-col p-4">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Terminal className="h-4 w-4 text-violet-300" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Simulation Event Log
          </h3>
        </div>
        <div className="flex items-center gap-1">
          {(['all', 'routing', 'failure', 'ecn'] as Filter[]).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-medium uppercase transition ${
                filter === f
                  ? 'bg-cyan-400/20 text-cyan-200 border border-cyan-300/35'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1 font-mono text-[11px]">
        {filtered.length === 0 ? (
          <p className="py-4 text-center font-sans text-xs text-slate-500">
            No {filter === 'all' ? '' : `${filter} `}events yet — press Play or click a link to fail it.
          </p>
        ) : (
          filtered.map((entry) => (
            <div
              key={entry.id}
              className="flex items-start gap-2 rounded-lg bg-white/[0.025] px-2.5 py-1.5"
            >
              <span className="shrink-0 text-slate-500 tabular-nums">
                {entry.timeSec.toFixed(2)}s
              </span>
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 font-sans text-[9px] font-semibold uppercase ${
                  BADGE_STYLE[entry.category]
                }`}
              >
                {entry.category}
              </span>
              <span className="text-slate-200 font-sans">{entry.message}</span>
            </div>
          ))
        )}
      </div>
    </GlassCard>
  );
}
