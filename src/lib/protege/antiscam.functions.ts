import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
export const loadScamChannel=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).handler(async({context})=>{
 const {scamChannelStatus}=await import('./antiscam-whatsapp.server');return scamChannelStatus(context.userId);
});
export const setScamConsent=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((input:unknown)=>z.object({enabled:z.boolean()}).strict().parse(input)).handler(async({context,data})=>{
 const {updateScamConsent}=await import('./antiscam-whatsapp.server');return updateScamConsent(context.userId,data.enabled);
});

export const setRegistrationConsent=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((input:unknown)=>z.object({enabled:z.boolean()}).strict().parse(input)).handler(async({context,data})=>{
 const {updateRegistrationConsent}=await import('./antiscam-whatsapp.server');return updateRegistrationConsent(context.userId,data.enabled);
});
