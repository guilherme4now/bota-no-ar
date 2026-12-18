export const SCALE_LEGAL_SOURCES = [
  { id: 'ec141', label: 'EC 141/2026 — Planalto', url: 'https://www.planalto.gov.br/ccivil_03/constituicao/emendas/emc/emc141.htm', terms: /jornada|trabalho/i },
  { id: 'mte', label: 'Jornada diária — Ministério do Trabalho', url: 'https://www.gov.br/trabalho-e-emprego/pt-br/acesso-a-informacao/perguntas-frequentes/escala-5x2/para-fechar-42-horas-em', terms: /jornada|42 horas/i },
  { id: 'stf', label: 'Transição e decisão provisória — STF', url: 'https://noticias.stf.jus.br/postsnoticias/stf-mantem-regra-de-transicao-para-implementacao-da-jornada-5x2/', terms: /jornada|transição|escala/i },
  { id: 'mediador', label: 'Convenções e acordos coletivos — Mediador', url: 'https://www.gov.br/pt-br/servicos/consultar-instrumento-coletivo-de-trabalho', terms: /coletivo|convenção/i },
] as const;

const MAX_BYTES = 1_500_000;
export type LegalSourceResult = { id: string; status: 'available' | 'unavailable'; fingerprint: string | null };

async function checkOne(source: typeof SCALE_LEGAL_SOURCES[number], request: typeof fetch): Promise<LegalSourceResult> {
  const failed: LegalSourceResult = { id: source.id, status: 'unavailable', fingerprint: null };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await request(source.url, { signal: controller.signal, redirect: 'error', headers: { Accept: 'text/html' } });
    if (!res.ok || !res.headers.get('content-type')?.includes('text/html') || !res.body) return failed;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let html = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) { await reader.cancel(); return failed; }
      html += decoder.decode(value, { stream: true });
    }
    html += decoder.decode();
    const content = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1]
      ?? html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1] ?? html;
    const visible = content.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[^]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (visible.length < 100 || !source.terms.test(visible)) return failed;
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(visible));
    const fingerprint = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    return { id: source.id, status: 'available', fingerprint };
  } catch { return failed; }
  finally { clearTimeout(timer); }
}

export async function checkScaleLegalSources(request: typeof fetch = fetch) {
  const sources = await Promise.all(SCALE_LEGAL_SOURCES.map((source) => checkOne(source, request)));
  return { checkedAt: new Date().toISOString(), sources };
}
