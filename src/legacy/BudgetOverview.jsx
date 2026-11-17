import { useState } from 'react';
import { apiFetch } from './lib/api';

function formatBRL(cents) {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function toIsoDate(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function monthRange(today = new Date()) {
  const lastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0);
  return {
    start: toIsoDate(new Date(today.getFullYear(), today.getMonth(), 1)),
    end: toIsoDate(lastDay),
  };
}

export function BudgetForm({ onSaved }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    const amount = Number(value.replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Informe um valor maior que zero.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { start, end } = monthRange();
      const res = await apiFetch('/wallet/budgets', {
        method: 'POST',
        body: JSON.stringify({ category_id: null, period_start: start, period_end: end, limit_cents: Math.round(amount * 100) }),
      });
      if (!res.ok) throw new Error();
      onSaved();
    } catch {
      setError('Não conseguimos salvar seu orçamento agora. Tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit}>
      <label>
        Quanto você pretende gastar neste mês?
        <input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder="R$ 0,00" />
      </label>
      {error && <div className="auth-error">{error}</div>}
      <button className="auth-submit" type="submit" disabled={busy}>{busy ? 'Salvando...' : 'Salvar meu orçamento'}</button>
    </form>
  );
}

export function BudgetOverview({ limitCents, spentCents }) {
  const availableCents = limitCents - spentCents;
  const percent = limitCents > 0 ? Math.min(100, Math.round((spentCents / limitCents) * 100)) : 0;
  return (
    <div className="budget-overview">
      <div className="budget-overview-row"><span>Orçamento mensal</span><strong>{formatBRL(limitCents)}</strong></div>
      <div className="budget-overview-row"><span>Gastos registrados</span><strong>{formatBRL(spentCents)}</strong></div>
      <div className="budget-overview-row"><span>Disponível</span><strong>{formatBRL(availableCents)}</strong></div>
      <div className="home-usage-bar"><div className="home-usage-fill" style={{ width: `${percent}%` }} /></div>
      <span className="row-sub">{percent}% do orçamento utilizado</span>
    </div>
  );
}
