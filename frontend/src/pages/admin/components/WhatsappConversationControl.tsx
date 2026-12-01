import { useState } from 'react';
import styled from 'styled-components';
import { UserRound } from 'lucide-react';
import api from '../../../Services/api';

type Mode = 'AI' | 'MANUAL';
type Status = { available: false } | { available: true; mode: Mode; busy: boolean };

const Controls = styled.div`
  display: grid;
  gap: 12px;
  .contact-input { display: grid; gap: 6px; }
  input { width: 100%; min-width: 0; padding: 12px; border: 1px solid #d1d5db; border-radius: 10px; color: #202020; background: #fff; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; }
  button { border: 1px solid #d1d5db; background: #fff; color: #202020; font: inherit; font-weight: 600; padding: 10px 14px; border-radius: 10px; cursor: pointer; }
  button.primary { background: #1f2937; color: #fff; border-color: #1f2937; }
  button:disabled { opacity: .55; cursor: not-allowed; }
  p { margin: 0; }
`;

export function WhatsappConversationControl() {
  const [phone, setPhone] = useState('');
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const request = async (mode?: Mode) => {
    if (busy || !phone.trim()) return;
    if (mode && (!status?.available || status.busy)) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = mode && status?.available
        ? await api.post('/settings/whatsapp/ai/conversation/mode', { phone, mode, expectedMode: status.mode })
        : await api.post('/settings/whatsapp/ai/conversation/lookup', { phone });
      setStatus(response.data as Status);
      if (mode) setNotice(mode === 'MANUAL'
        ? 'Atendimento manual ativo. Responda pelo WhatsApp conectado.'
        : 'Conversa devolvida à IA. O próximo pedido começa com um novo carrinho.');
    } catch (error) {
      setStatus(null);
      const result = error as { response?: { data?: { error?: string } } };
      setError(result.response?.data?.error || 'Não foi possível acessar o atendimento. Consulte novamente.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card" aria-label="Atendimento por conversa">
      <header className="card-heading"><span className="step"><UserRound size={18} /></span><div>
        <h3>Atendimento por conversa</h3><p>Assuma um cliente sem desligar a IA para os demais.</p>
      </div></header>
      <Controls>
        <label className="contact-input">WhatsApp do cliente
          <input type="tel" autoComplete="off" maxLength={30} value={phone} placeholder="+55 (85) 99999-0000" disabled={busy}
            onChange={(event) => { setPhone(event.target.value); setStatus(null); setError(''); setNotice(''); }} />
        </label>
        <div className="actions"><button type="button" onClick={() => void request()} disabled={busy || !phone.trim()}>
          {busy ? 'Consultando...' : 'Consultar atendimento'}
        </button></div>
        {status && !status.available && <p>O atendimento inteligente ainda não está liberado para este restaurante.</p>}
        {status?.available && <>
          <p><strong>{status.mode === 'MANUAL' ? 'Atendimento humano' : 'Modo automático (IA)'}</strong></p>
          {status.busy && <p>Existe uma mensagem em processamento. Consulte novamente antes de trocar o atendimento.</p>}
          <div className="actions">
            <button type="button" className="primary" disabled={busy || status.busy}
              onClick={() => void request(status.mode === 'AI' ? 'MANUAL' : 'AI')}>
              {status.mode === 'AI' ? 'Assumir conversa' : 'Devolver para IA'}
            </button>
          </div>
        </>}
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        <small className="help">A troca vale após a confirmação do servidor, sem alterar pedidos existentes. O modo automático depende também da ativação geral da IA. Uma montagem não finalizada será descartada. Responda manualmente pelo WhatsApp conectado. Avisos de pedidos são independentes.</small>
      </Controls>
    </section>
  );
}
