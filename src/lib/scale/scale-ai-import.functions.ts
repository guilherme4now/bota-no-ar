import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export interface ExtractedCctRule {
  id: string;
  topic:
    | 'jornada'
    | 'intervalo'
    | 'domingos'
    | 'feriados'
    | 'adicionais'
    | 'folga_compensatoria'
    | 'piso_salarial'
    | 'reajuste'
    | 'outra';
  title: string;
  summary: string;
  clause: string;
  needsLegalReview: boolean;
  approved: boolean;
}

export interface ExtractedCctDocument {
  documentName: string;
  unionName: string;
  category: string;
  territory: string;
  validity: string;
  salaryFloor: string;
  rules: ExtractedCctRule[];
  legalNotice: string;
}

export interface ExtractedEmployeeRecord {
  display_name: string;
  job_title: string;
  sector: string;
  shift: string;
  phone: string;
  notes?: string;
}

const extractCctSchema = z
  .object({
    documentName: z.string().trim().min(1).max(160),
    textContent: z.string().max(120_000).optional().default(''),
    fileBase64: z.string().max(7_000_000).optional(),
    mimeType: z.string().max(100).optional(),
  })
  .refine((d) => d.textContent.trim().length >= 30 || Boolean(d.fileBase64), 'Envie um PDF ou texto da convenção.');

function heuristicExtractCct(documentName: string, text: string): ExtractedCctDocument {
  const findLine = (regex: RegExp, fallback = 'Não identificado no texto — validar manualmente') => {
    const match = text.match(regex);
    return match?.[0]?.trim().slice(0, 140) || fallback;
  };

  const rules: ExtractedCctRule[] = [];
  const clauseRegex = /(?:cl[aá]usula\s+\w+[^\n]*|par[aá]grafo\s+\w+[^\n]*)/gi;
  const clauses = text.match(clauseRegex) || [];

  const topicDefs: Array<{ topic: ExtractedCctRule['topic']; title: string; re: RegExp }> = [
    { topic: 'jornada', title: 'Jornada de trabalho', re: /jornada|44\s*h|40\s*h|8h48|carga hor[aá]ria/i },
    { topic: 'intervalo', title: 'Intervalos intrajornada / interjornada', re: /intervalo|refei[cç][aã]o|11\s*horas|descanso/i },
    { topic: 'domingos', title: 'Trabalho aos domingos', re: /domingo|rod[ií]zio|repouso semanal|dsr/i },
    { topic: 'feriados', title: 'Trabalho em feriados', re: /feriado|datas comemorativas/i },
    { topic: 'adicionais', title: 'Adicionais (hora extra / noturno)', re: /adicional|hora extra|noturn|50%|100%/i },
    { topic: 'folga_compensatoria', title: 'Folgas compensatórias / Banco de horas', re: /folga compensat[oó]ria|banco de horas|compensa[cç][aã]o/i },
    { topic: 'piso_salarial', title: 'Piso salarial e reajustes', re: /piso salarial|reajuste|sal[aá]rio normativo/i },
  ];

  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const def of topicDefs) {
    const idx = lines.findIndex((l) => def.re.test(l));
    if (idx !== -1) {
      const nearbyClause =
        lines
          .slice(Math.max(0, idx - 3), idx + 1)
          .reverse()
          .find((l) => /cl[aá]usula/i.test(l)) ||
        clauses[0] ||
        'Cláusula não numerada no trecho';
      rules.push({
        id: `rule-${def.topic}`,
        topic: def.topic,
        title: def.title,
        summary: lines[idx]!.slice(0, 220),
        clause: nearbyClause.slice(0, 90),
        needsLegalReview: true,
        approved: false,
      });
    }
  }

  return {
    documentName,
    unionName: findLine(/sindicato[^\n.;]{5,120}/i),
    category: findLine(/categoria[^\n.;]{4,100}/i),
    territory: findLine(/(?:abrang[eê]ncia|base territorial|munic[ií]pio)[^\n.;]{4,120}/i),
    validity: findLine(/(?:vig[eê]ncia|per[ií]odo)[^\n.;]{4,100}/i),
    salaryFloor: findLine(/(?:piso salarial|sal[aá]rio normativo)[^\n.;]{4,100}/i),
    rules,
    legalNotice:
      'Extração assistida. Nenhuma regra é aplicada automaticamente sem sua aprovação. Valide com seu jurídico ou contador antes de publicar escalas.',
  };
}

export const extractCctWithAI = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => extractCctSchema.parse(input))
  .handler(async ({ data }) => {
    const lovableKey = process.env['LOVABLE_API_KEY']?.trim();
    if (!lovableKey) {
      return {
        ok: true as const,
        aiPowered: false,
        result: heuristicExtractCct(data.documentName, data.textContent || ''),
      };
    }

    try {
      const prompt = `Você é um auditor trabalhista brasileiro. Analise EXCLUSIVAMENTE o documento abaixo (Convenção Coletiva / documento trabalhista) e extraia os dados reais em JSON válido.
REGRAS INEGOCIÁVEIS:
- NUNCA invente exigências legais ou valores que não estejam no documento. Se não constar, escreva "Não informado no documento".
- Para cada regra extraída, cite a cláusula exata de origem no campo "clause".
- Marque "needsLegalReview": true quando houver ambiguidade ou necessidade de validação jurídica/contábil.

Retorne SOMENTE JSON no formato:
{
  "unionName": "...",
  "category": "...",
  "territory": "...",
  "validity": "...",
  "salaryFloor": "...",
  "rules": [
    { "id": "1", "topic": "jornada|intervalo|domingos|feriados|adicionais|folga_compensatoria|piso_salarial|reajuste|outra", "title": "...", "summary": "...", "clause": "Cláusula X", "needsLegalReview": true }
  ]
}`;

      const userContent: unknown = data.fileBase64
        ? [
            { type: 'text', text: `${prompt}\n\nDOCUMENTO ANEXADO: ${data.documentName}` },
            {
              type: 'image_url',
              image_url: { url: `data:${data.mimeType || 'application/pdf'};base64,${data.fileBase64}` },
            },
          ]
        : `${prompt}\n\nDOCUMENTO (${data.documentName}):\n${data.textContent.slice(0, 35000)}`;

      const resp = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${lovableKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'google/gemini-2.5-flash',
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages: [{ role: 'user', content: userContent }],
        }),
        signal: AbortSignal.timeout(30000),
      });

      if (!resp.ok) {
        return {
          ok: true as const,
          aiPowered: false,
          result: heuristicExtractCct(data.documentName, data.textContent || ''),
        };
      }

      const json = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const raw = json.choices?.[0]?.message?.content?.trim() || '';
      const parsed = JSON.parse(raw) as Partial<ExtractedCctDocument>;

      const result: ExtractedCctDocument = {
        documentName: data.documentName,
        unionName: parsed.unionName || 'Não informado no documento',
        category: parsed.category || 'Não informado no documento',
        territory: parsed.territory || 'Não informado no documento',
        validity: parsed.validity || 'Não informado no documento',
        salaryFloor: parsed.salaryFloor || 'Não informado no documento',
        rules: (parsed.rules || []).map((r, idx) => ({
          id: r.id || `cct-${idx + 1}`,
          topic: r.topic || 'outra',
          title: r.title || 'Regra extraída',
          summary: r.summary || '',
          clause: r.clause || 'Sem número de cláusula',
          needsLegalReview: r.needsLegalReview !== false,
          approved: false,
        })),
        legalNotice:
          'Extraído com IA diretamente do documento enviado. Revise cláusula por cláusula e valide com jurídico/contabilidade antes de aprovar.',
      };

      return { ok: true as const, aiPowered: true, result };
    } catch {
      return {
        ok: true as const,
        aiPowered: false,
        result: heuristicExtractCct(data.documentName, data.textContent || ''),
      };
    }
  });

const extractEmployeesSchema = z.object({
  documentName: z.string().trim().min(1).max(160),
  fileBase64: z.string().min(20).max(7_000_000),
  mimeType: z.string().max(100).default('application/pdf'),
});

export const extractEmployeesFromPdfWithAI = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => extractEmployeesSchema.parse(input))
  .handler(async ({ data }) => {
    const lovableKey = process.env['LOVABLE_API_KEY']?.trim();
    if (!lovableKey) {
      return {
        ok: false as const,
        message: 'Leitura automática de PDF requer LOVABLE_API_KEY configurada no servidor. Para CSV/TXT use o importador direto.',
        employees: [] as ExtractedEmployeeRecord[],
      };
    }

    try {
      const prompt = `Extraia a lista de funcionários, cargos, setores/departamentos, turnos/jornadas e telefones (se houver) deste documento (escala antiga, espelho de ponto ou lista de equipe).
NUNCA invente funcionários. Retorne SOMENTE JSON no formato:
{
  "employees": [
    { "display_name": "Nome Completo", "job_title": "Cargo", "sector": "Setor", "shift": "5x2_8h24", "phone": "" }
  ]
}`;

      const resp = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${lovableKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'google/gemini-2.5-flash',
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: `${prompt}\n\nARQUIVO: ${data.documentName}` },
                {
                  type: 'image_url',
                  image_url: { url: `data:${data.mimeType};base64,${data.fileBase64}` },
                },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(30000),
      });

      if (!resp.ok) {
        return { ok: false as const, message: 'Não foi possível ler o PDF com IA agora.', employees: [] };
      }
      const json = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const parsed = JSON.parse(json.choices?.[0]?.message?.content || '{}') as {
        employees?: ExtractedEmployeeRecord[];
      };
      return { ok: true as const, employees: parsed.employees ?? [] };
    } catch {
      return { ok: false as const, message: 'Erro ao interpretar o PDF.', employees: [] };
    }
  });

const saveCctSchema = z.object({
  companyId: z.string().uuid(),
  documentName: z.string().trim().min(1).max(160),
  unionName: z.string().trim().min(1).max(160),
  category: z.string().max(160).optional().default(''),
  territory: z.string().max(160).optional().default(''),
  validity: z.string().max(160).optional().default(''),
  salaryFloor: z.string().max(160).optional().default(''),
  rules: z.array(
    z.object({
      id: z.string(),
      topic: z.string(),
      title: z.string(),
      summary: z.string(),
      clause: z.string(),
      needsLegalReview: z.boolean(),
      approved: z.boolean(),
    }),
  ),
});

export const saveApprovedCctRules = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => saveCctSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const userId = context.userId;

    // Verify user belongs to this company as manager/admin/owner
    const { data: membership } = await supabaseAdmin
      .from('company_members')
      .select('role')
      .eq('company_id', data.companyId)
      .eq('user_id', userId)
      .maybeSingle()
      .then((r) => r, () => ({ data: null }));

    const role = (membership as { role?: string } | null)?.role;
    if (!role || !['owner', 'admin', 'manager'].includes(role)) {
      return { ok: false as const, persistedToDb: false, message: 'Apenas gestores autorizados podem aprovar regras da CCT.' };
    }

    if (!data.rules.length || data.rules.some((rule) => !rule.approved)) {
      return { ok: false as const, persistedToDb: false, message: 'Selecione somente cláusulas conferidas para salvar.' };
    }

    const { error } = await supabaseAdmin
      .from('scale_cct_rules' as never)
      .insert({
        company_id: data.companyId,
        document_name: data.documentName,
        union_name: data.unionName,
        category: data.category,
        territory: data.territory,
        validity: data.validity,
        salary_floor: data.salaryFloor,
        rules: data.rules,
        approved_by: userId,
        approved_at: new Date().toISOString(),
      } as never)
      .then((r) => r, () => ({ error: new Error('table_missing') }));

    if (error) {
      return {
        ok: false as const,
        persistedToDb: false,
        message: 'Não foi possível salvar a convenção no banco. Nenhuma regra foi aplicada. Tente novamente ou contate o suporte.',
      };
    }

    return {
      ok: true as const,
      persistedToDb: true,
      message: `${data.rules.length} cláusula(s) salva(s) para consulta da empresa. Configure as regras aplicáveis à unidade no planejamento; nenhuma escala foi alterada.`,
    };
  });

const interpretSetupInputSchema = z.object({
  message: z.string().trim().min(2).max(2000),
  stage: z.enum(['segment', 'schedule', 'workload', 'period', 'team', 'done']).optional(),
  currentSegment: z.string().max(80).optional(),
  currentSectors: z.array(z.string().max(80)).max(50).optional(),
});

export interface AiSetupInterpretation {
  segmentId?: string | null;
  segmentCustom?: string | null;
  operatingDays?: number[] | null;
  openingTime?: string | null;
  closingTime?: string | null;
  lunchBreak?: { enabled: boolean; start?: string | null; end?: string | null } | null;
  weeklyHours?: number | null;
  dailyMinutes?: number | null;
  planningMode?: 'month' | 'week' | null;
  sectors?: string[] | null;
  closedSectorDays?: { sector: string; closedDays: number[] }[] | null;
  employees?: { name: string; sex?: 'F' | 'M' | null; sector?: string | null }[] | null;
  reply?: string | null;
}

export const interpretScaleSetupWithAI = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => interpretSetupInputSchema.parse(input))
  .handler(async ({ data }) => {
    const lovableKey = process.env['LOVABLE_API_KEY']?.trim();
    if (!lovableKey) {
      return { ok: true as const, aiPowered: false, extracted: null as AiSetupInterpretation | null };
    }

    try {
      const prompt = `Você é a Tina, especialista brasileira em Escala 5x2 do Atentai, atualizada com a EC 141/2026 (a partir de 16/12/2026: jornada máxima geral de 42h/sem · 8h24/dia em 5x2; em 16/12/2027: 40h/sem · 8h/dia; CLT Art. 386: mulheres têm folga de domingo 1×1 quinzenal).

Extraia APENAS o que o usuário informou na mensagem abaixo para preencher automaticamente a configuração da unidade.
Dias da semana: 0=Segunda, 1=Terça, 2=Quarta, 3=Quinta, 4=Sexta, 5=Sábado, 6=Domingo.
Segmentos válidos para segmentId: "padaria", "restaurante", "supermercado", "loja", "farmacia", "mecanica", "clinica", "salao", "geral".
Se o segmento não for um dos 8 primeiros (ex.: condomínio, academia, hotel, pet shop), use segmentId: "geral" e preencha segmentCustom com o nome informado.
Use null para qualquer campo que NÃO foi mencionado na mensagem.

Retorne SOMENTE JSON válido neste formato:
{
  "segmentId": "padaria|restaurante|supermercado|loja|farmacia|mecanica|clinica|salao|geral|null",
  "segmentCustom": "string ou null",
  "operatingDays": [0,1,2,3,4] ou null,
  "openingTime": "HH:MM ou null",
  "closingTime": "HH:MM ou null",
  "lunchBreak": { "enabled": true, "start": "12:00", "end": "13:00" } ou null,
  "weeklyHours": 42 ou 40 ou 44 ou 36 ou null,
  "dailyMinutes": 504 ou 480 ou 528 ou 432 ou null,
  "planningMode": "month|week|null",
  "sectors": ["Nome do setor"] ou null,
  "closedSectorDays": [{ "sector": "Sauna", "closedDays": [0, 4] }] ou null,
  "employees": [{ "name": "Maria", "sex": "F", "sector": "Caixa" }] ou null,
  "reply": "Resumo curto e amigável em português confirmando o que foi configurado e indicando o próximo passo."
}`;

      const contextText = [
        `Etapa atual do chat: ${data.stage || 'segment'}`,
        data.currentSegment ? `Segmento atual: ${data.currentSegment}` : '',
        data.currentSectors?.length ? `Setores atuais: ${data.currentSectors.join(', ')}` : '',
        `Mensagem do usuário: ${data.message}`,
      ]
        .filter(Boolean)
        .join('\n');

      const resp = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${lovableKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'google/gemini-2.5-flash',
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: prompt },
            { role: 'user', content: contextText },
          ],
        }),
      });

      if (!resp.ok) {
        return { ok: true as const, aiPowered: false, extracted: null as AiSetupInterpretation | null };
      }

      const payload = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const rawContent = payload.choices?.[0]?.message?.content?.trim();
      if (!rawContent) {
        return { ok: true as const, aiPowered: false, extracted: null as AiSetupInterpretation | null };
      }

      const parsed = JSON.parse(rawContent) as AiSetupInterpretation;
      return { ok: true as const, aiPowered: true, extracted: parsed };
    } catch {
      return { ok: true as const, aiPowered: false, extracted: null as AiSetupInterpretation | null };
    }
  });
