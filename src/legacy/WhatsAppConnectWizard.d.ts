import type { ReactElement } from 'react';
export interface WhatsAppConnectWizardProps {
  activeOrg: {company_id:string;role?:string};
  moduleKey?: 'wallet'|'scale';
  onConnected?:()=>void;
}
export default function WhatsAppConnectWizard(props:WhatsAppConnectWizardProps):ReactElement;