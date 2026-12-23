import { useArrive } from '../ctx';
import Empty from './Empty';
import { AlertIcon } from './Icons';

/**
 * Something that couldn't be loaded (STANDARDS §6): what, why, and a way to try again. In a line where
 * it would have been, or in the middle when it's the `whole` page.
 */
export default function ErrorBox({ title, detail, onRetry, whole = false }: { title: string; detail?: string; onRetry?: () => void; whole?: boolean }) {
  const arrive = useArrive();
  const retry = onRetry && (
    <button className="btn glass sm" onClick={onRetry}>
      Try Again
    </button>
  );
  if (whole)
    return (
      <div role="alert">
        <Empty bad icon={<AlertIcon size={28} />} title={title} text={detail} action={retry} />
      </div>
    );
  return (
    <div className={`error-box ${arrive}`} role="alert">
      <AlertIcon size={20} />
      <div className="error-text">
        <strong>{title}</strong>
        {detail && <span>{detail}</span>}
      </div>
      {retry}
    </div>
  );
}
