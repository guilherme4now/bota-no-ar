import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import AppSidebar from "@/legacy/AppSidebar";
import HomeDashboard from "@/legacy/HomeDashboard";

vi.mock("@/legacy/WorkspaceSnapshot", () => ({ default: () => <div>Resumo</div> }));
vi.mock("@/legacy/ModuleIntroduction", () => ({ default: () => <div>Apresentação do módulo</div> }));
vi.mock("@/legacy/WorkspaceCheckIn", () => ({ default: () => null }));
vi.mock("@/legacy/AgentModule", () => ({ default: () => <div>Assistente</div> }));

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const props = {
  profile: { display_name: "Ana" },
  activeMembership: { company_id: "org-1", role: "manager" },
  onNavigate: vi.fn(),
  userId: "user-1",
  enabledModuleKeys: ["scale", "wallet"],
};

describe("First access", () => {
  it("shows a manager the planning action on first access", () => {
    const navigate = vi.fn();
    render(<HomeDashboard {...props} onNavigate={navigate} />);
    const guide = screen.getByRole("region", { name: "Primeiros passos" });
    expect(screen.getByText("Apresentação do módulo")).toBeInTheDocument();
    fireEvent.click(within(guide).getByRole("button", { name: "Planejar minha escala" }));
    expect(navigate).toHaveBeenCalledWith("scale", "planning");
    fireEvent.click(within(guide).getByRole("button", { name: "Cadastrar equipe" }));
    expect(navigate).toHaveBeenCalledWith("scale", "crm");
    fireEvent.click(screen.getByRole('button', { name: 'Reforma tributária' }));
    expect(navigate).toHaveBeenCalledWith('scale', 'fiscal');
  });

  it("sends employees to their own shifts and omits manager-only guide actions", () => {
    const navigate = vi.fn();
    render(<HomeDashboard {...props} activeMembership={{ company_id: "org-1", role: "employee" }} onNavigate={navigate} />);
    const guide = screen.getByRole("region", { name: "Primeiros passos" });
    expect(screen.queryByText("Apresentação do módulo")).toBeNull();
    expect(screen.queryByRole("button", { name: "Reforma tributária" })).toBeNull();
    expect(within(guide).queryByRole("button", { name: "Configurar WhatsApp" })).toBeNull();
    fireEvent.click(within(guide).getByRole("button", { name: "Ver meus turnos" }));
    expect(navigate).toHaveBeenCalledWith("scale", "my-shifts");
    fireEvent.click(within(guide).getByRole("button", { name: "Minhas solicitações" }));
    expect(navigate).toHaveBeenCalledWith("scale", "my-requests");
  });

  it("remembers the selected module and guide dismissal on return", () => {
    const first = render(<HomeDashboard {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Atentai no Bolso" }));
    fireEvent.click(within(screen.getByRole("region", { name: "Primeiros passos" })).getByRole("button", { name: "Ocultar" }));
    first.unmount();
    render(<HomeDashboard {...props} />);
    expect(screen.getByRole("button", { name: "Atentai no Bolso" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("region", { name: "Primeiros passos" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Primeiros passos" }));
    expect(screen.getByRole("region", { name: "Primeiros passos" })).toBeInTheDocument();
  });

  it("does not default a user without active team modules to the NF demo", () => {
    render(<HomeDashboard {...props} enabledModuleKeys={[]} />);
    expect(screen.getByRole("button", { name: "Atentai Protege" })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("Mobile navigation", () => {
  const sidebar = {
    navItems: [
      { view: "home", label: "Início", icon: "chat" },
      { view: "scale", label: "Escala 5x2", icon: "calendar" },
      { view: "subscription", label: "Minha assinatura", icon: "bolt" },
      { view: "support", label: "Suporte", icon: "headphones" },
    ],
    view: "scale", isOpen: true, onClose: vi.fn(), onNavigate: vi.fn(), onSignOut: vi.fn(),
  };
  it("provides direct navigation and accessible current section", () => {
    render(<AppSidebar {...sidebar} />);
    expect(screen.getByRole("button", { name: "Escala 5x2" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("button", { name: "Minha conta" }));
    fireEvent.click(screen.getByRole("button", { name: "Minha assinatura" }));
    expect(sidebar.onNavigate).toHaveBeenCalledWith("subscription");
    fireEvent.click(screen.getByRole("button", { name: "Suporte" }));
    expect(sidebar.onNavigate).toHaveBeenCalledWith("support");
  });
  it("closes on backdrop, close control and Escape for mobile and restores scroll", () => {
    const onClose = vi.fn();
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      matches: true, media: query, onchange: null,
      addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(),
      removeEventListener: vi.fn(), dispatchEvent: vi.fn(() => true),
    }));
    const result = render(<AppSidebar {...sidebar} onClose={onClose} />);
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.click(screen.getByLabelText("Fechar navegação"));
    fireEvent.click(screen.getByLabelText("Fechar menu"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(3);
    result.unmount();
    expect(document.body.style.overflow).toBe("");
  });
});
