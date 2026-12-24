import { useEffect, useRef } from 'react';
import { useBlocker } from 'react-router-dom';
import { Button, Modal } from './ui';

/**
 * Asks before unsaved work is lost, whether the person closes the tab or follows a link inside the site.
 * Render `dialog`; call `release` before leaving on purpose (for example after deleting the item).
 */
export function useUnsaved(dirty: boolean) {
  const released = useRef(false);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && !released.current && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const stay = () => blocker.reset?.();
  return {
    release: () => {
      released.current = true;
    },
    dialog: (
      <Modal
        open={blocker.state === 'blocked'}
        onClose={stay}
        title="Leave without saving?"
        footer={
          <>
            <Button variant="danger" onClick={() => blocker.proceed?.()}>
              Leave without saving
            </Button>
            <Button onClick={stay}>Keep editing</Button>
          </>
        }
      >
        <p className="text-[15px] text-ink-600">Your latest changes are not saved and will be lost.</p>
      </Modal>
    ),
  };
}
