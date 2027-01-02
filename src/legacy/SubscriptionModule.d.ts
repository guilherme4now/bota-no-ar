import type { ReactElement } from 'react';
export interface SubscriptionModuleProps {
  activeOrg?: {company_id?: string;role?: string; companies?: {name?: string}} | null;
  onNavigate: (view: string, section?: string) => void;
  initialSection?: string | undefined;
  enabledModules?: readonly string[];
}
export interface PlansModalProps extends Pick<SubscriptionModuleProps, "activeOrg" | "enabledModules"> {
  onClose: () => void;
  focus?: "scale" | "facil" | null;
  onNavigate?: SubscriptionModuleProps["onNavigate"];
}
export function PlansModal(props: PlansModalProps): ReactElement;
export default function SubscriptionModule(props: SubscriptionModuleProps): ReactElement;
