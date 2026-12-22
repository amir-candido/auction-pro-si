import { useEffect, type RefObject } from 'react';
import { useBlocker } from 'react-router-dom';

export function useNavigationGuard(dirty: boolean, busy: boolean, allow?: RefObject<boolean>) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    currentLocation.pathname !== nextLocation.pathname && (dirty || busy) && !allow?.current,
  );
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (!busy && (!dirty || window.confirm('Discard your unsaved changes?'))) blocker.proceed();
    else blocker.reset();
  }, [blocker, busy, dirty]);
}
