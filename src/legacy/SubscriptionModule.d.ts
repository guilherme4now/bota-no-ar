import type { ReactElement } from 'react';
export interface SubscriptionModuleProps {
  activeOrg?: {company_id?: string;role?: string; companies?: {name?: string}} | null;
  onNavigate: (view: string) => void;
}
export default function SubscriptionModule(props: SubscriptionModuleProps): ReactElement;
