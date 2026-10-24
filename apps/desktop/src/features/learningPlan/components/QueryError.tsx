export function QueryError({
  title,
  description,
  retryLabel,
  onRetry,
}: {
  title: string;
  description: string;
  retryLabel: string;
  onRetry: () => void;
}) {
  return (
    <div role="alert">
      <h3 className="text-body-dense text-destructive font-medium">{title}</h3>
      <p className="text-label text-ink-muted mt-1">
        {description}
        <button
          type="button"
          className="text-ink ml-2 underline-offset-2 hover:underline"
          onClick={onRetry}
        >
          {retryLabel}
        </button>
      </p>
    </div>
  );
}
