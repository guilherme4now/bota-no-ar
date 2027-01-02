import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import AppSidebar from "@/legacy/AppSidebar";
import { searchWorkspace } from "@/lib/workspace-search";

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const items = ([
  ["home", "Início", "home"], ["bolso", "Atentai no Bolso", "wallet"],
  ["scale", "Escala 5x2", "calendar"], ["protege", "Atentai Protege", "shield"],
  ["nfse", "Atentaí Fiscal", "document"], ["agents", "Agentes IA", "spark"],
  ["whatsapp-inbox", "Chat WhatsApp", "chat"], ["profile", "Meu perfil", "user"],
  ["subscription", "Minha assinatura", "bolt"], ["tokens", "Saldo de tokens", "zap"],
  ["company-admin", "Organização", "building"], ["platform-admin", "Plataforma", "shield"],
  ["support", "Suporte", "headphones"], ["whatsapp-test", "Teste WhatsApp", "chat"],
] as const).map(([view, label, icon]) => ({ view, label, icon }));
const props = () => ({
  navItems: items, view: "home", isOpen: false, canAccessTax: true,
  onClose: vi.fn(), onNavigate: vi.fn(), onSignOut: vi.fn(),
});
const button = (name: string) => screen.getByRole("button", { name });

describe("Grouped workspace sidebar", () => {
  it("offers meaningful guidance when focusing an authorized navigation item", async () => {
    const p = props();
    render(<AppSidebar {...p} />);
    const target = button("Escala 5x2");
    expect(target).not.toHaveAttribute("title");
    fireEvent.focus(target);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Planeje turnos, folgas e cobertura da equipe.");
    fireEvent.click(target);
    expect(p.onNavigate).toHaveBeenCalledWith("scale");
  });

  it("prioritizes personal and company products and hides secondary options initially", () => {
    render(<AppSidebar {...props()} />);
    const labels = (group: string) => within(screen.getByRole("region", { name: group }))
      .getAllByRole("button").map((item) => item.textContent);
    expect(labels("Pessoal")).toEqual(["Atentai no Bolso", "Atentai Protege"]);
    expect(labels("Empresa")).toEqual(["Escala 5x2", "Atentaí Fiscal", "Reforma tributária"]);
    for (const group of ["Minha conta", "Administração"]) {
      expect(button(group)).toHaveAttribute("aria-expanded", "false");
    }
    expect(button("Agentes IA")).toBeVisible();
    expect(button("Suporte")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Sair" })).toBeNull();
  });

  it("keeps every existing visible destination reachable and sign-out functional", () => {
    const p = props();
    render(<AppSidebar {...p} />);
    for (const group of ["Minha conta", "Administração"]) fireEvent.click(button(group));
    for (const item of items.filter((item) => item.view !== "whatsapp-test")) {
      fireEvent.click(button(item.label));
      expect(p.onNavigate).toHaveBeenLastCalledWith(item.view);
    }
    fireEvent.click(button("Reforma tributária"));
    expect(p.onNavigate).toHaveBeenLastCalledWith("scale", "fiscal");
    fireEvent.click(button("Sair"));
    expect(p.onSignOut).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Teste WhatsApp" })).toBeNull();
  });

  it("highlights exactly the active scale section, including internal tab changes", () => {
    const p = props();
    const { rerender } = render(<AppSidebar {...p} view="scale" section="fiscal" />);
    expect(button("Reforma tributária")).toHaveAttribute("aria-current", "page");
    expect(button("Escala 5x2")).not.toHaveAttribute("aria-current");
    rerender(<AppSidebar {...p} view="scale" section="planning" />);
    expect(button("Escala 5x2")).toHaveAttribute("aria-current", "page");
    expect(button("Reforma tributária")).not.toHaveAttribute("aria-current");
  });

  it("does not expose unlicensed products or admin-only destinations", () => {
    const p = props();
    const allowed = items.filter(({ view }) => ["home", "scale", "protege", "nfse", "support", "profile"].includes(view));
    const { rerender } = render(<AppSidebar {...p} navItems={allowed} canAccessTax={false} />);
    for (const name of ["Reforma tributária", "Atentai no Bolso", "Ferramentas", "Administração"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    rerender(<AppSidebar {...p} navItems={allowed.filter(({ view }) => view !== "scale")} />);
    expect(screen.queryByRole("button", { name: "Reforma tributária" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Escala 5x2" })).toBeNull();
  });

  it("opens the correct group on entering via search or direct route, and allows closing it", () => {
    const p = props();
    const { rerender } = render(<AppSidebar {...p} />);
    rerender(<AppSidebar {...p} view="subscription" />);
    expect(button("Minha conta")).toHaveAttribute("aria-expanded", "true");
    expect(button("Minha assinatura")).toHaveAttribute("aria-current", "page");
    fireEvent.click(button("Minha conta"));
    expect(button("Minha conta")).toHaveAttribute("aria-expanded", "false");
    rerender(<AppSidebar {...p} view="platform-admin" />);
    expect(button("Administração")).toHaveAttribute("aria-expanded", "true");
    expect(button("Plataforma")).toHaveAttribute("aria-current", "page");
  });

  it("preserves accessible button names and navigation in compact mode", () => {
    const p = props();
    render(<AppSidebar {...p} />);
    fireEvent.click(button("Recolher menu"));
    expect(button("Expandir menu")).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(button("Atentaí Fiscal"));
    expect(p.onNavigate).toHaveBeenLastCalledWith("nfse");
    fireEvent.click(button("Chat WhatsApp"));
    expect(p.onNavigate).toHaveBeenLastCalledWith("whatsapp-inbox");
  });

  it("searches authorized destinations and opens the matching deep link", () => {
    const p = props();
    render(<AppSidebar {...p} navItems={items.filter(item => item.view !== "platform-admin")} />);
    const search = screen.getByRole("textbox", { name: "Buscar áreas do Atentai" });
    fireEvent.change(search, { target: { value: "reforma tributária" } });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(p.onNavigate).toHaveBeenLastCalledWith("scale", "fiscal");
    fireEvent.change(search, { target: { value: "Plataforma" } });
    expect(screen.getByRole("status")).toHaveTextContent("Nenhuma área encontrada");
  });

  it("shows the selected organization and account and delegates an authorized change", () => {
    const switchOrg = vi.fn();
    render(<AppSidebar {...props()} organizationId="a" organizations={[{ id: "a", name: "CRAI" }, { id: "b", name: "Padaria" }]} onSwitchOrganization={switchOrg} displayName="Guilherme" accountRole="Admin global" />);
    const select = screen.getByRole("combobox", { name: "Selecionar organização" });
    expect(select).toHaveValue("a");
    expect(button("Minha conta")).toHaveTextContent("Guilherme");
    fireEvent.change(select, { target: { value: "b" } });
    expect(switchOrg).toHaveBeenCalledWith("b");
    expect(screen.queryByRole("button", { name: "Sair" })).toBeNull();
    fireEvent.click(button("Minha conta"));
    expect(button("Sair")).toBeVisible();
  });

  it("finds the new fiscal name and the previous Fácil name in search", () => {
    expect(searchWorkspace(items, "Atentaí Fácil").map((item) => item.view)).toContain("nfse");
    expect(searchWorkspace(items, "Atentaí Fiscal").map((item) => item.view)).toContain("nfse");
    expect(searchWorkspace(items, "nota fiscal").map((item) => item.view)).toContain("nfse");
  });
});

describe("Personalized responsive sidebar", () => {
  afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });
  const scoped = { userId: "user-a", organizationId: "org-a" };

  it("remembers explicitly opened groups and compact mode after remount", () => {
    const p = props();
    const first = render(<AppSidebar {...p} {...scoped} />);
    fireEvent.click(button("Minha conta"));
    fireEvent.click(button("Recolher menu"));
    expect(screen.queryByRole("button", { name: "Minha assinatura" })).toBeNull();
    expect(button("Minha conta")).toHaveAttribute("aria-expanded", "false");
    first.unmount();
    render(<AppSidebar {...p} {...scoped} />);
    expect(button("Expandir menu")).toBeVisible();
    fireEvent.click(button("Expandir menu"));
    expect(button("Minha conta")).toHaveAttribute("aria-expanded", "true");
    expect(button("Minha assinatura")).toBeVisible();
  });

  it("opens the full menu for a compact group and keeps its actions available", () => {
    render(<AppSidebar {...props()} {...scoped} />);
    fireEvent.click(button("Recolher menu"));
    fireEvent.click(button("Minha conta"));
    expect(button("Recolher menu")).toBeVisible();
    expect(button("Minha conta")).toHaveAttribute("aria-expanded", "true");
    expect(button("Minha assinatura")).toBeVisible();
  });

  it("separates preferences across organizations and accounts even on mounted scope changes", () => {
    const p = props();
    const { rerender } = render(<AppSidebar {...p} {...scoped} />);
    fireEvent.click(button("Administração"));
    rerender(<AppSidebar {...p} {...scoped} organizationId="org-b" />);
    expect(button("Administração")).toHaveAttribute("aria-expanded", "false");
    rerender(<AppSidebar {...p} {...scoped} userId="user-b" />);
    expect(button("Administração")).toHaveAttribute("aria-expanded", "false");
    rerender(<AppSidebar {...p} {...scoped} />);
    expect(button("Administração")).toHaveAttribute("aria-expanded", "true");
    rerender(<AppSidebar {...p} {...scoped} navItems={items.filter((item) => !["company-admin", "platform-admin"].includes(item.view))} />);
    expect(screen.queryByRole("button", { name: "Administração" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Plataforma" })).toBeNull();
  });

  it("temporarily reveals a deep-linked group without permanently opening it", () => {
    const p = props();
    const first = render(<AppSidebar {...p} {...scoped} view="subscription" />);
    expect(button("Minha conta")).toHaveAttribute("aria-expanded", "true");
    first.rerender(<AppSidebar {...p} {...scoped} view="home" />);
    expect(button("Minha conta")).toHaveAttribute("aria-expanded", "false");
    first.unmount();
    render(<AppSidebar {...p} {...scoped} />);
    expect(button("Minha conta")).toHaveAttribute("aria-expanded", "false");
  });

  it("does not carry compact desktop mode into the mobile drawer and restores it on desktop", () => {
    const p = props();
    const first = render(<AppSidebar {...p} {...scoped} />);
    fireEvent.click(button("Recolher menu"));
    first.unmount();
    let matches = true;
    const listeners = new Set<(event: { matches: boolean }) => void>();
    vi.spyOn(window, "matchMedia").mockImplementation((media) => ({
      get matches() { return matches; }, media, onchange: null,
      addListener: vi.fn(), removeListener: vi.fn(),
      addEventListener: (_type: string, listener: any) => listeners.add(listener),
      removeEventListener: (_type: string, listener: any) => listeners.delete(listener),
      dispatchEvent: () => true,
    }));
    const { rerender } = render(<AppSidebar {...p} {...scoped} isOpen />);
    expect(screen.getByRole("dialog", { name: "Menu de navegação" })).not.toHaveClass("is-collapsed");
    expect(button("Escala 5x2")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Expandir menu" })).toBeNull();
    matches = false;
    // A real viewport transition changes the media query and closes the drawer.
    fireEvent(window, new Event("resize"));
    act(() => { for (const listener of listeners) listener({ matches }); });
    rerender(<AppSidebar {...p} {...scoped} isOpen={false} />);
    expect(button("Expandir menu")).toBeVisible();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("makes the background inert while mobile navigation is open and restores focus", () => {
    vi.spyOn(window, "matchMedia").mockImplementation((media) => ({
      matches: true, media, onchange: null, addListener: vi.fn(), removeListener: vi.fn(),
      addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: () => true,
    }));
    const p = props();
    const renderShell = (open: boolean) => <div className="app-shell">
      <AppSidebar {...p} {...scoped} isOpen={open} />
      <main><button>Menu principal</button><button>Conteúdo</button></main>
    </div>;
    const { rerender } = render(renderShell(false));
    const opener = button("Menu principal");
    const main = screen.getByRole("main");
    opener.focus();
    expect(document.getElementById("workspace-sidebar")).toHaveAttribute("inert");
    rerender(renderShell(true));
    expect(main).toHaveAttribute("inert");
    expect(screen.getByRole("dialog")).toHaveAttribute("aria-modal", "true");
    expect(button("Fechar menu")).toHaveFocus();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(p.onClose).toHaveBeenCalledOnce();
    rerender(renderShell(false));
    expect(main).not.toHaveAttribute("inert");
    expect(opener).toHaveFocus();
    expect(document.body.style.overflow).toBe("");
  });

  it("cycles keyboard focus inside the open mobile drawer", () => {
    vi.spyOn(window, "matchMedia").mockImplementation((media) => ({
      matches: true, media, onchange: null, addListener: vi.fn(), removeListener: vi.fn(),
      addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: () => true,
    }));
    // jsdom has no layout; model rendered vs hidden buttons for the focus trap.
    vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(function (this: HTMLElement) {
      return (this.closest("[hidden]") ? [] : [{}]) as unknown as DOMRectList;
    });
    render(<AppSidebar {...props()} {...scoped} isOpen />);
    const close = button("Fechar menu");
    const last = button("Minha conta");
    expect(close).toHaveFocus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(last).toHaveFocus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(close).toHaveFocus();
  });

});
