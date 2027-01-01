import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import AppSidebar from "@/legacy/AppSidebar";
import { searchWorkspace } from "@/lib/workspace-search";

afterEach(cleanup);
const items = [
  ["home", "Início", "home"], ["bolso", "Atentai no Bolso", "wallet"],
  ["scale", "Escala 5x2", "calendar"], ["protege", "Atentai Protege", "shield"],
  ["nfse", "Atentaí Fiscal", "document"], ["agents", "Agentes IA", "spark"],
  ["whatsapp-inbox", "Chat WhatsApp", "chat"], ["profile", "Meu perfil", "user"],
  ["subscription", "Minha assinatura", "bolt"], ["tokens", "Saldo de tokens", "zap"],
  ["company-admin", "Organização", "building"], ["platform-admin", "Plataforma", "shield"],
  ["support", "Suporte", "headphones"], ["whatsapp-test", "Teste WhatsApp", "chat"],
].map(([view, label, icon]) => ({ view, label, icon }));
const props = () => ({
  navItems: items, view: "home", isOpen: false, canAccessTax: true,
  onClose: vi.fn(), onNavigate: vi.fn(), onSignOut: vi.fn(),
});
const button = (name: string) => screen.getByRole("button", { name, exact: true });

describe("Grouped workspace sidebar", () => {
  it("prioritizes personal and company products and hides secondary options initially", () => {
    render(<AppSidebar {...props()} />);
    const labels = (group: string) => within(screen.getByRole("region", { name: group }))
      .getAllByRole("button").map((item) => item.textContent);
    expect(labels("Pessoal")).toEqual(["Atentai no Bolso", "Atentai Protege"]);
    expect(labels("Empresa")).toEqual(["Escala 5x2", "Reforma tributária", "Atentaí Fiscal"]);
    for (const group of ["Ferramentas", "Minha conta", "Administração"]) {
      expect(button(group)).toHaveAttribute("aria-expanded", "false");
    }
    expect(screen.queryByRole("button", { name: "Agentes IA" })).toBeNull();
    expect(button("Suporte")).toBeVisible();
    expect(button("Sair")).toBeVisible();
  });

  it("keeps every existing visible destination reachable and sign-out functional", () => {
    const p = props();
    render(<AppSidebar {...p} />);
    for (const group of ["Ferramentas", "Minha conta", "Administração"]) fireEvent.click(button(group));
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
    fireEvent.click(button("Ferramentas"));
    fireEvent.click(button("Chat WhatsApp"));
    expect(p.onNavigate).toHaveBeenLastCalledWith("whatsapp-inbox");
  });

  it("finds the new fiscal name and the previous Fácil name in search", () => {
    expect(searchWorkspace(items, "Atentaí Fácil").map((item) => item.view)).toContain("nfse");
    expect(searchWorkspace(items, "Atentaí Fiscal").map((item) => item.view)).toContain("nfse");
    expect(searchWorkspace(items, "nota fiscal").map((item) => item.view)).toContain("nfse");
  });
});
