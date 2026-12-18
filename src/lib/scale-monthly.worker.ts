import { generateMonthlyPlan } from './scale-monthly';
import type { PlanningContext } from './scale-planning';
import type { MonthlyWorkerReply } from './scale-monthly-client';

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<{ month: string; context: PlanningContext; variation: number }>) => void) | null;
  postMessage: (reply: MonthlyWorkerReply) => void;
};
scope.onmessage = ({ data }) => {
  try {
    const result = generateMonthlyPlan(data.month, data.context, data.variation,
      (done, total) => scope.postMessage({ type: 'progress', done, total }));
    scope.postMessage({ type: 'result', result });
  } catch (error) {
    scope.postMessage({ type: 'error', message: error instanceof Error ? error.message : 'Não foi possível gerar a escala.' });
  }
};
