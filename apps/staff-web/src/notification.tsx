import { useEffect, useRef, useState } from 'react';
import { Alert } from '@cloudscape-design/components';
import type { AlertProps } from '@cloudscape-design/components';

export function Notification({ onDismiss, children, ...props }: AlertProps) {
  const [dismissed, setDismissed] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const previousText = useRef<string | null>(null);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const text = element.textContent;
    if (text !== previousText.current) {
      previousText.current = text;
      element.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
  });

  if (dismissed) return null;
  return (
    <div ref={container}>
      <Alert
        {...props}
        dismissible
        dismissAriaLabel="Dismiss notification"
        onDismiss={(event) => {
          if (onDismiss) onDismiss(event);
          else setDismissed(true);
        }}
      >
        {children}
      </Alert>
    </div>
  );
}
