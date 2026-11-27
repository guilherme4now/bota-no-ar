import type { ReactElement } from 'react';
export interface SupportModuleProps {
  activeOrg?: { company_id: string; role?: string } | null | undefined;
}
export default function SupportModule(props: SupportModuleProps): ReactElement;