import { useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import SignupStorefrontContent from './SignupStorefrontContent';
import { menuPreviewChanged, type SignupPreviewFrame } from './signupPreviewFrame';

const embed = window.frameElement as SignupPreviewFrame | null;

function subscribe(listener: () => void) {
  function onMessage(event: MessageEvent) {
    if (
      event.source === window.parent &&
      event.origin === window.location.origin &&
      event.data === menuPreviewChanged
    ) {
      listener();
    }
  }
  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}

export function SignupPreview() {
  const menu = useSyncExternalStore(subscribe, () => embed?.menuPreview);
  return menu ? <SignupStorefrontContent {...menu} /> : null;
}

if (embed) createRoot(document.getElementById('root')!).render(<SignupPreview />);
