import type { ComponentType } from 'react';

export interface ScaleModuleProps {
  activeOrg?: {
    company_id: string;
    role: string;
    companies?: { id?: string; name?: string } | null;
  } | null;
  initialSection?: string;
  userId?: string;
  navigationRequest?: number;
  onSectionChange?: (section: string) => void;
}

declare const ScaleModule: ComponentType<ScaleModuleProps>;
export default ScaleModule;
