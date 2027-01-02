import { lazy, Suspense } from 'react';
import type { ScaleModuleProps } from './ScaleModule';

const ScaleModule = lazy(() => import('./ScaleModule'));
const FiscalReformView = lazy(() => import('./FiscalReformView'));

interface Props extends ScaleModuleProps {
  canAccessTax: boolean;
}

// Keep the existing subscription and hash destination, but never mount the
// scheduling workspace when opening the fiscal benefit.
export default function ScaleWorkspaceRoute({
  canAccessTax, activeOrg, initialSection, userId, navigationRequest, onSectionChange, onOpenFiscal, growthOffer,
}: Props) {
  const isManager = ['owner', 'admin', 'manager'].includes(activeOrg?.role || '');
  const fiscal = initialSection === 'fiscal' && canAccessTax && isManager;
  const scaleSection = initialSection === 'fiscal' ? undefined : initialSection;
  return (
    <Suspense fallback={<p className="loading-text">Carregando…</p>}>
      {fiscal ? (
        <FiscalReformView key={`${userId}:${activeOrg?.company_id}`} activeOrg={activeOrg} onSectionChange={onSectionChange} growthOffer={growthOffer} />
      ) : (
        <ScaleModule key={`${activeOrg?.company_id}-${scaleSection || 'overview'}`} activeOrg={activeOrg}
          initialSection={scaleSection} navigationRequest={navigationRequest} onSectionChange={onSectionChange}
          userId={userId} onOpenFiscal={onOpenFiscal} growthOffer={growthOffer} />
      )}
    </Suspense>
  );
}
