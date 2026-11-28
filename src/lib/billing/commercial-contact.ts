/**
 * Central de contato comercial para planos Enterprise e White Label.
 * Assim que o número comercial definitivo for informado, basta atualizar COMMERCIAL_PHONE_E164 abaixo.
 */
export const COMMERCIAL_PHONE_E164 = '5511999999999'; // Substituir pelo número comercial oficial quando fornecido
export const COMMERCIAL_PHONE_DISPLAY = 'Atendimento Comercial Direto';

export function getEnterpriseContactUrl(companyName?: string): string {
  const text = `Olá! Tenho interesse no *Plano Enterprise do Atentai* (múltiplas empresas / franquias / escritório de contabilidade)${
    companyName ? ` para ${companyName}` : ''
  }. Gostaria de falar com um consultor.`;
  return `https://wa.me/${COMMERCIAL_PHONE_E164}?text=${encodeURIComponent(text)}`;
}

export function getWhiteLabelContactUrl(companyName?: string): string {
  const text = `Olá! Tenho interesse no *Plano White Label do Atentai* (minha marca, meu logo e implantação dedicada)${
    companyName ? ` para ${companyName}` : ''
  }. Gostaria de saber como funciona a implantação.`;
  return `https://wa.me/${COMMERCIAL_PHONE_E164}?text=${encodeURIComponent(text)}`;
}
