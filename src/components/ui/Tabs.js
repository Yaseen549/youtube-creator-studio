'use client';

export function Tabs({ items = [], activeId, onChange, className = '' }) {
  return (
    <div
      role="tablist"
      className={`inline-flex flex-wrap gap-1 rounded-lg border border-zinc-200 bg-zinc-100 p-1 ${className}`}
    >
      {items.map((item) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange?.(item.id)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              active
                ? 'bg-white text-zinc-900 shadow-2xs'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
