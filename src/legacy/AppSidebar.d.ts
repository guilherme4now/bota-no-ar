import type { ComponentType } from "react";

export interface AppSidebarProps {
  navItems: readonly { view: string; label: string; icon: string }[];
  view: string;
  section?: string | undefined;
  canAccessTax?: boolean;
  userId?: string | undefined;
  organizationId?: string | null | undefined;
  organizations?: readonly { id: string; name: string }[];
  onSwitchOrganization?: (id: string) => void;
  displayName?: string | undefined;
  accountRole?: string | undefined;
  isOpen: boolean;
  onClose: () => void;
  onNavigate: (view: string, section?: string) => void;
  onSignOut: () => void;
}

declare const AppSidebar: ComponentType<AppSidebarProps>;
export default AppSidebar;
