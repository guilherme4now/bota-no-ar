// @ts-nocheck
import { z } from 'zod';

const bolsoActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('add_entry'),
    kind: z.enum(['expense', 'income']),
    amount_cents: z.number().int().positive().max(1_000_000_000),
    category_name: z.string().trim().max(80).optional().default(''),
    entry_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    description: z.string().trim().max(200).optional().default(''),
    recurrence: z.enum(['none', 'monthly', 'weekly']).optional().default('none'),
  }),
]);

const ACTION_TAG_RE = /\[\[BOLSO_ACTION:(\{[\s\S]*?\})\]\]/g;

export function stripBolsoActionTags(reply: string): { cleanReply: string; rawActions: string[] } {
  const rawActions: string[] = [];
  const cleanReply = reply.replace(ACTION_TAG_RE, (_m, jsonStr) => {
    rawActions.push(jsonStr);
    return '';
  }).trim();
  return { cleanReply, rawActions };
}

function formatBRL(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

async function executeBolsoAction(admin: any, userId: string, rawJson: string): Promise<string> {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawJson);
  } catch {
    return 'Não foi possível interpretar os dados do lançamento.';
  }

  const parsed = bolsoActionSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return 'Dados inválidos ou incompletos para registrar o lançamento.';
  }

  const act = parsed.data;
  const entryDate = act.entry_date || new Date().toISOString().slice(0, 10);

  const [{ data: accounts }, { data: categories }] = await Promise.all([
    admin.from('wallet_accounts').select('id').eq('user_id', userId).order('created_at', { ascending: true }).limit(1),
    admin.from('wallet_categories').select('id, name, kind').eq('user_id', userId),
  ]);

  let accountId = accounts?.[0]?.id ?? null;
  if (!accountId) {
    const { data: createdAcc } = await admin
      .from('wallet_accounts')
      .insert({ user_id: userId, name: 'Conta Principal', opening_balance_cents: 0 })
      .select('id')
      .maybeSingle();
    accountId = createdAcc?.id ?? null;
  }

  if (!accountId) {
    return 'Crie uma conta no Atentai no Bolso antes de registrar lançamentos.';
  }

  let categoryId: string | null = null;
  if (act.category_name && Array.isArray(categories)) {
    const target = act.category_name.toLocaleLowerCase('pt-BR');
    const match =
      categories.find((c: any) => c.kind === act.kind && c.name.trim().toLocaleLowerCase('pt-BR') === target) ||
      categories.find((c: any) => c.kind === act.kind && c.name.trim().toLocaleLowerCase('pt-BR').includes(target));
    categoryId = match?.id ?? null;
  }
  if (!categoryId && Array.isArray(categories)) {
    categoryId = categories.find((c: any) => c.kind === act.kind)?.id ?? categories[0]?.id ?? null;
  }

  const { error: insErr } = await admin.from('wallet_entries').insert({
    user_id: userId,
    account_id: accountId,
    category_id: categoryId,
    kind: act.kind,
    amount_cents: act.amount_cents,
    entry_date: entryDate,
    description: act.description || act.category_name || (act.kind === 'expense' ? 'Despesa via IA' : 'Receita via IA'),
    recurrence: act.recurrence,
  });

  if (insErr) {
    return 'Não foi possível salvar o lançamento no momento. Tente pelo painel.';
  }

  const label = act.kind === 'expense' ? 'Despesa' : 'Receita';
  return `${label} de ${formatBRL(act.amount_cents)} registrada em ${entryDate.split('-').reverse().join('/')}.`;
}

export async function processBolsoAgentActions(
  admin: any,
  userId: string | null,
  rawReply: string
): Promise<string> {
  const { cleanReply, rawActions } = stripBolsoActionTags(rawReply);
  if (rawActions.length === 0) return cleanReply;
  if (!userId) return cleanReply;

  const results: string[] = [];
  for (const raw of rawActions) {
    results.push(await executeBolsoAction(admin, userId, raw));
  }
  return `${cleanReply}\n\n${results.join('\n')}`.trim();
}
