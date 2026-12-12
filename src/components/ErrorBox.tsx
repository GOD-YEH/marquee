/** A failed load: what went wrong, and a way to try again. */
export default function ErrorBox({ title, detail, onRetry }: { title: string; detail?: string; onRetry?: () => void }) {
  return (
    <div className="error-box" role="alert">
      <div className="error-text">
        <strong>{title}</strong>
        {detail && <span className="muted"> {detail}</span>}
      </div>
      {onRetry && (
        <button className="btn glass sm" onClick={onRetry}>
          Try Again
        </button>
      )}
    </div>
  );
}
