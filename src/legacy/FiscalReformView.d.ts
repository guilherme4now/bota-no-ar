import type { ComponentType } from 'react';
import type { ScaleModuleProps } from './ScaleModule';

export interface FiscalReformViewProps {
  activeOrg?: ScaleModuleProps['activeOrg'];
  onSectionChange?: ((section: string) => void) | undefined;
}

declare const FiscalReformView: ComponentType<FiscalReformViewProps>;
export default FiscalReformView;
