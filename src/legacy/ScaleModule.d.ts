import type { ComponentType, ReactNode } from 'react';

export interface ScaleModuleProps {
  activeOrg?: {
    company_id: string;
    role: string;
    companies?: { id?: string; name?: string } | null;
  } | null | undefined;
  initialSection?: string | undefined;
  userId?: string | undefined;
  navigationRequest?: number | undefined;
  onSectionChange?: ((section: string) => void) | undefined;
  onOpenFiscal?: (() => void) | undefined;
  growthOffer?: ReactNode;
}

declare const ScaleModule: ComponentType<ScaleModuleProps>;
export default ScaleModule;
