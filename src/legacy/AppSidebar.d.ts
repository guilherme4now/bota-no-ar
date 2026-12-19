import type { JSX } from "react";
export default function AppSidebar(props: {
  navItems: {view: string; label: string; icon: string}[];
  view: string;
  isOpen: boolean;
  onClose: () => void;
  onNavigate: (view: string) => void;
  onSignOut: () => void;
}): JSX.Element;
