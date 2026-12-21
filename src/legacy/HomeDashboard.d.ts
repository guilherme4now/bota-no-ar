import type { JSX } from "react";
export default function HomeDashboard(props: {
  profile?: {display_name?: string; email?: string};
  activeMembership?: {company_id: string; role: string; companies?: {name?: string}};
  onNavigate: (view: string, section?: string) => void;
  enabledModuleKeys?: string[];
  tokenBalance?: {balance_tokens?: number} | null;
  tokenLoading?: boolean;
  pendingPlan?: string | null;
  userId: string;
  onUsageChange?: () => void;
  onStartTour?: () => void;
}): JSX.Element;
