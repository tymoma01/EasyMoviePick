import { useEffect, useRef } from 'react';

export default function Toast({ children, action, onDone, duration = 4500 }) {
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const t = setTimeout(() => done.current(), duration);
    return () => clearTimeout(t);
  }, [children, duration]);

  return (
    <div className="toast" role="status">
      <span>{children}</span>
      {action && (
        <button className="toast-action" onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </div>
  );
}
