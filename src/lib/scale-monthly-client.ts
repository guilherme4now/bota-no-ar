import type { MonthlyPlanResult } from './scale-monthly';
import type { PlanningContext } from './scale-planning';

export type MonthlyWorkerReply =
  | { type: 'progress'; done: number; total: number }
  | { type: 'result'; result: MonthlyPlanResult }
  | { type: 'error'; message: string };

export function calculateMonthlyInWorker(
  month: string, context: PlanningContext, variation: number, signal: AbortSignal,
  onProgress: (done: number, total: number) => void,
): Promise<MonthlyPlanResult> {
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
      if (!reply || typeof reply !== 'object' || !['progress', 'result', 'error'].includes(reply.type)) {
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
      if (reply.type === 'result') resolve(reply.result);
      else reject(new Error(reply.message));
    };
    worker.onerror = () => {
      cleanup();
      reject(new Error('Não foi possível concluir o cálculo. Atualize a página e tente novamente.'));
    };
    worker.onmessageerror = () => {
      cleanup();
      reject(new Error('O resultado da escala não pôde ser recebido. Tente novamente.'));
    };
    try { worker.postMessage({ month, context, variation }); }
    catch { cleanup(); reject(new Error('Não foi possível iniciar o cálculo com os dados da unidade.')); }
  });
}
