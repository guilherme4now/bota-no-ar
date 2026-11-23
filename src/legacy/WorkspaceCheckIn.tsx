import { useState } from "react";
import { HeartHandshake, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isCheckInDue, type CheckInCadence } from "@/lib/workspace-search";
export interface WorkspaceCheckInProps {
  userId: string;
  moduleKey: string;
  onTalk: () => void;
}
interface CheckInState {
  cadence: CheckInCadence;
  lastSeen: number;
}
export default function WorkspaceCheckIn({ userId, moduleKey, onTalk }: WorkspaceCheckInProps) {
  const key = `atentai:check-in:${userId}:${moduleKey}`;
  const [state, setState] = useState<CheckInState>(() => {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
      if (
        parsed &&
        typeof parsed === "object" &&
        "cadence" in parsed &&
        "lastSeen" in parsed &&
        (parsed.cadence === "off" ||
          parsed.cadence === "weekly" ||
          parsed.cadence === "fortnightly") &&
        typeof parsed.lastSeen === "number"
      )
        return { cadence: parsed.cadence, lastSeen: parsed.lastSeen };
    } catch {
      /* Browser storage is optional. */
    }
    return { cadence: "off", lastSeen: Date.now() };
  });
  const [saveError, setSaveError] = useState(false);
  function save(next: CheckInState) {
    setState(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setSaveError(false);
    } catch {
      setSaveError(true);
    }
  }
  const due = isCheckInDue(state.cadence, state.lastSeen, Date.now());
  return (
    <div className="workspace-checkin">
      {due && (
        <div className="workspace-checkin-message">
          <HeartHandshake size={18} />
          <span>Oi! Como está sua rotina? Quer conversar um pouco?</span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              save({ ...state, lastSeen: Date.now() });
              onTalk();
            }}
          >
            Vamos conversar
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Dispensar acompanhamento"
            onClick={() => save({ ...state, lastSeen: Date.now() })}
          >
            <X size={16} />
          </Button>
        </div>
      )}
      <details>
        <summary>Acompanhamento no painel</summary>
        <label>
          Quando você voltar, mostrar um convite para conversar
          <select
            aria-label="Frequência do acompanhamento no painel"
            value={state.cadence}
            onChange={(e) => {
              const cadence = e.target.value;
              if (cadence === "off" || cadence === "weekly" || cadence === "fortnightly")
                save({ cadence, lastSeen: Date.now() });
            }}
          >
            <option value="off">Desativado</option>
            <option value="weekly">Uma vez por semana</option>
            <option value="fortnightly">A cada quinze dias</option>
          </select>
        </label>
        <small>
          Preferência neste navegador. Não envia WhatsApp nem usa tokens automaticamente.
        </small>
        {saveError && <p role="alert">Não foi possível guardar a preferência neste navegador.</p>}
      </details>
    </div>
  );
}
