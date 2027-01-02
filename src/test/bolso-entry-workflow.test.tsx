import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import BolsoModule from "@/legacy/BolsoModule";
const api = vi.hoisted(() => vi.fn());
vi.mock("@/legacy/lib/api", () => ({ apiFetch: api }));
vi.mock("@/legacy/WhatsAppConnectWizard", () => ({ default: () => null }));
vi.mock("@/legacy/BolsoSmartImport", () => ({ BolsoSmartImport: () => null }));
vi.mock("@/components/WhatsAppPhoneSimulator", () => ({ WhatsAppPhoneSimulator: () => null }));
afterEach(() => { cleanup(); api.mockReset(); });

describe("Bolso launch workflow from the transactions page", () => {
  it("loads existing accounts, creates a new account and category, then saves and filters a real form submission", async () => {
    let accounts = [{ id: "a1", name: "Conta existente" }];
    let categories = [{ id: "c1", name: "Mercado", kind: "expense" }];
    let entries: Record<string, unknown>[] = [];
    api.mockImplementation(async (path: string, opts?: { method?: string; body?: string }) => {
      const body = opts?.body ? JSON.parse(opts.body) : null;
      if (path === "/bolso/summary") return Response.json({ income_cents: 0, expense_cents: 0, balance_cents: 0 });
      if (path === "/wallet/accounts") {
        if (body) { const item = { id: "a2", name: body.name }; accounts = [...accounts, item]; return Response.json({ data: item }); }
        return Response.json({ data: accounts });
      }
      if (path === "/wallet/categories") {
        if (body) { const item = { id: "c2", name: body.name, kind: body.kind }; categories = [...categories, item]; return Response.json({ data: item }); }
        return Response.json({ data: categories });
      }
      if (path === "/wallet/entries") {
        if (body) { const item = { id: "e1", ...body }; entries = [...entries, item]; return Response.json({ data: item }); }
        return Response.json({ data: entries });
      }
      return Response.json({ data: [] });
    });
    render(<BolsoModule userId="test" initialSection="transactions" />);
    await screen.findByText("Nenhuma transação encontrada com esses filtros.");
    fireEvent.click(screen.getAllByRole("button", { name: "+ Novo lançamento" })[0]!);
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByRole("option", { name: "Conta existente" })).toBeInTheDocument();
    fireEvent.click(dialog.getByRole("button", { name: "Criar conta" }));
    fireEvent.change(dialog.getByLabelText("Nome da conta"), { target: { value: "Conta teste" } });
    fireEvent.click(dialog.getAllByRole("button", { name: "Criar conta" })[1]!);
    expect(await dialog.findByRole("option", { name: "Conta teste" })).toBeInTheDocument();
    fireEvent.change(dialog.getByLabelText("Tipo"), { target: { value: "income" } });
    expect(dialog.queryByRole("option", { name: "Mercado" })).toBeNull();
    fireEvent.click(dialog.getByRole("button", { name: "Criar categoria" }));
    fireEvent.change(dialog.getByLabelText("Nome da categoria"), { target: { value: "Receita teste" } });
    fireEvent.click(dialog.getAllByRole("button", { name: "Criar categoria" })[1]!);
    expect(await dialog.findByRole("option", { name: "Receita teste" })).toBeInTheDocument();
    fireEvent.change(dialog.getByLabelText("Valor (R$)"), { target: { value: "12,34" } });
    fireEvent.change(dialog.getByLabelText("Descrição"), { target: { value: "Lançamento teste" } });
    fireEvent.click(dialog.getByRole("button", { name: "Salvar lançamento" }));
    expect(await screen.findByText("Lançamento teste")).toBeVisible();
    expect(entries[0]).toMatchObject({ kind: "income", amount_cents: 1234, account_id: "a2", category_id: "c2" });
    fireEvent.change(screen.getByLabelText("Filtrar por tipo"), { target: { value: "expense" } });
    expect(screen.queryByText("Lançamento teste")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(screen.getByText("Lançamento teste")).toBeVisible();
  });
});
