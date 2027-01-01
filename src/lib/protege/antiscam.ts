export type ScamAnalysis={level:'alto'|'medio'|'baixo';headline:string;signals:string[];nextStep:string};
const rules:[RegExp,string][]=[
 [/urgente|agora mesmo|imediat[oa]|bloquead[oa]|cancelad[oa]|última chance|expira hoje|24 horas/i,'Pressão de urgência ou ameaça de bloqueio.'],
 [/pix|transfer[eê]ncia|boleto|pagar agora|empresta|taxa de libera[cç][aã]o/i,'Referência a pagamento; confira o destinatário e a cobrança por canal oficial.'],
 [/c[oó]digo|sms|token|senha|cvv|cart[aã]o|digite o n[uú]mero/i,'Referência a credenciais ou códigos; nunca envie senhas ou códigos de autenticação.'],
 [/bit\.ly|tinyurl|t\.co\/|cutt\.ly|http:\/\/|clique aqui|acesse o link|resgate|pr[eê]mio|sorteio/i,'Link, prêmio ou convite a acessar uma página fora do canal habitual.'],
 [/troquei de n[uú]mero|n[uú]mero novo|manda no pix|sou seu filh[oa]/i,'Padrão associado à falsa identidade ou mudança de número.'],
 [/anydesk|teamviewer|acesso remoto|compartilh[ae].{0,20}tela|instale.{0,20}aplicativo/i,'Pedido de acesso remoto ou compartilhamento de tela.'],
 [/devolu[cç][aã]o.{0,25}pix|pix.{0,25}errad[oa]|falso suporte|falsa central/i,'Possível golpe de falsa central ou devolução de PIX.'],
 [/renda garantida|lucro garantido|sem risco|ganhe dinheiro f[aá]cil/i,'Promessa de ganhos sem risco ou garantidos.'],
];
/** Deterministic local analysis; never fetch URLs, store input, or infer legitimacy. */
export function analyzeSuspiciousText(raw:string):ScamAnalysis{
 const q=raw.slice(0,8000).normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069]/g,'');
 const signals=rules.filter(([pattern])=>pattern.test(q)).map(([,label])=>label);
 if(/https?:\/\/[^\s]+@|https?:\/\/xn--|https?:\/\/\d{1,3}(?:\.\d{1,3}){3}(?:[/:\s]|$)/i.test(q))
   signals.push('Endereço com formato incomum; não foi aberto nem verificado.');
 const nextStep='Não clique nem pague por impulso. Confirme pelo aplicativo ou telefone oficial que você já conhece. Se a pessoa se diz conhecida, ligue no número anterior.';
 return {level:signals.length>=2?'alto':signals.length?'medio':'baixo',headline:signals.length>=2?'Vários sinais de atenção':signals.length?'Sinal de atenção encontrado':'Nenhum sinal reconhecido — não confirma segurança',signals:signals.length?signals:['A análise por regras não confirma identidade, reputação do link ou presença de malware.'],nextStep};
}
export function scamReply(text:string):string{
 const result=analyzeSuspiciousText(text);
 return ['Tina Antigolpe · análise por sinais',result.headline,...result.signals.map(s=>'• '+s),result.nextStep,'Não é verificação de autenticidade. Não envie senhas, códigos ou documentos.'].join('\n');
}
