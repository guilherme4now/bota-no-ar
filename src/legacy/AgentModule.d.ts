import type { ComponentType } from 'react';
import type { ScaleModuleProps } from './ScaleModule';

export interface AgentModuleProps {
  activeOrg?: ScaleModuleProps['activeOrg'];
  unitId?: string;
  walletOnly?: boolean;
  scaleOnly?: boolean;
  fiscalOnly?: boolean;
  initialInput?: string;
  compact?: boolean;
  initialContext?: 'bolso' | 'escala';
  onNavigate?: (view: string) => void;
  onReply?: () => void;
}

declare const AgentModule: ComponentType<AgentModuleProps>;
export default AgentModule;
