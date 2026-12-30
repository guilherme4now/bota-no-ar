import { useState, useEffect } from 'react';
import { apiFetch } from './lib/api';
import WhatsAppConnectWizard from './WhatsAppConnectWizard';
import { REST_DAY_OPTIONS, weeklyRestMinutesFor } from './lib/scaleRestDays';
import { BUSINESS_SEGMENTS, getSegmentPreset } from '../lib/scale-segments';

const ALL_STEPS = [
  { key: 'welcome', label: 'Bem-vindo' },
  { key: 'segment', label: 'Segmento' },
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
  const [dailyMax, setDailyMax] = useState(504); // 8h24min padrão 5x2 (42h · EC 141/2026)
  const [weeklyMax, setWeeklyMax] = useState(2520);
  const [restDay, setRestDay] = useState('sabado_domingo');
  const [segment, setSegment] = useState('padaria');
  const [openingTime, setOpeningTime] = useState('06:00');
  const [closingTime, setClosingTime] = useState('21:30');
  const [lunchClose, setLunchClose] = useState(false);
  const [peakHours, setPeakHours] = useState('06:30 - 09:30');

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
            <p className="onboarding-desc">Vamos identificar o segmento da sua empresa, horários de pico e equipe para montar a melhor escala 5x2 com IA.</p>
          </div>
        )}

        {step === 'segment' && (
          <div className="onboarding-body">
            <h2>Qual é o segmento da sua empresa?</h2>
            <p className="onboarding-desc">A IA ajusta os setores, turnos, horários de pico e regras sindicais recomendadas para o seu negócio.</p>
            
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8, marginBottom: 16 }}>
              {Object.values(BUSINESS_SEGMENTS).map((s) => {
                const isSelected = segment === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setSegment(s.id);
                      setOpeningTime(s.defaultOpening);
                      setClosingTime(s.defaultClosing);
                      setLunchClose(s.closesForLunch);
                      setPeakHours(`${s.peakHours.start} - ${s.peakHours.end}`);
                      setDailyMax(Math.round(s.cctGuidelines.dailyHours * 60));
                      setWeeklyMax(Math.round(s.cctGuidelines.weeklyHours * 60));
                      if (!unitName) setUnitName(`Matriz ${s.name.split('/')[0].trim()}`);
                    }}
                    style={{
                      border: isSelected ? '2px solid var(--primary, #10b981)' : '1px solid var(--border, #e5e7eb)',
                      borderRadius: 8,
                      padding: '10px 8px',
                      background: isSelected ? 'rgba(16, 185, 129, 0.08)' : 'transparent',
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ fontSize: 20 }}>{s.icon}</span>
                    <strong style={{ display: 'block', fontSize: 13, marginTop: 4 }}>{s.name}</strong>
                    <small style={{ color: 'var(--muted-foreground, #6b7280)', fontSize: 11 }}>{s.peakHours.label}</small>
                  </button>
                );
              })}
            </div>

            <div style={{ borderTop: '1px solid var(--border, #e5e7eb)', paddingTop: 12 }}>
              <label className="auth-form-label">
                Horário de funcionamento
                <div style={{ display: 'flex', gap: 8 }}>
                  <input type="time" value={openingTime} onChange={(e) => setOpeningTime(e.target.value)} />
                  <span style={{ alignSelf: 'center' }}>às</span>
                  <input type="time" value={closingTime} onChange={(e) => setClosingTime(e.target.value)} />
                </div>
              </label>

              <label className="auth-form-label" style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10 }}>
                <input type="checkbox" checked={lunchClose} onChange={(e) => setLunchClose(e.target.checked)} />
                <span>Fecha no horário de almoço?</span>
              </label>

              <label className="auth-form-label" style={{ marginTop: 10 }}>
                🔥 Horário de maior fluxo / pico da empresa
                <input value={peakHours} onChange={(e) => setPeakHours(e.target.value)} placeholder="Ex: 11:30 às 14:30" />
              </label>
            </div>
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
            <p className="onboarding-desc">A referência atual é 42h por semana (8h24 por dia), com cinco dias de trabalho e dois de descanso. A empresa pode optar por 40h, preservando as condições contratuais.</p>
            <div className="flex flex-wrap gap-2"><button type="button" className="setup-skip" aria-pressed={weeklyMax === 2520} onClick={() => { setWeeklyMax(2520); setDailyMax(504); }}>42h · padrão</button><button type="button" className="setup-skip" aria-pressed={weeklyMax === 2400} onClick={() => { setWeeklyMax(2400); setDailyMax(480); }}>40h · opção da empresa</button></div>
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

