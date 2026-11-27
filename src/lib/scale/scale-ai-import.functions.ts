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

const extractCctSchema = z.object({
  documentName: z.string().trim().min(1).max(160),
  textContent: z.string().trim().min(30).max(120_000),
});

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
    const lovableKey = process.env.LOVABLE_API_KEY?.trim();
    if (!lovableKey) {
      return { ok: true as const, aiPowered: false, result: heuristicExtractCct(data.documentName, data.textContent) };
    }

    try {
      const prompt = `Você é um auditor trabalhista brasileiro. Analise EXCLUSIVAMENTE o texto abaixo da Convenção Coletiva / documento trabalhista e extraia os dados reais em JSON válido.
REGRAS INEGOCIÁVEIS:
- NUNCA invente exigências legais ou valores que não estejam no texto. Se não constar, escreva "Não informado no documento".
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
}

DOCUMENTO (${data.documentName}):
${data.textContent.slice(0, 35000)}`;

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
          messages: [{ role: 'user', content: prompt }],
        }),
        signal: AbortSignal.timeout(25000),
      });

      if (!resp.ok) {
        return { ok: true as const, aiPowered: false, result: heuristicExtractCct(data.documentName, data.textContent) };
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
      return { ok: true as const, aiPowered: false, result: heuristicExtractCct(data.documentName, data.textContent) };
    }
  });
