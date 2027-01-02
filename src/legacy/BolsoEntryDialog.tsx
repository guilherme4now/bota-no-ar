import { useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { expenseCents } from "@/lib/bolso-entry";
import { apiFetch } from "./lib/api";

export interface WalletCategory {
  id: string;
  name: string;
  kind: string;
}
export interface WalletAccount {
  id: string;
  name: string;
}
export interface BolsoEntryDialogProps {
  categories: WalletCategory[];
  accounts: WalletAccount[];
  initialDescription: string;
  onClose: () => void;
  onSaved: () => void;
  onRefresh: () => Promise<void>;
}
export function BolsoEntryDialog({
  categories,
  accounts,
  initialDescription,
  onClose,
  onSaved,
  onRefresh,
}: BolsoEntryDialogProps) {
  const [kind, setKind] = useState("expense");
  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState(
    categories.find(
      (c) => (c.kind === "expense" || c.kind === "both") && c.name.toLocaleLowerCase("pt-BR") === initialDescription.toLocaleLowerCase("pt-BR"),
    )?.id || "",
  );
  const [accountId, setAccountId] = useState(accounts[0]?.id || "");
  const [date, setDate] = useState(new Date().toLocaleDateString("en-CA"));
  const [description, setDescription] = useState(initialDescription);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState<"category" | "account" | null>(null);
  const [newName, setNewName] = useState("");
  async function create() {
    if (pending.current || !creating || !newName.trim()) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const res = await apiFetch(`/wallet/${creating === "category" ? "categories" : "accounts"}`, {
        method: "POST",
        body: JSON.stringify({ name: newName.trim(), ...(creating === "category" ? { kind } : {}) }),
      });
      if (!res.ok) throw new Error("Não foi possível criar. Tente novamente.");
      const body = await res.json();
      if (!body?.data?.id) throw new Error("Não foi possível confirmar o cadastro.");
      await onRefresh();
      if (creating === "category") setCategoryId(body.data.id);
      else setAccountId(body.data.id);
      setCreating(null);
      setNewName("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível criar.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function save() {
    if (pending.current) return;
    pending.current = true;
    setError("");
    try {
      const cents = expenseCents(amount);
      if (!categories.some(c => c.id === categoryId && (c.kind === kind || c.kind === "both")) || !accounts.some(a => a.id === accountId))
        throw new Error("Escolha uma categoria e uma conta antes de salvar.");
      setBusy(true);
      const res = await apiFetch("/wallet/entries", {
        method: "POST",
        body: JSON.stringify({
          kind,
          amount_cents: cents,
          category_id: categoryId,
          account_id: accountId,
          entry_date: date,
          ...(description.trim() ? { description: description.trim() } : {}),
        }),
      });
      if (!res.ok)
        throw new Error(
          "Não foi possível salvar o lançamento. Confira os campos e tente novamente.",
        );
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="entry-dialog">
        <DialogHeader>
          <DialogTitle>Novo lançamento</DialogTitle>
          <DialogDescription>
            {initialDescription || "Registre uma entrada ou despesa."}
          </DialogDescription>
        </DialogHeader>
        <form
          className="auth-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <label>
            Tipo
            <select
              className="admin-select"
              value={kind}
              disabled={busy}
              onChange={(event) => { setKind(event.target.value); setCategoryId(""); }}
            >
              <option value="expense">Despesa</option>
              <option value="income">Entrada</option>
            </select>
          </label>
          <label>
            Valor (R$)
            <input
              autoFocus
              inputMode="decimal"
              required
              placeholder="0,00"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </label>
          <label>
            Conta
            <select
              required
              className="admin-select"
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
            >
              <option value="">Selecione a conta</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </select>
          </label>
          <Button
            type="button"
            variant="link"
            size="sm"
            disabled={busy}
            onClick={() => {
              setCreating("account");
              setNewName("");
            }}
          >
            <Plus />
            Criar conta
          </Button>
          <label>
            Categoria
            <select
              required
              className="admin-select"
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
            >
              <option value="">Selecione a categoria</option>
              {categories
                .filter((c) => c.kind === kind || c.kind === "both")
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
          <Button
            type="button"
            variant="link"
            size="sm"
            disabled={busy}
            onClick={() => {
              setCreating("category");
              setNewName(initialDescription);
            }}
          >
            <Plus />
            Criar categoria
          </Button>
          {creating && (
            <div className="grid gap-2 rounded-md border border-border p-3">
              <label>
                Nome da {creating === "account" ? "conta" : "categoria"}
                <input
                  value={newName}
                  maxLength={creating === "account" ? 100 : 80}
                  onChange={(event) => setNewName(event.target.value)}
                />
              </label>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={busy || !newName.trim()}
                  onClick={() => void create()}
                >
                  Criar {creating === "account" ? "conta" : "categoria"}
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setCreating(null)}>
                  Cancelar
                </Button>
              </div>
            </div>
          )}
          <label>
            Data
            <input
              type="date"
              required
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </label>
          <label>
            Descrição
            <input
              value={description}
              maxLength={500}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          {error && (
            <p className="auth-error" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" disabled={busy}>
            {busy ? "Salvando…" : "Salvar lançamento"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
