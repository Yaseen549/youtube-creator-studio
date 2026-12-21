export function Card({ children, className = '' }) {
  return (
    <section
      className={`rounded-xl border border-zinc-200 bg-white shadow-2xs ${className}`}
    >
      {children}
    </section>
  );
}

export function CardHeader({ children, className = '' }) {
  return (
    <div className={`border-b border-zinc-100 px-5 py-4 ${className}`}>
      {children}
    </div>
  );
}

export function CardTitle({ children, className = '' }) {
  return (
    <h2 className={`text-base font-semibold text-zinc-900 ${className}`}>
      {children}
    </h2>
  );
}

export function CardDescription({ children, className = '' }) {
  return (
    <p className={`mt-0.5 text-sm text-zinc-500 ${className}`}>{children}</p>
  );
}

export function CardContent({ children, className = '' }) {
  return <div className={`p-5 ${className}`}>{children}</div>;
}
