import type { ReactNode } from 'react';

interface PageHeaderProps {
  kicker?: string;
  title: string;
  description: string;
  actions?: ReactNode;
}

export function PageHeader({ kicker, title, description, actions }: PageHeaderProps) {
  return (
    <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
      <div className="min-w-0">
        {kicker && (
          <p className="text-xs font-mono text-[#00D9FF] tracking-wide mb-1">{kicker}</p>
        )}
        <h1 className="text-2xl lg:text-[28px] font-display font-semibold text-[#F4F7FC] tracking-tight leading-tight [text-wrap:balance]">
          {title}
        </h1>
        <p className="mt-1.5 text-sm text-[#91A0B5] max-w-3xl leading-relaxed">{description}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
    </div>
  );
}

export function flightStatusClass(status: string): string {
  switch (status) {
    case 'ON_TIME':
    case 'BOARDING':
    case 'DEPARTED':
      return 'text-[#22C98A]';
    case 'DELAYED':
      return 'text-[#FFB547]';
    case 'CANCELLED':
      return 'text-[#FF5268]';
    default:
      return 'text-[#91A0B5]';
  }
}

export function severityTextClass(severity: string): string {
  switch (severity) {
    case 'CRITICAL':
      return 'text-[#FF5268]';
    case 'HIGH':
      return 'text-[#FFB547]';
    case 'MEDIUM':
      return 'text-[#00D9FF]';
    default:
      return 'text-[#91A0B5]';
  }
}

export function gateStatusColorHex(status: string): string {
  switch (status) {
    case 'AVAILABLE':
      return '#22C98A';
    case 'OCCUPIED':
      return '#2785FF';
    case 'RESERVED':
      return '#8665FF';
    case 'MAINTENANCE':
    default:
      return '#FFB547';
  }
}
