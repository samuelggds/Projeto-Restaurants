import { useEffect, useRef, useState } from 'react';
import { PlayCircle, X } from 'lucide-react';
import api from '../../../Services/api';
import './AdminWelcomeVideo.css';

const videoUrl = '/tutoriais/painel-administrativo.mp4';

function Presentation({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  return (
    <dialog ref={dialog} className="gx-welcome-video" aria-labelledby="gx-welcome-title"
      onClose={onClose} onClick={(event) => {
        if (event.target === dialog.current) dialog.current?.close();
      }}>
      <div className="gx-welcome-video__content">
        <header>
          <h2 id="gx-welcome-title">Conheça seu painel</h2>
          <button type="button" aria-label="Fechar apresentação" onClick={() => dialog.current?.close()}>
            <X size={21} aria-hidden="true" />
          </button>
        </header>
        <video src={videoUrl} controls playsInline preload="metadata" onError={() => setFailed(true)}
          aria-label="Apresentação do painel administrativo da GastroNexa" />
        {failed && <p role="alert">O player não conseguiu carregar o vídeo. <a href={videoUrl}>Abrir o vídeo</a></p>}
        <p>Você pode assistir novamente na Central de ajuda.</p>
      </div>
    </dialog>
  );
}

export function AdminWelcomeVideo({ showReplay }: { showReplay: boolean }) {
  const [open, setOpen] = useState(false);
  const claim = useRef<Promise<boolean> | null>(null);
  useEffect(() => {
    let mounted = true;
    claim.current ??= api.post<{ showOnboarding: boolean }>('/auth/admin-welcome/claim', {}, { skipBaseUrlFallback: true })
      .then(({ data }) => data.showOnboarding === true)
      .catch(() => false);
    void claim.current.then((firstVisit) => { if (firstVisit && mounted) setOpen(true); });
    return () => { mounted = false; };
  }, []);

  return (
    <>
      {showReplay && <button type="button" className="gx-welcome-replay" onClick={() => setOpen(true)}>
        <PlayCircle size={20} aria-hidden="true" /> Assistir à apresentação
      </button>}
      {open && <Presentation onClose={() => setOpen(false)} />}
    </>
  );
}
