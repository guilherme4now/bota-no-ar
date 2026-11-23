import { useEffect, useState } from "react";
import {
  defaultRoutine,
  readRoutine,
  routineStorageKey,
  type BolsoRoutine,
} from "@/lib/bolso-shortcuts";

export function useBolsoRoutine(userId: string) {
  const [state, setState] = useState<BolsoRoutine>(defaultRoutine);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setReady(false);
    try {
      setState(readRoutine(window.localStorage.getItem(routineStorageKey(userId))));
    } catch {
      setError(
        "Seu navegador não permite salvar a lista. Ela ficará disponível apenas enquanto esta tela estiver aberta.",
      );
    }
    setReady(true);
  }, [userId]);
  function update(next: BolsoRoutine) {
    if (!ready || !userId) return;
    try {
      window.localStorage.setItem(routineStorageKey(userId), JSON.stringify(next));
      setError("");
    } catch {
      setError("Não foi possível guardar a lista neste navegador.");
    }
    setState(next);
  }
  return { state, update, ready, error };
}
