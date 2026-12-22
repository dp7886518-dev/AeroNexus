import type { ReactNode } from 'react';
import { motion } from 'framer-motion';

interface MetricCardProps {
  label: string;
  value: string;
  detail: string;
  tone?: 'default' | 'blue' | 'cyan' | 'purple' | 'success' | 'warning' | 'danger';
  icon?: ReactNode;
  index?: number;
  onClick?: () => void;
}

const VALUE_TONE: Record<NonNullable<MetricCardProps['tone']>, string> = {
  default: 'text-[#F4F7FC]',
  blue: 'text-[#4D9DFF]',
  cyan: 'text-[#00D9FF]',
  purple: 'text-[#A288FF]',
  success: 'text-[#22C98A]',
  warning: 'text-[#FFB547]',
  danger: 'text-[#FF5268]',
};

const GLOW_TONE: Record<NonNullable<MetricCardProps['tone']>, string> = {
  default: 'from-[#2785FF]/8 via-transparent to-transparent',
  blue: 'from-[#2785FF]/14 via-transparent to-transparent',
  cyan: 'from-[#00D9FF]/14 via-transparent to-transparent',
  purple: 'from-[#8665FF]/14 via-transparent to-transparent',
  success: 'from-[#22C98A]/12 via-transparent to-transparent',
  warning: 'from-[#FFB547]/12 via-transparent to-transparent',
  danger: 'from-[#FF5268]/14 via-transparent to-transparent',
};

export function MetricCard({
  label,
  value,
  detail,
  tone = 'default',
  icon,
  index = 0,
  onClick,
}: MetricCardProps) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, delay: Math.min(index * 0.04, 0.28), ease: [0.16, 1, 0.3, 1] }}
      className="anx-perspective"
    >
      <Tag
        type={onClick ? 'button' : undefined}
        onClick={onClick}
        className={`relative w-full text-left overflow-hidden rounded-xl anx-panel anx-depth-card px-5 py-4 flex flex-col justify-between min-h-[112px] ${
          onClick ? 'cursor-pointer hover:border-[#00D9FF]/45 focus-visible:outline-none' : ''
        }`}
      >
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${GLOW_TONE[tone]} opacity-80`}
        />
        <div className="relative flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#91A0B5] whitespace-nowrap truncate">{label}</span>
          {icon ? <span className="text-[#91A0B5] shrink-0">{icon}</span> : null}
        </div>
        <div
          className={`relative mt-2.5 text-2xl xl:text-[28px] font-display font-semibold tabular-nums tracking-tight leading-none ${VALUE_TONE[tone]}`}
        >
          {value}
        </div>
        <span className="relative mt-2 text-[11px] text-[#91A0B5] truncate">{detail}</span>
      </Tag>
    </motion.div>
  );
}
