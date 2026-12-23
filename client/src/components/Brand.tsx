export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <a className={`brand${compact ? ' brand-compact' : ''}`} href="#image" aria-label="Vexa home">
      <span className="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" fill="none"><path d="m5.5 7.5 10.5 19L26.5 7.5h-7l-3.5 8-3.5-8z" fill="currentColor" /></svg>
      </span>
      <span>vexa<span className="brand-period">.</span></span>
    </a>
  );
}
