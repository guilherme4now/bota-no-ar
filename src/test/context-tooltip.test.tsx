import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ContextHelp, ContextTooltip } from "@/components/ui/context-tooltip";
import { TooltipProvider } from "@/components/ui/tooltip";

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Contextual help", () => {
  it("explains a focused control without changing its accessible name or action", async () => {
    const action = vi.fn();
    render(<TooltipProvider delayDuration={0}><ContextTooltip title="Escala 5x2" description="Planeje turnos e folgas.">
      <button onClick={action}>Escala 5x2</button>
    </ContextTooltip></TooltipProvider>);
    const trigger = screen.getByRole("button", { name: "Escala 5x2" });
    fireEvent.focus(trigger);
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent("Planeje turnos e folgas.");
    expect(trigger).toHaveAttribute("aria-describedby");
    fireEvent.keyDown(trigger, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
    fireEvent.click(trigger);
    expect(action).toHaveBeenCalledOnce();
  });

  it("leaves the original action intact when hover help is disabled", () => {
    const action = vi.fn();
    render(<ContextTooltip title="Escala" description="Planeje turnos." enabled={false}><button onClick={action}>Escala</button></ContextTooltip>);
    const trigger = screen.getByRole("button", { name: "Escala" });
    fireEvent.focus(trigger);
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.click(trigger);
    expect(action).toHaveBeenCalledOnce();
  });

  it("provides persistent touch and keyboard help without losing the trigger", () => {
    render(<ContextHelp label="Precisa de ajuda?" title="Conectar" description="Veja as soluções.">Gere outro código se expirar.</ContextHelp>);
    const trigger = screen.getByRole("button", { name: "Precisa de ajuda?" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("region", { name: "Conectar" })).toBeNull();
    fireEvent.click(trigger);
    expect(screen.getByRole("region", { name: "Conectar" })).toHaveTextContent("Gere outro código se expirar.");
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("region", { name: "Conectar" })).toBeNull();
  });
});
