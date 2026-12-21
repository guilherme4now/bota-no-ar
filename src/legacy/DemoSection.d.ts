import type { JSX } from 'react';

export default function DemoSection(props: {
  onAuth: (mode: 'signup', plan?: 'scale' | 'wallet' | 'protege') => void;
}): JSX.Element;
