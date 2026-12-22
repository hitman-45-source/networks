import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Sparkles, X } from 'lucide-react';
import type { DemoStep } from '../../hooks/useGuidedDemo';

interface DemoBannerProps {
  active: boolean;
  step: DemoStep;
  stepIndex: number;
  totalSteps: number;
  progressPct: number;
  onPrev: () => void;
  onNext: () => void;
  onStop: () => void;
}

export function DemoBanner({
  active,
  step,
  stepIndex,
  totalSteps,
  progressPct,
  onPrev,
  onNext,
  onStop,
}: DemoBannerProps) {
  return (
    <AnimatePresence>
      {active && (
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 20 }}
          transition={{ duration: 0.25 }}
          className="fixed bottom-4 left-1/2 z-50 w-[min(94vw,760px)] -translate-x-1/2"
        >
          <div className="glass-panel overflow-hidden border-[#137A48]/30 bg-white/85 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#137A48]" />
                  <span className="font-heading text-xs font-semibold text-[#0F2A1D]">
                    {step.title}
                  </span>
                  <span className="rounded-full bg-[#7AE6A7] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#0F2A1D]">
                    {step.badge}
                  </span>
                  <span className="text-[10px] text-[#476356]">
                    {stepIndex + 1} / {totalSteps}
                  </span>
                </div>
                <p className="mt-1 font-body text-xs leading-snug text-[#476356]">
                  {step.caption}
                </p>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={onPrev}
                  disabled={stepIndex === 0}
                  aria-label="Previous demo step"
                  className="rounded-full border border-[#BFEFD4] bg-white p-1.5 text-[#0F2A1D] transition hover:bg-[#DDF8E9] disabled:opacity-35"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  aria-label="Next demo step"
                  className="btn-primary rounded-full p-1.5 transition"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onStop}
                  aria-label="Exit guided demo"
                  className="ml-1 rounded-full border border-[#BFEFD4] bg-white p-1.5 text-[#476356] transition hover:bg-rose-50 hover:text-[#E11D48]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="h-1.5 w-full bg-[#DDF8E9]">
              <div
                className="h-full bg-[#137A48] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
