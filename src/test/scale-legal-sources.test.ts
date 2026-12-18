// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { checkScaleLegalSources, SCALE_LEGAL_SOURCES } from '@/lib/scale/scale-legal-sources';

describe('consulta de fontes legais', () => {
  const body = '<main>' + 'Jornada de trabalho e convenção coletiva. '.repeat(10) + '</main>';
  it('consulta somente URLs oficiais e retorna impressão digital, não o HTML', async () => {
    const request = vi.fn(async () => new Response(body, { headers: { 'content-type': 'text/html' } }));
    const report = await checkScaleLegalSources(request as unknown as typeof fetch);
    expect(request.mock.calls.map((call) => (call as unknown[])[0])).toEqual(SCALE_LEGAL_SOURCES.map((s) => s.url));
    expect(report.sources.every((s) => s.status === 'available' && s.fingerprint?.length === 64)).toBe(true);
    expect(JSON.stringify(report)).not.toContain(body);
  });
  it('não confirma páginas indisponíveis ou conteúdo inesperado', async () => {
    const request = vi.fn(async () => new Response('erro', { status: 503 }));
    const report = await checkScaleLegalSources(request as unknown as typeof fetch);
    expect(report.sources.every((s) => s.status === 'unavailable' && s.fingerprint === null)).toBe(true);
  });
  it('rejeita respostas grandes demais', async () => {
    const request = vi.fn(async () => new Response('jornada '.repeat(200000), { headers: { 'content-type': 'text/html' } }));
    const report = await checkScaleLegalSources(request as unknown as typeof fetch);
    expect(report.sources.every((s) => s.status === 'unavailable')).toBe(true);
  });
});
