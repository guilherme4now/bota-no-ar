import type { JSX } from 'react';
import type { OnboardingPlan } from '@/lib/onboarding-draft';
export function Onboarding(props: {
  session: { user: { id: string } };
  pendingPlan?: OnboardingPlan | null;
  onCreated: (view: string) => void;
  onInviteAccept: () => void;
  onSignOut: () => void;
}): JSX.Element;
export default function App(): JSX.Element;
