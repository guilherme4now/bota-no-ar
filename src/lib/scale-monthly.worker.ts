import { generateMonthlyPlan } from './scale-monthly';
import { optimizeScaleStrategically } from './scale-strategy';
import type { PlanningContext, StoredPlan } from './scale-planning';
import type { MonthlyWorkerReply } from './scale-monthly-client';

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<{ month: string; context: PlanningContext; variation: number; storedPlans?: StoredPlan[] } | { type: 'optimize'; monday: string; context: PlanningContext; variation: number }>) => void) | null;
  postMessage: (reply: MonthlyWorkerReply) => void;
};
scope.onmessage = ({ data }) => {
  try {
    if ('type' in data && data.type === 'optimize') {
      scope.postMessage({ type: 'strategy', result: optimizeScaleStrategically(data.monday, data.context, { variation: data.variation }) });
      return;
    }
    if (!('month' in data)) throw new Error('Pedido de cálculo inválido.');
    const result = generateMonthlyPlan(data.month, data.context, data.variation,
      (done, total) => scope.postMessage({ type: 'progress', done, total }), data.storedPlans);
    scope.postMessage({ type: 'result', result });
  } catch (error) {
    scope.postMessage({ type: 'error', message: error instanceof Error ? error.message : 'Não foi possível gerar a escala.' });
  }
};
