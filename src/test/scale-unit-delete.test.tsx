import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ScaleModule from '../legacy/ScaleModule';

const mockApiFetch = vi.fn();
vi.mock('../legacy/lib/api', () => ({
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}));

vi.mock('../legacy/ScaleSetupEntry', () => ({
  default: () => null,
}));

vi.mock('@/components/WhatsAppPhoneSimulator', () => ({
  WhatsAppPhoneSimulator: () => null,
}));

const companyId = '11111111-1111-4111-8111-111111111111';
const unitA = { id: '22222222-2222-4222-8222-222222222221', company_id: companyId, name: 'Matriz Centro' };
const unitB = { id: '22222222-2222-4222-8222-222222222222', company_id: companyId, name: 'Filial Sul' };

function jsonRes(body: unknown, ok = true, status = 200) {
  return Promise.resolve({
    ok,
    status,
    json: () => Promise.resolve(body),
  });
}

describe('ScaleModule — unit deletion & Próximas decisões overview', () => {
  afterEach(() => {
    cleanup();
    mockApiFetch.mockReset();
  });

  it('deletes the selected unit after confirmation and switches to the remaining unit', async () => {
    mockApiFetch.mockImplementation((path: string, init?: RequestInit) => {
      if (path.startsWith('/org/units') && (!init?.method || init.method === 'GET')) {
        return jsonRes({ data: [unitA, unitB] });
      }
      if (path.startsWith('/org/units') && init?.method === 'DELETE') {
        return jsonRes({ success: true, deleted_id: unitA.id });
      }
      return jsonRes({ data: [] });
    });

    render(
      <ScaleModule
        activeOrg={{ company_id: companyId, role: 'owner', companies: { id: companyId, name: 'Grupo Demo' } }}
      />,
    );

    const deleteBtn = await screen.findByRole('button', { name: /Excluir empresa\/unidade Matriz Centro/i });
    fireEvent.click(deleteBtn);

    expect(await screen.findByText('Excluir empresa/unidade?')).toBeTruthy();

    const confirmBtn = screen.getByRole('button', { name: /Excluir permanentemente/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith(
        `/org/units?id=${encodeURIComponent(unitA.id)}&company_id=${encodeURIComponent(companyId)}`,
        { method: 'DELETE' },
      );
    });

    await waitFor(() => {
      const select = screen.getByLabelText('Selecionar empresa ou unidade') as HTMLSelectElement;
      expect(select.value).toBe(unitB.id);
    });
  });

  it('renders clean Próximas decisões panel with Em dia status when no requests or conflicts exist', async () => {
    mockApiFetch.mockImplementation((path: string) => {
      if (path.startsWith('/org/units')) return jsonRes({ data: [unitA] });
      if (path.startsWith('/scale/employees')) {
        return jsonRes({ data: [{ id: 'emp-1', display_name: 'Maria Silva', active: true }] });
      }
      return jsonRes({ data: [] });
    });

    render(
      <ScaleModule
        activeOrg={{ company_id: companyId, role: 'manager', companies: { id: companyId, name: 'Grupo Demo' } }}
      />,
    );

    expect(await screen.findByText('Próximas decisões')).toBeTruthy();
    expect(screen.getByText('Em dia')).toBeTruthy();
    expect(screen.getByText('Sua operação está em dia')).toBeTruthy();
    expect(screen.getByText('Mantenha os dados da equipe atualizados')).toBeTruthy();
    expect(screen.getByText('Maria Silva')).toBeTruthy();
  });
});
