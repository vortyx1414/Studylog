import { useMemo } from 'react';

export interface SlidingTabOption<T extends string> {
  id: T;
  label: string;
  accentHex?: string;
}

interface SlidingTabsProps<T extends string> {
  options: SlidingTabOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  className?: string;
}

export function SlidingTabs<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'sm',
  fullWidth = false,
  className = '',
}: SlidingTabsProps<T>) {
  const activeIndex = useMemo(() => {
    const idx = options.findIndex((o) => o.id === value);
    return idx >= 0 ? idx : 0;
  }, [options, value]);

  const count = Math.max(options.length, 1);
  const heightClass = size === 'md' ? 'h-9 text-sm' : 'h-8 text-xs';
  const activeOption = options[activeIndex];

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`relative p-1 rounded-lg border border-line bg-surface-muted/90 ${
        fullWidth ? 'w-full grid' : 'inline-grid'
      } ${className}`}
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
    >
      {/* Smooth sliding bordered active indicator */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1 bottom-1 left-1 rounded-md bg-surface shadow-tab transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]"
        style={{
          width: `calc((100% - 8px) / ${count})`,
          transform: `translateX(${activeIndex * 100}%)`,
          borderBottom: activeOption?.accentHex
            ? `2px solid ${activeOption.accentHex}`
            : undefined,
        }}
      />

      {options.map((option) => {
        const active = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.id)}
            className={`relative z-10 min-w-0 ${heightClass} px-2 sm:px-3.5 rounded-md font-medium whitespace-nowrap truncate cursor-pointer transition-colors duration-150 ${
              active ? 'text-ink' : 'text-ink-muted hover:text-ink'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
