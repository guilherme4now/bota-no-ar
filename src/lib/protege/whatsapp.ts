import type { ProtectionState } from './schema';
export type MockKind = ProtectionState['mockMessages'][number]['kind'];
// This adapter intentionally cannot send messages or verify a real phone. A live
// adapter must use official Business credentials and a durable signed receiver.
export function simulateMessage(state:ProtectionState,kind:MockKind,text:string):ProtectionState {
 if(!state.mockPhone||!state.consent||state.paused) throw new Error('Ative a conexão demonstrativa e o consentimento para simular.');
 const preference=kind==='diagnosis'?'diagnosis':kind==='reminder'?'reminders':'support';
 if(!state.preferences[preference]) throw new Error('Ative a preferência correspondente antes de simular.');
 return {...state,mockMessages:[{id:crypto.randomUUID(),kind,at:new Date().toISOString(),text,status:'simulated'},...state.mockMessages].slice(0,30)};
}
export function maskedPhone(phone:string):string {return `+55 (${phone.slice(2,4)}) 9****-${phone.slice(-4)}`;}
export function commandDestination(command:string):string {
 return ({'1':'Diagnóstico','2':'Recomendações','3':'Emergência','4':'Teste do Golpe','5':'Suporte','SAIR':'Opt-out'} as Record<string,string>)[command.trim().toUpperCase()]??'1. Diagnóstico\n2. Recomendações\n3. Emergência\n4. Teste do Golpe\n5. Suporte\nDigite SAIR para cancelar mensagens opcionais.';
}
