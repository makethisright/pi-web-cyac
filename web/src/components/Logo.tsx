export function Logo({ svg, className, title }: { svg?: string; className?: string; title?: string }) {
  if (!svg) return null;
  return (
    <span
      className={className}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
