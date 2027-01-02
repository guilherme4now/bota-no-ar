import type { ComponentType, ReactNode } from 'react';
import type { ScaleModuleProps } from './ScaleModule';

export interface FiscalReformViewProps {
  activeOrg?: ScaleModuleProps['activeOrg'];
  onSectionChange?: ((section: string) => void) | undefined;
  growthOffer?: ReactNode;
}

declare const FiscalReformView: ComponentType<FiscalReformViewProps>;
export default FiscalReformView;
