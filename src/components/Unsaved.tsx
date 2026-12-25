import { useEffect, useRef, useState } from 'react';
import { useBlocker } from 'react-router-dom';
import { Button, Modal } from './ui';

/**
 * Asks before unsaved work is lost, whether the person closes the tab or follows a link inside the site.
 * With `save`, following a link saves first and asks only when that did not work. Render `dialog`; call `release` before leaving on purpose (for example after deleting the item).
 */
export function useUnsaved(dirty: boolean, save?: () => Promise<unknown>) {
  const released = useRef(false);
  const [failed, setFailed] = useState(false);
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
  const current = useRef({ blocker, save });
  current.current = { blocker, save };
  const blocked = blocker.state === 'blocked';
  useEffect(() => {
    if (!blocked || !current.current.save) return;
    let active = true;
    current.current.save().then(
      () => active && current.current.blocker.proceed?.(),
      () => active && setFailed(true),
    );
    return () => {
      active = false;
      setFailed(false);
    };
  }, [blocked]);
  const stay = () => blocker.reset?.();
  return {
    release: () => {
      released.current = true;
    },
    dialog: (
      <Modal
        open={blocked && (!save || failed)}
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
        <p className="text-[15px] text-ink-600">
          {save
            ? 'We could not save your latest changes. If you leave now, they will be lost.'
            : 'Your latest changes are not saved and will be lost.'}
        </p>
      </Modal>
    ),
  };
}
