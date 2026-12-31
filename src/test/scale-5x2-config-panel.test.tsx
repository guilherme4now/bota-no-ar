import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import Scale5x2ConfigPanel from "../legacy/Scale5x2ConfigPanel";
import { createDefaultScale5x2Config } from "../lib/scale-5x2-rules";

describe("Scale5x2ConfigPanel", () => {
  it("exibe parâmetros centralizados, status de confirmação e memória de cálculo auditável sem presumir intervalo de 1h", () => {
    const onChange = vi.fn();
    render(<Scale5x2ConfigPanel value={createDefaultScale5x2Config()} onChange={onChange} />);

    expect(screen.getByText(/Parâmetros Centralizados da Escala 5x2/i)).toBeInTheDocument();
    expect(screen.getAllByText("Confirmado pela contadora").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Aguardando confirmação").length).toBeGreaterThan(0);

    // Intervalo da portaria inicia vazio (não presume 60 min)
    const breakInput = screen.getByLabelText(
      "Intervalo efetivo do turno da portaria em minutos",
    ) as HTMLInputElement;
    expect(breakInput.value).toBe("");
    expect(screen.getAllByText(/NÃO INFORMADO/i).length).toBeGreaterThan(0);

    // Informar 60 min dispara onChange com break_minutes = 60
    fireEvent.change(breakInput, { target: { value: "60" } });
    expect(onChange).toHaveBeenCalled();
    expect(onChange.mock.calls[0]![0].portaria_night_shift.break_minutes).toBe(60);
  });

  it("mostra diferença de +1h36min sobre 8h24 e pendência de tratamento quando intervalo de 60 min é informado no turno 18h–05h", () => {
    const cfg = createDefaultScale5x2Config();
    cfg.portaria_night_shift.break_minutes = 60;
    render(<Scale5x2ConfigPanel value={cfg} onChange={vi.fn()} />);

    expect(screen.getByText(/jornada líquida no relógio: 10h/i)).toBeInTheDocument();
    expect(screen.getByText(/\+1h36min/i)).toBeInTheDocument();
    expect(screen.getAllByText(/PENDENTE DE DEFINIÇÃO/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Pendências aguardando confirmação da contadora/i)).toBeInTheDocument();
  });
});


it('uma unidade nova não recebe regras da portaria nem troca contrato de 40h ao ativar os parâmetros',()=>{
 const onChange=vi.fn();
 render(<Scale5x2ConfigPanel value={undefined} onChange={onChange} weeklyMinutes={2400} dailyMinutes={480} />);
 expect(screen.queryByLabelText('Intervalo efetivo do turno da portaria em minutos')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Ativar parâmetros 5x2 nesta unidade'}));
 expect(onChange).toHaveBeenCalledWith(expect.objectContaining({portaria_enabled:false,journey:expect.objectContaining({weekly_reference_minutes:2400,daily_reference_minutes:480}),interjourney:expect.objectContaining({min_hours:11})}));
});
