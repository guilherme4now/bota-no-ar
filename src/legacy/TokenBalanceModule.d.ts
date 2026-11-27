import type { ReactElement } from 'react';
export interface TokenBalanceModuleProps {
  onNavigate: (view: string) => void;
}
export interface TokenBalance {
  balance_tokens: number;
  is_suspended: boolean;
}
export function useTokenBalance(): {
  balance: TokenBalance | null;
  loading: boolean;
  reload: () => Promise<void>;
  isLow: boolean | null;
};
export function LowBalanceAlert(props: {
  balance: TokenBalance | null;
  onNavigate: (view: string) => void;
}): ReactElement | null;
export default function TokenBalanceModule(props: TokenBalanceModuleProps): ReactElement;