import { useState, useEffect } from 'react';
import { apiFetch } from './lib/api';
import WhatsAppConnectWizard from './WhatsAppConnectWizard';
import { REST_DAY_OPTIONS, weeklyRestMinutesFor } from './lib/scaleRestDays';

const ALL_STEPS = [
  { key: 'welcome', label: 'Bem-vindo' },
  { key: 'unit', label: 'Unidade' },
  { key: 'team', label: 'Equipe' },
  { key: 'rules', label: 'Jornada' },
  { key: 'whatsapp', label: 'WhatsApp' },
];

async function fetchFirstUnitId(companyId) {
  const res = await apiFetch(`/org/units?company_id=${companyId}`);
  if (!res.ok) throw new Error();
  const data = await res.json();
  const unitId = data.data?.[0]?.id;
  if (!unitId) throw new Error();
  return unitId;
}

async function hasRules(companyId, unitId) {
  const res = await apiFetch(`/scale/rules?unit_id=${unitId}`);
  if (!res.ok) return false;
  const data = await res.json();
  return !!data.data;
}

export function isScaleOnboardingDone(companyId) {
  return localStorage.getItem(progressKey(companyId)) === 'done';
}

function progressKey(companyId) {
  return `atentai-scale-onboarding:${companyId}`;
}

export default function ScaleOnboarding({ activeOrg, onComplete, onSkip }) {
  const [stepIdx, setStepIdx] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [steps, setSteps] = useState(ALL_STEPS);
  const [ready, setReady] = useState(false);

  const [unitName, setUnitName] = useState('');
  const [employeeName, setEmployeeName] = useState('');
  const [employees, setEmployees] = useState([]);
  const [dailyMax, setDailyMax] = useState(480);
  const [weeklyMax, setWeeklyMax] = useState(2400);
  const [restDay, setRestDay] = useState('sabado_domingo');

  const companyId = activeOrg?.company_id;

  useEffect(() => {
    if (!companyId) return;
    (async () => {
      let filtered = ALL_STEPS;
      try {
        const res = await apiFetch(`/org/units?company_id=${companyId}`);
        if (res.ok) {
          const data = await res.json();
          const hasUnit = data.data && data.data.length > 0;
          if (hasUnit) {
            const unitId = data.data[0].id;
            const rulesExist = await hasRules(companyId, unitId);
            filtered = ALL_STEPS.filter((s) => {
              if (s.key === 'unit') return false;
              if (s.key === 'rules' && rulesExist) return false;
              return true;
            });
          }
        }
      } catch { /* keep all steps */ }
      const savedKey = localStorage.getItem(progressKey(companyId));
      setSteps(filtered);
      setStepIdx(Math.max(0, filtered.findIndex((s) => s.key === savedKey)));
      setReady(true);
    })();
  }, [companyId]);

  useEffect(() => {
    if (!companyId || !ready || !steps[stepIdx]) return;
    localStorage.setItem(progressKey(companyId), steps[stepIdx].key);
  }, [companyId, ready, steps, stepIdx]);

  function finish() {
    localStorage.setItem(progressKey(companyId), 'done');
    onComplete();
  }

  const step = steps[stepIdx]?.key;

  async function handleNext() {
    setError('');

    if (step === 'unit') {
      if (!unitName.trim()) { setError('Informe o nome da unidade.'); return; }
      setLoading(true);
      try {
        const res = await apiFetch('/org/units', { method: 'POST', body: JSON.stringify({ company_id: companyId, name: unitName.trim() }) });
        if (!res.ok) throw new Error();
      } catch { setError('Não foi possível criar a unidade. Tente novamente.'); setLoading(false); return; }
      setLoading(false);
    }

    if (step === 'team') {
      const team = employeeName.trim() ? [...employees, employeeName.trim()] : employees;
      if (team.length === 0) {
        setStepIdx(stepIdx + 1);
        return;
      }
      setLoading(true);
      try {
        const unitId = await fetchFirstUnitId(companyId);
        for (const name of team) {
          const res = await apiFetch('/scale/employees', { method: 'POST', body: JSON.stringify({ company_id: companyId, unit_id: unitId, display_name: name }) });
          if (!res.ok) throw new Error();
        }
      } catch { setError('Não foi possível salvar a equipe. Tente novamente.'); setLoading(false); return; }
      setLoading(false);
    }

    if (step === 'rules') {
      setLoading(true);
      try {
        const unitId = await fetchFirstUnitId(companyId);
        const res = await apiFetch('/scale/rules', { method: 'POST', body: JSON.stringify({
          company_id: companyId, unit_id: unitId, daily_max_minutes: Number(dailyMax),
          weekly_max_minutes: Number(weeklyMax), min_rest_minutes: 660,
          min_intrajourney_break_minutes: 60, weekly_rest_minutes: weeklyRestMinutesFor(restDay),
          rest_day: restDay, min_coverage: 1, source: 'lei', effective_from: new Date().toISOString().slice(0, 10),
        }) });
        if (!res.ok) throw new Error();
      } catch { setError('Não foi possível salvar a jornada. Tente novamente.'); setLoading(false); return; }
      setLoading(false);
    }

    if (stepIdx === steps.length - 1) {
      finish();
      return;
    }

    setStepIdx(stepIdx + 1);
  }

  function handleBack() {
    setError('');
    if (stepIdx > 0) setStepIdx(stepIdx - 1);
  }

  function addEmployee() {
    if (employeeName.trim()) {
      setEmployees([...employees, employeeName.trim()]);
      setEmployeeName('');
    }
  }

  return (
    <div className="auth-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onSkip(); }}>
      <section className="auth-card" style={{ width: 'min(100%, 480px)' }}>
        <button className="auth-close" onClick={onSkip} aria-label="Fechar">×</button>
        <div className="onboarding-progress" style={{ marginBottom: 16 }}>
          {steps.map((s, i) => (
            <div key={s.key} className={`setup-step ${i < stepIdx ? 'done' : ''} ${i === stepIdx ? 'active' : ''}`}>
              <span className="setup-step-number">{i < stepIdx ? '✓' : i + 1}</span>
              <span>{s.label}</span>
            </div>
          ))}
        </div>
        <span className="onboarding-step-label">Passo {stepIdx + 1} de {steps.length} — {steps[stepIdx]?.label}</span>

        {error && <div className="auth-error" style={{ marginBottom: 12 }}>{error}</div>}

        {step === 'welcome' && (
          <div className="onboarding-body">
            <span className="auth-symbol"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m12 3-1.2 5.8L5 10l5.8 1.2L12 17l1.2-5.8L19 10l-5.8-1.2L12 3Z" /></svg></span>
            <h2>Configure sua escala em minutos</h2>
            <p className="onboarding-desc">Vamos adicionar sua equipe, configurar a jornada e conectar o WhatsApp. Leva menos de 2 minutos.</p>
          </div>
        )}

        {step === 'unit' && (
          <div className="onboarding-body">
            <h2>Primeira unidade</h2>
            <p className="onboarding-desc">Uma unidade representa um local de trabalho (ex: matriz, filial).</p>
            <label className="auth-form-label">Nome da unidade<input value={unitName} onChange={(e) => setUnitName(e.target.value)} placeholder="Ex: Matriz" /></label>
          </div>
        )}

        {step === 'team' && (
          <div className="onboarding-body">
            <h2>Adicione sua equipe</h2>
            <p className="onboarding-desc">Digite o nome de cada pessoa. Você pode pular esta etapa e adicionar depois.</p>
            <div className="bolso-pills" style={{ flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
              {employees.map((name, i) => (
                <span key={i} className="bolso-pill selected" style={{ cursor: 'pointer' }} onClick={() => setEmployees(employees.filter((_, idx) => idx !== i))}>{name} ×</span>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input value={employeeName} onChange={(e) => setEmployeeName(e.target.value)} placeholder="Nome do colaborador" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addEmployee(); } }} />
              <button className="auth-submit" style={{ width: 'auto', padding: '0 16px' }} onClick={addEmployee}>+</button>
            </div>
            {employees.length === 0 && <button className="setup-skip" style={{ marginTop: 10 }} onClick={() => setEmployees(['Ana Souza', 'Bruno Lima', 'Carla Mendes'])}>Usar equipe de exemplo para testar</button>}
          </div>
        )}

        {step === 'rules' && (
          <div className="onboarding-body">
            <h2>Regras da jornada</h2>
            <p className="onboarding-desc">O padrão é 5x2: 8 horas por dia, 40 horas por semana e folga no sábado e no domingo. Você pode ajustar depois na aba Jornada.</p>
            <label className="auth-form-label">Jornada diária máxima (minutos)<input type="number" value={dailyMax} onChange={(e) => setDailyMax(parseInt(e.target.value) || 0)} /></label>
            <label className="auth-form-label">Jornada semanal máxima (minutos)<input type="number" value={weeklyMax} onChange={(e) => setWeeklyMax(parseInt(e.target.value) || 0)} /></label>
            <label className="auth-form-label">Folga semanal
              <select value={restDay} onChange={(e) => setRestDay(e.target.value)} className="admin-select" style={{ height: 40 }}>
                {REST_DAY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
          </div>
        )}

        {step === 'whatsapp' && (
          <div className="onboarding-body">
            <h2>Conecte o WhatsApp agora</h2>
            <p className="onboarding-desc">Em poucos segundos, sua equipe poderá receber escalas e confirmações diretamente no WhatsApp.</p>
            <WhatsAppConnectWizard activeOrg={activeOrg} moduleKey="scale" />
            <button className="setup-skip" onClick={finish}>Configurar depois na aba WhatsApp</button>
          </div>
        )}

        <div className="onboarding-nav">
          {stepIdx > 0 && <button className="secondary-cta" style={{ borderRadius: 10, padding: '8px 14px', fontSize: 11 }} onClick={handleBack}>Voltar</button>}
          <button className="auth-submit" disabled={loading} onClick={handleNext}>
            {loading ? 'Preparando...' : stepIdx === steps.length - 1 ? 'Concluir' : stepIdx === 0 ? 'Começar' : 'Avançar'}
          </button>
        </div>
      </section>
    </div>
  );
}
