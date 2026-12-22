import { THEME } from '../../theme/tokens';

/** Soft light-mint background with faint architectural grid and zero dark areas */
export function AmbientBackground() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      style={{
        background: `linear-gradient(135deg, ${THEME.bgStart} 0%, ${THEME.bgEnd} 100%)`,
      }}
    >
      <div
        className="absolute inset-0 opacity-45"
        style={{
          backgroundImage: `linear-gradient(${THEME.border} 1px, transparent 1px), linear-gradient(90deg, ${THEME.border} 1px, transparent 1px)`,
          backgroundSize: '48px 48px',
        }}
      />
    </div>
  );
}
