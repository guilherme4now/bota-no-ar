import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import { startCheckinSchema } from './checkin';
export const loadCheckin=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).handler(async({context})=>{
 const {checkinState}=await import('./checkin.server');return checkinState(context.userId);
});
export const beginCheckin=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((input:unknown)=>startCheckinSchema.parse(input)).handler(async({context,data})=>{
 const {startCheckin}=await import('./checkin.server');return startCheckin(context.userId,data);
});
export const completeCheckin=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((input:unknown)=>z.object({id:z.string().uuid(),arrived:z.boolean()}).strict().parse(input)).handler(async({context,data})=>{
 const {finishCheckin}=await import('./checkin.server');return finishCheckin(context.userId,data.id,data.arrived);
});
