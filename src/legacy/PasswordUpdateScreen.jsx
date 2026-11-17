import { useState } from 'react';
import { supabase } from './lib/supabase';

export default function PasswordUpdateScreen({ onDone }) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    if (password.length < 6) { setError('A senha precisa ter pelo menos 6 caracteres.'); return; }
    if (password !== confirmation) { setError('As senhas não coincidem.'); return; }
    setLoading(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      onDone();
    } catch {
      setError('Não foi possível salvar a nova senha. Solicite um novo link e tente novamente.');
    } finally { setLoading(false); }
  }

  return (
    <div className="auth-backdrop" role="presentation">
      <section className="auth-card" role="dialog" aria-modal="true" aria-labelledby="password-update-title">
        <div className="auth-heading">
          <span>Recupere seu acesso</span>
          <h2 id="password-update-title">Defina uma nova senha.</h2>
          <p>Escolha uma senha com pelo menos 6 caracteres.</p>
        </div>
        <form onSubmit={handleSubmit} className="auth-form">
          <label>Nova senha<input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Mínimo de 6 caracteres" /></label>
          <label>Confirme a nova senha<input type="password" autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
          {error && <div className="auth-error">{error}</div>}
          <button className="auth-submit" disabled={loading}>{loading ? 'Aguarde...' : 'Salvar nova senha'}</button>
        </form>
      </section>
    </div>
  );
}
