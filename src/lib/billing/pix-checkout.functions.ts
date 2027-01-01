import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { intervalSchema, verifyCommercialSelection } from './commercial-catalog';

const pixCheckoutSchema = z.object({
  kind: z.enum(['token_pack', 'subscription']),
  itemId: z.string().min(1).max(40),
  couponCode: z.string().trim().max(40).optional(),
  origin: z.string().optional(),
  interval: intervalSchema.optional(),
  revision: z.number().int().nonnegative().optional(),
  expectedCents: z.number().int().min(100).max(100_000_000).optional(),
});

export const createAtentaiPixCheckout = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => pixCheckoutSchema.parse(input))
  .handler(async ({ data }) => {
    if (data.kind === 'subscription') {
      if(data.revision===undefined || data.expectedCents===undefined || !data.interval) return {ok:false as const,code:'offer_changed',message:'Confira o preço e o período atualizados antes de continuar.'};
      const {loadCommercialCatalog}=await import('./commercial-catalog.server');
      const {catalog,revision}=await loadCommercialCatalog();
      try {
        verifyCommercialSelection(catalog,revision,{planId:data.itemId,interval:data.interval,couponCode:data.couponCode,revision:data.revision,expectedCents:data.expectedCents},Date.now());
      } catch(e) {
        return {ok:false as const,code:'offer_changed',message:e instanceof Error?e.message:'Oferta inválida.'};
      }
      // PIX subscription activation does not yet have a reconciled paid order.
      return {ok:false as const,code:'subscription_not_ready',message:'Assinaturas em homologação. Nenhum PIX será gerado.'};
    }
    return {ok:false as const,code:'provider_migrated',message:'Novos pagamentos serão realizados diretamente pelo Mercado Pago. Consulte a tela de tokens.'};
  });
