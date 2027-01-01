import type { CoverageOptimization } from './scale-coverage-optimize';
import type { MonthlyPlanResult } from './scale-monthly';
import type { PlanAssignment, PlanningContext, StoredPlan } from './scale-planning';
import type { StrategicOptimizationReport } from './scale-strategy';

export type MonthlyWorkerReply =
  | { type: 'progress'; done: number; total: number }
  | { type: 'result'; result: MonthlyPlanResult }
  | { type: 'strategy'; result: StrategicOptimizationReport }
  | { type: 'coverage'; result: CoverageOptimization }
  | { type: 'error'; message: string };

type WorkerRequest =
  | { month: string; context: PlanningContext; variation: number; storedPlans?: StoredPlan[] }
  | { type: 'optimize'; monday: string; context: PlanningContext; variation: number }
  | { type: 'coverage'; rows:PlanAssignment[];dates:string[];context:PlanningContext };

type CalculationResults = { result: MonthlyPlanResult; strategy: StrategicOptimizationReport; coverage: CoverageOptimization };
function runCalculation<T extends keyof CalculationResults>(
  payload: WorkerRequest, expected: T, signal: AbortSignal,
  onProgress: (done: number, total: number) => void,
): Promise<CalculationResults[T]> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new DOMException('Cálculo cancelado.', 'AbortError')); return; }
    let worker: Worker;
    try {
      worker = new Worker(new URL('./scale-monthly.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      reject(new Error('Não foi possível iniciar o cálculo. Atualize a página e tente novamente.'));
      return;
    }
    const cleanup = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      worker.terminate();
    };
    const abort = () => { cleanup(); reject(new DOMException('Cálculo cancelado.', 'AbortError')); };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('O cálculo excedeu dois minutos. Tente novamente ou gere uma semana por vez.'));
    }, 120_000);
    signal.addEventListener('abort', abort, { once: true });
    worker.onmessage = (event: MessageEvent<MonthlyWorkerReply>) => {
      const reply = event.data;
      if (!reply || typeof reply !== 'object' || !['progress', expected, 'error'].includes(reply.type)) {
        cleanup();
        reject(new Error('O cálculo retornou uma resposta inválida. Tente novamente.'));
        return;
      }
      if (reply.type === 'progress') {
        try { onProgress(reply.done, reply.total); }
        catch { cleanup(); reject(new Error('Não foi possível atualizar o progresso da escala. Tente novamente.')); }
        return;
      }
      cleanup();
      if (reply.type === 'error') reject(new Error(reply.message));
      else if (reply.type === expected) resolve(reply.result as CalculationResults[T]);
      else reject(new Error('Resposta de cálculo inesperada.'));
    };
    worker.onerror = () => {
      cleanup();
      reject(new Error('Não foi possível concluir o cálculo. Atualize a página e tente novamente.'));
    };
    worker.onmessageerror = () => {
      cleanup();
      reject(new Error('O resultado da escala não pôde ser recebido. Tente novamente.'));
    };
    try { worker.postMessage(payload); }
    catch { cleanup(); reject(new Error('Não foi possível iniciar o cálculo com os dados da unidade.')); }
  });
}

export function calculateMonthlyInWorker(
  month: string, context: PlanningContext, variation: number, signal: AbortSignal,
  onProgress: (done: number, total: number) => void, storedPlans: StoredPlan[] = [],
): Promise<MonthlyPlanResult> {
  return runCalculation({ month, context, variation, storedPlans }, 'result', signal, onProgress);
}
export function calculateStrategicInWorker(
  monday: string, context: PlanningContext, variation: number, signal: AbortSignal,
): Promise<StrategicOptimizationReport> {
  return runCalculation({ type: 'optimize', monday, context, variation }, 'strategy', signal, () => {});
}

export function optimizeCoverageInWorker(rows:PlanAssignment[], dates:string[], context:PlanningContext, signal:AbortSignal,onProgress:(done:number,total:number)=>void) {
  return runCalculation({type:'coverage',rows,dates,context},'coverage',signal,onProgress);
}
