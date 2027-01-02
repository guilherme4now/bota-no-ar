import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import BolsoModule from "@/legacy/BolsoModule";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/legacy/lib/api", () => ({ apiFetch: api }));
vi.mock("@/legacy/WhatsAppConnectWizard", () => ({ default: () => null }));
vi.mock("@/legacy/BolsoSmartImport", () => ({ BolsoSmartImport: () => null }));
vi.mock("@/legacy/BolsoEntryDialog", () => ({ BolsoEntryDialog: () => null }));
vi.mock("@/components/WhatsAppPhoneSimulator", () => ({ WhatsAppPhoneSimulator: () => null }));
afterEach(() => { cleanup(); api.mockReset(); });

function setup() {
  let notifications = { paused: false, frequency: "daily", alert_time: "09:00" };
  let personality = { tone: "direct", address_form: "voce", use_slang: false };
  let consents: { consent_type: string; granted: boolean }[] = [];
  let fail = false;
  api.mockImplementation(async (path: string, opts?: { method?: string; body?: string }) => {
    const body = opts?.body ? JSON.parse(opts.body) : null;
    let data: unknown = [];
    if (path === "/bolso/summary") return Response.json({ income_cents: 10000, expense_cents: 0 });
    if (fail && path === "/bolso/consents") return Response.json({}, { status: 503 });
    if (path === "/bolso/notifications") { if (body) notifications = { ...notifications, ...body }; data = notifications; }
    if (path === "/bolso/personality") { if (body) personality = { ...personality, ...body }; data = personality; }
    if (path === "/bolso/consents") {
      if (body) { consents = [...consents.filter(item => item.consent_type !== body.consent_type), body]; data = body; }
      else data = consents;
    }
    return Response.json({ data });
  });
  return { failReads: (next: boolean) => { fail = next; } };
}
const button = (name: string) => screen.findByRole("button", { name });

describe("Bolso settings persistence", () => {
  it("updates consent in both directions and reloads the confirmed state on revisiting", async () => {
    setup();
    render(<BolsoModule userId="test" initialSection="privacy" />);
    fireEvent.click(await button("Conceder consentimento de WhatsApp"));
    fireEvent.click(await button("Revogar consentimento de WhatsApp"));
    expect(await button("Conceder consentimento de WhatsApp")).toBeEnabled();
    fireEvent.click(await button("Conceder consentimento de tratamento de dados"));
    expect(await button("Revogar consentimento de tratamento de dados")).toBeEnabled();
    fireEvent.click(await button("Preferências"));
    expect(await button("Salvar preferências")).toBeEnabled();
    fireEvent.click(await button("Privacidade"));
    expect(await button("Revogar consentimento de tratamento de dados")).toBeEnabled();
    expect(await button("Conceder consentimento de WhatsApp")).toBeEnabled();
  });
  it("pauses and resumes alerts with the correct persisted state and button label", async () => {
    setup();
    render(<BolsoModule userId="test" initialSection="privacy" />);
    fireEvent.click(await button("Pausar alertas"));
    fireEvent.click(await button("Alertas pausados — Reativar"));
    expect(await button("Pausar alertas")).toBeEnabled();
    const writes = api.mock.calls.filter(([path, opts]) => path === "/bolso/notifications" && opts?.method === "POST");
    expect(writes.map(([, opts]) => JSON.parse(opts.body))).toEqual([{ paused: true }, { paused: false }]);
  });
  it("loads saved preferences again after changing tabs", async () => {
    setup();
    render(<BolsoModule userId="test" initialSection="preferences" />);
    await button("Salvar preferências");
    fireEvent.change(screen.getByLabelText("Tom"), { target: { value: "consultant" } });
    fireEvent.change(screen.getByLabelText("Frequência"), { target: { value: "weekly" } });
    fireEvent.click(await button("Salvar preferências"));
    expect(await screen.findByText("Preferências salvas.")).toBeVisible();
    fireEvent.click(await button("Privacidade"));
    await button("Pausar alertas");
    fireEvent.click(await button("Preferências"));
    await button("Salvar preferências");
    expect(screen.getByLabelText("Tom")).toHaveValue("consultant");
    expect(screen.getByLabelText("Frequência")).toHaveValue("weekly");
  });
  it("does not present unknown consent as revoked during a failed read; retry recovers", async () => {
    const server = setup(); server.failReads(true);
    render(<BolsoModule userId="test" initialSection="privacy" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível consultar suas configurações");
    expect(screen.queryByRole("button", { name: /Conceder consentimento/ })).toBeNull();
    server.failReads(false);
    fireEvent.click(await button("Tentar novamente"));
    expect(await button("Conceder consentimento de WhatsApp")).toBeEnabled();
  });
});
