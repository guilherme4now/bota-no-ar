export interface Snapshot {
  scope: string;
  message: string;
  metrics: [string, string][];
}
const brl = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export function walletSnapshot(income: number, expense: number): Snapshot {
  return {
    scope: "Bolso · mês atual",
    message:
      income === 0 && expense === 0
        ? "Ainda não há movimentações neste mês. Comece registrando uma entrada ou despesa."
        : expense > income
          ? "As saídas do mês superaram as entradas. Revise seus gastos antes de assumir novos compromissos."
          : "As entradas cobrem as saídas registradas neste mês. Confira as categorias e mantenha seus registros atualizados.",
    metrics: [
      ["Entradas", brl(income)],
      ["Saídas", brl(expense)],
      ["Resultado do mês", brl(income - expense)],
    ],
  };
}
export function scaleSnapshot(employees: number, shifts: number, pending: number): Snapshot {
  return {
    scope: "Escala · organização atual · próximos 7 dias",
    message:
      pending > 0
        ? `Há ${pending} pedido(s) aguardando uma decisão. Revise as solicitações antes de ajustar a escala.`
        : shifts === 0
          ? "Não há turnos publicados nos próximos 7 dias. Confira o planejamento; rascunhos não entram neste resumo."
          : "Confira os próximos turnos publicados e mantenha o cadastro da equipe atualizado. Este resumo não valida conflitos de jornada.",
    metrics: [
      ["Equipe ativa", String(employees)],
      ["Turnos publicados", String(shifts)],
      ["Pedidos pendentes", String(pending)],
    ],
  };
}
