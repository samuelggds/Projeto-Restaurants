import { useLayoutEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import SignupStorefrontContent from './SignupStorefrontContent';
import {
  isSignupPreviewUpdate,
  menuPreviewReady,
  menuPreviewRendered,
  type SignupPreviewUpdate,
} from './signupPreviewFrame';

export function SignupPreview() {
  const [snapshot, setSnapshot] = useState<SignupPreviewUpdate | null>(null);

  useLayoutEffect(() => {
    function onMessage(event: MessageEvent) {
      if (
        event.source === window.parent &&
        event.origin === window.location.origin &&
        isSignupPreviewUpdate(event.data)
      ) {
        const update = event.data;
        setSnapshot((previous) =>
          !previous || update.revision > previous.revision ? update : previous,
        );
      }
    }
    window.addEventListener('message', onMessage);
    // Request the latest draft only after this document can receive it.
    window.parent.postMessage(menuPreviewReady, window.location.origin);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useLayoutEffect(() => {
    if (snapshot) {
      window.parent.postMessage(
        { type: menuPreviewRendered, revision: snapshot.revision },
        window.location.origin,
      );
    }
  }, [snapshot]);

  return snapshot ? <SignupStorefrontContent {...snapshot.menu} /> : null;
}

if (window.parent !== window) createRoot(document.getElementById('root')!).render(<SignupPreview />);
