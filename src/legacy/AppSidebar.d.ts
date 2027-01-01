import type { ComponentType } from "react";

export interface AppSidebarProps {
  navItems: readonly { view: string; label: string; icon: string }[];
  view: string;
  section?: string | undefined;
  canAccessTax?: boolean;
  userId?: string | undefined;
  organizationId?: string | null | undefined;
  isOpen: boolean;
  onClose: () => void;
  onNavigate: (view: string, section?: string) => void;
  onSignOut: () => void;
}

declare const AppSidebar: ComponentType<AppSidebarProps>;
export default AppSidebar;
