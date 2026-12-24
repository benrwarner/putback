/** Drawer shapes to look at while the inventory or a view is on its way. web/index.html draws the same before any script runs. */
export function Loading({ whole = false }: { whole?: boolean }) {
  return (
    <div className={`loading ${whole ? 'loading-whole' : ''}`} role="status" aria-label="Loading">
      {Array.from({ length: 12 }, (_, i) => <i key={i} />)}
    </div>
  );
}
