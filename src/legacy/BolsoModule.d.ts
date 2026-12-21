import type { JSX } from 'react';
export default function BolsoModule(props: {
  activeOrg?: { company_id: string; role: string };
  userId: string;
  initialSection?: string;
}): JSX.Element;
