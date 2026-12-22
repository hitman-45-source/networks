import type { ReactNode } from 'react';

interface GlassCardProps {
  children: ReactNode;
  className?: string;
  hover?: boolean;
  onClick?: () => void;
}

export function GlassCard({ children, className = '', hover = false, onClick }: GlassCardProps) {
  return (
    <div
      onClick={onClick}
      className={`glass-panel transition-all duration-200 ${
        hover ? 'hover:-translate-y-0.5 hover:border-[#137A48]/40 hover:shadow-mint-soft' : ''
      } ${className}`}
    >
      {children}
    </div>
  );
}
