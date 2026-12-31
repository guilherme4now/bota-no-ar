/**
 * Motor local (zero tokens) de interpretação em linguagem natural para a Tina (Escala 5x2).
 * Extrai segmento, dias/horários, almoço, dias fechados por setor, jornada (EC 141/2026),
 * período, equipe e regra de domingos (CLT Art. 386) e responde dúvidas trabalhistas comuns.
 */

import { BUSINESS_SEGMENTS, getSegmentPreset } from './scale-segments';
import { WEEK_DAYS } from './scale-setup';

export interface TinaExtraction {
  segmentId?: string | null;
  segmentCustom?: string | null;
  operatingDays?: number[] | null;
  openingTime?: string | null;
  closingTime?: string | null;
  lunchBreak?: { enabled: boolean; start: string; end: string } | null;
  weeklyHours?: number | null;
  dailyMinutes?: number | null;
  restMode?: 'fixed' | 'mixed' | 'suggest' | null;
  planningMode?: 'month' | 'week' | null;
  sectors?: string[] | null;
  closedSectorDays?: { sector: string; closedDays: number[] }[] | null;
  employees?: { name: string; sex?: 'F' | 'M' | null; sector?: string | null }[] | null;
  faqAnswer?: string | null;
  summaryItems: string[];
  clarification?: string;
}

const DAY_PATTERNS: { day: number; re: RegExp }[] = [
  { day: 0, re: /\b(?:seg(?:unda)?(?:-feira)?)\b/i },
  { day: 1, re: /\b(?:ter(?:[çc]a)?(?:-feira)?)\b/i },
  { day: 2, re: /\b(?:qua(?:rta)?(?:-feira)?)\b/i },
  { day: 3, re: /\b(?:qui(?:nta)?(?:-feira)?)\b/i },
  { day: 4, re: /\b(?:sex(?:ta)?(?:-feira)?)\b/i },
  { day: 5, re: /\b(?:s[áa]b(?:ado)?)\b/i },
  { day: 6, re: /\b(?:dom(?:ingo)?)\b/i },
];

const SEGMENT_KEYWORDS: { id: string; re: RegExp }[] = [
  { id: 'padaria', re: /\b(?:padaria|panificadora|confeitaria|p[ãa]o|p[ãa]es|doceria|cafeteria|bolo)\b/i },
  { id: 'restaurante', re: /\b(?:restaurante|bar|lanchonete|pizzaria|hamburgueria|churrascaria|gastronomia|bistr[ôo]|sorveteria|a[çc]a[íi]|sushi|cozinha industrial)\b/i },
  { id: 'supermercado', re: /\b(?:supermercado|mercadinho|mercado|mercearia|hortifr[úu]ti|a[çc]ougue|atacarejo|emp[óo]rio)\b/i },
  { id: 'loja', re: /\b(?:loja|com[ée]rcio|varejo|boutique|roupas?|cal[çc]ados?|[óo]tica|papelaria|livraria|shopping)\b/i },
  { id: 'farmacia', re: /\b(?:farm[áa]cia|drogaria|manipula[çc][ãa]o)\b/i },
  { id: 'mecanica', re: /\b(?:oficina|mec[âa]nica|auto\s*center|autocenter|borracharia|funilaria|lava[- ]?jato)\b/i },
  { id: 'clinica', re: /\b(?:cl[íi]nica|consult[óo]rio|odonto(?:logia)?|dentista|m[ée]dic[oa]|fisioterapia|laborat[óo]rio|veterin[áa]ria)\b/i },
  { id: 'salao', re: /\b(?:sal[ãa]o|barbearia|est[ée]tica|manicure|cabeleireir[oa]|esmalteria)\b/i },
];

const CUSTOM_SEGMENT_PATTERNS: RegExp[] = [
  /\b(?:sou|temos|tenho|somos|[ée]|empresa\s+de|neg[óo]cio\s+de)\s+(?:um|uma|o|a)?\s*(condom[íi]nio|academia|hotel|pousada|clube|pet\s*shop|transportadora|log[íi]stica|escola|creche|escrit[óo]rio|ind[úu]stria|f[áa]brica|posto\s+de\s+combust[íi]vel|posto|estacionamento|lavanderia|padaria|restaurante|portaria|seguran[çc]a|limpeza|sa[úu]de|hospital|call\s*center)/i,
  /\b(condom[íi]nio|academia|hotel|pousada|clube|pet\s*shop|transportadora|log[íi]stica|escola|creche|escrit[óo]rio|posto\s+de\s+combust[íi]vel|lavanderia)\b/i,
];

function capitalize(str: string): string {
  const s = str.trim();
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function normalizeTime(hh: number, mm: number): string | null {
  if (hh === 24 && mm === 0) return '23:59';
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function extractDaysFromClause(clause: string): number[] {
  const found: number[] = [];
  for (const p of DAY_PATTERNS) {
    if (p.re.test(clause)) found.push(p.day);
  }
  return Array.from(new Set(found)).sort((a, b) => a - b);
}

/** Responde dúvidas frequentes sobre a nova regra 5x2 (EC 141/2026) sem gastar tokens. */
export function matchTinaFaq(text: string): string | null {
  const q = text.toLowerCase();
  const isQuestion =
    q.includes('?') ||
    /\b(?:como funciona|qual a regra|o que mudou|o que muda|quantos domingos|preciso|posso|duvida|d[úu]vida|me explica|explica|lei|esocial|e-social|art\.?\s*386|stf)\b/i.test(q);
  if (!isQuestion) return null;

  if (/\b(?:esocial|e-social|contadora|contador|15\/01|janeiro|s-2206)\b/i.test(q)) {
    return 'Sobre o eSocial: pela regulamentação da EC 141/2026, as mudanças de jornada (6x1/44h → 5x2 de 42h) devem ser informadas no eSocial (evento S-2206) até 15/01/2027. Assim que gerar sua escala aqui, você já pode clicar em "Exportar p/ Contadora (eSocial · 15/01)" para baixar o arquivo pronto!';
  }
  if (/\b(?:mulher|mulheres|feminino|domingo|domingos|386|quinzenal)\b/i.test(q)) {
    return 'Sobre domingos para mulheres (CLT Art. 386): funcionárias mulheres têm direito a folga no domingo a cada 15 dias (revezamento 1×1 — na prática, 2 domingos de folga no mês). Aqui no Atentai essa regra já bloqueia automaticamente 2 domingos seguidos assim que você marcar a colaboradora como Feminino!';
  }
  if (/\b(?:42h|42\s*horas|8h24|16\/12|16 de dezembro|ec\s*141|lei nova|regra nova|sal[áa]rio|hora extra)\b/i.test(q)) {
    return 'Sobre a nova regra de 16/12/2026 (EC 141/2026 e medidas cautelares do STF): acaba a escala 6x1 geral e entra a 5x2 de 42h/semana (8h24/dia sem hora extra pelos 24 min além da 8ª hora na ausência de CCT), mantendo 100% dos salários e pisos. Em 16/12/2027 passa para 40h/semana (8h/dia).';
  }
  if (/\b(?:intervalo|almo[çc]o|intrajornada|descanso|11h|interjornada)\b/i.test(q)) {
    return 'Sobre intervalos e descanso (CLT): jornadas acima de 6h exigem mínimo de 1h de intervalo (almoço), e entre o fim de um turno e o início do próximo é obrigatório respeitar no mínimo 11h de descanso (35h somando o DSR na folga). O nosso gerador já valida tudo isso automaticamente!';
  }
  return null;
}

/**
 * Interpreta uma mensagem em linguagem natural (português do Brasil) e extrai
 * todos os dados de configuração presentes na frase, sem chamar API externa.
 */
export function isExplicit40HourChoice(raw: string): boolean {
  const q = raw.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (/[?]/.test(q) || /\b(?:nao|sem|evitar|em vez|antes|antigo|historico|ou|duvida)\b/.test(q)) return false;
  return /^40\s*(?:h(?:oras)?(?:\s*\/\s*sem(?:ana)?)?|horas(?:\s+semanais)?)?\s*[.!]?$/.test(q)
    || /\b(?:quero|escolho|opto por|adotar|adote|usar|use|definir|defina|jornada(?: de)?|alterar para|mudar para|confirmo)\s+(?:a jornada de\s+)?40\s*(?:h|horas)\b/.test(q);
}

export function interpretTinaMessage(
  rawText: string,
  stage: 'segment' | 'schedule' | 'workload' | 'period' | 'team' | 'done',
  existingSectors: string[] = [],
): TinaExtraction {
  const text = rawText.trim();
  const q = text.toLowerCase();
  const summaryItems: string[] = [];

  // 1. Verifica se é uma dúvida pura (sem dados de configuração)
  const faqAnswer = matchTinaFaq(text);

  // 2. Segmento
  let segmentId: string | null = null;
  let segmentCustom: string | null = null;

  for (const seg of Object.values(BUSINESS_SEGMENTS)) {
    if (seg.id === 'geral') continue;
    const baseName = (seg.name.toLowerCase().split('/')[0] ?? seg.name).trim();
    if (q.includes(seg.id) || q.includes(baseName)) {
      segmentId = seg.id;
      break;
    }
  }
  if (!segmentId) {
    for (const kw of SEGMENT_KEYWORDS) {
      if (kw.re.test(text)) {
        segmentId = kw.id;
        break;
      }
    }
  }
  if (!segmentId) {
    for (const re of CUSTOM_SEGMENT_PATTERNS) {
      const m = text.match(re);
      if (m?.[1]) {
        segmentId = 'geral';
        segmentCustom = capitalize(m[1]);
        break;
      }
    }
  }
  // Mentioning the existing sector/segment in later messages must not reset the setup.
  if(stage !== 'segment' && !/\b(?:mudar|alterar|trocar|segmento\s*[:=-]|meu neg[oó]cio [ée])\b/i.test(q)){segmentId=null;segmentCustom=null;}
  if (segmentId) {
    summaryItems.push(`Segmento: ${segmentCustom || getSegmentPreset(segmentId).name}`);
  }

  // 3. Dias fechados por setor (ex.: "sauna fecha segunda e sexta", "piscina não abre segunda")
  const closedSectorDays: { sector: string; closedDays: number[] }[] = [];
  const sectorClosedRegex =
    /\b(?:o\s+setor\s+|setor\s+|a\s+|o\s+)?([a-zà-ú]{3,28})\s+(?:fecha|n[ãa]o\s+(?:abre|funciona))\s+(?:na\s+|nas\s+|no\s+|nos\s+|em\s+|aos\s+|às\s+)?([^.,;\n]+)/gi;
  for (const match of text.matchAll(sectorClosedRegex)) {
    const rawSector = (match[1] || '').trim();
    const restClause = (match[2] || '').trim();
    const lowerSec = rawSector.toLowerCase();
    // Ignora palavras que representam a empresa inteira, não um setor específico
    if (['loja', 'empresa', 'unidade', 'gente', 'nós', 'nos', 'aqui', 'ela', 'ele', 'local', 'estabelecimento'].includes(lowerSec)) {
      continue;
    }
    const cDays = extractDaysFromClause(restClause);
    if (cDays.length > 0) {
      const matchedExisting = existingSectors.find((s) => s.toLowerCase() === lowerSec);
      const sectorName = matchedExisting || capitalize(rawSector);
      closedSectorDays.push({ sector: sectorName, closedDays: cDays });
      summaryItems.push(
        `Setor ${sectorName}: fechado em ${cDays.map((d) => WEEK_DAYS[d]?.slice(0, 3) ?? '').join(' e ')}`,
      );
    }
  }

  // 4. Setores explícitos (ex.: "setores: cozinha, caixa e balcão")
  let sectors: string[] | null = null;
  const sectorsMatch = text.match(/\bsetores?\s*[:\-]\s*([^.;\n]+)/i);
  if (sectorsMatch?.[1]) {
    const parsedSectors = sectorsMatch[1]
      .split(/[,/]|\s+e\s+/i)
      .map((s) => capitalize(s.trim()))
      .filter((s) => s.length >= 2 && s.length <= 40);
    if (parsedSectors.length > 0) {
      sectors = Array.from(new Set(parsedSectors));
      summaryItems.push(`Setores: ${sectors.join(', ')}`);
    }
  }

  // 5. Dias de funcionamento da unidade
  let operatingDays: number[] | null = null;
  if (/\b(?:todos\s+os\s+dias|7\s*dias|seg(?:unda)?\s*(?:a|at[ée]|-)\s*dom(?:ingo)?)\b/i.test(q)) {
    operatingDays = [0, 1, 2, 3, 4, 5, 6];
  } else if (/\b(?:ter[çc]a\s*(?:a|at[ée]|-)\s*dom(?:ingo)?|ter\s*(?:a|-)\s*dom)\b/i.test(q)) {
    operatingDays = [1, 2, 3, 4, 5, 6];
  } else if (/\b(?:quarta\s*(?:a|at[ée]|-)\s*dom(?:ingo)?|qua\s*(?:a|-)\s*dom)\b/i.test(q)) {
    operatingDays = [2, 3, 4, 5, 6];
  } else if (/\b(?:seg(?:unda)?\s*(?:a|at[ée]|-)\s*s[áa]b(?:ado)?|6\s*dias)\b/i.test(q)) {
    operatingDays = [0, 1, 2, 3, 4, 5];
  } else if (/\b(?:ter[çc]a\s*(?:a|at[ée]|-)\s*s[áa]b(?:ado)?|ter\s*(?:a|-)\s*s[áa]b)\b/i.test(q)) {
    operatingDays = [1, 2, 3, 4, 5];
  } else if (/\b(?:seg(?:unda)?\s*(?:a|at[ée]|-)\s*sex(?:ta)?|dias\s+[úu]teis|5\s*dias)\b/i.test(q)) {
    operatingDays = [0, 1, 2, 3, 4];
  }

  // Exclusões globais da unidade ("exceto domingo", "não abre domingo", "fecha segunda")
  const globalClosedMatch = text.match(/\b(?:exceto|menos|(?:a\s+empresa|a\s+loja|a\s+unidade|n[ãa]o)\s+(?:abre|funciona))\s+(?:na\s+|nas\s+|no\s+|nos\s+|aos\s+)?([^.,;\n]+)/i);
  if (globalClosedMatch?.[1] && operatingDays) {
    const excluded = extractDaysFromClause(globalClosedMatch[1]);
    if (excluded.length > 0) {
      operatingDays = operatingDays.filter((d) => !excluded.includes(d));
    }
  }

  // 6. Intervalo de almoço (extrai antes para não confundir com horário de abertura/fechamento)
  let lunchBreak: { enabled: boolean; start: string; end: string } | null = null;
  const lunchRegex = /\b(?:almo[çc]o|fecha\s+(?:para|pro|no)\s+almo[çc]o)[^0-9]{0,18}(\d{1,2})(?:[:h](\d{2}))?\s*(?:h\b)?\s*(?:[àa]s?|at[ée]|-|e)\s*(\d{1,2})(?:[:h](\d{2}))?\s*(?:h\b)?/i;
  const lunchMatch = text.match(lunchRegex);
  if (lunchMatch) {
    const ls = normalizeTime(Number(lunchMatch[1]), lunchMatch[2] ? Number(lunchMatch[2]) : 0);
    const le = normalizeTime(Number(lunchMatch[3]), lunchMatch[4] ? Number(lunchMatch[4]) : 0);
    if (ls && le) {
      lunchBreak = { enabled: true, start: ls, end: le };
      summaryItems.push(`Intervalo de almoço: ${ls}–${le}`);
    }
  }

  // 7. Horário de abertura e fechamento
  let openingTime: string | null = null;
  let closingTime: string | null = null;
  if (/\b(?:24\s*h|24\s*horas|o\s+dia\s+todo)\b/i.test(q)) {
    openingTime = '00:00';
    closingTime = '23:59';
  } else {
    const textWithoutLunch = lunchMatch ? text.replace(lunchMatch[0], ' ') : text;
    const rangeRegex = /\b(?:das?\s+)?(\d{1,2})(?:[:h](\d{2}))?\s*(?:h\b)?\s*(?:[àa]s?|at[ée]|-)\s*(\d{1,2})(?:[:h](\d{2}))?\s*(?:h\b)?/i;
    const ranges = [...textWithoutLunch.matchAll(new RegExp(rangeRegex.source, 'gi'))].filter(m=>normalizeTime(Number(m[1]),m[2]?Number(m[2]):0)&&normalizeTime(Number(m[3]),m[4]?Number(m[4]):0));
    if (ranges.length > 1 && /\bintervalo\s+(?:de|das?|entre)\s+\d{1,2}(?=[:h\s])/i.test(textWithoutLunch)) {
      return { summaryItems: [], clarification: 'O intervalo informado é um fechamento da unidade inteira ou somente a pausa de refeição dos colaboradores? Se a unidade fechar, diga “fecha para almoço das 12h às 13h”. Se continuar aberta, informe a abertura e o fechamento e configure as pausas dos colaboradores em Turnos. Não alterei seus dados.' };
    }
    if(ranges.length>1) return { summaryItems:[], clarification: 'Entendi que existem dois ou mais horários. Para não confundir o funcionamento do estabelecimento com os turnos dos funcionários, me diga primeiro o horário de abertura e fechamento do estabelecimento (ex.: funciona das 12h às 02h). Depois, em Turnos, confirme horário, intervalo, setor e equipe de cada turno. Não alterei seus dados.' };
    const rangeMatch = ranges[0];
    if (rangeMatch) {
      const open = normalizeTime(Number(rangeMatch[1]), rangeMatch[2] ? Number(rangeMatch[2]) : 0);
      const close = normalizeTime(Number(rangeMatch[3]), rangeMatch[4] ? Number(rangeMatch[4]) : 0);
      if (open && close) {
        openingTime = open;
        closingTime = close;
      }
    }
  }
  if (operatingDays || (openingTime && closingTime)) {
    const daysLabel = operatingDays ? operatingDays.map((d) => WEEK_DAYS[d]?.slice(0, 3) ?? '').join(', ') : '';
    const hoursLabel = openingTime && closingTime ? `${openingTime}–${closingTime}` : '';
    summaryItems.push(`Funcionamento: ${[daysLabel, hoursLabel].filter(Boolean).join(' · ')}`);
  }

  // 8. Jornada (EC 141/2026)
  let weeklyHours: number | null = null;
  let dailyMinutes: number | null = null;
  let restMode: 'fixed' | 'mixed' | 'suggest' | null = null;
  if (/\bfolgas?\s+fixas?\b/i.test(q)) restMode = 'fixed';
  else if (/\bfolgas?\s+mistas?\b/i.test(q)) restMode = 'mixed';

  if (/\b(?:42\s*h|42\s*horas|8h24|nova\s+regra|regra\s+nova|lei\s+nova|ec\s*141)\b/i.test(q)) {
    weeklyHours = 42;
    dailyMinutes = 504;
  } else if (/\b(?:40\s*h|40\s*horas)\b/i.test(q)) {
    if (!isExplicit40HourChoice(text)) return { summaryItems: [], clarification: '40h é uma opção da empresa. Deseja realmente selecionar 40h ou manter a referência atual de 42h? Não alterei sua jornada.' };
    weeklyHours = 40;
    dailyMinutes = 480;
  } else if (/\b(?:36\s*h|36\s*horas|7h12)\b/i.test(q)) {
    weeklyHours = 36;
    dailyMinutes = 432;
  } else if (/\b(?:44\s*h|44\s*horas|8h48)\b/i.test(q)) {
    weeklyHours = 44;
    dailyMinutes = /\b(?:compens|9\s*h)\b/i.test(q) ? 540 : 528;
  }
  if (weeklyHours) {
    summaryItems.push(`Jornada 5x2: ${weeklyHours}h/sem (${Math.floor((dailyMinutes || 504) / 60)}h${String((dailyMinutes || 504) % 60).padStart(2, '0')}/dia)`);
  }

  // 9. Período
  let planningMode: 'month' | 'week' | null = null;
  if (/\b(?:m[êe]s\s+inteiro|mensal|todo\s+o\s+m[êe]s)\b/i.test(q)) planningMode = 'month';
  else if (/\b(?:semana\s+a\s+semana|semanal|por\s+semana)\b/i.test(q)) planningMode = 'week';
  if (planningMode) {
    summaryItems.push(`Planejamento: ${planningMode === 'month' ? 'Mês inteiro' : 'Semanal'}`);
  }

  // 10. Equipe (com sexo explícito para CLT Art. 386)
  let employees: { name: string; sex?: 'F' | 'M' | null; sector?: string | null }[] | null = null;
  const teamClauseMatch = text.match(/\b(?:equipe|funcion[áa]ri[oa]s?|colaborador(?:es|as)?|time)\s*[:\-]\s*([^\n.]+)/i);
  const rawTeamText = teamClauseMatch?.[1] ?? (stage === 'team' && !faqAnswer ? text : null);

  if (rawTeamText) {
    const chunks = rawTeamText
      .split(/[,;\n]+|\s+e\s+/i)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    const parsedEmps: { name: string; sex?: 'F' | 'M' | null; sector?: string | null }[] = [];
    for (const chunk of chunks) {
      let sex: 'F' | 'M' | null = null;
      if (/\(\s*(?:f|mulher|feminino|fem)\s*\)|\b(?:mulher|feminino|funcion[áa]ria)\b/i.test(chunk)) {
        sex = 'F';
      } else if (/\(\s*(?:m|homem|masculino|masc)\s*\)|\b(?:homem|masculino)\b/i.test(chunk)) {
        sex = 'M';
      }
      const cleanName = chunk
        .replace(/\([^)]*\)/g, '')
        .replace(/\b(?:mulher|homem|feminino|masculino|funcion[áa]ri[oa])\b/gi, '')
        .replace(/^[\-\s:]+|[\-\s:]+$/g, '')
        .trim();
      if (cleanName.length >= 2 && cleanName.length <= 60 && !/^\d+$/.test(cleanName)) {
        parsedEmps.push({ name: capitalize(cleanName), sex, sector: null });
      }
    }
    if (parsedEmps.length > 0) {
      employees = parsedEmps;
      const womenCount = parsedEmps.filter((e) => e.sex === 'F').length;
      summaryItems.push(
        `Equipe: ${parsedEmps.map((e) => e.name).join(', ')}${womenCount > 0 ? ` (${womenCount} com domingo 1×1 · CLT Art. 386)` : ''}`,
      );
    }
  }

  return {
    segmentId,
    segmentCustom,
    operatingDays,
    openingTime,
    closingTime,
    lunchBreak,
    weeklyHours,
    dailyMinutes,
    restMode,
    planningMode,
    sectors,
    closedSectorDays: closedSectorDays.length > 0 ? closedSectorDays : null,
    employees,
    faqAnswer,
    summaryItems,
  };
}

