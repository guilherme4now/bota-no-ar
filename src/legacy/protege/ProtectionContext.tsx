import { createContext, useContext } from 'react';
import type { ProtectionData, ProtectionState } from '@/lib/protege/schema';
export type ProtectionSection='overview'|'central'|'diagnosis'|'assets'|'scams'|'emergency'|'recommendations'|'whatsapp'|'family'|'digital';
export interface ProtectionContextValue {data:ProtectionData; saving:boolean; save:(state:ProtectionState)=>Promise<void>; refresh:()=>Promise<void>; navigate:(section:ProtectionSection)=>void; notify:(message:string)=>void; simulate:(kind:ProtectionState['mockMessages'][number]['kind'],text:string)=>Promise<void>}
export const ProtectionContext=createContext<ProtectionContextValue|null>(null);
export function useProtection():ProtectionContextValue {const context=useContext(ProtectionContext);if(!context)throw new Error('Proteção indisponível.');return context;}
