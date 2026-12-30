import { beforeEach, describe, expect, it } from 'vitest';
import { loadOnboardingProgress, saveOnboardingProgress, readLatestScaleOnboardingSeed, ONBOARDING_MODULES } from '@/lib/onboarding/onboarding-modules';
import { interpretTinaMessage, isExplicit40HourChoice } from '@/lib/scale-tina-nlu';

describe('Jornada 42h padrão e 40h por escolha explícita', () => {
  beforeEach(() => localStorage.clear());
  it('recomenda 42h e não oferece 44h como nova referência', () => {
    expect(ONBOARDING_MODULES.scale.essentialOptions.map(o => o.value)).toEqual(['5x2_8h24','5x2_8h']);
    expect(loadOnboardingProgress('u','scale',{companyId:'a'}).answers.essentialChoice).toBe('5x2_8h24');
  });
  it('não importa a jornada de outro usuário, empresa ou cadastro antigo', () => {
    const progress = loadOnboardingProgress('u','scale',{companyId:'a'});
    progress.completed = true;
    progress.answers.essentialChoice = '5x2_8h';
    progress.answers.essentialChoiceExplicit = true;
    saveOnboardingProgress('u',progress,'a');
    saveOnboardingProgress('u',progress);
    expect(readLatestScaleOnboardingSeed('a','u')?.weeklyMinutes).toBe(2400);
    expect(readLatestScaleOnboardingSeed('b','u')).toBeNull();
    expect(readLatestScaleOnboardingSeed('a','other')).toBeNull();
    expect(readLatestScaleOnboardingSeed()).toBeNull();
  });
  it('não reaproveita 40h implícitas', () => {
    const progress = loadOnboardingProgress('u','scale',{companyId:'a'});
    progress.completed = true;
    progress.answers.essentialChoice = '5x2_8h';
    saveOnboardingProgress('u',progress,'a');
    expect(readLatestScaleOnboardingSeed('a','u')?.weeklyMinutes).toBe(2520);
    expect(loadOnboardingProgress('u','scale',{companyId:'a'}).answers.essentialChoice).toBe('5x2_8h24');
  });
  it.each(['não quero 40h', '40h pode?', 'antes era 40 horas', '40h ou 42h?'])('não trata %s como escolha afirmativa', message => {
    expect(isExplicit40HourChoice(message)).toBe(false);
    expect(interpretTinaMessage(message,'workload').weeklyHours).not.toBe(40);
  });
  it('aceita escolha afirmativa de 40h', () => {
    expect(interpretTinaMessage('quero 40h','workload').weeklyHours).toBe(40);
    expect(interpretTinaMessage('40 horas','workload').dailyMinutes).toBe(480);
  });
});
