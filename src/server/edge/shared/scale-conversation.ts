// Only operational greetings; any substantive request proceeds through authorized handling.
export function isSimpleScaleGreeting(text: string): boolean {
  const plain = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/[!?.\s]+$/g, '');
  return /^(?:oi|ola|opa|bom dia|boa tarde|boa noite|tudo bem|(?:oi|ola|opa)[,! ]+tudo bem)$/.test(plain);
}
function safeLabel(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/[^\p{L}\p{N} .'-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0,max) : '';
}
export function scaleEmployeeIntroduction(employeeName: unknown, companyName: unknown, alreadyGreeted = false): string {
  const first = safeLabel(employeeName, 60).split(' ')[0];
  const company = safeLabel(companyName, 100);
  const hello = first ? 'Oi, ' + first + '! Tudo bem?' : 'Oi! Tudo bem?';
  if (alreadyGreeted) return hello + ' Como posso ajudar hoje? Posso consultar seus turnos ou ajudar você a pedir uma troca de folga.';
  return hello + ' Sou o assistente virtual da AtentAI' + (company ? ', que ajuda a equipe da ' + company : ', que ajuda a sua equipe') + '. Por aqui você pode conferir seus turnos e folgas (por exemplo: “Trabalho amanhã?”), confirmar a escala e solicitar trocas. O gestor aprova os ajustes. Como posso ajudar?';
}
