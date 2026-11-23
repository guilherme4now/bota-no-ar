import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import WorkspaceCheckIn from "../legacy/WorkspaceCheckIn";

const storageKey = "atentai:check-in:person-a:wallet";
const now = 20 * 86_400_000;

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(Date, "now").mockReturnValue(now);
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("Follow-up preference controls", () => {
  it("does not enable follow-ups without an explicit choice", () => {
    const onTalk = vi.fn();
    render(<WorkspaceCheckIn userId="person-a" moduleKey="wallet" onTalk={onTalk} />);
    expect(localStorage.getItem(storageKey)).toBeNull();
    expect(onTalk).not.toHaveBeenCalled();
  });

  it.each(["every-three-days", "important-two-days"])(
    "persists and restores the selected %s interval",
    (cadence) => {
      const props = { userId: "person-a", moduleKey: "wallet", onTalk: vi.fn() };
      const first = render(<WorkspaceCheckIn {...props} />);
      fireEvent.change(screen.getByRole("combobox", { hidden: true }), {
        target: { value: cadence },
      });
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "null");
      expect(saved).toEqual({ cadence, lastSeen: now });
      first.unmount();
      render(<WorkspaceCheckIn {...props} />);
      expect(screen.getByRole("combobox", { hidden: true })).toHaveValue(cadence);
      expect(props.onTalk).not.toHaveBeenCalled();
    },
  );

  it("resets the interval when an overdue invitation is dismissed", () => {
    localStorage.setItem(
      storageKey,
      JSON.stringify({ cadence: "important-two-days", lastSeen: 0 }),
    );
    const onTalk = vi.fn();
    render(<WorkspaceCheckIn userId="person-a" moduleKey="wallet" onTalk={onTalk} />);
    fireEvent.click(screen.getByRole("button", { name: "Dispensar acompanhamento" }));
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    expect(saved).toEqual({ cadence: "important-two-days", lastSeen: now });
    expect(onTalk).not.toHaveBeenCalled();
  });
});
